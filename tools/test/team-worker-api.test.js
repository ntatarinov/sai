// REQ-125 criteria 10, 11 and 12 (CORE-7, CORE-8; design M3CORE, sections 4.8-4.10,
// tests WA-1 ... WA-8, decisions/0144 Additions 1-3 and 5-6): createEngine with the
// host functions isAuthorized and onEvent, and the barrel of the core. Every run is
// the scripted executor or the fake of tools/test/fixtures/team/; no model is ever
// started. The cases that stop at «every k» are built by the class of the inputs:
// every event a run passes and every call of the gate, not one example.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { createEngine } from "../src/team/engine/engine.js";
import { TeamError } from "../src/team/errors.js";
import { createProject, openWriter, readProject } from "../src/team/store.js";
import {
  TEAM_SRC,
  assertSafeEnv,
  execEnv,
  fakeStarts,
  journal,
  makeSandbox,
  sha256,
  withLimit,
  writePlan,
} from "./exec-helpers.js";
import { installFaults } from "./fault-inject.js";
import {
  GOAL_OK,
  PASS,
  engineProject,
  item,
  ok,
  planRun,
  scenarioRun,
} from "./team-engine-helpers.js";
import { deadPid, eng, planTask, startRun, usr } from "./team-helpers.js";

const WORK = ok({ summary: "Готово по вымышленным данным", files: [] });
// The three-task scenario: a chain of two developer tasks and a designer task, a
// review of each and the goal check.
const threeTasks = () => [
  planRun([
    item("a", { role: "developer" }),
    item("b", { role: "developer", depends_on: ["a"] }),
    item("c", { role: "designer" }),
  ]),
  scenarioRun({ purpose: "work" }, WORK, [
    { activity: "writing" },
    { delay_ms: 5 },
  ]),
  scenarioRun({ purpose: "review" }, PASS, [{ activity: "reading" }]),
  scenarioRun({ purpose: "goal_check" }, GOAL_OK),
];
// The retry scenario: work attempt 1 fails after a short delay, the next one is ok.
const retryTasks = (delay = 120) => [
  planRun([item("a", { role: "developer" }), item("b", { role: "developer" })]),
  scenarioRun({ purpose: "work", attempt: 1 }, { outcome: "failed" }, [
    { delay_ms: delay },
  ]),
  scenarioRun({ purpose: "work" }, WORK, [{ delay_ms: 5 }]),
  scenarioRun({ purpose: "review" }, PASS),
  scenarioRun({ purpose: "goal_check" }, GOAL_OK),
];
// The failing-review scenario: the review always fails, so a reassignment is asked.
const reassignTasks = () => [
  planRun([item("a", { role: "developer" })]),
  scenarioRun({ purpose: "work" }, WORK),
  scenarioRun(
    { purpose: "review" },
    ok({ passed: false, notes: "Вымышленный критерий не выполнен" }),
  ),
  scenarioRun(
    { purpose: "reassign" },
    ok({ role: "designer", reason: "Нужен вымышленный другой взгляд" }),
  ),
  scenarioRun({ purpose: "goal_check" }, GOAL_OK),
];

// Event types that must never come after a stop (design 4.8, the closed list).
const NEVER_AFTER_STOP = [
  "RUN_STARTED",
  "TASK_STARTED",
  "TASK_RETRY",
  "PROJECT_WAITING",
  "TASK_WAITING_USER",
];

const types = (events) => events.map((e) => e.type);
const ofType = (events, type) => events.filter((e) => e.type === type);
const after = (events, seq) => events.filter((e) => e.seq > seq);
const lastSeq = (p) => readProject(p.id, { home: p.sb.home }).state.last_seq;
const settle = (promise, ms) =>
  Promise.race([
    promise.then(
      (r) => r.status,
      (err) => `rejected ${err?.code ?? err}`,
    ),
    new Promise((resolve) => {
      setTimeout(() => resolve("waiting"), ms).unref?.();
    }),
  ]);

// Records every unhandled rejection and uncaught exception while a test runs.
function processWatch(t) {
  const seen = [];
  const rej = (err) => seen.push(`rejection ${err?.code ?? err}`);
  const exc = (err) => seen.push(`exception ${err?.message ?? err}`);
  const off = () => {
    process.off("unhandledRejection", rej);
    process.off("uncaughtException", exc);
  };
  process.on("unhandledRejection", rej);
  process.on("uncaughtException", exc);
  t.after(off);
  // the check: what was recorded until now; the listeners are removed
  return async () => {
    await new Promise((r) => setImmediate(r));
    off();
    return seen;
  };
}

function engineOf(p, opts) {
  assertSafeEnv(p.env);
  return createEngine(p.id, {
    home: p.sb.home,
    env: p.env,
    mode: "start",
    ...opts,
  });
}

// Runs `fn(k)` for k = 1 ... n, a few at a time; returns the results in order.
async function eachK(n, fn, width = 12) {
  const out = [];
  for (let from = 1; from <= n; from += width) {
    const ks = [];
    for (let k = from; k < from + width && k <= n; k += 1) ks.push(k);
    out.push(...(await Promise.all(ks.map(fn))));
  }
  return out;
}

// A project left by a crash (planted): three planned tasks, t-0001 in work with
// an open run, the lock of a dead process. Returns the last seq before an opening.
function plantCrash(p) {
  const w = openWriter(p.id, { home: p.sb.home });
  w.append(usr("PROJECT_STARTED", { parallel: 1 }));
  w.append(eng("PLANNING_STARTED", { round: 0 }));
  w.append(
    eng("PLAN_RECEIVED", {
      round: 0,
      tasks: [
        planTask("t-0001", "developer"),
        planTask("t-0002", "developer", { depends_on: ["t-0001"] }),
        planTask("t-0003", "designer"),
      ],
    }),
  );
  w.append(eng("TASK_STARTED", {}, "t-0001"));
  startRun(w, "work", "developer", "t-0001");
  const seq = w.state.last_seq;
  fs.writeFileSync(
    path.join(p.dir, "writer.lock"),
    `${JSON.stringify({ pid: deadPid(), since: "2026-10-06T08:00:00.000Z" })}\n`,
    { mode: 0o600 },
  );
  w.close();
  return seq;
}

function plantStaleLock(p) {
  fs.writeFileSync(
    path.join(p.dir, "writer.lock"),
    `${JSON.stringify({ pid: deadPid(), since: "2026-10-06T08:00:00.000Z" })}\n`,
    { mode: 0o600 },
  );
}

// ---- WA-2: what onEvent is given ----------------------------------------------------

function assertPassedIsJournal(p, passed, opening, label) {
  const events = journal(p);
  const expected = events.filter((e) => e.seq > opening);
  assert.deepStrictEqual(
    passed.map((e) => e.seq),
    expected.map((e) => e.seq),
    label,
  );
  assert.deepStrictEqual(passed, expected, label);
  for (let i = 1; i < passed.length; i += 1) {
    assert.ok(passed[i].seq > passed[i - 1].seq, `${label}: not ascending`);
  }
  assert.ok(!passed.some((e) => e.seq <= opening), `${label}: an old event`);
}

test(
  "WA-2 onEvent is given every event the engine appends, once, in seq order, deep-equal to its line (three tasks with review and goal); PROJECT_CREATED (seq 1) is never passed",
  {
    timeout: 60_000,
  },
  async (t) => {
    const watch = processWatch(t);
    const p = engineProject(t, threeTasks());
    const passed = [];
    const done = await withLimit(
      engineOf(p, { parallel: 3, onEvent: (e) => passed.push(e) }).run(),
    );
    assert.equal(done.status, "done");
    assertPassedIsJournal(p, passed, 1, "three tasks");
    assert.equal(passed[0].type, "PROJECT_STARTED");
    assert.ok(passed.length > 40, `${passed.length} events`);
    assert.deepStrictEqual(await watch(), []);
  },
);

test(
  "WA-2 a project resumed after a planted crash: the recovery events of the opening are passed first, then the rest, equal to the journal above the last seq before the opening",
  {
    timeout: 60_000,
  },
  async (t) => {
    const p = engineProject(t, threeTasks());
    const opening = plantCrash(p);
    const passed = [];
    const done = await withLimit(
      engineOf(p, { mode: "resume", onEvent: (e) => passed.push(e) }).run(),
    );
    assert.equal(done.status, "done");
    assertPassedIsJournal(p, passed, opening, "resume");
    assert.deepStrictEqual(types(passed.slice(0, 5)), [
      "LOCK_STALE_REMOVED",
      "RUN_FINISHED",
      "TASK_INTERRUPTED",
      "PROJECT_RECOVERED",
      "PROJECT_RESUMED",
    ]);
  },
);

test(
  'WA-2 a project stopped by requestStop("stop"): every event up to PROJECT_STOPPED is passed, equal to the journal',
  {
    timeout: 60_000,
  },
  async (t) => {
    const p = engineProject(t, threeTasks());
    const passed = [];
    let engine = null;
    engine = engineOf(p, {
      onEvent: (e) => {
        passed.push(e);
        // from a timer, after onEvent returned (not inside it)
        if (e.type === "TASK_DONE")
          setTimeout(() => engine.requestStop("stop"));
      },
    });
    const done = await withLimit(engine.run());
    assert.equal(done.status, "stopped");
    assertPassedIsJournal(p, passed, 1, "stop");
    assert.equal(passed.at(-1).type, "PROJECT_STOPPED");
  },
);

test(
  "WA-2 with a write of the journal failing (fault-inject), the refused event is never passed: the events passed are exactly the lines on disk",
  {
    timeout: 60_000,
  },
  async (t) => {
    for (const nth of [3, 9, 17]) {
      const p = engineProject(t, threeTasks());
      const passed = [];
      const handle = installFaults([
        {
          fn: "writeSync",
          paths: [p.events],
          nth,
          effect: "throw",
          code: "EIO",
        },
      ]);
      let caught = null;
      try {
        await withLimit(engineOf(p, { onEvent: (e) => passed.push(e) }).run());
      } catch (err) {
        caught = err;
      } finally {
        handle.restore();
      }
      assert.deepStrictEqual(handle.fired(), [true], `nth ${nth}`);
      assert.ok(caught instanceof TeamError, `nth ${nth}: ${caught}`);
      // the failed write itself (E_DISK) or a later use of the broken writer
      assert.ok(
        ["E_DISK", "E_WRITER_BROKEN"].includes(caught.code),
        `nth ${nth}: ${caught.code}`,
      );
      assertPassedIsJournal(p, passed, 1, `nth ${nth}`);
      assert.equal(passed.length, nth - 1, `nth ${nth}`);
    }
  },
);

// Changes an object it is given in place: every own key removed, deep.
function scramble(value) {
  if (value === null || typeof value !== "object") return;
  for (const key of Object.keys(value)) {
    scramble(value[key]);
    delete value[key];
  }
}

// What a journal is, without its times and run numbers: seq, type, task, source.
const shapeOf = (events) =>
  events.map((e) => [e.seq, e.type, e.task, e.source]);

// Runs `runs` one task at a time (the order of the journal is fixed) to its end, or
// to the first wait for the user and then requestStop("signal") from a timer;
// `see` gets each event first.
async function runToRest(t, runs, see = null) {
  const p = engineProject(t, runs());
  let engine = null;
  engine = engineOf(p, {
    parallel: 1,
    onEvent: (e) => {
      const waits =
        e.type === "TASK_WAITING_USER" || e.type === "PROJECT_WAITING";
      if (see !== null) see(e);
      if (waits) setTimeout(() => engine.requestStop("signal"));
    },
  });
  const done = await withLimit(engine.run());
  return { p, status: done.status };
}

test(
  "WA-2 onEvent is given its own copy: an onEvent that empties every event it gets (every key removed, deep) changes nothing — for the three-task, the retry and the failing-review scenarios the run ends as without the change, the journal has the same shape, the tasks read back are the same, and each event it got was deep-equal to its line",
  {
    timeout: 120_000,
  },
  async (t) => {
    const watch = processWatch(t);
    for (const [name, runs] of [
      ["three tasks", threeTasks],
      ["retry", () => retryTasks(5)],
      ["failing review", reassignTasks],
    ]) {
      // the same scenario with an onEvent that only reads: what to compare with
      const plain = await runToRest(t, runs);
      const got = [];
      const emptied = await runToRest(t, runs, (e) => {
        got.push(structuredClone(e));
        scramble(e);
        assert.deepStrictEqual(Object.keys(e), []);
      });
      const { p } = emptied;
      assert.equal(emptied.status, plain.status, name);
      assertPassedIsJournal(p, got, 1, name);
      assert.deepStrictEqual(
        shapeOf(journal(p)),
        shapeOf(journal(plain.p)),
        name,
      );
      const st = readProject(p.id, { home: p.sb.home }).state;
      const stPlain = readProject(plain.p.id, { home: plain.p.sb.home }).state;
      assert.equal(st.status, stPlain.status, name);
      assert.equal(st.last_seq, stPlain.last_seq, name);
      assert.deepStrictEqual(
        st.tasks.map((x) => [x.id, x.role, x.status]),
        stPlain.tasks.map((x) => [x.id, x.role, x.status]),
        name,
      );
    }
    assert.deepStrictEqual(await watch(), []);
  },
);

test(
  "WA-2 inside onEvent the state of the engine already holds the event: engine.state().last_seq equals the seq of the event at every event of a three-task run",
  {
    timeout: 60_000,
  },
  async (t) => {
    const watch = processWatch(t);
    const p = engineProject(t, threeTasks());
    const seen = [];
    let engine = null;
    engine = engineOf(p, {
      parallel: 3,
      onEvent: (e) => {
        seen.push([e.seq, e.type, engine.state().last_seq]);
      },
    });
    const done = await withLimit(engine.run());
    assert.equal(done.status, "done");
    assert.ok(seen.length > 40, `${seen.length} events`);
    assert.deepStrictEqual(
      seen.map(([seq]) => seq),
      journal(p)
        .filter((e) => e.seq > 1)
        .map((e) => e.seq),
    );
    for (const [seq, type, last] of seen) {
      assert.equal(last, seq, `${type} seq ${seq}: state at ${last}`);
    }
    assert.deepStrictEqual(await watch(), []);
  },
);

// ---- WA-3: onEvent throws -------------------------------------------------------------

// Throws at the event `at(e, n)` picks; returns what happened.
async function throwAt(t, p, at, { error = null, engineOpts = {} } = {}) {
  const watch = processWatch(t);
  let n = 0;
  let mark = null;
  let callsAfter = 0;
  const thrown = error ?? new Error("Вымышленный сбой программы хоста");
  const run = engineOf(p, {
    ...engineOpts,
    onEvent: (e) => {
      n += 1;
      if (mark !== null) callsAfter += 1;
      if (mark === null && at(e, n)) {
        mark = e.seq;
        throw thrown;
      }
    },
  }).run();
  let caught = null;
  try {
    await withLimit(run);
  } catch (err) {
    caught = err;
  }
  const events = readProject(p.id, { home: p.sb.home }).events;
  return { caught, mark, callsAfter, events, thrown, seen: await watch() };
}

function assertThrowOutcome(r, label) {
  assert.ok(r.mark !== null, `${label}: no mark`);
  assert.ok(r.caught instanceof TeamError, `${label}: ${r.caught}`);
  assert.equal(r.caught.code, "E_HOST", label);
  assert.deepStrictEqual(
    ofType(after(r.events, r.mark), "RUN_STARTED"),
    [],
    label,
  );
  assert.equal(r.callsAfter, 0, `${label}: onEvent called after its throw`);
  assert.deepStrictEqual(r.seen, [], label);
}

test(
  "WA-3 an onEvent that throws at the third event, at the first TASK_STARTED or at the first RUN_STARTED of purpose work: run() rejects E_HOST, no RUN_STARTED after it, onEvent is never called again, the journal reads back",
  {
    timeout: 60_000,
  },
  async (t) => {
    const cases = [
      ["the third event", (e, n) => n === 3],
      ["the first TASK_STARTED", (e) => e.type === "TASK_STARTED"],
      [
        "the first work RUN_STARTED",
        (e) => e.type === "RUN_STARTED" && e.data.purpose === "work",
      ],
    ];
    for (const [label, at] of cases) {
      const p = engineProject(t, threeTasks());
      const r = await throwAt(t, p, at);
      assertThrowOutcome(r, label);
      assert.ok(
        ofType(after(r.events, r.mark), "RUN_FINISHED").length +
          ofType(after(r.events, r.mark), "TASK_INTERRUPTED").length >
          0,
        `${label}: the closing events were not written`,
      );
    }
    // a TeamError of the host goes to the caller as it is
    const p = engineProject(t, threeTasks());
    const own = new TeamError("E_INTERNAL", "Вымышленная ошибка хоста");
    const r = await throwAt(t, p, (e, n) => n === 4, { error: own });
    assert.equal(r.caught, own);
    assert.deepStrictEqual(ofType(after(r.events, r.mark), "RUN_STARTED"), []);
  },
);

// The fake claude: a plan of three tasks in a chain, work, review, ..., the goal.
const WORK_FAKE = { stream: "stream-ok.jsonl", answer_files: [] };
const PASS_FAKE = { stream: "stream-engine-pass.jsonl" };
function fakeProject(t) {
  const sb = makeSandbox(t);
  writePlan(sb, {
    runs: [
      { stream: "stream-engine-plan-three.jsonl" },
      WORK_FAKE,
      PASS_FAKE,
      WORK_FAKE,
      PASS_FAKE,
      WORK_FAKE,
      PASS_FAKE,
      PASS_FAKE,
    ],
    default: PASS_FAKE,
  });
  const env = execEnv(sb);
  assertSafeEnv(env);
  const { id } = createProject(
    { goal: "Вымышленный сайт пекарни", budget_usd: 5, executor: "claude-cli" },
    { home: sb.home },
  );
  const dir = path.join(sb.home, id);
  return { sb, env, id, dir, events: path.join(dir, "events.jsonl") };
}

test(
  "WA-3 with the fake claude an onEvent that throws at the first TASK_STARTED or at the first work RUN_STARTED: only the plan run's process ever starts",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const [label, at] of [
      ["the first TASK_STARTED", (e) => e.type === "TASK_STARTED"],
      [
        "the first work RUN_STARTED",
        (e) => e.type === "RUN_STARTED" && e.data.purpose === "work",
      ],
    ]) {
      const p = fakeProject(t);
      const r = await throwAt(t, p, at);
      assertThrowOutcome(r, label);
      assert.deepStrictEqual(
        fakeStarts(p.sb).map((s) => s.n),
        [1],
        label,
      );
    }
  },
);

test(
  "WA-3 an onEvent result whose then throws (a method or a getter) breaks the host like a throw: E_HOST at the first event, no RUN_STARTED, onEvent called once",
  {
    timeout: 60_000,
  },
  async (t) => {
    const bad = [
      [
        "a then that throws",
        () => ({
          then() {
            throw new Error("Вымышленный сбой then");
          },
        }),
      ],
      [
        "a then getter that throws",
        () => ({
          get then() {
            throw new Error("Вымышленный сбой getter");
          },
        }),
      ],
      [
        "an A+ thenable that calls the missing fulfil handler",
        () => ({
          then(onFulfilled) {
            onFulfilled();
          },
        }),
      ],
    ];
    for (const [label, make] of bad) {
      const watch = processWatch(t);
      const p = engineProject(t, threeTasks());
      let calls = 0;
      await assert.rejects(
        () =>
          withLimit(
            engineOf(p, {
              onEvent: () => {
                calls += 1;
                return make();
              },
            }).run(),
          ),
        (err) => err instanceof TeamError && err.code === "E_HOST",
        label,
      );
      assert.equal(calls, 1, label);
      assert.deepStrictEqual(ofType(journal(p), "RUN_STARTED"), [], label);
      assert.deepStrictEqual(await watch(), [], label);
    }
  },
);

test(
  "WA-3 an onEvent result that is a fulfilling A+ thenable, or a promise that resolves, is ignored (done as without onEvent); a promise that rejects stops the engine with E_HOST; a then that calls command() is refused with E_HOST and writes nothing",
  {
    timeout: 60_000,
  },
  async (t) => {
    const watch = processWatch(t);
    for (const [label, make] of [
      [
        "A+ thenable",
        () => ({
          then(onFulfilled) {
            if (typeof onFulfilled === "function") onFulfilled();
          },
        }),
      ],
      ["a resolved promise", () => Promise.resolve()],
    ]) {
      const p = engineProject(t, threeTasks());
      const done = await withLimit(engineOf(p, { onEvent: make }).run());
      assert.equal(done.status, "done", label);
    }
    // an async onEvent whose third call rejects
    const q = engineProject(t, threeTasks());
    let n = 0;
    await assert.rejects(
      () =>
        withLimit(
          engineOf(q, {
            onEvent: async () => {
              n += 1;
              if (n === 3) throw new Error("Вымышленный отказ хоста");
            },
          }).run(),
        ),
      (err) => err instanceof TeamError && err.code === "E_HOST",
    );
    // a then that calls command(): the command is refused inside onEvent
    const r = engineProject(t, threeTasks());
    let engine = null;
    const refusals = [];
    engine = engineOf(r, {
      onEvent: (e) =>
        e.type === "PLAN_RECEIVED"
          ? {
              then() {
                engine
                  .command({
                    kind: "say",
                    args: { text: "Вымышленная реплика" },
                  })
                  .catch((err) => refusals.push(err));
              },
            }
          : undefined,
    });
    const done = await withLimit(engine.run());
    assert.equal(done.status, "done");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(refusals.length, 1);
    assert.equal(refusals[0].code, "E_HOST");
    assert.deepStrictEqual(ofType(journal(r), "CHAT"), []);
    assert.deepStrictEqual(await watch(), []);
  },
);

// ---- WA-4: RUN_STARTED before the process (the fake) ---------------------------------

test(
  'WA-4 with the fake claude: a throw at the first work RUN_STARTED starts no process for it; requestStop("signal") at the second work RUN_STARTED starts none for it; the same two at the first review RUN_STARTED start no review',
  {
    timeout: 180_000,
  },
  async (t) => {
    const runAt = (purpose) => (e) =>
      e.type === "RUN_STARTED" && e.data.purpose === purpose;
    for (const [label, purpose, nth, how, startsBefore] of [
      ["throw at work 1", "work", 1, "throw", 1],
      ["signal at work 2", "work", 2, "signal", 3],
      ["throw at review 1", "review", 1, "throw", 2],
      ["signal at review 1", "review", 1, "signal", 2],
    ]) {
      const watch = processWatch(t);
      const p = fakeProject(t);
      let seen = 0;
      let mark = null;
      let engine = null;
      const pick = runAt(purpose);
      engine = createEngine(p.id, {
        home: p.sb.home,
        env: p.env,
        mode: "start",
        onEvent: (e) => {
          if (mark !== null || !pick(e)) return;
          seen += 1;
          if (seen !== nth) return;
          mark = e.seq;
          if (how === "throw") throw new Error("Вымышленный сбой хоста");
          engine.requestStop("signal");
        },
      });
      let outcome;
      try {
        outcome = (await withLimit(engine.run(), 60_000)).status;
      } catch (err) {
        outcome = `rejected ${err.code}`;
      }
      assert.equal(
        outcome,
        how === "throw" ? "rejected E_HOST" : "paused",
        label,
      );
      const events = readProject(p.id, { home: p.sb.home }).events;
      assert.deepStrictEqual(
        ofType(after(events, mark), "RUN_STARTED"),
        [],
        label,
      );
      assert.equal(fakeStarts(p.sb).length, startsBefore, label);
      assert.equal(
        ofType(events, "RUN_STARTED").length,
        startsBefore + 1,
        label,
      );
      assert.deepStrictEqual(await watch(), [], label);
    }
  },
);

test(
  "WA-4 with the fake claude an onEvent that counts the starts in the fake's log at each RUN_STARTED finds n − 1 at the n-th one (onEvent runs before the process of its run)",
  {
    timeout: 120_000,
  },
  async (t) => {
    const p = fakeProject(t);
    const counts = [];
    const done = await withLimit(
      createEngine(p.id, {
        home: p.sb.home,
        env: p.env,
        mode: "start",
        onEvent: (e) => {
          if (e.type === "RUN_STARTED") counts.push(fakeStarts(p.sb).length);
        },
      }).run(),
      90_000,
    );
    assert.equal(done.status, "done");
    assert.deepStrictEqual(
      counts,
      counts.map((_, i) => i),
    );
    assert.equal(counts.length, 8);
  },
);

// ---- WA-6: a stop before RUN_STARTED ------------------------------------------------

test(
  'WA-6 requestStop("stop") and requestStop("signal") from onEvent at the first TASK_STARTED: the events after it are exactly TASK_INTERRUPTED and PROJECT_STOPPED / PROJECT_PAUSED; run() resolves',
  {
    timeout: 60_000,
  },
  async (t) => {
    for (const [reason, last, status] of [
      ["stop", "PROJECT_STOPPED", "stopped"],
      ["signal", "PROJECT_PAUSED", "paused"],
    ]) {
      const p = engineProject(t, threeTasks());
      let mark = null;
      let engine = null;
      engine = engineOf(p, {
        onEvent: (e) => {
          if (mark === null && e.type === "TASK_STARTED") {
            mark = e.seq;
            engine.requestStop(reason);
          }
        },
      });
      const done = await withLimit(engine.run());
      assert.equal(done.status, status);
      assert.deepStrictEqual(types(after(journal(p), mark)), [
        "TASK_INTERRUPTED",
        last,
      ]);
    }
  },
);

// The invariants after a stop at `mark` (design 4.8): no event of the closed list,
// but the GOAL_CHECK_STARTED written right after a goal RUN_STARTED that is the mark.
function assertNothingAfterStop(events, mark, label) {
  const markEvent = events.find((e) => e.seq === mark);
  const wrong = after(events, mark).filter(
    (e) =>
      NEVER_AFTER_STOP.includes(e.type) ||
      (e.type === "GOAL_CHECK_STARTED" &&
        !(e.seq === mark + 1 && markEvent?.type === "RUN_STARTED")),
  );
  assert.deepStrictEqual(
    wrong.map((e) => `${e.seq}:${e.type}`),
    [],
    `${label} (mark ${mark}:${markEvent?.type})`,
  );
}

// The number of gate calls of a whole run of `runs` (up to done, or to the first
// wait for the user plus two ticks).
async function gateCalls(t, runs, parallel = 1) {
  const p = engineProject(t, runs());
  let calls = 0;
  let waitedAt = null;
  let waits = null;
  const waiting = new Promise((resolve) => {
    waits = resolve;
  });
  const engine = engineOf(p, {
    parallel,
    isAuthorized: () => {
      calls += 1;
      return true;
    },
    onEvent: (e) => {
      if (e.type === "TASK_WAITING_USER" || e.type === "PROJECT_WAITING") {
        waitedAt ??= calls;
        waits("waits");
      }
    },
  });
  const run = engine.run();
  const st = await Promise.race([settle(run, 20_000), waiting]);
  if (st === "waiting" || st === "waits" || waitedAt !== null) {
    engine.requestStop("signal");
    await withLimit(run);
    return waitedAt + 2;
  }
  return calls;
}

for (const [name, runs] of [
  ["the three-task scenario", threeTasks],
  ["the failing-review scenario (reassignRun)", reassignTasks],
  ["the retry scenario", () => retryTasks()],
]) {
  test(
    `WA-6 an isAuthorized that calls requestStop("stop") and answers true at its k-th call, for every k of a full run of ${name}: no RUN_STARTED after the call, nothing of the closed list, run() resolves stopped (or done)`,
    {
      timeout: 240_000,
    },
    async (t) => {
      const watch = processWatch(t);
      const n = await gateCalls(t, runs);
      assert.ok(n >= 6, `${n} calls`);
      const results = await eachK(n, async (k) => {
        const p = engineProject(t, runs());
        let calls = 0;
        let mark = null;
        let engine = null;
        engine = engineOf(p, {
          isAuthorized: () => {
            calls += 1;
            if (calls === k) {
              mark = lastSeq(p);
              engine.requestStop("stop");
            }
            return true;
          },
        });
        const st = await settle(engine.run(), 20_000);
        return { k, st, mark, events: journal(p) };
      });
      for (const { k, st, mark, events } of results) {
        const label = `k ${k}`;
        assert.ok(["stopped", "done"].includes(st), `${label}: ${st}`);
        if (st === "stopped") {
          assert.ok(mark !== null, label);
          assertNothingAfterStop(events, mark, label);
        }
      }
      assert.ok(results.some((r) => r.st === "stopped"));
      assert.deepStrictEqual(await watch(), []);
    },
  );
}

for (const how of ["throw", "stop", "signal"]) {
  test(
    `WA-6 on the retry scenario an onEvent that ${how === "throw" ? "throws" : `calls requestStop("${how}")`} at its k-th event, for every event of a full run: after the mark no RUN_STARTED, TASK_STARTED, TASK_RETRY, PROJECT_WAITING or TASK_WAITING_USER; a mark at RUN_FINISHED or BUDGET_SPENT of the failed attempt is followed by TASK_INTERRUPTED; run() settles by itself`,
    {
      timeout: 240_000,
    },
    async (t) => {
      const watch = processWatch(t);
      const clean = engineProject(t, retryTasks());
      let total = 0;
      const done = await withLimit(
        engineOf(clean, {
          onEvent: () => {
            total += 1;
          },
        }).run(),
      );
      assert.equal(done.status, "done");
      assert.ok(ofType(journal(clean), "TASK_RETRY").length >= 1);
      const results = await eachK(total, async (k) => {
        const p = engineProject(t, retryTasks());
        let n = 0;
        let mark = null;
        let engine = null;
        engine = engineOf(p, {
          onEvent: (e) => {
            n += 1;
            if (n !== k) return;
            mark = e.seq;
            if (how === "throw") throw new Error("Вымышленный сбой хоста");
            engine.requestStop(how);
          },
        });
        const st = await settle(engine.run(), 20_000);
        return {
          k,
          st,
          mark,
          events: readProject(p.id, { home: p.sb.home }).events,
        };
      });
      const allowed = {
        throw: ["rejected E_HOST", "done"],
        stop: ["stopped", "done"],
        signal: ["paused", "done"],
      }[how];
      let failedAttemptMarks = 0;
      for (const { k, st, mark, events } of results) {
        const label = `k ${k}`;
        assert.ok(allowed.includes(st), `${label}: ${st}`);
        if (st === "done") continue;
        assertNothingAfterStop(events, mark, label);
        // a mark at the closing events of the failed attempt 1
        const m = events.find((e) => e.seq === mark);
        const failed = events.find(
          (e) =>
            e.type === "RUN_FINISHED" &&
            e.data.outcome === "failed" &&
            e.seq <= mark,
        );
        if (
          failed &&
          (m.type === "RUN_FINISHED" || m.type === "BUDGET_SPENT") &&
          mark - failed.seq <= 1 &&
          !events.some(
            (e) =>
              e.type === "TASK_RETRY" && e.task === failed.task && e.seq < mark,
          )
        ) {
          failedAttemptMarks += 1;
          // after the closing events of that attempt: TASK_INTERRUPTED, no retry
          const next = after(events, mark).filter(
            (e) => e.task === failed.task && e.type !== "BUDGET_SPENT",
          );
          assert.equal(next[0]?.type, "TASK_INTERRUPTED", label);
        }
      }
      assert.ok(
        failedAttemptMarks >= 2,
        `marks at the failed attempt: ${failedAttemptMarks}`,
      );
      assert.deepStrictEqual(await watch(), []);
    },
  );
}

// ---- WA-1: isAuthorized ---------------------------------------------------------------

// A gate the test turns: answers true until `off()` is called, then `no` (false or a
// throw); records every call next to the events.
function gate(no = "false") {
  const log = [];
  let open = true;
  let saidNo = false;
  let callsAfterNo = 0;
  const fn = () => {
    log.push({ call: true });
    if (saidNo) callsAfterNo += 1;
    if (open) return true;
    saidNo = true;
    if (no === "throw") throw new Error("Вымышленный отказ проверки");
    return false;
  };
  return {
    fn,
    log,
    off: () => {
      open = false;
    },
    callsAfterNo: () => callsAfterNo,
    // the gate has been asked after off() and answered no
    saidNo: () => saidNo,
  };
}

const workRun = (delay) =>
  scenarioRun({ purpose: "work" }, WORK, [{ delay_ms: delay }]);

test(
  'WA-1 isAuthorized turned false while a run goes: exactly one PROJECT_PAUSED (USER, {}), no RUN_STARTED after the turn, the running run\'s RUN_FINISHED written; 20 more ticks add nothing; requestStop("signal") then ends run() with no second pause; a throwing function gives the same journal',
  {
    timeout: 120_000,
  },
  async (t) => {
    const journals = {};
    for (const no of ["false", "throw"]) {
      const watch = processWatch(t);
      const p = engineProject(t, [
        planRun([
          item("a", { role: "developer" }),
          item("b", { role: "developer" }),
        ]),
        workRun(150),
        scenarioRun({ purpose: "review" }, PASS),
        scenarioRun({ purpose: "goal_check" }, GOAL_OK),
      ]);
      const g = gate(no);
      let turn = null;
      let ticks = 0;
      const engine = engineOf(p, {
        isAuthorized: g.fn,
        poll: {
          setTimer: (fn, ms) =>
            setTimeout(() => {
              ticks += 1;
              fn();
            }, ms),
          clearTimer: (h) => clearTimeout(h),
        },
        onEvent: (e) => {
          g.log.push(e);
          if (
            turn === null &&
            e.type === "RUN_STARTED" &&
            e.data.purpose === "work"
          ) {
            turn = e;
            g.off();
          }
        },
      });
      const run = engine.run();
      assert.equal(await settle(run, 1500), "waiting", no);
      const held = journal(p);
      const pauses = ofType(held, "PROJECT_PAUSED");
      assert.equal(pauses.length, 1, no);
      assert.equal(pauses[0].source, "USER");
      assert.deepStrictEqual(pauses[0].data, {});
      assert.deepStrictEqual(
        ofType(after(held, turn.seq), "RUN_STARTED"),
        [],
        no,
      );
      assert.ok(
        held.some(
          (e) =>
            e.type === "RUN_FINISHED" && e.data.run_id === turn.data.run_id,
        ),
        `${no}: the running run was not closed`,
      );
      // 20 more ticks of the poll with the gate still saying no: nothing new
      const from = ticks;
      const before = sha256(fs.readFileSync(p.events));
      while (ticks < from + 20) await new Promise((r) => setTimeout(r, 20));
      assert.equal(sha256(fs.readFileSync(p.events)), before, no);
      engine.requestStop("signal");
      assert.equal((await withLimit(run)).status, "paused");
      assert.equal(ofType(journal(p), "PROJECT_PAUSED").length, 1, no);
      assert.equal(g.callsAfterNo(), 0, `${no}: asked again after the no`);
      journals[no] = journal(p).map((e) => [e.type, e.task]);
      assert.deepStrictEqual(await watch(), [], no);
    }
    assert.deepStrictEqual(journals.throw, journals.false);
  },
);

test(
  "WA-1 isAuthorized turned false while attempt 1 of a failing task runs: no TASK_RETRY and no retry start after the PROJECT_PAUSED, the attempt's RUN_FINISHED written, the task interrupted",
  {
    timeout: 60_000,
  },
  async (t) => {
    for (const no of ["false", "throw"]) {
      const p = engineProject(t, [
        planRun([item("a", { role: "developer" })]),
        scenarioRun({ purpose: "work", attempt: 1 }, { outcome: "failed" }, [
          { delay_ms: 150 },
        ]),
        workRun(5),
        scenarioRun({ purpose: "review" }, PASS),
        scenarioRun({ purpose: "goal_check" }, GOAL_OK),
      ]);
      const g = gate(no);
      const engine = engineOf(p, {
        isAuthorized: g.fn,
        onEvent: (e) => {
          if (e.type === "RUN_STARTED" && e.data.purpose === "work") g.off();
        },
      });
      const run = engine.run();
      assert.equal(await settle(run, 1500), "waiting", no);
      engine.requestStop("signal");
      assert.equal((await withLimit(run)).status, "paused", no);
      const events = journal(p);
      const pause = ofType(events, "PROJECT_PAUSED");
      assert.equal(pause.length, 1, no);
      const later = after(events, pause[0].seq);
      assert.deepStrictEqual(ofType(later, "TASK_RETRY"), [], no);
      assert.deepStrictEqual(ofType(later, "RUN_STARTED"), [], no);
      assert.deepStrictEqual(ofType(events, "TASK_RETRY"), [], no);
      assert.deepStrictEqual(
        ofType(events, "RUN_FINISHED")
          .filter((e) => e.task === "t-0001")
          .map((e) => e.data.outcome),
        ["failed"],
        no,
      );
      assert.equal(ofType(events, "TASK_INTERRUPTED").at(-1).task, "t-0001");
      assert.equal(g.callsAfterNo(), 0, no);
    }
  },
);

test(
  "WA-1 isAuthorized turned false while the project waits for the user: asked and answered no before any signal, the same single PROJECT_PAUSED (USER, {}) after PROJECT_WAITING; the signal then adds no second pause",
  {
    timeout: 60_000,
  },
  async (t) => {
    // a plan of a role outside the catalogue is rejected twice: the project waits
    const p = engineProject(t, [
      planRun([item("a", { role: "no_such_role" })]),
    ]);
    const g = gate();
    let waited = null;
    const engine = engineOf(p, {
      isAuthorized: g.fn,
      onEvent: (e) => {
        if (e.type === "PROJECT_WAITING") {
          waited = e.seq;
          g.off();
        }
      },
    });
    const run = engine.run();
    assert.equal(await settle(run, 1500), "waiting");
    // before any signal: the gate was asked while the project waits and said no,
    // and that no alone wrote the single PROJECT_PAUSED (USER, {}) after the wait
    const held = journal(p);
    assert.ok(waited !== null, types(held).join(","));
    assert.equal(g.saidNo(), true, "the gate was not asked while waiting");
    const heldPauses = ofType(held, "PROJECT_PAUSED");
    assert.equal(heldPauses.length, 1, types(held).join(","));
    assert.ok(heldPauses[0].seq > waited, `${heldPauses[0].seq} <= ${waited}`);
    assert.equal(heldPauses[0].source, "USER");
    assert.deepStrictEqual(heldPauses[0].data, {});
    engine.requestStop("signal");
    await withLimit(run);
    const events = journal(p);
    assert.ok(waited !== null, types(events).join(","));
    const pauses = ofType(after(events, waited), "PROJECT_PAUSED");
    assert.equal(pauses.length, 1);
    assert.equal(ofType(events, "PROJECT_PAUSED").length, 1);
    // the signal added no pause of its own: the one held before it
    assert.equal(pauses[0].seq, heldPauses[0].seq);
    assert.equal(g.callsAfterNo(), 0);
  },
);

test(
  "WA-1 the gate is asked before every RUN_STARTED (a spy: a call right before each one), with parallel 3, and the function is never called again after its first non-true answer",
  {
    timeout: 60_000,
  },
  async (t) => {
    const p = engineProject(t, threeTasks());
    const g = gate();
    const done = await withLimit(
      engineOf(p, {
        parallel: 3,
        isAuthorized: g.fn,
        onEvent: (e) => g.log.push(e),
      }).run(),
    );
    assert.equal(done.status, "done");
    let runs = 0;
    g.log.forEach((x, i) => {
      if (x.type !== "RUN_STARTED") return;
      runs += 1;
      assert.equal(
        g.log[i - 1]?.call,
        true,
        `seq ${x.seq}: no call right before`,
      );
    });
    assert.equal(runs, ofType(journal(p), "RUN_STARTED").length);
    assert.ok(runs >= 8);
  },
);

for (const [name, runs] of [
  ["the three-task scenario", threeTasks],
  ["the retry scenario", () => retryTasks(60)],
]) {
  for (const no of ["false", "throw"]) {
    test(
      `WA-1 business, parallel 3, ${name}: a host that answers no (${no}) first at its k-th call, for every k: run() not settled after 1 500 ms, one PROJECT_PAUSED, no RUN_STARTED after the no, no call after it, no rejection; then requestStop("signal") resolves paused`,
      {
        timeout: 240_000,
      },
      async (t) => {
        const watch = processWatch(t);
        const n = await gateCalls(t, runs, 3);
        assert.ok(n >= 8, `${n} calls`);
        const results = await eachK(
          n + 1,
          async (k) => {
            const p = engineProject(t, runs());
            let calls = 0;
            let mark = null;
            let callsAfter = 0;
            const engine = engineOf(p, {
              parallel: 3,
              isAuthorized: () => {
                calls += 1;
                if (mark !== null) callsAfter += 1;
                if (calls !== k) return true;
                mark = lastSeq(p);
                if (no === "throw") throw new Error("Вымышленный отказ");
                return false;
              },
            });
            const run = engine.run();
            const first = await settle(run, 1500);
            // The run may be only slower than the bound (it ends by itself), or
            // the gate's no may come later and the pause follows it: wait for
            // the first of the two, never decide by the clock alone.
            let early = first;
            const end = Date.now() + 20_000;
            while (
              early === "waiting" &&
              ofType(journal(p), "PROJECT_PAUSED").length === 0 &&
              Date.now() < end
            ) {
              early = await settle(run, 50);
            }
            const pausesHeld = ofType(journal(p), "PROJECT_PAUSED").length;
            if (early === "waiting") engine.requestStop("signal");
            const st = await settle(run, 20_000);
            return {
              k,
              first,
              st,
              mark,
              callsAfter,
              pausesHeld,
              events: journal(p),
            };
          },
          n + 1,
        );
        let held = 0;
        for (const r of results) {
          const label = `k ${r.k}: ${r.first} -> ${r.st}`;
          assert.equal(r.callsAfter, 0, label);
          assert.ok(!String(r.first).startsWith("rejected"), label);
          assert.ok(!String(r.st).startsWith("rejected"), label);
          const pauses = ofType(r.events, "PROJECT_PAUSED").length;
          if (r.pausesHeld === 1) {
            held += 1;
            assert.equal(r.first, "waiting", label);
            assert.equal(r.st, "paused", label);
            assert.equal(pauses, 1, label);
            assert.deepStrictEqual(
              ofType(after(r.events, r.mark), "RUN_STARTED"),
              [],
              label,
            );
            assert.deepStrictEqual(
              ofType(after(r.events, r.mark), "TASK_RETRY"),
              [],
              label,
            );
          } else {
            // the no came after the last action (or never): the project is done
            assert.equal(r.st, "done", label);
            assert.equal(pauses, 0, label);
          }
        }
        assert.ok(held >= n - 2, `held ${held} of ${n}`);
        assert.deepStrictEqual(await watch(), []);
      },
    );
  }
}

test(
  'WA-1 an isAuthorized answer whose then throws (a method or a getter), or a promise, holds the engine at its first call: one PROJECT_PAUSED, no RUN_STARTED, never asked again; requestStop("signal") resolves paused',
  {
    timeout: 60_000,
  },
  async (t) => {
    for (const [label, make] of [
      [
        "a then that throws",
        () => ({
          then() {
            throw new Error("Вымышленный сбой then");
          },
        }),
      ],
      [
        "a then getter that throws",
        () => ({
          get then() {
            throw new Error("Вымышленный сбой getter");
          },
        }),
      ],
      ["a promise of true", () => Promise.resolve(true)],
      ["a rejected promise", () => Promise.reject(new Error("Вымышленный"))],
    ]) {
      const watch = processWatch(t);
      const p = engineProject(t, threeTasks());
      let calls = 0;
      const engine = engineOf(p, {
        isAuthorized: () => {
          calls += 1;
          return make();
        },
      });
      const run = engine.run();
      assert.equal(await settle(run, 1000), "waiting", label);
      engine.requestStop("signal");
      assert.equal((await withLimit(run)).status, "paused", label);
      const events = journal(p);
      assert.equal(calls, 1, label);
      assert.equal(ofType(events, "PROJECT_PAUSED").length, 1, label);
      assert.deepStrictEqual(ofType(events, "RUN_STARTED"), [], label);
      assert.deepStrictEqual(await watch(), [], label);
    }
  },
);

test(
  "WA-1 while held a resume through command() is refused with E_ENGINE_STOPPING and writes nothing; the held engine still takes a say",
  {
    timeout: 60_000,
  },
  async (t) => {
    const p = engineProject(t, threeTasks());
    const g = gate();
    g.off();
    const engine = engineOf(p, { isAuthorized: g.fn });
    const run = engine.run();
    assert.equal(await settle(run, 1000), "waiting");
    assert.equal(readProject(p.id, { home: p.sb.home }).state.status, "paused");
    const before = sha256(fs.readFileSync(p.events));
    await assert.rejects(
      () => engine.command({ kind: "resume", args: { parallel: null } }),
      (err) => err instanceof TeamError && err.code === "E_ENGINE_STOPPING",
    );
    assert.equal(sha256(fs.readFileSync(p.events)), before);
    // the engine is alive and takes other commands: only the resume is refused
    const said = await withLimit(
      engine.command({ kind: "say", args: { text: "Вымышленная реплика" } }),
    );
    assert.equal(said.type, "CHAT");
    engine.requestStop("signal");
    assert.equal((await withLimit(run)).status, "paused");
    assert.equal(g.callsAfterNo(), 0);
  },
);

test("WA-1 createEngine refuses an onEvent or isAuthorized that is not a function (null included) with E_INTERNAL and opens nothing", (t) => {
  const p = engineProject(t, threeTasks());
  const before = sha256(fs.readFileSync(p.events));
  for (const name of ["onEvent", "isAuthorized"]) {
    for (const value of [null, 1, "x", {}, true]) {
      assert.throws(
        () => engineOf(p, { [name]: value }),
        (err) => err instanceof TeamError && err.code === "E_INTERNAL",
        `${name} ${JSON.stringify(value)}`,
      );
    }
  }
  assert.equal(sha256(fs.readFileSync(p.events)), before);
  assert.equal(fs.existsSync(path.join(p.dir, "writer.lock")), false);
});

// ---- WA-7: a write of the host inside onEvent ---------------------------------------

test(
  'WA-7 engine.command({ kind: "say" }) inside onEvent is refused with E_HOST and writes no CHAT, the run ends done and the events passed equal the journal; the same command from a timer after onEvent returned writes the CHAT',
  {
    timeout: 60_000,
  },
  async (t) => {
    const p = engineProject(t, threeTasks());
    const passed = [];
    const answers = [];
    let engine = null;
    let asked = false;
    engine = engineOf(p, {
      onEvent: (e) => {
        passed.push(e);
        if (!asked && e.type === "TASK_STARTED") {
          asked = true;
          answers.push(
            engine
              .command({
                kind: "say",
                args: { text: "Вымышленная реплика внутри" },
              })
              .then(
                () => "written",
                (err) => err,
              ),
          );
          setTimeout(() => {
            answers.push(
              engine
                .command({
                  kind: "say",
                  args: { text: "Вымышленная реплика после" },
                })
                .then(
                  () => "written",
                  (err) => err,
                ),
            );
          });
        }
      },
    });
    const done = await withLimit(engine.run());
    assert.equal(done.status, "done");
    const [inside, later] = await Promise.all(answers);
    assert.ok(inside instanceof TeamError, String(inside));
    assert.equal(inside.code, "E_HOST");
    assert.equal(later, "written");
    const chats = ofType(journal(p), "CHAT").map((e) => e.data.text);
    assert.deepStrictEqual(chats, ["Вымышленная реплика после"]);
    assertPassedIsJournal(p, passed, 1, "say");
  },
);

// ---- WA-8: a stop during the opening --------------------------------------------------

// The opening of a start, of a start over a stale lock and of a resume after a crash.
const OPENINGS = [
  ["a start", () => null, "start", ["PROJECT_STARTED"]],
  [
    "a start over a stale lock",
    plantStaleLock,
    "start",
    ["LOCK_STALE_REMOVED", "PROJECT_STARTED"],
  ],
  [
    "a resume after a crash",
    plantCrash,
    "resume",
    [
      "LOCK_STALE_REMOVED",
      "RUN_FINISHED",
      "TASK_INTERRUPTED",
      "PROJECT_RECOVERED",
      "PROJECT_RESUMED",
    ],
  ],
];

for (const [name, plant, mode, opening] of OPENINGS) {
  test(
    `WA-8 ${name}: requestStop("stop"), requestStop("signal") or a throw from onEvent at every event of the opening settles run() within 5 000 ms, writes no PROJECT_STARTED or PROJECT_RESUMED and no RUN_STARTED after it, releases the lock and leaves the journal readable`,
    {
      timeout: 120_000,
    },
    async (t) => {
      for (const how of ["stop", "signal", "throw"]) {
        for (let k = 1; k <= opening.length; k += 1) {
          const label = `${how} at ${opening[k - 1]} (k ${k})`;
          const watch = processWatch(t);
          const p = engineProject(t, threeTasks());
          plant(p);
          let n = 0;
          let mark = null;
          let engine = null;
          engine = engineOf(p, {
            mode,
            onEvent: (e) => {
              n += 1;
              if (n !== k) return;
              mark = e;
              if (how === "throw") throw new Error("Вымышленный сбой хоста");
              engine.requestStop(how);
            },
          });
          let st;
          try {
            st = (await withLimit(engine.run(), 5000)).status;
          } catch (err) {
            st =
              err instanceof TeamError ? `rejected ${err.code}` : String(err);
          }
          assert.equal(mark?.type, opening[k - 1], label);
          const events = readProject(p.id, { home: p.sb.home }).events;
          const later = after(events, mark.seq);
          const recovery = opening
            .slice(k, opening.length)
            .filter((x) => x !== "PROJECT_STARTED" && x !== "PROJECT_RESUMED");
          // the rest of the store's recovery may follow; no opening event and no run
          assert.deepStrictEqual(
            later.filter((e) =>
              ["PROJECT_STARTED", "PROJECT_RESUMED", "RUN_STARTED"].includes(
                e.type,
              ),
            ),
            [],
            label,
          );
          const tail = types(later.slice(recovery.length));
          assert.deepStrictEqual(
            types(later.slice(0, recovery.length)),
            recovery,
            label,
          );
          if (how === "throw") {
            assert.equal(st, "rejected E_HOST", label);
          } else if (how === "stop") {
            assert.equal(st, "stopped", label);
            assert.deepStrictEqual(tail, ["PROJECT_STOPPED"], label);
          } else {
            // a signal pauses a live project; a project paused by the recovery or
            // still created writes nothing
            const expected =
              mark.type === "PROJECT_STARTED" || mark.type === "PROJECT_RESUMED"
                ? ["PROJECT_PAUSED"]
                : [];
            assert.deepStrictEqual(tail, expected, label);
            assert.equal(
              st,
              expected.length === 1
                ? "paused"
                : mode === "resume"
                  ? "paused"
                  : "created",
              label,
            );
          }
          assert.equal(
            fs.existsSync(path.join(p.dir, "writer.lock")),
            false,
            label,
          );
          assert.deepStrictEqual(await watch(), [], label);
        }
      }
    },
  );
}

test(
  "WA-8 a requestStop from outside right after run() (start and resume, stop and signal) settles run() and throws nothing outside the engine (decisions/0144 Addition 3)",
  {
    timeout: 60_000,
  },
  async (t) => {
    for (const [mode, plant] of [
      ["start", () => null],
      ["resume", plantCrash],
    ]) {
      for (const [reason, status] of [
        ["signal", "paused"],
        ["stop", "stopped"],
      ]) {
        const label = `${mode} ${reason}`;
        const watch = processWatch(t);
        const p = engineProject(t, threeTasks());
        plant(p);
        const engine = engineOf(p, { mode });
        const run = engine.run();
        engine.requestStop(reason);
        assert.equal((await withLimit(run, 5000)).status, status, label);
        assert.deepStrictEqual(
          ofType(journal(p), "RUN_STARTED").filter(
            (e) => e.data.purpose === "plan",
          ),
          [],
          label,
        );
        assert.equal(
          fs.existsSync(path.join(p.dir, "writer.lock")),
          false,
          label,
        );
        assert.deepStrictEqual(await watch(), [], label);
      }
    }
  },
);

// ---- WA-5: the barrel -----------------------------------------------------------------

const BARREL = path.join(TEAM_SRC, "index.js");

test("WA-5 the barrel exports exactly the ten names, each the same object as the export of its own module", async () => {
  const barrel = await import(pathToFileURL(BARREL).href);
  assert.deepStrictEqual(Object.keys(barrel).sort(), [
    "FAIL_DETAIL",
    "PHRASES",
    "ROLES",
    "createEngine",
    "createProject",
    "findSecrets",
    "maskSecrets",
    "publicRole",
    "readEvents",
    "readProject",
  ]);
  const from = async (rel) =>
    import(pathToFileURL(path.join(TEAM_SRC, rel)).href);
  const store = await from("store.js");
  const engine = await from("engine/engine.js");
  const roles = await from("roles.js");
  const language = await from("language.js");
  const mask = await from("../pixel-office/mask.js");
  for (const [name, module] of [
    ["createProject", store],
    ["readEvents", store],
    ["readProject", store],
    ["createEngine", engine],
    ["ROLES", roles],
    ["publicRole", roles],
    ["FAIL_DETAIL", language],
    ["PHRASES", language],
    ["findSecrets", mask],
    ["maskSecrets", mask],
  ]) {
    assert.ok(module[name] !== undefined, name);
    assert.equal(barrel[name], module[name], name);
  }
});

test("WA-5 importing the barrel in a child process whose SAI_TEAM_HOME names a missing folder creates nothing and starts no process; no file of tools/src names runStructured", (t) => {
  const sb = makeSandbox(t);
  const missing = path.join(sb.root, "missing-home");
  const env = execEnv(sb, { SAI_TEAM_HOME: missing });
  assertSafeEnv(env);
  const code = `const m = await import(${JSON.stringify(pathToFileURL(BARREL).href)});
process.stdout.write(String(Object.keys(m).length));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "10");
  assert.equal(fs.existsSync(missing), false);
  assert.deepStrictEqual(fakeStarts(sb), []);
  assert.equal(fs.existsSync(path.join(sb.user, "fake-claude")), false);
  const hits = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const abs = path.join(dir, name);
      if (fs.statSync(abs).isDirectory()) walk(abs);
      else if (fs.readFileSync(abs, "utf8").includes("runStructured")) {
        hits.push(abs);
      }
    }
  };
  walk(path.dirname(TEAM_SRC));
  assert.deepStrictEqual(hits, []);
});
