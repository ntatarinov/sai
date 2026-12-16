import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ROLES } from "../../../tools/src/team/roles.js";
import {
  checkEnvelope,
  EVENT_TYPES,
  textFields,
} from "../../../tools/src/team/schema.js";
import {
  ACTIVITIES,
  ROLE_CODES,
  ROW_CATEGORIES,
  ROW_KINDS,
} from "../../public/shared/ai/build-limits.js";
import {
  createProjector,
  DROPPED_TYPES,
  PROJECTED_TYPES,
} from "../../public/shared/office/project-events.js";
import { blank, specifiersOf } from "../fixtures/blank.js";
import { APP } from "../fixtures/helpers.js";

// The projector of the engine journal into office rows (REQ-124 criterion 5): every type of the core is named,
// no text of the journal reaches a row, the keys and the values of a row are closed, and the values of the rows
// are pinned event by event.

const KEYS = [
  "kind",
  "src",
  "src_seq",
  "ts",
  "role",
  "category",
  "task_no",
  "progress_done",
  "progress_total",
  "passed",
  "activity",
];
const T0 = "2026-01-01T10:00:00.000Z";
const PROJECT = "p-20260101-a1b2c3";

/** @param {number} seconds */
const at = (seconds) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

/**
 * A line of the journal, its source the first one its type may have.
 * @param {number} seq
 * @param {string} ts
 * @param {string} type
 * @param {string | null} task
 * @param {Record<string, unknown>} data
 */
const line = (seq, ts, type, task, data) => ({
  seq,
  ts,
  project: PROJECT,
  task,
  source: /** @type {Record<string, { sources: readonly string[] }>} */ (
    EVENT_TYPES
  )[type].sources[0],
  type,
  data,
});

/** A text that no row may hold, and numbers and a hash that no row may hold either. */
const BAIT = "BAIT-Секрет клиента";
const BAIT_MARKS = ["BAIT", "4242", "cccccccc"];

/**
 * A value of a field of the core's schema, with the bait in every text, name, hash and large number.
 * @param {any} spec
 * @param {string} key
 * @returns {unknown}
 */
function sample(spec, key) {
  switch (spec.kind) {
    case "text":
      return `${BAIT} ${key}`;
    case "name":
      return "BAIT-name.html";
    case "code":
      return spec.values[0];
    case "int":
      return spec.max >= 424242 ? 424242 : spec.min;
    case "money":
      return spec.max >= 4242.424242 ? 4242.424242 : spec.max;
    case "bool":
      return true;
    case "id":
      return spec.pattern === "task" ? "t-0001" : "r-00001";
    case "hash":
      return "c".repeat(64);
    case "list":
      return [sample(spec.item, key)];
    case "object":
      return sampleData(spec.fields);
    default:
      throw new Error(`no sample for the kind ${spec.kind}`);
  }
}

/** @param {Record<string, any>} fields the required fields only */
function sampleData(fields) {
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([, spec]) => spec.optional !== true)
      .map(([key, spec]) => [key, sample(spec, key)]),
  );
}

/**
 * A line of the journal of the given type that the core accepts, with the bait in it.
 * @param {string} type
 * @param {number} seq
 */
function baitLine(type, seq) {
  const spec = /** @type {Record<string, any>} */ (EVENT_TYPES)[type];
  const data = sampleData(spec.fields);
  if (type === "PROJECT_CREATED") data.executor = "scripted";
  const event = line(
    seq,
    at(seq * 10),
    type,
    spec.task === "none" ? null : "t-0001",
    data,
  );
  checkEnvelope(event);
  return event;
}

test("OPR-1 every type of the core is projected or dropped, and no type is both", () => {
  const all = [...PROJECTED_TYPES, ...DROPPED_TYPES];
  assert.equal(new Set(all).size, all.length, "a type is named twice");
  assert.deepEqual([...all].sort(), Object.keys(EVENT_TYPES).sort());
  assert.ok(Object.isFrozen(PROJECTED_TYPES));
  assert.ok(Object.isFrozen(DROPPED_TYPES));
});

test("OPR-2 no text, file name, hash or cost of any event reaches a row", () => {
  const projector = createProjector();
  // The plan and a run first, so the later events find their task and their run.
  const first = ["PLAN_RECEIVED", "RUN_STARTED"];
  const types = [
    ...first,
    ...Object.keys(EVENT_TYPES).filter((type) => !first.includes(type)),
  ];
  const rows = [];
  types.forEach((type, i) => {
    const event = baitLine(type, i + 1);
    // The bait is in every text field of the type.
    for (const field of textFields(type)) {
      const [head, sub] = field.split("[].");
      const data = /** @type {any} */ (event.data);
      const value = sub === undefined ? data[head] : data[head][0][sub];
      assert.ok(value.startsWith(BAIT), `${type} ${field}`);
    }
    rows.push(...projector.push(event));
  });
  assert.ok(rows.length > 20, `${rows.length} rows`);
  const json = JSON.stringify(rows);
  for (const mark of BAIT_MARKS) assert.ok(!json.includes(mark), mark);

  // A text in a field that a row does copy, outside its closed list, is null.
  const other = createProjector();
  const bad = `${BAIT} code`;
  const forged = [
    [
      "RUN_STARTED",
      "t-0001",
      { run_id: "r-00001", purpose: "work", role: bad },
    ],
    ["AGENT_ACTIVITY", "t-0001", { run_id: "r-00001", activity: bad }],
    ["RUN_FINISHED", "t-0001", { run_id: "r-00001", outcome: bad }],
    ["REVIEW_RESULT", "t-0001", { run_id: "r-00001", passed: bad }],
    ["TASK_FAILED", "t-0001", { reason: bad }],
    ["TASK_REASSIGNED", "t-0001", { to_role: bad }],
    ["TASK_WAITING_USER", "t-0001", { reason: bad }],
    ["PROJECT_WAITING", null, { reason: bad }],
  ].flatMap(([type, task, data], i) =>
    other.push({
      seq: i + 1,
      ts: at(i * 10),
      type: String(type),
      task: /** @type {string | null} */ (task),
      data: /** @type {Record<string, unknown>} */ (data),
    }),
  );
  assert.equal(forged.length, 8);
  for (const mark of BAIT_MARKS)
    assert.ok(!JSON.stringify(forged).includes(mark), mark);
});

/**
 * The value with every text and file name of the sample replaced by `text` and every cost by 1.234567.
 * @param {unknown} value
 * @param {string} text
 * @returns {unknown}
 */
function carrying(value, text) {
  if (typeof value === "string") return value.startsWith("BAIT") ? text : value;
  if (value === 4242.424242) return 1.234567;
  if (Array.isArray(value)) return value.map((item) => carrying(item, text));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, carrying(item, text)]),
  );
}

test("OPR-10 a key, a home path, an address, a long task text, a file name and a cost of the journal reach no row", () => {
  // Put together at run time: no source line holds a key or a home path.
  const baits = [
    `sk-${"ant"}-api03-${"aZ9_".repeat(8)}`,
    `/${"home"}/alice/project`,
    "https://example.test/private",
    "z".repeat(4000),
    "secret-plan.html",
  ];
  const marks = [
    "sk-",
    "alice",
    "https",
    "zzzz",
    "secret-plan",
    "1.234567",
    "0.234567",
  ];
  const first = ["PLAN_RECEIVED", "RUN_STARTED"];
  const types = [
    ...first,
    ...Object.keys(EVENT_TYPES).filter((type) => !first.includes(type)),
  ];
  for (const bait of baits) {
    const projector = createProjector();
    const events = types.map((type, i) => {
      const event = baitLine(type, i + 1);
      return { ...event, data: carrying(event.data, bait) };
    });
    // the bait and the cost are in the journal that is fed in
    const fed = JSON.stringify(events);
    assert.ok(fed.includes(bait) && fed.includes("1.234567"), bait);
    const rows = events.flatMap((event) =>
      projector.push(/** @type {any} */ (event)),
    );
    assert.ok(rows.length > 20, `${rows.length} rows`);
    const json = JSON.stringify(rows);
    for (const mark of marks) assert.ok(!json.includes(mark), mark);
    for (const row of rows)
      for (const n of [row.task_no, row.progress_done, row.progress_total])
        assert.ok(n === null || Number.isInteger(n), `${row.kind}: ${n}`);
  }
});

test("OPR-3 a row has the eleven keys, names its source event and stays within 260 bytes; a task and its run start once", () => {
  const ROLE = "financial_analyst";
  const TOP = Number.MAX_SAFE_INTEGER - 1000;
  const projector = createProjector();
  let seq = TOP;
  const seen = new Set();
  /** @type {import("../../public/shared/office/project-events.js").Row[]} */
  const rows = [];
  /**
   * @param {string} type
   * @param {string | null} task
   * @param {Record<string, unknown>} data
   */
  const push = (type, task, data) => {
    seq += 1;
    seen.add(seq);
    const out = projector.push({ seq, ts: at(seq - TOP), type, task, data });
    rows.push(...out);
    return out;
  };
  const tasks = Array.from({ length: 99 }, (_, i) => ({
    id: `t-${String(i + 1).padStart(4, "0")}`,
    role: ROLE,
  }));
  push("PLAN_RECEIVED", null, { tasks });
  const last = "t-0099";

  // The sequence case: the task starts, then its run; one row.
  const started = push("TASK_STARTED", last, {});
  const run = push("RUN_STARTED", last, {
    run_id: "r-00001",
    purpose: "work",
    role: ROLE,
  });
  assert.deepEqual(
    [...started, ...run].map((r) => r.kind),
    ["work_started"],
  );

  for (const activity of ACTIVITIES) {
    seq += 10;
    push("AGENT_ACTIVITY", last, { run_id: "r-00001", activity });
  }
  for (const outcome of EVENT_TYPES.RUN_FINISHED.fields.outcome.values)
    push("RUN_FINISHED", last, { run_id: "r-00001", outcome });
  for (const reason of EVENT_TYPES.TASK_FAILED.fields.reason.values)
    push("TASK_FAILED", last, { reason });
  for (const reason of EVENT_TYPES.PROJECT_WAITING.fields.reason.values)
    push("PROJECT_WAITING", null, { reason });
  for (const reason of EVENT_TYPES.TASK_WAITING_USER.fields.reason.values)
    push("TASK_WAITING_USER", last, { reason });
  push("REVIEW_RESULT", last, { run_id: "r-00001", passed: false });
  push("TASK_DONE", last, {});
  push("TASK_REASSIGNED", last, { to_role: ROLE });
  push("DECISION_RECEIVED", last, {});
  rows.push(
    projector.checksRow({ passed: 8, total: 8, srcSeq: seq, ts: at(0) }),
  );

  let longest = 0;
  for (const r of rows) {
    assert.deepEqual(Object.keys(r), KEYS);
    assert.ok(seen.has(r.src_seq), `${r.kind} ${r.src_seq}`);
    assert.ok(ROW_KINDS.includes(r.kind), r.kind);
    assert.ok(r.role === null || ROLE_CODES.includes(r.role), String(r.role));
    assert.ok(
      r.category === null || ROW_CATEGORIES.includes(r.category),
      String(r.category),
    );
    assert.ok(r.activity === null || ACTIVITIES.includes(r.activity));
    longest = Math.max(longest, Buffer.byteLength(JSON.stringify(r)));
  }
  assert.ok(longest <= 260, `the longest row has ${longest} bytes`);

  // A run or a task the projector has not seen gives null, never a guess.
  const unknown = createProjector();
  const line1 = { seq: 1, ts: at(0), task: "t-0007" };
  const [finished] = unknown.push({
    ...line1,
    type: "RUN_FINISHED",
    data: { run_id: "r-00009", outcome: "ok" },
  });
  const [work] = unknown.push({ ...line1, type: "TASK_STARTED", data: {} });
  const [closed] = unknown.push({ ...line1, type: "TASK_DONE", data: {} });
  assert.equal(finished.role, null);
  assert.deepEqual([work.role, work.task_no], [null, null]);
  assert.deepEqual(
    [closed.task_no, closed.progress_done, closed.progress_total],
    [null, 0, 0],
  );

  // A count above 99 is null, not a smaller number.
  const many = createProjector();
  let result;
  for (let i = 1; i <= 100; i += 1) {
    [result] = many.push({
      seq: i,
      ts: at(i),
      type: "RESULT_FILE",
      task: null,
      data: {},
    });
    if (i === 99) assert.equal(result.progress_done, 99);
  }
  assert.equal(result?.progress_done, null);
});

test("OPR-4 the twelve types of no row give no row, and so does a type nobody knows", () => {
  const NO_ROW = [
    "BUDGET_SPENT",
    "BUDGET_SET",
    "RUN_REFUSED",
    "CHAT",
    "MEMORY_ADDED",
    "TASK_CREATED",
    "PROJECT_CREATED",
    "PROJECT_RECOVERED",
    "PLAN_REJECTED",
    "PLAN_RETRY",
    "LOCK_STALE_REMOVED",
    "JOURNAL_RECOVERED",
  ];
  const projector = createProjector();
  NO_ROW.forEach((type, i) => {
    assert.deepEqual(projector.push(baitLine(type, i + 1)), [], type);
  });
  assert.deepEqual(
    projector.push({
      seq: 20,
      ts: T0,
      type: "SOMETHING_NEW",
      task: null,
      data: {},
    }),
    [],
  );
});

test("OPR-5 at most one activity row per role in 5 seconds of event time", () => {
  /** @param {ReturnType<typeof createProjector>} projector */
  const run = (projector, run_id = "r-00001", role = "developer") =>
    projector.push({
      seq: 1,
      ts: T0,
      type: "RUN_STARTED",
      task: null,
      data: { run_id, purpose: "plan", role },
    });
  /**
   * @param {ReturnType<typeof createProjector>} projector
   * @param {string} ts
   */
  const act = (projector, ts, run_id = "r-00001") =>
    projector.push({
      seq: 2,
      ts,
      type: "AGENT_ACTIVITY",
      task: null,
      data: { run_id, activity: "writing" },
    }).length;

  const projector = createProjector();
  run(projector);
  let rows = 0;
  for (let i = 0; i < 10; i += 1) rows += act(projector, at(i * 0.4));
  assert.equal(rows, 1, "ten events in 4 s");
  assert.equal(act(projector, at(4.999)), 0);
  assert.equal(act(projector, at(5)), 1, "exactly 5 s after the last row");
  assert.equal(act(projector, at(10)), 1);
  // Another role has its own five seconds.
  run(projector, "r-00002", "designer");
  assert.equal(act(projector, at(10.1), "r-00002"), 1);

  // The same across the ends of a year, of a leap day and of a month.
  for (const [before, early, due] of [
    [
      "2025-12-31T23:59:58.000Z",
      "2026-01-01T00:00:02.999Z",
      "2026-01-01T00:00:03.000Z",
    ],
    [
      "2028-02-28T23:59:59.500Z",
      "2028-02-29T00:00:04.499Z",
      "2028-02-29T00:00:04.500Z",
    ],
    [
      "2028-02-29T23:59:57.000Z",
      "2028-03-01T00:00:01.999Z",
      "2028-03-01T00:00:02.000Z",
    ],
    [
      "2026-04-30T23:59:59.000Z",
      "2026-05-01T00:00:03.999Z",
      "2026-05-01T00:00:04.000Z",
    ],
  ]) {
    const p = createProjector();
    run(p);
    assert.equal(act(p, before), 1, before);
    assert.equal(act(p, early), 0, early);
    assert.equal(act(p, due), 1, due);
  }
});

/**
 * What a source of the projector may not hold: a clock, a random source, a module outside public/shared.
 * @param {string} src
 * @param {string} file the path of the source
 * @returns {string[]}
 */
function purityFindings(src, file) {
  const out = [];
  const code = blank(src);
  for (const name of ["Date", "performance", "require"])
    if (new RegExp(`(?<![A-Za-z0-9_$])${name}(?![A-Za-z0-9_$])`).test(code))
      out.push(name);
  if (/(?<![A-Za-z0-9_$])Math\s*\.\s*random(?![A-Za-z0-9_$])/.test(code))
    out.push("Math.random");
  const shared = path.join(APP, "public", "shared") + path.sep;
  for (const spec of specifiersOf(src))
    if (
      !spec.startsWith(".") ||
      !path.resolve(path.dirname(file), spec).startsWith(shared)
    )
      out.push(`import ${spec}`);
  return out;
}

test("OPR-6 the projector reads no clock and no random source and imports only shared modules", () => {
  const file = path.join(
    APP,
    "public",
    "shared",
    "office",
    "project-events.js",
  );
  assert.deepEqual(purityFindings(fs.readFileSync(file, "utf8"), file), []);
  // The controls: each forbidden form is seen.
  for (const [src, finding] of [
    ["const t = Date.parse(ts);", "Date"],
    ["const t = performance.now();", "performance"],
    ["const r = Math.random();", "Math.random"],
    ['import fs from "node:fs";', "import node:fs"],
    ['import x from "../../js/x.js";', "import ../../js/x.js"],
  ])
    assert.deepEqual(purityFindings(src, file), [finding], src);
});

test("OPR-7 the role codes are the core's, and the checks row has the worker as its source", () => {
  assert.deepEqual([...ROLE_CODES].sort(), ROLES.map((r) => r.code).sort());
  const row = createProjector().checksRow({
    passed: 8,
    total: 8,
    srcSeq: 9,
    ts: T0,
  });
  assert.equal(row.src, "worker");
  assert.equal(row.kind, "checks");
  assert.equal(row.passed, true);
});

test("OPR-8 a second plan gives new tasks the next ordinals and a known task keeps its own", () => {
  const projector = createProjector();
  /** @param {string} id */
  const task = (id) => ({ id, role: "developer" });
  let seq = 0;
  /**
   * @param {string} type
   * @param {string | null} id
   * @param {Record<string, unknown>} data
   */
  const push = (type, id, data) =>
    projector.push({ seq: (seq += 1), ts: at(seq), type, task: id, data })[0];
  const first = push("PLAN_RECEIVED", null, {
    tasks: [task("t-0001"), task("t-0002")],
  });
  assert.equal(first.progress_total, 2);
  const second = push("PLAN_RECEIVED", null, {
    tasks: [task("t-0003"), task("t-0002"), task("t-0004")],
  });
  assert.equal(second.progress_total, 4);
  assert.deepEqual(
    ["t-0001", "t-0002", "t-0003", "t-0004"].map(
      (id) => push("TASK_STARTED", id, {}).task_no,
    ),
    [1, 2, 3, 4],
  );
});

// ---------------------------------------------------------------------------------------------------------
// OPR-9: three journals and the rows of each event.

const NOTE = "Вымышленный текст";
const HASH = "a".repeat(64);

const activity = (
  /** @type {string} */ run_id,
  /** @type {string} */ name,
) => ({ run_id, activity: name, executor: "scripted", text: NOTE });
const started = (
  /** @type {string} */ run_id,
  /** @type {string} */ purpose,
  /** @type {string} */ role,
) => ({
  run_id,
  purpose,
  role,
  executor: "scripted",
  max_budget_usd: null,
});
const finished = (
  /** @type {string} */ run_id,
  /** @type {string} */ outcome,
) => ({ run_id, outcome, summary: NOTE, cost_usd: 0.1, files: [] });
const plan = (
  /** @type {number} */ round,
  /** @type {Array<[string, string]>} */ tasks,
) => ({
  round,
  tasks: tasks.map(([id, role]) => ({
    id,
    role,
    text: NOTE,
    done_when: NOTE,
    depends_on: [],
    critical: false,
  })),
});
const file = (/** @type {string} */ name) => ({
  name,
  bytes: 10,
  sha256: HASH,
  kind: "result",
  from_work: true,
});
const review = (
  /** @type {string} */ run_id,
  /** @type {boolean} */ passed,
) => ({ run_id, passed, notes: NOTE });
const DONE = { via: "review", external_action_done: false };

const PM = "project_manager";
const T1 = "t-0001";
const T2 = "t-0002";
const T3 = "t-0003";

/**
 * A step of a journal: seq, seconds after T0, type, task, data, and the row given (its kind and the fields that
 * are not null) or null for no row.
 * @typedef {[number, number, string, string | null, Record<string, unknown>,
 *   [string, Record<string, unknown>] | null]} Step
 */

/** @type {Step[]} */
const JOURNAL_A = [
  [
    2,
    0,
    "PROJECT_STARTED",
    null,
    { parallel: 1 },
    ["project", { category: "started" }],
  ],
  [3, 1, "PLANNING_STARTED", null, { round: 0 }, ["planning", { role: PM }]],
  [4, 2, "RUN_STARTED", null, started("r-00001", "plan", PM), null],
  [
    5,
    3,
    "AGENT_ACTIVITY",
    null,
    activity("r-00001", "thinking"),
    ["activity", { role: PM, activity: "thinking" }],
  ],
  [6, 4, "AGENT_ACTIVITY", null, activity("r-00001", "reading"), null],
  [
    7,
    8,
    "AGENT_ACTIVITY",
    null,
    activity("r-00001", "writing"),
    ["activity", { role: PM, activity: "writing" }],
  ],
  [
    8,
    9,
    "RUN_FINISHED",
    null,
    finished("r-00001", "ok"),
    ["run_finished", { role: PM, category: "ok" }],
  ],
  [
    9,
    9.5,
    "BUDGET_SPENT",
    null,
    { run_id: "r-00001", cost_usd: 0.1, accounted: "reported", total_usd: 0.1 },
    null,
  ],
  [
    10,
    10,
    "PLAN_RECEIVED",
    null,
    plan(0, [
      [T1, "designer"],
      [T2, "developer"],
    ]),
    ["plan", { role: PM, progress_total: 2 }],
  ],
  [
    11,
    11,
    "TASK_STARTED",
    T1,
    {},
    ["work_started", { role: "designer", task_no: 1 }],
  ],
  [12, 12, "RUN_STARTED", T1, started("r-00002", "work", "designer"), null],
  [
    13,
    13,
    "AGENT_ACTIVITY",
    T1,
    activity("r-00002", "writing"),
    ["activity", { role: "designer", activity: "writing" }],
  ],
  [
    14,
    14,
    "RUN_FINISHED",
    T1,
    finished("r-00002", "failed"),
    ["run_finished", { role: "designer", category: "failed" }],
  ],
  [
    15,
    15,
    "TASK_RETRY",
    T1,
    { next_attempt: 2, delay_ms: 0, reason: "failed" },
    ["retry", { task_no: 1 }],
  ],
  [
    16,
    16,
    "RUN_STARTED",
    T1,
    started("r-00003", "work", "designer"),
    ["work_started", { role: "designer", task_no: 1 }],
  ],
  [
    17,
    17,
    "RUN_FINISHED",
    T1,
    finished("r-00003", "ok"),
    ["run_finished", { role: "designer", category: "ok" }],
  ],
  [
    18,
    18,
    "RESULT_FILE",
    T1,
    file("index.html"),
    ["result", { progress_done: 1 }],
  ],
  [
    19,
    19,
    "TASK_REVIEW",
    T1,
    {},
    ["review_started", { role: "reviewer", task_no: 1 }],
  ],
  [20, 20, "RUN_STARTED", T1, started("r-00004", "review", "reviewer"), null],
  [
    21,
    21,
    "RUN_FINISHED",
    T1,
    finished("r-00004", "ok"),
    ["run_finished", { role: "reviewer", category: "ok" }],
  ],
  [
    22,
    22,
    "REVIEW_RESULT",
    T1,
    review("r-00004", false),
    ["review", { role: "reviewer", task_no: 1, passed: false }],
  ],
  [
    23,
    23,
    "RUN_STARTED",
    T1,
    started("r-00005", "work", "designer"),
    ["work_started", { role: "designer", task_no: 1 }],
  ],
  [
    24,
    24,
    "RUN_FINISHED",
    T1,
    finished("r-00005", "ok"),
    ["run_finished", { role: "designer", category: "ok" }],
  ],
  [
    25,
    25,
    "RESULT_FILE",
    T1,
    file("style.css"),
    ["result", { progress_done: 2 }],
  ],
  [
    26,
    26,
    "TASK_REVIEW",
    T1,
    {},
    ["review_started", { role: "reviewer", task_no: 1 }],
  ],
  [27, 27, "RUN_STARTED", T1, started("r-00006", "review", "reviewer"), null],
  [
    28,
    28,
    "RUN_FINISHED",
    T1,
    finished("r-00006", "ok"),
    ["run_finished", { role: "reviewer", category: "ok" }],
  ],
  [
    29,
    29,
    "REVIEW_RESULT",
    T1,
    review("r-00006", true),
    ["review", { role: "reviewer", task_no: 1, passed: true }],
  ],
  [
    30,
    30,
    "TASK_DONE",
    T1,
    DONE,
    ["task_done", { task_no: 1, progress_done: 1, progress_total: 2 }],
  ],
  [
    31,
    31,
    "TASK_STARTED",
    T2,
    {},
    ["work_started", { role: "developer", task_no: 2 }],
  ],
  [
    32,
    32,
    "TASK_REASSIGNED",
    T2,
    { from_role: "developer", to_role: "designer", reason: NOTE },
    ["reassigned", { role: "designer", task_no: 2 }],
  ],
  [33, 33, "RUN_STARTED", T2, started("r-00007", "reassign", PM), null],
  [
    34,
    34,
    "RUN_FINISHED",
    T2,
    finished("r-00007", "timeout"),
    ["run_finished", { role: PM, category: "timeout" }],
  ],
  [
    35,
    35,
    "RUN_STARTED",
    T2,
    started("r-00008", "work", "designer"),
    ["work_started", { role: "designer", task_no: 2 }],
  ],
  [
    36,
    36,
    "RUN_FINISHED",
    T2,
    finished("r-00008", "invalid_output"),
    ["run_finished", { role: "designer", category: "invalid_output" }],
  ],
  [
    37,
    37,
    "TASK_FAILED",
    T2,
    { reason: "executor_not_found", detail: NOTE },
    ["task_failed", { category: "executor_not_found", task_no: 2 }],
  ],
  [
    38,
    38,
    "TASK_INTERRUPTED",
    T2,
    { cause: "stop" },
    ["interrupted", { task_no: 2 }],
  ],
  [
    39,
    39,
    "TASK_WAITING_USER",
    T2,
    { reason: "review_failed", draft: null },
    ["waiting", { category: "review_failed", task_no: 2 }],
  ],
  [
    40,
    40,
    "DECISION_RECEIVED",
    T2,
    { decision: "approve", text: null },
    ["waiting_cleared", { task_no: 2 }],
  ],
  [
    41,
    41,
    "PROJECT_WAITING",
    null,
    { reason: "budget" },
    ["waiting", { category: "owner_decision" }],
  ],
  [
    42,
    42,
    "PROJECT_WAITING",
    null,
    { reason: "plan_failed" },
    ["waiting", { category: "plan_failed" }],
  ],
  [
    43,
    43,
    "PLAN_RECEIVED",
    null,
    plan(1, [
      [T2, "developer"],
      [T3, "reviewer"],
    ]),
    ["plan", { role: PM, progress_total: 3 }],
  ],
  [
    44,
    44,
    "TASK_STARTED",
    T3,
    {},
    ["work_started", { role: "reviewer", task_no: 3 }],
  ],
  [
    45,
    45,
    "TASK_DONE",
    T3,
    DONE,
    ["task_done", { task_no: 3, progress_done: 2, progress_total: 3 }],
  ],
  [
    46,
    46,
    "RUN_STARTED",
    null,
    started("r-00009", "goal_check", "reviewer"),
    null,
  ],
  [
    47,
    47,
    "GOAL_CHECK_STARTED",
    null,
    { round: 0, run_id: "r-00009" },
    ["goal_check", { role: PM }],
  ],
  [
    48,
    48,
    "RUN_FINISHED",
    null,
    finished("r-00009", "ok"),
    ["run_finished", { role: "reviewer", category: "ok" }],
  ],
  [
    49,
    49,
    "GOAL_CHECK_RESULT",
    null,
    { round: 0, run_id: "r-00009", passed: false, notes: NOTE },
    ["goal_result", { role: PM, passed: false }],
  ],
  [
    50,
    50,
    "GOAL_CHECK_RESULT",
    null,
    { round: 0, run_id: "r-00009", passed: true, notes: NOTE },
    ["goal_result", { role: PM, passed: true }],
  ],
  [51, 51, "PROJECT_DONE", null, {}, ["project", { category: "done" }]],
];

/** @type {Step[]} */
const JOURNAL_B = [
  [2, 0, "PROJECT_PAUSED", null, {}, ["project", { category: "paused" }]],
  [
    3,
    1,
    "PROJECT_RESUMED",
    null,
    { parallel: null, after: "command" },
    ["project", { category: "resumed" }],
  ],
  [4, 2, "PROJECT_STOPPED", null, {}, ["project", { category: "failed" }]],
];

/** @type {Step[]} */
const JOURNAL_C = [
  [
    2,
    0,
    "PROJECT_FAILED",
    null,
    { reason: "unrecoverable", detail: NOTE },
    ["project", { category: "failed" }],
  ],
];

/**
 * A row by its kind, its source and the fields that are not null.
 * @param {string} kind
 * @param {number} src_seq
 * @param {string} ts
 * @param {Record<string, unknown>} fields
 */
const expected = (kind, src_seq, ts, fields) => ({
  kind,
  src: "engine",
  src_seq,
  ts,
  role: null,
  category: null,
  task_no: null,
  progress_done: null,
  progress_total: null,
  passed: null,
  activity: null,
  ...fields,
});

/** @param {Step[]} journal */
function replay(journal) {
  const projector = createProjector();
  for (const [seq, t, type, task, data, row] of journal) {
    const event = line(seq, at(t), type, task, data);
    checkEnvelope(event);
    assert.deepEqual(
      projector.push(event),
      row === null ? [] : [expected(row[0], seq, at(t), row[1])],
      `seq ${seq} ${type}`,
    );
  }
  return projector;
}

test("OPR-9 the values of the rows of three journals, event by event", () => {
  const types = new Set(
    [...JOURNAL_A, ...JOURNAL_B, ...JOURNAL_C].map((step) => step[2]),
  );
  for (const type of PROJECTED_TYPES) assert.ok(types.has(type), type);

  const projector = replay(JOURNAL_A);
  assert.deepEqual(
    projector.checksRow({ passed: 7, total: 8, srcSeq: 52, ts: at(60) }),
    expected("checks", 52, at(60), {
      src: "worker",
      progress_total: 8,
      passed: false,
    }),
  );
  replay(JOURNAL_B);
  replay(JOURNAL_C);
});
