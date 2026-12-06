// REQ-125 criteria 5-8 (CORE-4 and item 5; design M3CORE, sections 4.2, 4.4, 4.5,
// tests SP-1 ... SP-13 and the rows of «Changes after the reviews (step 05a)»): the
// software role profile — the setting and the planner, the tools and the prompts of
// the four roles, the product that stays in work/site/, and the scripted executor that
// writes the site files of its scenario. Every process is the fake of
// tools/test/fixtures/team/ or the scripted executor; no model is ever started.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readConfig } from "../src/team/config.js";
import { createEngine } from "../src/team/engine/engine.js";
import { planNote, validatePlan } from "../src/team/engine/plan.js";
import { TeamError } from "../src/team/errors.js";
import {
  WORK_ANSWER_SCHEMA,
  buildPrompt,
  getExecutor,
} from "../src/team/executor.js";
import { checkSiteList, writeSiteFiles } from "../src/team/files.js";
import { ROLE_INTERNAL, SPEC_DATA_RULE } from "../src/team/role-internal.js";
import { ROLES, roleByCode } from "../src/team/roles.js";
import { EVENT_TYPES, checkInput } from "../src/team/schema.js";
import { createProject, readProject } from "../src/team/store.js";
import {
  FIXTURES,
  argAfter,
  assertSafeEnv,
  describeRun,
  execEnv,
  fakeLog,
  fakeStarts,
  fakeStdin,
  ioFor,
  journal,
  makeProject,
  makeSandbox,
  requestFor,
  runTeam,
  sha256,
  snapshot,
  TEAM_SRC,
  withLimit,
  writePlan,
} from "./exec-helpers.js";
import { installFaults } from "./fault-inject.js";
import {
  GOAL_OK,
  PASS,
  engineProject,
  item,
  planRun,
  scenarioRun,
} from "./team-engine-helpers.js";

// The oracle of the profile (design 4.4.1): the four roles and their tools.
const FOUR = ["project_manager", "designer", "developer", "reviewer"];
const READ_ONLY = "Read,Glob,Grep";
const WRITERS = "Read,Write,Edit,Glob,Grep";
const TOOLS = {
  project_manager: READ_ONLY,
  designer: WRITERS,
  developer: WRITERS,
  reviewer: READ_ONLY,
};
const SOFTWARE = { SAI_TEAM_ROLE_PROFILE: "software" };
// The reasons of PLAN_REJECTED and the 37 event types of the base commit.
const REASONS = [
  "schema",
  "cycle",
  "too_many",
  "unknown_role",
  "bad_dependency",
];
const BASE_TYPES = [
  "PROJECT_CREATED",
  "PROJECT_STARTED",
  "PLANNING_STARTED",
  "PLAN_REJECTED",
  "PLAN_RETRY",
  "PLAN_RECEIVED",
  "PROJECT_WAITING",
  "PROJECT_PAUSED",
  "PROJECT_RESUMED",
  "PROJECT_RECOVERED",
  "PROJECT_STOPPED",
  "PROJECT_DONE",
  "PROJECT_FAILED",
  "GOAL_CHECK_STARTED",
  "GOAL_CHECK_RESULT",
  "BUDGET_SPENT",
  "BUDGET_SET",
  "CHAT",
  "MEMORY_ADDED",
  "RESULT_FILE",
  "LOCK_STALE_REMOVED",
  "JOURNAL_RECOVERED",
  "TASK_CREATED",
  "TASK_STARTED",
  "RUN_STARTED",
  "AGENT_ACTIVITY",
  "RUN_FINISHED",
  "RUN_REFUSED",
  "TASK_RETRY",
  "TASK_REVIEW",
  "REVIEW_RESULT",
  "TASK_REASSIGNED",
  "TASK_WAITING_USER",
  "DECISION_RECEIVED",
  "TASK_DONE",
  "TASK_FAILED",
  "TASK_INTERRUPTED",
];
// sha256 of JSON {prompt, tools} of each ROLE_INTERNAL entry and of business texts,
// recorded from the base tag base/M3CORE-20261130-01 (the requests below).
const BASE = {
  "internal project_manager":
    "0bcae1dd18f2ad2a4cb30e6b69db691305b0b1d9ee8cc9c6e6773617575468c7",
  "internal business_analyst":
    "938d960f3e78b93e5ba80564e96209a3c4017acf1873cddfd5d8aa33747f76cf",
  "internal researcher":
    "5157df36319531f555bc4e9ba83c7676e3eee9dccaa2364449ba4d3d548c532f",
  "internal financial_analyst":
    "5b54900d66ff1db769ad6fa226036e3ad4a0435edd1ab9996d978388d5911431",
  "internal lawyer":
    "ecaa04cd81af1350687578be5cbb60b5fff717505369afc1ff56a97d966c4260",
  "internal marketer":
    "c81affe4812f4fb1994750a65ca9f238b51072528bfe6e2757d3f6d2ae74b2d0",
  "internal designer":
    "79c5968771ca80d497af1301eeb954e9d087927483e5605e46d0395b0007393e",
  "internal developer":
    "c673e2f70b15da1d1309190a9b5460d977ccb8e039691b77e16223639f0a0189",
  "internal reviewer":
    "a0b60525bb293dbe3f467ee96ca56ee5c1da566e680391123e25daa635a0cd4a",
  "internal support":
    "0975b942a8999fab92d39bd7d6e678170a4904e95b075fa88853514cd31c514e",
  "prompt work":
    "9738326cc008acbadf4eb4205f48c4dfa2c8b08581d4fc2accb912397fd317bd",
  "prompt plan":
    "3bc1ba075280ef274cf24846f5202a934717d859457b4e9bcf072379d191f4af",
  "prompt review":
    "c4a8804f02df00a09f47ebc4adab9ed9fa20a2c204a04c439b47c9c98fe55a7e",
  "prompt goal_check":
    "0801e06b86b351f8188951fa2b293fd55b4ca4c1371e2e7c664ad8ebf84e7a00",
  "prompt reassign":
    "d89072f1ea54e30f65f999f73e3eaebfd9869c9539ba09b4872709eaef994367",
  planNote: "ea3aa7efc3a84afb7b4c08fd98db4229ad3e36c85d4456d83b7a540bbc08650d",
};

const TASK = {
  id: "t-0001",
  text: "Вымышленная задача страницы",
  done_when: "Есть вымышленная страница",
};
const PURPOSES = [
  ["work", "developer", TASK],
  ["plan", "project_manager", null],
  ["review", "reviewer", TASK],
  ["goal_check", "reviewer", null],
  ["reassign", "project_manager", TASK],
];
const promptRequest = (purpose, role, task) => ({
  project: {
    id: "p-20261201-abcdef",
    executor: "claude-cli",
    budget_usd: 5,
    spent_usd: 0,
  },
  run_id: "r-00001",
  purpose,
  role: roleByCode(role),
  task,
  attempt: 1,
  context: {
    goal: "Вымышленная витрина пекарни",
    memory: [],
    deps: [],
    note: purpose === "work" ? null : "Вымышленная заметка движка",
  },
  limits: { max_budget_usd: 1, timeout_ms: 1000, work_dir: "/w" },
  answer_schema: WORK_ANSWER_SCHEMA,
});
const EMPTY_STATE = {
  tasks: [],
  plan: { round: 0 },
  goal_check: { passed: null },
  chat: [],
  memory: [],
};
const NO_FACTS = { closedSincePlan: [], goalNotes: null };

const shaText = (s) => sha256(Buffer.from(s, "utf8"));
const types = (events) => events.map((e) => e.type);
const ofType = (events, type) => events.filter((e) => e.type === type);
const six = () => ROLES.map((r) => r.code).filter((c) => !FOUR.includes(c));

// The engine in the process of the test, stopped by its own onEvent at the first
// event of one of `stopAt` (a stop that writes no further run).
async function runStoppingAt(p, stopAt, opts = {}) {
  assertSafeEnv(p.env);
  let engine = null;
  engine = createEngine(p.id, {
    home: p.sb.home,
    env: p.env,
    mode: "start",
    ...opts,
    onEvent: (e) => {
      if (stopAt.includes(e.type)) engine.requestStop("stop");
    },
  });
  return withLimit(engine.run());
}

// The paths of a folder (links not followed) with the sha256 of each file.
function walk(dir) {
  const out = {};
  if (!fs.existsSync(dir)) return out;
  const go = (abs, rel) => {
    for (const name of fs.readdirSync(abs).sort()) {
      const a = path.join(abs, name);
      const r = rel === "" ? name : `${rel}/${name}`;
      const st = fs.lstatSync(a);
      if (st.isDirectory()) go(a, r);
      else out[r] = sha256(fs.readFileSync(a));
    }
  };
  go(dir, "");
  return out;
}

// ---- criterion 5 -----------------------------------------------------------------

test(
  "SP-1 SAI_TEAM_ROLE_PROFILE unset or business gives today's planner; Software, empty, x and « software» are E_CONFIG naming the variable before any event",
  {
    timeout: 60_000,
  },
  async (t) => {
    assert.equal(readConfig({}).roleProfile, "business");
    assert.equal(
      readConfig({ SAI_TEAM_ROLE_PROFILE: "business" }).roleProfile,
      "business",
    );
    assert.equal(readConfig(SOFTWARE).roleProfile, "software");
    // the default of the pure functions is business, byte for byte the base text
    assert.equal(shaText(planNote(EMPTY_STATE, NO_FACTS)), BASE.planNote);
    assert.equal(
      planNote(EMPTY_STATE, NO_FACTS, null, "business"),
      planNote(EMPTY_STATE, NO_FACTS),
    );
    const nine = Array.from({ length: 9 }, (_, i) => item(`k${i}`));
    for (const answer of [
      { tasks: nine },
      { tasks: [item("a", { role: "lawyer" })] },
    ]) {
      assert.deepStrictEqual(
        validatePlan(answer, EMPTY_STATE),
        validatePlan(answer, EMPTY_STATE, "business"),
      );
      assert.equal(validatePlan(answer, EMPTY_STATE).ok, true);
    }
    for (const value of ["Software", "", "x", " software", "software "]) {
      const p = engineProject(t, [planRun([item("a")])], {
        env: { SAI_TEAM_ROLE_PROFILE: value },
      });
      const before = snapshot(p.dir);
      await assert.rejects(
        () =>
          withLimit(
            createEngine(p.id, {
              home: p.sb.home,
              env: p.env,
              mode: "start",
            }).run(),
          ),
        (err) =>
          err instanceof TeamError &&
          err.code === "E_CONFIG" &&
          err.message.endsWith(" SAI_TEAM_ROLE_PROFILE"),
        JSON.stringify(value),
      );
      assert.deepStrictEqual(snapshot(p.dir), before, JSON.stringify(value));
    }
  },
);

test(
  "SP-2 under software a plan with a task of each of the six roles outside the four, with 9 tasks, or with a critical task is PLAN_REJECTED with a reason of the base list and no task is created; 8 tasks over the four are accepted",
  {
    timeout: 120_000,
  },
  async (t) => {
    const others = six();
    assert.equal(others.length, 6, others.join(","));
    const over4 = (n) =>
      Array.from({ length: n }, (_, i) => item(`k${i}`, { role: FOUR[i % 4] }));
    const cases = [
      ...others.map((role) => [
        `role ${role}`,
        [item("a", { role: "developer" }), item("b", { role })],
        "unknown_role",
      ]),
      ["9 tasks", over4(9), "too_many"],
      [
        "a critical task",
        [
          item("a", { role: "developer" }),
          item("b", { role: "designer", critical: true }),
        ],
        "schema",
      ],
    ];
    for (const [label, tasks, reason] of cases) {
      const p = engineProject(t, [planRun(tasks)], { env: SOFTWARE });
      await runStoppingAt(p, ["PROJECT_WAITING", "PLAN_RECEIVED"]);
      const events = journal(p);
      const rejected = ofType(events, "PLAN_REJECTED");
      assert.equal(rejected.length, 2, `${label}: ${types(events).join(",")}`);
      for (const r of rejected) {
        assert.equal(r.data.reason, reason, label);
        assert.ok(REASONS.includes(r.data.reason), label);
      }
      if (reason === "too_many")
        assert.match(rejected[0].data.detail, /\b8\b/u);
      assert.deepStrictEqual(ofType(events, "PLAN_RECEIVED"), [], label);
      assert.deepStrictEqual(ofType(events, "TASK_CREATED"), [], label);
      assert.equal(
        readProject(p.id, { home: p.sb.home }).state.tasks.length,
        0,
      );
    }
    // 8 tasks over the four: accepted
    const p = engineProject(t, [planRun(over4(8))], { env: SOFTWARE });
    await runStoppingAt(p, ["PLAN_RECEIVED", "PROJECT_WAITING"]);
    const events = journal(p);
    assert.deepStrictEqual(ofType(events, "PLAN_REJECTED"), []);
    assert.equal(ofType(events, "PLAN_RECEIVED")[0].data.tasks.length, 8);
    assert.deepStrictEqual(
      readProject(p.id, { home: p.sb.home }).state.tasks.map((x) => x.role),
      over4(8).map((x) => x.role),
    );
    // the same three plans under business are accepted: the profile refuses them
    for (const [label, tasks] of [
      ["9 tasks", over4(9)],
      ["critical", [item("a", { role: "designer", critical: true })]],
      ["lawyer", [item("a", { role: "lawyer" })]],
    ]) {
      const b = engineProject(t, [planRun(tasks)]);
      await runStoppingAt(b, ["PLAN_RECEIVED", "PROJECT_WAITING"]);
      assert.equal(ofType(journal(b), "PLAN_RECEIVED").length, 1, label);
    }
  },
);

test("SP-2 the software note of the planner lists exactly the four roles of the catalogue and holds «Не больше 8 задач.» and «critical всегда false.», also after a rejection, with no code of the six others; the business note lists all the roles and holds neither rule", () => {
  // the codes of the catalogue lines «— <code>: <title>» of a note, in order
  const listed = (note) =>
    note
      .split("\n")
      .map((line) => /^— ([a-z_]+): \S/u.exec(line))
      .filter((m) => m !== null)
      .map((m) => m[1]);
  const codes = ROLES.map((r) => r.code);
  const others = six();
  assert.equal(others.length, 6, others.join(","));
  for (const rejection of [null, "Вымышленная причина отказа"]) {
    const label = String(rejection);
    const soft = planNote(EMPTY_STATE, NO_FACTS, rejection, "software");
    assert.deepStrictEqual(
      listed(soft),
      codes.filter((c) => FOUR.includes(c)),
      label,
    );
    assert.deepStrictEqual([...listed(soft)].sort(), [...FOUR].sort(), label);
    assert.ok(soft.includes("Не больше 8 задач."), label);
    assert.ok(soft.includes("critical всегда false."), label);
    for (const code of others) {
      assert.equal(soft.includes(code), false, `${label}: ${code}`);
    }
    const biz = planNote(EMPTY_STATE, NO_FACTS, rejection, "business");
    assert.deepStrictEqual(listed(biz), codes, label);
    assert.equal(biz.includes("critical всегда false."), false, label);
    assert.equal(biz.includes("Не больше 8 задач."), false, label);
  }
});

function reassignScenario(role) {
  return [
    planRun([item("a", { role: "developer" })]),
    scenarioRun(
      { purpose: "work" },
      { outcome: "ok", answer: { summary: "Готово", files: [] } },
    ),
    scenarioRun(
      { purpose: "review" },
      { outcome: "ok", answer: { passed: false, notes: "Не выполнено" } },
    ),
    scenarioRun(
      { purpose: "reassign" },
      { outcome: "ok", answer: { role, reason: "Нужен другой взгляд" } },
    ),
    scenarioRun({ purpose: "goal_check" }, GOAL_OK),
  ];
}

test(
  "SP-3 under software a reassignment to a role outside the four is refused (no TASK_REASSIGNED, the task waits for the user); to one of the four it is taken",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const role of six()) {
      const p = engineProject(t, reassignScenario(role), { env: SOFTWARE });
      await runStoppingAt(p, ["TASK_WAITING_USER", "TASK_REASSIGNED"]);
      const events = journal(p);
      assert.equal(
        ofType(events, "RUN_STARTED").filter(
          (e) => e.data.purpose === "reassign",
        ).length,
        1,
        role,
      );
      assert.deepStrictEqual(ofType(events, "TASK_REASSIGNED"), [], role);
      assert.equal(ofType(events, "TASK_WAITING_USER").length, 1, role);
    }
    const p = engineProject(t, reassignScenario("designer"), { env: SOFTWARE });
    await runStoppingAt(p, ["TASK_WAITING_USER", "TASK_REASSIGNED"]);
    assert.equal(ofType(journal(p), "TASK_REASSIGNED").length, 1);
    assert.equal(
      readProject(p.id, { home: p.sb.home }).state.tasks[0].role,
      "designer",
    );
  },
);

// The largest number of runs in flight by the journal (RUN_STARTED to RUN_FINISHED).
function maxInFlight(events) {
  const open = new Set();
  let max = 0;
  for (const e of events) {
    if (e.type === "RUN_STARTED") open.add(e.data.run_id);
    if (e.type === "RUN_FINISHED") open.delete(e.data.run_id);
    max = Math.max(max, open.size);
  }
  return max;
}

test(
  "SP-4 under software six independent tasks of an engine started with parallel 3 run one at a time (at most one run in flight by the journal); under business the same project runs more at once",
  {
    timeout: 120_000,
  },
  async (t) => {
    const runs = () => [
      planRun(
        Array.from({ length: 6 }, (_, i) =>
          item(`k${i}`, { role: i % 2 === 0 ? "developer" : "designer" }),
        ),
      ),
      scenarioRun(
        { purpose: "work" },
        { outcome: "ok", answer: { summary: "Готово", files: [] } },
        [{ delay_ms: 40 }],
      ),
      scenarioRun({ purpose: "review" }, PASS, [{ delay_ms: 10 }]),
      scenarioRun({ purpose: "goal_check" }, GOAL_OK),
    ];
    const sw = engineProject(t, runs(), { env: SOFTWARE });
    assertSafeEnv(sw.env);
    const done = await withLimit(
      createEngine(sw.id, {
        home: sw.sb.home,
        env: sw.env,
        mode: "start",
        parallel: 3,
      }).run(),
      90_000,
    );
    assert.equal(done.status, "done");
    const events = journal(sw);
    assert.equal(ofType(events, "PROJECT_STARTED")[0].data.parallel, 3);
    assert.equal(ofType(events, "TASK_DONE").length, 6);
    assert.equal(maxInFlight(events), 1);
    const biz = engineProject(t, runs());
    const done2 = await withLimit(
      createEngine(biz.id, {
        home: biz.sb.home,
        env: biz.env,
        mode: "start",
        parallel: 3,
      }).run(),
      90_000,
    );
    assert.equal(done2.status, "done");
    assert.ok(maxInFlight(journal(biz)) > 1, "business ran one at a time");
  },
);

test("SP-4 schema.js still has the 37 event types and the reason list of PLAN_REJECTED of the base commit", () => {
  assert.deepStrictEqual(Object.keys(EVENT_TYPES), BASE_TYPES);
  const rejected = (reason) => ({
    source: "ENGINE",
    type: "PLAN_REJECTED",
    task: null,
    data: { round: 0, attempt: 1, reason, detail: "Вымышленная причина" },
  });
  for (const reason of REASONS) checkInput(rejected(reason));
  for (const reason of ["critical", "role", "too_many_tasks", ""]) {
    assert.throws(
      () => checkInput(rejected(reason)),
      (err) => err.code === "E_EVENT",
      reason,
    );
  }
});

// ---- criterion 6 -----------------------------------------------------------------

const PASS_STREAM = { stream: "stream-engine-pass.jsonl" };
// A work run of the fake: writes `site` files and its report, names only the report.
const work = (id, site, extra = {}) => ({
  stream: "stream-ok.jsonl",
  work_files: [
    ...site,
    { path: `REPORT-${id}.md`, content: `Вымышленный отчёт ${id}\n` },
  ],
  answer_files: [`REPORT-${id}.md`],
  ...extra,
});
const SITE_RUNS = {
  "t-0001": [
    { path: "site/css/a.css", content: "p { color: #333; }\n" },
    { path: "site/index.html", content: "<p>Вымышленный макет</p>\n" },
  ],
  "t-0002": [
    { path: "site/index.html", content: "<h1>Вымышленная пекарня</h1>\n" },
    { path: "site/css/a.css", content: "h1 { color: #7a3e12; }\n" },
  ],
  "t-0003": [{ path: "site/js/app.js", content: "void 0;\n" }],
};
const fakePlan = () => ({
  runs: [
    { stream: "stream-engine-plan-three.jsonl" },
    work("t-0001", SITE_RUNS["t-0001"]),
    PASS_STREAM,
    work("t-0002", SITE_RUNS["t-0002"]),
    PASS_STREAM,
    work("t-0003", SITE_RUNS["t-0003"]),
    PASS_STREAM,
    PASS_STREAM,
  ],
  default: PASS_STREAM,
});

function fakeProject(t, plan, envOver = {}) {
  const sb = makeSandbox(t);
  writePlan(sb, plan);
  const env = execEnv(sb, {
    ...SOFTWARE,
    SAI_TEAM_WEB: undefined,
    SAI_TEAM_WEB_DOMAINS: "example.com",
    ...envOver,
  });
  assertSafeEnv(env);
  const { id } = createProject(
    {
      goal: "Вымышленная витрина пекарни",
      budget_usd: 5,
      executor: "claude-cli",
    },
    { home: sb.home },
  );
  const dir = path.join(sb.home, id);
  return {
    sb,
    env,
    id,
    dir,
    events: path.join(dir, "events.jsonl"),
    site: path.join(dir, "work", "site"),
  };
}

test(
  "SP-5 with the fake under software, SAI_TEAM_WEB unset and SAI_TEAM_WEB_DOMAINS example.com: --tools and --allowedTools are exactly Read,Glob,Grep for project_manager and reviewer and Read,Write,Edit,Glob,Grep for designer and developer; no Bash, web, Task or Agent tool, no --disallowedTools; the SPEC.md sentence in every system prompt and every stdin",
  {
    timeout: 120_000,
  },
  async (t) => {
    const p = fakeProject(t, fakePlan());
    const done = await withLimit(
      createEngine(p.id, {
        home: p.sb.home,
        env: p.env,
        mode: "start",
        parallel: 3,
      }).run(),
      90_000,
    );
    assert.equal(done.status, "done");
    const started = ofType(journal(p), "RUN_STARTED");
    const starts = fakeStarts(p.sb);
    assert.equal(starts.length, 8);
    assert.equal(started.length, starts.length);
    const seen = new Set();
    starts.forEach((start, i) => {
      const { role, purpose } = started[i].data;
      const label = `start ${start.n}: ${purpose} ${role}`;
      seen.add(`${purpose} ${role}`);
      assert.equal(argAfter(start.argv, "--tools"), TOOLS[role], label);
      assert.equal(argAfter(start.argv, "--allowedTools"), TOOLS[role], label);
      assert.equal(start.argv.includes("--disallowedTools"), false, label);
      for (const tool of ["Bash", "WebSearch", "WebFetch", "Task", "Agent"]) {
        assert.equal(
          argAfter(start.argv, "--tools").split(",").includes(tool),
          false,
          `${label}: ${tool}`,
        );
      }
      assert.ok(
        argAfter(start.argv, "--append-system-prompt").includes(SPEC_DATA_RULE),
        label,
      );
      assert.ok(
        fakeStdin(p.sb, start.n).toString("utf8").includes(SPEC_DATA_RULE),
        label,
      );
    });
    assert.deepStrictEqual([...seen].sort(), [
      "goal_check reviewer",
      "plan project_manager",
      "review reviewer",
      "work designer",
      "work developer",
    ]);
  },
);

test("SP-5 software task texts of every purpose hold the SPEC.md sentence; the REPORT line only for the work on a task (REPORT-t-0001.md once), never in review, reassign, plan or goal_check", () => {
  const config = readConfig(SOFTWARE);
  for (const [purpose, role, task] of PURPOSES) {
    const text = buildPrompt(promptRequest(purpose, role, task), config);
    assert.ok(text.includes(SPEC_DATA_RULE), purpose);
    assert.equal(
      text.split("REPORT-").length - 1,
      purpose === "work" ? 1 : 0,
      purpose,
    );
    if (purpose === "work") assert.ok(text.includes("REPORT-t-0001.md"));
  }
});

test("SP-6 under business the prompt and the tools of each of the ten roles are byte for byte those of the base commit, and so are the business task texts of every purpose", () => {
  assert.equal(Object.keys(ROLE_INTERNAL).length, 10);
  for (const [code, entry] of Object.entries(ROLE_INTERNAL)) {
    assert.equal(
      shaText(JSON.stringify({ prompt: entry.prompt, tools: entry.tools })),
      BASE[`internal ${code}`],
      code,
    );
    assert.deepStrictEqual(roleByCode(code).internal, entry, code);
  }
  for (const config of [
    null,
    readConfig({}),
    readConfig({ SAI_TEAM_ROLE_PROFILE: "business" }),
  ]) {
    for (const [purpose, role, task] of PURPOSES) {
      assert.equal(
        shaText(buildPrompt(promptRequest(purpose, role, task), config)),
        BASE[`prompt ${purpose}`],
        `${purpose} ${config === null ? "no config" : config.roleProfile}`,
      );
    }
  }
});

test("SP-6 under software run-task of a task whose role is outside the four is E_CONFIG naming SAI_TEAM_ROLE_PROFILE before any process and any event", (t) => {
  for (const role of ["lawyer", "researcher"]) {
    const sb = makeSandbox(t);
    writePlan(sb, { default: { stream: "stream-ok.jsonl" } });
    const p = makeProject(sb, { role });
    const before = sha256(fs.readFileSync(p.events));
    const r = runTeam(["run-task", p.id, p.task], execEnv(sb, SOFTWARE));
    assert.equal(r.status, 2, describeRun(r));
    assert.match(r.stderr.trim(), /^E_CONFIG: .* SAI_TEAM_ROLE_PROFILE$/u);
    assert.deepStrictEqual(fakeLog(sb), [], role);
    assert.equal(sha256(fs.readFileSync(p.events)), before, role);
  }
});

// ---- criterion 7 -----------------------------------------------------------------

test(
  "SP-7 a developer of the fake writes site files and REPORT-<task>.md and names only the report: every task done, files/ holds only the accepted reports, and no core step moves, removes or rewrites a file under work/site/",
  {
    timeout: 120_000,
  },
  async (t) => {
    const p = fakeProject(t, fakePlan());
    const walks = [];
    let doneWalk = null;
    const engine = createEngine(p.id, {
      home: p.sb.home,
      env: p.env,
      mode: "start",
      onEvent: (e) => {
        if (e.type === "RUN_STARTED") {
          walks.push({
            run: e.data.run_id,
            task: e.task,
            before: walk(p.site),
          });
        }
        if (e.type === "RUN_FINISHED") {
          walks.find((w) => w.run === e.data.run_id).after = walk(p.site);
        }
        if (e.type === "PROJECT_DONE") doneWalk = walk(p.site);
      },
    });
    const done = await withLimit(engine.run(), 90_000);
    assert.equal(done.status, "done");
    const events = journal(p);
    assert.equal(ofType(events, "TASK_DONE").length, 3);
    assert.equal(walks.length, 8);
    // each run changes exactly the site files the fake wrote in it, nothing else
    const starts = fakeStarts(p.sb);
    walks.forEach((w, i) => {
      const expected = { ...w.before };
      const purpose = ofType(events, "RUN_STARTED")[i].data.purpose;
      if (purpose === "work") {
        for (const f of SITE_RUNS[w.task]) {
          expected[f.path.slice("site/".length)] = sha256(
            Buffer.from(f.content),
          );
        }
      }
      assert.deepStrictEqual(w.after, expected, `run ${i + 1} (${purpose})`);
      if (i > 0) {
        assert.deepStrictEqual(
          w.before,
          walks[i - 1].after,
          `before run ${i + 1}`,
        );
      }
      assert.equal(starts[i].n, i + 1);
    });
    assert.deepStrictEqual(doneWalk, walks.at(-1).after);
    assert.deepStrictEqual(walk(p.site), doneWalk);
    assert.deepStrictEqual(Object.keys(doneWalk).sort(), [
      "css/a.css",
      "index.html",
      "js/app.js",
    ]);
    // files/: the three reports only, byte for byte
    const files = path.join(p.dir, "files");
    assert.deepStrictEqual(fs.readdirSync(files).sort(), [
      "t-0001-1-REPORT-t-0001.md",
      "t-0002-1-REPORT-t-0002.md",
      "t-0003-1-REPORT-t-0003.md",
    ]);
    for (const id of ["t-0001", "t-0002", "t-0003"]) {
      assert.equal(
        fs.readFileSync(path.join(files, `${id}-1-REPORT-${id}.md`), "utf8"),
        `Вымышленный отчёт ${id}\n`,
      );
    }
  },
);

test(
  "SP-8 a developer answer that names site/index.html, REPORT.md, another task's report, or its report together with a site file is not accepted: TASK_FAILED result_file, no retry, nothing imported, work/site/ as the run left it",
  {
    timeout: 180_000,
  },
  async (t) => {
    for (const [label, names, extra] of [
      ["site/index.html", ["site/index.html"], []],
      ["REPORT.md", ["REPORT.md"], [{ path: "REPORT.md", content: "x\n" }]],
      [
        "another task's report",
        ["REPORT-t-0002.md"],
        [{ path: "REPORT-t-0002.md", content: "x\n" }],
      ],
      [
        "the report and a site file",
        ["REPORT-t-0001.md", "site/index.html"],
        [],
      ],
    ]) {
      const site = SITE_RUNS["t-0001"];
      const p = fakeProject(t, {
        runs: [
          { stream: "stream-engine-plan-three.jsonl" },
          work("t-0001", [...site, ...extra], { answer_files: names }),
        ],
        default: PASS_STREAM,
      });
      let before = null;
      let engine = null;
      engine = createEngine(p.id, {
        home: p.sb.home,
        env: p.env,
        mode: "start",
        onEvent: (e) => {
          if (e.type === "RUN_STARTED" && e.data.purpose === "work") {
            before = walk(p.site);
          }
          if (e.type === "TASK_FAILED") engine.requestStop("stop");
        },
      });
      await withLimit(engine.run(), 60_000);
      const events = journal(p);
      const failed = ofType(events, "TASK_FAILED");
      assert.equal(failed.length, 1, `${label}: ${types(events).join(",")}`);
      assert.equal(failed[0].data.reason, "result_file", label);
      assert.equal(
        ofType(events, "RUN_STARTED").filter((e) => e.data.purpose === "work")
          .length,
        1,
        label,
      );
      assert.deepStrictEqual(ofType(events, "TASK_RETRY"), [], label);
      assert.deepStrictEqual(ofType(events, "RESULT_FILE"), [], label);
      assert.deepStrictEqual(
        fs.readdirSync(path.join(p.dir, "files")),
        [],
        label,
      );
      const expected = { ...before };
      for (const f of site) {
        expected[f.path.slice("site/".length)] = sha256(Buffer.from(f.content));
      }
      assert.deepStrictEqual(walk(p.site), expected, label);
    }
  },
);

// ---- criterion 8 -----------------------------------------------------------------

const SITE_SCENARIO = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "scenario-site.json"), "utf8"),
);
const siteList = () =>
  SITE_SCENARIO.runs.find((r) => r.result.site !== undefined).result.site;
// The scenario with the developer's site list replaced.
function withSite(site) {
  const copy = structuredClone(SITE_SCENARIO);
  copy.runs.find((r) => r.result.site !== undefined).result.site = site;
  return copy;
}

function siteProject(t, scenario, envOver = SOFTWARE) {
  const sb = makeSandbox(t);
  writePlan(sb, { default: { stream: "stream-ok.jsonl" } });
  const env = execEnv(sb, envOver);
  assertSafeEnv(env);
  const { id } = createProject(
    {
      goal: "Вымышленная витрина пекарни",
      budget_usd: 1,
      executor: "scripted",
      scenario_bytes: Buffer.from(JSON.stringify(scenario)),
    },
    { home: sb.home },
  );
  const dir = path.join(sb.home, id);
  return {
    sb,
    env,
    id,
    dir,
    events: path.join(dir, "events.jsonl"),
    work: path.join(dir, "work"),
    site: path.join(dir, "work", "site"),
  };
}

// work/ without its site/ folder.
function workOutsideSite(p) {
  const all = snapshot(p.work);
  return Object.fromEntries(
    Object.entries(all).filter(([k]) => k !== "site" && !k.startsWith("site/")),
  );
}

test(
  "SP-9 a scripted project of designer, developer and reviewer under software ends done with no claude start; work/site/ equals the scenario's list byte for byte, files 0600 and folders 0700; nothing outside work/site/ is written and no SPEC.md",
  {
    timeout: 120_000,
  },
  async (t) => {
    const p = siteProject(t, SITE_SCENARIO);
    const outside = workOutsideSite(p);
    const done = await withLimit(
      createEngine(p.id, { home: p.sb.home, env: p.env, mode: "start" }).run(),
    );
    assert.equal(done.status, "done");
    assert.deepStrictEqual(fakeLog(p.sb), []);
    const list = siteList();
    assert.deepStrictEqual(list.map((f) => f.path).sort(), [
      "css/site.css",
      "index.html",
      "js/app.js",
    ]);
    assert.deepStrictEqual(
      walk(p.site),
      Object.fromEntries(
        list.map((f) => [f.path, sha256(Buffer.from(f.content, "utf8"))]),
      ),
    );
    const snap = snapshot(p.site);
    for (const [rel, entry] of Object.entries(snap)) {
      assert.equal(entry.mode, entry.kind === "dir" ? 0o700 : 0o600, rel);
    }
    assert.deepStrictEqual(workOutsideSite(p), outside);
    assert.equal(fs.existsSync(path.join(p.work, "SPEC.md")), false);
    assert.equal(fs.existsSync(path.join(p.dir, "SPEC.md")), false);
    // a site path SPEC.md is site/SPEC.md, never the project's
    const q = siteProject(
      t,
      withSite([
        ...list,
        { path: "SPEC.md", content: "Вымышленная страница\n" },
      ]),
    );
    const outsideQ = workOutsideSite(q);
    const doneQ = await withLimit(
      createEngine(q.id, { home: q.sb.home, env: q.env, mode: "start" }).run(),
    );
    assert.equal(doneQ.status, "done");
    assert.equal(
      fs.readFileSync(path.join(q.site, "SPEC.md"), "utf8"),
      "Вымышленная страница\n",
    );
    assert.deepStrictEqual(workOutsideSite(q), outsideQ);
  },
);

test(
  'SP-9 a software scripted run stopped during its developer step writes no site file: requestStop("stop") at the developer\'s RUN_STARTED ends the project stopped with that run cancelled and no work/site/; the executor called directly with a signal aborted after its last step (while the answer is checked) answers cancelled and writes no work/site/, and without the abort writes the list',
  {
    timeout: 120_000,
  },
  async (t) => {
    const list = siteList();
    // the engine: the stop comes at the developer's RUN_STARTED (task t-0002)
    const p = siteProject(t, SITE_SCENARIO);
    const outside = workOutsideSite(p);
    let engine = null;
    engine = createEngine(p.id, {
      home: p.sb.home,
      env: p.env,
      mode: "start",
      onEvent: (e) => {
        if (e.type === "RUN_STARTED" && e.task === "t-0002") {
          engine.requestStop("stop");
        }
      },
    });
    const done = await withLimit(engine.run());
    assert.equal(done.status, "stopped");
    const events = journal(p);
    assert.deepStrictEqual(
      ofType(events, "RUN_FINISHED")
        .filter((e) => e.task === "t-0002")
        .map((e) => e.data.outcome),
      ["cancelled"],
      types(events).join(","),
    );
    assert.equal(fs.existsSync(p.site), false);
    assert.deepStrictEqual(workOutsideSite(p), outside);
    assert.deepStrictEqual(fakeLog(p.sb), []);
    // the executor alone: the signal turns aborted when the answer is checked,
    // after the last step of the run and before the site files
    const direct = (abort) => {
      const sb = makeSandbox(t);
      const made = makeProject(sb, {
        role: "developer",
        executor: "scripted",
        scenario_bytes: Buffer.from(JSON.stringify(SITE_SCENARIO)),
      });
      const ctl = new AbortController();
      const request = requestFor(sb, made.id);
      Object.defineProperty(request, "answer_schema", {
        enumerable: true,
        get() {
          if (abort) ctl.abort();
          return WORK_ANSWER_SCHEMA;
        },
      });
      const io = ioFor(sb, { signal: ctl.signal }, SOFTWARE);
      return {
        site: path.join(sb.home, made.id, "work", "site"),
        ctl,
        sb,
        result: getExecutor("scripted").run(request, io),
      };
    };
    const cut = direct(true);
    const r = await withLimit(cut.result);
    assert.equal(cut.ctl.signal.aborted, true);
    assert.equal(r.outcome, "cancelled");
    assert.equal(
      r.transient,
      false,
      "a cancel is no transient failure (ISS-0163)",
    );
    assert.equal(fs.existsSync(cut.site), false);
    assert.deepStrictEqual(fakeLog(cut.sb), []);
    const whole = direct(false);
    const ok = await withLimit(whole.result);
    assert.equal(whole.ctl.signal.aborted, false);
    assert.equal(ok.outcome, "ok");
    assert.deepStrictEqual(
      walk(whole.site),
      Object.fromEntries(
        list.map((f) => [f.path, sha256(Buffer.from(f.content, "utf8"))]),
      ),
    );
  },
);

const one = (p, content = "x") => [{ path: p, content }];
const many = (k) =>
  Array.from({ length: k }, (_, i) => ({ path: `f${i}.html`, content: "x" }));
// Each list the site rules refuse (design 4.5).
const BAD_LISTS = [
  ["../x", one("../x")],
  ["/x", one("/x")],
  ["a/../b", one("a/../b")],
  [".", one(".")],
  ["empty", one("")],
  ["NUL", one("a\u0000b.html")],
  ["backslash", one("a\\b.html")],
  ["-x.html", one("-x.html")],
  ["a/-b.html", one("a/-b.html")],
  ["8 parts inside site/", one("a/b/c/d/e/f/g/h.html")],
  ["300 characters", one(`${"a".repeat(296)}.htm`)],
  ["51 files", many(51)],
  ["case duplicates", [...one("A.html"), ...one("a.html")]],
  ["a file and a folder of one name", [...one("a"), ...one("a/b.html")]],
  [
    "a file and a folder of one name ignoring case",
    [...one("A"), ...one("a/b.html")],
  ],
  ["an extra key", [{ path: "a.html", content: "x", mode: 511 }]],
  ["content not a text", [{ path: "a.html", content: 7 }]],
];

test(
  "SP-10 a scenario whose site path is bad, deeper or larger than the bounds, or whose list clashes is E_SCENARIO before any write: the project folder with sha256 is the same",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const [label, site] of BAD_LISTS) {
      const p = siteProject(t, withSite(site));
      const before = snapshot(p.dir);
      await assert.rejects(
        () =>
          withLimit(
            createEngine(p.id, {
              home: p.sb.home,
              env: p.env,
              mode: "start",
            }).run(),
          ),
        (err) => err instanceof TeamError && err.code === "E_SCENARIO",
        label,
      );
      assert.deepStrictEqual(snapshot(p.dir), before, label);
    }
    // the class of good lists: the bounds themselves are taken
    for (const [label, site] of [
      ["50 files", many(50)],
      ["7 parts inside site/", one("a/b/c/d/e/f/g.html")],
      ["one folder in two cases", [...one("A/x.html"), ...one("a/y.html")]],
      ["a name with a dash inside", one("a-b/c-d.html")],
      ["1 MiB", one("a.html", "x".repeat(1024 * 1024))],
    ]) {
      assert.equal(checkSiteList(site), true, label);
    }
  },
);

test(
  "SP-11 work/site/, or a folder inside it, replaced by a link to a folder outside the project with a marker: the run is refused, the marker folder is unchanged, nothing is written outside the project and nothing inside work/site/ (the good first file included)",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const where of ["site", "site/css"]) {
      const p = siteProject(t, SITE_SCENARIO);
      const outside = path.join(p.sb.root, "outside");
      fs.mkdirSync(outside, { mode: 0o700 });
      fs.writeFileSync(path.join(outside, "marker.txt"), "Вымышленная метка\n");
      if (where === "site/css") fs.mkdirSync(p.site, { mode: 0o700 });
      // "junction" is the type of a folder link on Windows; Linux and macOS ignore it
      fs.symlinkSync(outside, path.join(p.work, where), "junction");
      const outsideBefore = snapshot(outside);
      const rootBefore = fs.readdirSync(p.sb.root).sort();
      // work/site/ itself, links not followed: the link alone, or site/ with the
      // link css; the first file of the list (index.html) is fine and only the
      // second (css/site.css) meets the link, so a write before the refusal shows
      const siteBefore = snapshot(p.site);
      assert.deepStrictEqual(
        siteList()
          .slice(0, 2)
          .map((f) => f.path),
        ["index.html", "css/site.css"],
      );
      let engine = null;
      engine = createEngine(p.id, {
        home: p.sb.home,
        env: p.env,
        mode: "start",
        onEvent: (e) => {
          if (e.type === "TASK_FAILED") engine.requestStop("stop");
        },
      });
      await withLimit(engine.run());
      const events = journal(p);
      const finished = ofType(events, "RUN_FINISHED").filter(
        (e) => e.task === "t-0002",
      );
      assert.deepStrictEqual(
        finished.map((e) => e.data.outcome),
        ["failed"],
        `${where}: ${types(events).join(",")}`,
      );
      assert.equal(ofType(events, "TASK_FAILED")[0].task, "t-0002", where);
      assert.deepStrictEqual(snapshot(outside), outsideBefore, where);
      assert.deepStrictEqual(
        fs.readdirSync(p.sb.root).sort(),
        rootBefore,
        where,
      );
      // nothing was written inside work/site/ either: no index.html, no .sai-site-*
      assert.deepStrictEqual(snapshot(p.site), siteBefore, where);
      assert.equal(
        readProject(p.id, { home: p.sb.home }).events.length,
        events.length,
      );
    }
  },
);

test(
  "SP-12 a scenario with site files under business is E_SCENARIO before any event; the project folder is the same",
  {
    timeout: 60_000,
  },
  async (t) => {
    for (const env of [{}, { SAI_TEAM_ROLE_PROFILE: "business" }]) {
      const p = siteProject(t, SITE_SCENARIO, env);
      const before = snapshot(p.dir);
      await assert.rejects(
        () =>
          withLimit(
            createEngine(p.id, {
              home: p.sb.home,
              env: p.env,
              mode: "start",
            }).run(),
          ),
        (err) => err instanceof TeamError && err.code === "E_SCENARIO",
      );
      assert.deepStrictEqual(snapshot(p.dir), before);
    }
  },
);

// A work folder of its own for direct calls of the site writer.
function workDir(t) {
  const sb = makeSandbox(t);
  const work = path.join(sb.root, "proj", "work");
  fs.mkdirSync(work, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(sb.root, "outside.txt"), "Вымышленный файл\n");
  return { root: sb.root, work, site: path.join(work, "site") };
}

function assertSiteRefused(w, files, code, label) {
  const before = snapshot(w.root);
  let caught = null;
  try {
    writeSiteFiles(w.work, files);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof TeamError, `${label}: ${caught}`);
  assert.equal(caught.code, code, `${label}: ${caught.message}`);
  if (code === "E_WORK_FILE") assert.equal(caught.details.reason, "site");
  assert.deepStrictEqual(snapshot(w.root), before, label);
  return caught;
}

test("SP-13 writeSiteFiles called directly checks the list itself: every bad list, no files, not a list, content over 1 MiB, a good path then ../y are E_WORK_FILE and the tree is the same (no .sai-site-*); a good list is written; a good first file before a file or a link named css on the way is E_WORK_DIR with nothing written", (t) => {
  const w = workDir(t);
  for (const [label, files] of [
    ...BAD_LISTS,
    ["no files", []],
    ["not a list", { 0: { path: "a.html", content: "x" }, length: 1 }],
    ["1 MiB + 1 byte", one("a.html", "x".repeat(1024 * 1024 + 1))],
    [
      "1 MiB + 1 byte in two-byte letters",
      one("a.html", `${"й".repeat(524288)}x`),
    ],
    ["a good path then ../y", [...one("index.html"), ...one("../y")]],
  ]) {
    assertSiteRefused(w, files, "E_WORK_FILE", label);
  }
  writeSiteFiles(w.work, [
    { path: "index.html", content: "<p>Вымышленная страница</p>\n" },
    { path: "css/a.css", content: "p { margin: 0; }\n" },
  ]);
  assert.deepStrictEqual(walk(w.site), {
    "css/a.css": sha256(Buffer.from("p { margin: 0; }\n")),
    "index.html": sha256(Buffer.from("<p>Вымышленная страница</p>\n")),
  });
  // a link on the way, or a file where a folder must be: E_WORK_DIR, nothing written
  const v = workDir(t);
  fs.mkdirSync(v.site, { mode: 0o700 });
  fs.writeFileSync(path.join(v.site, "css"), "Вымышленный файл\n");
  assertSiteRefused(v, one("css/a.css"), "E_WORK_DIR", "a file named css");
  // the first file of the list is fine and only the second meets the file named
  // css or a link: the whole list is checked before the first write, so nothing
  // is written in work/site/ (no index.html, no .sai-site-*)
  const first = [
    { path: "index.html", content: "<p>Вымышленная страница</p>\n" },
    { path: "css/a.css", content: "p { margin: 0; }\n" },
  ];
  assertSiteRefused(v, first, "E_WORK_DIR", "a good file, then a file css");
  assert.deepStrictEqual(fs.readdirSync(v.site), ["css"]);
  const l = workDir(t);
  const outside = path.join(l.root, "outside");
  fs.mkdirSync(outside, { mode: 0o700 });
  fs.mkdirSync(l.site, { mode: 0o700 });
  // "junction" is the type of a folder link on Windows; Linux and macOS ignore it
  fs.symlinkSync(outside, path.join(l.site, "css"), "junction");
  assertSiteRefused(l, first, "E_WORK_DIR", "a good file, then a link css");
  assert.deepStrictEqual(fs.readdirSync(l.site), ["css"]);
  assert.deepStrictEqual(fs.readdirSync(outside), []);
});

test("SP-13 a failure after the «wx» open (fsync EIO, write ENOSPC) is E_DISK and leaves no .sai-site-* name; a file planted at the temporary name is E_DISK and kept byte for byte", (t) => {
  // the temporary name is fixed for this test: crypto.randomBytes(8) gives these bytes
  const fixed = Buffer.from("0123456789abcdef", "hex");
  const realRandom = crypto.randomBytes;
  t.mock.method(crypto, "randomBytes", (n, ...rest) =>
    n === 8 ? Buffer.from(fixed) : realRandom.call(crypto, n, ...rest),
  );
  for (const [label, fn, code] of [
    ["fsync EIO", "fsyncSync", "EIO"],
    ["write ENOSPC", "writeSync", "ENOSPC"],
  ]) {
    const w = workDir(t);
    fs.mkdirSync(w.site, { mode: 0o700 });
    const temp = path.join(w.site, `.sai-site-${fixed.toString("hex")}`);
    const handle = installFaults([
      { fn, paths: [temp], effect: "throw", code },
    ]);
    let caught = null;
    try {
      writeSiteFiles(w.work, one("index.html", "<p>Вымышленная</p>\n"));
    } catch (err) {
      caught = err;
    } finally {
      handle.restore();
    }
    assert.deepStrictEqual(handle.fired(), [true], label);
    assert.ok(caught instanceof TeamError, `${label}: ${caught}`);
    assert.equal(caught.code, "E_DISK", label);
    assert.deepStrictEqual(fs.readdirSync(w.site), [], label);
  }
  // a name that is not ours: the «wx» open refuses it, it stays as it was
  const w = workDir(t);
  fs.mkdirSync(w.site, { mode: 0o700 });
  const temp = path.join(w.site, `.sai-site-${fixed.toString("hex")}`);
  fs.writeFileSync(temp, "Вымышленный чужой файл\n");
  const planted = fs.readFileSync(temp);
  let caught = null;
  try {
    writeSiteFiles(w.work, one("index.html"));
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof TeamError, String(caught));
  assert.equal(caught.code, "E_DISK");
  assert.deepStrictEqual(fs.readFileSync(temp), planted);
  assert.deepStrictEqual(fs.readdirSync(w.site), [path.basename(temp)]);
});

test("SP-13 a list that changes while it is read (a path getter, a Proxy array whose index 0 changes, a Proxy entry whose path changes) never writes outside work/site/", (t) => {
  const escape = "../../escaped.html";
  const cases = [
    [
      "a path getter",
      () => {
        let reads = 0;
        return [
          {
            get path() {
              reads += 1;
              return reads === 1 ? "a.html" : escape;
            },
            content: "x",
          },
        ];
      },
      false,
    ],
    [
      "a Proxy array whose index 0 changes on its second read",
      () => {
        let reads = 0;
        const good = { path: "a.html", content: "x" };
        return new Proxy([good], {
          get(target, key, receiver) {
            if (key === "0") {
              reads += 1;
              return reads === 1 ? good : { path: escape, content: "x" };
            }
            return Reflect.get(target, key, receiver);
          },
        });
      },
      true,
    ],
    [
      "a Proxy entry whose path changes after the first read",
      () => {
        let reads = 0;
        const entry = new Proxy(
          { path: "a.html", content: "x" },
          {
            get(target, key, receiver) {
              if (key === "path") {
                reads += 1;
                return reads === 1 ? "a.html" : escape;
              }
              return Reflect.get(target, key, receiver);
            },
          },
        );
        return [entry];
      },
      true,
    ],
  ];
  for (const [label, make, written] of cases) {
    const w = workDir(t);
    // everything but work/site/ of the project
    const notSite = () =>
      Object.fromEntries(
        Object.entries(snapshot(w.root)).filter(
          ([k]) => k !== "proj/work/site" && !k.startsWith("proj/work/site/"),
        ),
      );
    const outside = notSite();
    let caught = null;
    try {
      writeSiteFiles(w.work, make());
    } catch (err) {
      caught = err;
    }
    assert.deepStrictEqual(notSite(), outside, label);
    if (written) {
      assert.equal(caught, null, `${label}: ${caught}`);
      assert.deepStrictEqual(Object.keys(walk(w.site)), ["a.html"], label);
    } else {
      assert.ok(caught instanceof TeamError, `${label}: ${caught}`);
      assert.equal(caught.code, "E_WORK_FILE", label);
      assert.equal(fs.existsSync(w.site), false, label);
    }
  }
});

// ISS-0163 (a): the rule "the profile is software" has one place, isSoftware of
// executor.js; no other file of tools/src/team compares the text itself.
test('SP-14 (ISS-0163) no file of tools/src/team but executor.js compares a value with the literal "software"', () => {
  const compare = /[!=]==?\s*["'`]software["'`]|["'`]software["'`]\s*[!=]==?/u;
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.name.endsWith(".js")) {
        fs.readFileSync(abs, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (compare.test(line)) {
              found.push(`${path.relative(TEAM_SRC, abs)}:${i + 1}`);
            }
          });
      }
    }
  };
  walk(TEAM_SRC);
  assert.deepStrictEqual(
    found.map((place) => place.split(":")[0]),
    ["executor.js"],
    found.join(", "),
  );
});
