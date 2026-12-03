// REQ-125 criterion 1 (CORE-1, ISS-0065; design M3CORE, section 4.1, tests TP-1 ...
// TP-4): the time of an event of the engine never steps back. An ENGINE event
// gets max(clock, time of the event it follows); USER and AGENT keep their window
// of 2 000 ms; rule И11 still refuses an earlier ENGINE line in a journal that is
// read back or reduced. The clock is always injected; no real model is started.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { createEngine } from "../src/team/engine/engine.js";
import { TeamError } from "../src/team/errors.js";
import { reduce } from "../src/team/reducer.js";
import { readProject } from "../src/team/store.js";
import { assertSafeEnv, journal, withLimit } from "./exec-helpers.js";
import {
  GOAL_OK,
  PASS,
  engineProject,
  item,
  planRun,
  scenarioRun,
} from "./team-engine-helpers.js";
import {
  eng,
  makeClock,
  makeHome,
  ms,
  planTask,
  startProject,
  usr,
} from "./team-helpers.js";

const iso = (n) => new Date(n).toISOString();
const sha = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const lastTs = (p) => readProject(p.id, { home: p.home }).state.last_ts;
const memory = (source, text = "Вымышленная заметка о времени") => ({
  source,
  type: "MEMORY_ADDED",
  task: null,
  data:
    source === "AGENT"
      ? { kind: "note", text, executor: "claude-cli" }
      : { kind: "note", text },
});

function project(t) {
  const home = makeHome(t);
  const clock = makeClock();
  const p = startProject(t, home, clock);
  return { ...p, home, clock };
}

// A small generator with a fixed seed (mulberry32): the same cases on every run.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

test("TP-1 an ENGINE event with the clock 1, 100 and 5 000 ms behind the last event is written with exactly that last time and the next seq; past it, the clock's time", (t) => {
  const p = project(t);
  const w = p.writer;
  const started = w.append(usr("PROJECT_STARTED", { parallel: 1 }));
  const T = ms(started.ts);
  const inputs = [
    [1, eng("PLANNING_STARTED", { round: 0 })],
    [
      100,
      eng("PLAN_RECEIVED", {
        round: 0,
        tasks: [planTask("t-0001", "researcher")],
      }),
    ],
    [5000, eng("TASK_STARTED", {}, "t-0001")],
  ];
  let seq = started.seq;
  for (const [back, input] of inputs) {
    p.clock.set(T - back);
    const event = w.append(input);
    seq += 1;
    assert.equal(event.ts, iso(T), `${back} ms back`);
    assert.equal(event.seq, seq, `${back} ms back`);
    assert.equal(w.state.last_ts, iso(T));
  }
  const read = readProject(p.id, { home: p.home });
  assert.equal(read.state.last_seq, seq);
  assert.deepStrictEqual(
    read.events.slice(-3).map((e) => e.ts),
    [iso(T), iso(T), iso(T)],
  );
  // once the clock passes T, the next ENGINE event carries the clock's time
  p.clock.set(T + 37);
  const run = w.append(
    eng(
      "RUN_STARTED",
      {
        run_id: w.nextRunId(),
        purpose: "work",
        role: "researcher",
        executor: "claude-cli",
        max_budget_usd: null,
      },
      "t-0001",
    ),
  );
  assert.equal(run.ts, iso(T + 37));
  assert.equal(readProject(p.id, { home: p.home }).state.last_ts, iso(T + 37));
});

test("TP-1 (property, fixed seed) over 300 ENGINE events with the clock moving back and forth, each ts is max(clock, the last ts) and the journal reads back", (t) => {
  const p = project(t);
  const w = p.writer;
  const rnd = seeded(20261203);
  let clock = ms(lastTs(p));
  let expected = clock;
  let backs = 0;
  for (let i = 0; i < 300; i += 1) {
    // a step back of 1 ... 6 000 ms in about half of the cases, else forward 0 ... 3 000
    const r = rnd();
    const step =
      r < 0.5 ? -(1 + Math.floor(rnd() * 6000)) : Math.floor(rnd() * 3001);
    if (step < 0) backs += 1;
    clock += step;
    p.clock.set(clock);
    const event = w.append(memory("ENGINE", `Вымышленная заметка ${i}`));
    expected = Math.max(expected, clock);
    assert.equal(event.ts, iso(expected), `event ${i}, clock step ${step}`);
  }
  assert.ok(backs > 100, `steps back: ${backs}`);
  const read = readProject(p.id, { home: p.home });
  assert.equal(read.state.last_ts, iso(expected));
  for (let i = 1; i < read.events.length; i += 1) {
    assert.ok(
      ms(read.events[i].ts) >= ms(read.events[i - 1].ts),
      `seq ${read.events[i].seq} steps back`,
    );
  }
});

test("TP-2 USER and AGENT are not clamped: 2 000 ms before the last event is accepted, 2 001 ms is refused with E_TIME and events.jsonl is byte for byte the same", (t) => {
  const p = project(t);
  const w = p.writer;
  for (const source of ["USER", "AGENT"]) {
    // the last event is an ENGINE one at T
    const T = ms(lastTs(p)) + 10_000;
    p.clock.set(T);
    w.append(memory("ENGINE"));
    // the clock itself 2 000 ms behind: the event takes the clock's time, not T
    p.clock.set(T - 2000);
    const ok = w.append(memory(source));
    assert.equal(ok.ts, iso(T - 2000), source);
    // and one more step back to 2 001 ms behind the last event: refused
    p.clock.set(T + 10_000);
    w.append(memory("ENGINE"));
    p.clock.set(T + 10_000 - 2001);
    const before = sha(p.events);
    const state = structuredClone(w.state);
    let caught = null;
    try {
      w.append(memory(source));
    } catch (err) {
      caught = err;
    }
    assert.ok(caught instanceof TeamError, `${source}: ${caught}`);
    assert.equal(caught.code, "E_TIME", source);
    assert.equal(sha(p.events), before, `${source}: the journal changed`);
    assert.deepStrictEqual(w.state, state, `${source}: the state changed`);
  }
});

test("TP-3 reduce() still refuses an ENGINE event 1 ms earlier than the state's last time with E_TIME (rule И11); the same time is accepted", (t) => {
  const p = project(t);
  const state = readProject(p.id, { home: p.home }).state;
  const at = ms(state.last_ts);
  const event = (ts) => ({
    seq: state.last_seq + 1,
    ts,
    project: p.id,
    task: null,
    source: "ENGINE",
    type: "MEMORY_ADDED",
    data: { kind: "note", text: "Вымышленная заметка" },
  });
  let caught = null;
  try {
    reduce(state, event(iso(at - 1)));
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof TeamError, String(caught));
  assert.equal(caught.code, "E_TIME");
  assert.equal(caught.details.rule, "И11");
  assert.equal(reduce(state, event(iso(at))).last_ts, iso(at));
});

test(
  "TP-4 an engine run of three scripted tasks whose injected clock steps back 100 ms after every fifth reading ends done; no unhandled rejection; the journal reads back",
  {
    timeout: 120_000,
  },
  async (t) => {
    const p = engineProject(t, [
      planRun([item("a"), item("b", { depends_on: ["a"] }), item("c")]),
      scenarioRun(
        { purpose: "work" },
        { outcome: "ok", answer: { summary: "Готово", files: [] } },
        [{ activity: "writing" }, { delay_ms: 5 }],
      ),
      scenarioRun({ purpose: "review" }, PASS),
      scenarioRun({ purpose: "goal_check" }, GOAL_OK),
    ]);
    const rejections = [];
    const onRejection = (err) => rejections.push(err);
    process.on("unhandledRejection", onRejection);
    t.after(() => process.off("unhandledRejection", onRejection));
    let readings = 0;
    let offset = 0;
    const clock = () => {
      readings += 1;
      if (readings % 5 === 0) offset -= 100;
      return Date.now() + offset;
    };
    assertSafeEnv(p.env);
    const engine = createEngine(p.id, {
      home: p.sb.home,
      env: p.env,
      mode: "start",
      parallel: 3,
      now: clock,
    });
    const result = await withLimit(engine.run());
    assert.equal(result.status, "done");
    assert.ok(offset <= -500, `the clock stepped back only ${-offset} ms`);
    const events = journal(p);
    const read = readProject(p.id, { home: p.sb.home });
    assert.equal(read.state.status, "done");
    assert.equal(read.events.length, events.length);
    // every ENGINE event is not earlier than the event it follows
    let steps = 0;
    for (let i = 1; i < events.length; i += 1) {
      if (events[i].source !== "ENGINE") continue;
      assert.ok(
        ms(events[i].ts) >= ms(events[i - 1].ts),
        `ENGINE seq ${events[i].seq} is earlier than seq ${events[i - 1].seq}`,
      );
      if (ms(events[i].ts) === ms(events[i - 1].ts)) steps += 1;
    }
    assert.ok(steps > 0, "no ENGINE event took the last time");
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(rejections, []);
  },
);
