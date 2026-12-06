// REQ-125 criteria 2, 3 and 4 (CORE-2, CORE-3, CORE-6; design M3CORE, sections 4.2,
// 4.3, 4.6, tests BA-1 ... BA-3): `--bare` and the auth modes, `--model` and the
// fixed child variables, the pin of the Claude Code CLI. Every process here is the
// fake of tools/test/fixtures/team/ (assertSafeEnv); it records its argv, the names
// of its environment and only the sha256 of the values the plan names (record_env).
// The planted key is an invented text, never a real key.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readConfig } from "../src/team/config.js";
import { createEngine } from "../src/team/engine/engine.js";
import { TeamError } from "../src/team/errors.js";
import { WORK_ANSWER_SCHEMA } from "../src/team/executor.js";
import { check, checkVersion } from "../src/team/executors/claude-cli.js";
import { roleByCode } from "../src/team/roles.js";
import { createProject, readProject } from "../src/team/store.js";
import {
  FIXTURES,
  TEAM_SRC,
  allFilesText,
  assertSafeEnv,
  describeRun,
  execEnv,
  fakeLog,
  fakeStarts,
  makeProject,
  makeSandbox,
  pidAlive,
  requestFor,
  runTeam,
  runTeamExpectRefusal,
  sha256,
  waitUntil,
  withLimit,
  writePlan,
} from "./exec-helpers.js";
import { deadPid } from "./team-helpers.js";

const KEY = ["invented", "test", "credential", "7f3a9c51"].join("-");
const PIN = "2.1.3";
const PIN_LINE = `${PIN} (Claude Code)\n`;
const FOUR = [
  "DISABLE_AUTOUPDATER",
  "DISABLE_TELEMETRY",
  "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
  "CLAUDE_CODE_DISABLE_AUTO_MEMORY",
];
// The allowlist of section 5.3 of REQ-010, written here as the oracle.
const ALLOW = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TMPDIR",
  "TZ",
  "CLAUDE_CONFIG_DIR",
]);
// macOS adds this name to every process it starts (not our code; EX-11).
const OS_NAMES = new Set(["__CF_USER_TEXT_ENCODING"]);
const RECORD = ["ANTHROPIC_API_KEY", ...FOUR];
const ONE = sha256("1");

const okPlan = (extra = {}) => ({
  default: { stream: "stream-ok.jsonl", set_cost: 0.05 },
  record_env: RECORD,
  ...extra,
});
const WORK = { stream: "stream-ok.jsonl", answer_files: [] };
const PASS = { stream: "stream-engine-pass.jsonl" };
// A plan of three tasks in a chain, then work, review, ... and the goal check.
const threeTasks = (extra = {}) => ({
  runs: [
    { stream: "stream-engine-plan-three.jsonl" },
    WORK,
    PASS,
    WORK,
    PASS,
    WORK,
    PASS,
    PASS,
  ],
  default: PASS,
  record_env: RECORD,
  ...extra,
});

// The arguments of a researcher run of a project with 1 USD (the list of EX-49).
function plainArgs() {
  const tools = "Read,Write,Edit,Glob,Grep,WebSearch";
  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--max-budget-usd",
    "0.25",
    "--json-schema",
    JSON.stringify(WORK_ANSWER_SCHEMA),
    "--tools",
    tools,
    "--allowedTools",
    tools,
    "--permission-prompts",
    "none",
    "--restricted",
    "--safe-mode",
    "--strict-mcp-config",
    "--no-session-persistence",
    "--append-system-prompt",
    roleByCode("researcher").internal.prompt,
  ];
}

const outside = (names) =>
  names.filter((n) => !ALLOW.has(n) && !OS_NAMES.has(n));
const sha = (file) => sha256(fs.readFileSync(file));
const versions = (sb) => fakeLog(sb).filter((e) => e.event === "version");

function runTask(sb, p, over = {}) {
  return runTeam(["run-task", p.id, p.task], execEnv(sb, over));
}

// One plain line on stderr naming the variable, no stack.
function assertOneLine(r, name, label) {
  const lines = r.stderr.trim().split("\n");
  assert.equal(lines.length, 1, `${label}: ${describeRun(r)}`);
  assert.match(lines[0], /^E_CONFIG: /u, label);
  assert.ok(lines[0].endsWith(` ${name}`), `${label}: ${lines[0]}`);
  assert.doesNotMatch(r.stderr, /\n\s+at /u, label);
}

// run-task refused before any process and any event (a fresh sandbox: no log).
function refusedRunTask(t, over, name, label, { plan = okPlan() } = {}) {
  const sb = makeSandbox(t);
  writePlan(sb, plan);
  const p = makeProject(sb);
  const before = sha(p.events);
  const r = runTeamExpectRefusal(["run-task", p.id, p.task], execEnv(sb, over));
  assert.equal(r.status, 2, `${label}: ${describeRun(r)}`);
  assertOneLine(r, name, label);
  assert.equal(sha(p.events), before, label);
  return { sb, r };
}

// createEngine(...).run() in-process refused before any process and any event.
async function refusedEngine(
  t,
  over,
  name,
  label,
  { plant = null, plan = threeTasks() } = {},
) {
  const sb = makeSandbox(t);
  writePlan(sb, plan);
  const env = execEnv(sb, over);
  assertSafeEnv(env);
  const { id } = createProject(
    { goal: "Вымышленный сайт пекарни", budget_usd: 5, executor: "claude-cli" },
    { home: sb.home },
  );
  const dir = path.join(sb.home, id);
  if (plant !== null) plant(dir);
  const lock = path.join(dir, "writer.lock");
  const lockBefore = fs.existsSync(lock) ? fs.readFileSync(lock) : null;
  const before = sha(path.join(dir, "events.jsonl"));
  let caught = null;
  try {
    await withLimit(
      createEngine(id, { home: sb.home, env, mode: "start" }).run(),
    );
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof TeamError, `${label}: ${caught}`);
  assert.equal(caught.code, "E_CONFIG", `${label}: ${caught.message}`);
  assert.ok(caught.message.endsWith(` ${name}`), `${label}: ${caught.message}`);
  assert.deepStrictEqual(fakeStarts(sb), [], label);
  assert.equal(sha(path.join(dir, "events.jsonl")), before, label);
  assert.deepStrictEqual(
    fs.existsSync(lock) ? fs.readFileSync(lock) : null,
    lockBefore,
    label,
  );
  return { sb, caught, dir };
}

// ---- criterion 2 -----------------------------------------------------------------

test("BA-1 (а) SAI_TEAM_BARE and SAI_TEAM_AUTH unset: argv is the list of EX-49 position by position and every name of the environment is in CHILD_ENV_ALLOW", (t) => {
  const sb = makeSandbox(t);
  writePlan(sb, okPlan());
  const p = makeProject(sb);
  const r = runTask(sb, p, { ANTHROPIC_API_KEY: KEY });
  assert.equal(r.status, 0, describeRun(r));
  const [start] = fakeStarts(sb);
  assert.deepStrictEqual(start.argv, plainArgs());
  assert.deepStrictEqual(outside(start.env_names), []);
  assert.deepStrictEqual(start.env_sha256, {});
});

test("BA-1 (б) SAI_TEAM_BARE 1 with SAI_TEAM_AUTH api-key: --bare exactly once right after -p, otherwise the list of (а); the child's ANTHROPIC_API_KEY is the planted key; no SAI_TEAM_* name", (t) => {
  const sb = makeSandbox(t);
  writePlan(sb, okPlan());
  const p = makeProject(sb);
  const r = runTask(sb, p, {
    SAI_TEAM_BARE: "1",
    SAI_TEAM_AUTH: "api-key",
    SAI_TEAM_ANTHROPIC_API_KEY: KEY,
    ANTHROPIC_API_KEY: "parent-value-that-never-passes",
  });
  assert.equal(r.status, 0, describeRun(r));
  const [start] = fakeStarts(sb);
  const expected = plainArgs();
  expected.splice(1, 0, "--bare");
  assert.deepStrictEqual(start.argv, expected);
  assert.equal(start.argv.filter((a) => a === "--bare").length, 1);
  assert.ok(start.env_names.includes("ANTHROPIC_API_KEY"));
  assert.equal(start.env_sha256.ANTHROPIC_API_KEY, sha256(KEY));
  assert.deepStrictEqual(
    start.env_names.filter((n) => n.startsWith("SAI_TEAM_")),
    [],
  );
});

test("BA-1 (в) SAI_TEAM_AUTH subscription or unset, with SAI_TEAM_ANTHROPIC_API_KEY and ANTHROPIC_API_KEY set in the parent: the child has no ANTHROPIC_API_KEY", (t) => {
  for (const auth of ["subscription", undefined]) {
    const sb = makeSandbox(t);
    writePlan(sb, okPlan());
    const p = makeProject(sb);
    const r = runTask(sb, p, {
      SAI_TEAM_AUTH: auth,
      SAI_TEAM_ANTHROPIC_API_KEY: KEY,
      ANTHROPIC_API_KEY: KEY,
    });
    assert.equal(r.status, 0, describeRun(r));
    const [start] = fakeStarts(sb);
    assert.equal(start.env_names.includes("ANTHROPIC_API_KEY"), false, auth);
    assert.deepStrictEqual(start.env_sha256, {}, String(auth));
    assert.deepStrictEqual(start.argv, plainArgs(), String(auth));
  }
});

const AUTH_REFUSALS = [
  ["bare 1, auth unset", { SAI_TEAM_BARE: "1" }, "SAI_TEAM_AUTH"],
  [
    "bare 1, auth subscription",
    { SAI_TEAM_BARE: "1", SAI_TEAM_AUTH: "subscription" },
    "SAI_TEAM_AUTH",
  ],
  [
    "bare 1, auth subscription, a key set",
    {
      SAI_TEAM_BARE: "1",
      SAI_TEAM_AUTH: "subscription",
      SAI_TEAM_ANTHROPIC_API_KEY: KEY,
    },
    "SAI_TEAM_AUTH",
  ],
  [
    "auth oauth-token",
    { SAI_TEAM_AUTH: "oauth-token", SAI_TEAM_ANTHROPIC_API_KEY: KEY },
    "SAI_TEAM_AUTH",
  ],
  ["auth API-KEY", { SAI_TEAM_AUTH: "API-KEY" }, "SAI_TEAM_AUTH"],
  ["auth empty", { SAI_TEAM_AUTH: "" }, "SAI_TEAM_AUTH"],
  ["auth x", { SAI_TEAM_AUTH: "x" }, "SAI_TEAM_AUTH"],
  [
    "api-key, the key unset",
    { SAI_TEAM_AUTH: "api-key" },
    "SAI_TEAM_ANTHROPIC_API_KEY",
  ],
  [
    "api-key, the key empty",
    { SAI_TEAM_AUTH: "api-key", SAI_TEAM_ANTHROPIC_API_KEY: "" },
    "SAI_TEAM_ANTHROPIC_API_KEY",
  ],
  [
    "api-key, the key with a space",
    { SAI_TEAM_AUTH: "api-key", SAI_TEAM_ANTHROPIC_API_KEY: `${KEY} x` },
    "SAI_TEAM_ANTHROPIC_API_KEY",
  ],
  [
    "api-key, the key of 1 025 characters",
    { SAI_TEAM_AUTH: "api-key", SAI_TEAM_ANTHROPIC_API_KEY: "k".repeat(1025) },
    "SAI_TEAM_ANTHROPIC_API_KEY",
  ],
  ["bare 2", { SAI_TEAM_BARE: "2" }, "SAI_TEAM_BARE"],
  [
    "bare yes",
    {
      SAI_TEAM_BARE: "yes",
      SAI_TEAM_AUTH: "api-key",
      SAI_TEAM_ANTHROPIC_API_KEY: KEY,
    },
    "SAI_TEAM_BARE",
  ],
  ["bare empty", { SAI_TEAM_BARE: "" }, "SAI_TEAM_BARE"],
];

test(
  "BA-1 (г) each wrong bare or auth setting is E_CONFIG naming the variable before any process and any event, for run-task (exit 2, one plain line) and for createEngine(...).run()",
  {
    timeout: 240_000,
  },
  async (t) => {
    for (const [label, over, name] of AUTH_REFUSALS) {
      refusedRunTask(t, over, name, label);
      await refusedEngine(t, over, name, label);
      assert.throws(
        () => readConfig({ ...over }),
        (err) => err.code === "E_CONFIG" && err.message.endsWith(` ${name}`),
        label,
      );
    }
    // the bounds of the key: 1 and 1 024 printable characters are taken
    for (const key of ["k", "~".repeat(1024)]) {
      assert.equal(
        readConfig({
          SAI_TEAM_AUTH: "api-key",
          SAI_TEAM_ANTHROPIC_API_KEY: key,
        }).auth,
        "api-key",
      );
    }
  },
);

test(
  "BA-1 (д) the planted key is in no file of the sandbox, in no stdout or stderr of the commands and in no error message, and never in the config object",
  {
    timeout: 240_000,
  },
  async (t) => {
    const outputs = [];
    const messages = [];
    const roots = [];
    // a run that passes the key to the child
    const sb = makeSandbox(t);
    roots.push(sb.root);
    writePlan(sb, okPlan());
    const p = makeProject(sb);
    const env = {
      SAI_TEAM_BARE: "1",
      SAI_TEAM_AUTH: "api-key",
      SAI_TEAM_ANTHROPIC_API_KEY: KEY,
    };
    const r = runTask(sb, p, env);
    assert.equal(r.status, 0, describeRun(r));
    outputs.push(r.stdout, r.stderr);
    assert.equal(fakeStarts(sb)[0].env_sha256.ANTHROPIC_API_KEY, sha256(KEY));
    assert.equal(JSON.stringify(readConfig(env)).includes(KEY), false);
    // refusals while the key is set (the key itself, or a wrong one that the
    // case refuses)
    for (const [label, over, name] of AUTH_REFUSALS) {
      const keyed =
        name === "SAI_TEAM_ANTHROPIC_API_KEY"
          ? over
          : { SAI_TEAM_ANTHROPIC_API_KEY: KEY, ...over };
      const a = refusedRunTask(t, keyed, name, label);
      roots.push(a.sb.root);
      outputs.push(a.r.stdout, a.r.stderr);
      const b = await refusedEngine(t, keyed, name, label);
      roots.push(b.sb.root);
      messages.push(b.caught.message, JSON.stringify(b.caught.details ?? {}));
    }
    for (const value of [KEY, `${KEY} x`]) {
      for (const root of roots) {
        assert.equal(allFilesText(root).includes(value), false, root);
      }
      for (const text of [...outputs, ...messages]) {
        assert.equal(text.includes(value), false, text);
      }
    }
  },
);

// ---- criterion 3 -----------------------------------------------------------------

test("BA-2 SAI_TEAM_MODEL claude-sonnet-5-5 puts the pair --model claude-sonnet-5-5 right after -p exactly once; a name of 100 characters is taken; unset gives no --model", (t) => {
  const name100 = `a${"b".repeat(99)}`;
  for (const [model, label] of [
    ["claude-sonnet-5-5", "the model"],
    [name100, "100 characters"],
    [undefined, "unset"],
  ]) {
    const sb = makeSandbox(t);
    writePlan(sb, okPlan());
    const p = makeProject(sb);
    const r = runTask(sb, p, { SAI_TEAM_MODEL: model });
    assert.equal(r.status, 0, `${label}: ${describeRun(r)}`);
    const [start] = fakeStarts(sb);
    const expected = plainArgs();
    if (model !== undefined) expected.splice(1, 0, "--model", model);
    assert.deepStrictEqual(start.argv, expected, label);
    assert.equal(
      start.argv.filter((a) => a === "--model").length,
      model === undefined ? 0 : 1,
      label,
    );
  }
});

test(
  "BA-2 SAI_TEAM_MODEL -x, empty, «a b», «a;b» and a text of 101 characters are E_CONFIG naming SAI_TEAM_MODEL before any process and any event",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const model of [
      "-x",
      "",
      "a b",
      "a;b",
      `a${"b".repeat(100)}`,
      "1abc",
    ]) {
      const over = { SAI_TEAM_MODEL: model };
      refusedRunTask(t, over, "SAI_TEAM_MODEL", JSON.stringify(model));
      await refusedEngine(t, over, "SAI_TEAM_MODEL", JSON.stringify(model));
    }
  },
);

test("BA-2 with SAI_TEAM_BARE 1 the child gets the four fixed variables equal to 1 although the parent sets each to 0, and no other name outside CHILD_ENV_ALLOW but ANTHROPIC_API_KEY", (t) => {
  const sb = makeSandbox(t);
  writePlan(sb, okPlan());
  const p = makeProject(sb);
  const parent = Object.fromEntries(FOUR.map((n) => [n, "0"]));
  const r = runTask(sb, p, {
    ...parent,
    SAI_TEAM_BARE: "1",
    SAI_TEAM_AUTH: "api-key",
    SAI_TEAM_ANTHROPIC_API_KEY: KEY,
  });
  assert.equal(r.status, 0, describeRun(r));
  const [start] = fakeStarts(sb);
  for (const name of FOUR) {
    assert.equal(start.env_sha256[name], ONE, name);
  }
  assert.deepStrictEqual(
    outside(start.env_names).sort(),
    ["ANTHROPIC_API_KEY", ...FOUR].sort(),
  );
});

test("BA-2 without SAI_TEAM_BARE none of the four fixed variables reaches the child, also when the parent sets them (EX-11 unchanged)", (t) => {
  for (const bare of [undefined, "0"]) {
    const sb = makeSandbox(t);
    writePlan(sb, okPlan());
    const p = makeProject(sb);
    const parent = Object.fromEntries(FOUR.map((n) => [n, "1"]));
    const r = runTask(sb, p, { ...parent, SAI_TEAM_BARE: bare });
    assert.equal(r.status, 0, describeRun(r));
    const [start] = fakeStarts(sb);
    assert.deepStrictEqual(outside(start.env_names), [], String(bare));
    assert.deepStrictEqual(start.argv, plainArgs(), String(bare));
  }
});

// ---- criterion 4 -----------------------------------------------------------------

test(
  "BA-3 an engine start of three tasks with the pin and a matching answer runs to done; exactly one --version call, before the first task call, in work/ (= the cwd of the first task), without ANTHROPIC_API_KEY in api-key mode",
  {
    timeout: 120_000,
  },
  async (t) => {
    const sb = makeSandbox(t);
    writePlan(sb, threeTasks({ version: { stdout: PIN_LINE } }));
    const env = execEnv(sb, {
      SAI_TEAM_CLAUDE_VERSION: PIN,
      SAI_TEAM_BARE: "1",
      SAI_TEAM_AUTH: "api-key",
      SAI_TEAM_ANTHROPIC_API_KEY: KEY,
    });
    assertSafeEnv(env);
    const { id } = createProject(
      {
        goal: "Вымышленный сайт пекарни",
        budget_usd: 5,
        executor: "claude-cli",
      },
      { home: sb.home },
    );
    const result = await withLimit(
      createEngine(id, { home: sb.home, env, mode: "start" }).run(),
      90_000,
    );
    assert.equal(result.status, "done");
    const log = fakeLog(sb).filter((e) => e.event !== "end");
    assert.deepStrictEqual(
      log.map((e) => e.event),
      ["version", ...Array(8).fill("start")],
    );
    const [version, first] = log;
    assert.deepStrictEqual(version.argv, ["--version"]);
    const work = fs.realpathSync(path.join(sb.home, id, "work"));
    assert.equal(fs.realpathSync(version.cwd), work);
    assert.equal(fs.realpathSync(first.cwd), work);
    assert.equal(version.env_names.includes("ANTHROPIC_API_KEY"), false);
    assert.equal(version.env_sha256.ANTHROPIC_API_KEY, undefined);
    for (const name of FOUR) assert.equal(version.env_sha256[name], ONE, name);
    // the task runs do get the key: the mode was on
    assert.equal(first.env_sha256.ANTHROPIC_API_KEY, sha256(KEY));
    assert.equal(
      readProject(id, { home: sb.home }).events.filter(
        (e) => e.type === "RUN_STARTED",
      ).length,
      8,
    );
  },
);

test(
  "BA-3 run-task with the pin and a matching answer: exit 0, one --version call before the task call, both in work/; with the pin unset neither run-task nor the engine calls --version",
  {
    timeout: 120_000,
  },
  async (t) => {
    const sb = makeSandbox(t);
    writePlan(sb, okPlan({ version: { stdout: PIN_LINE } }));
    const p = makeProject(sb);
    const r = runTask(sb, p, { SAI_TEAM_CLAUDE_VERSION: PIN });
    assert.equal(r.status, 0, describeRun(r));
    const log = fakeLog(sb).filter((e) => e.event !== "end");
    assert.deepStrictEqual(
      log.map((e) => e.event),
      ["version", "start"],
    );
    assert.equal(fs.realpathSync(log[0].cwd), fs.realpathSync(p.work));
    assert.equal(fs.realpathSync(log[1].cwd), fs.realpathSync(p.work));
    // unset
    const sb2 = makeSandbox(t);
    writePlan(sb2, okPlan({ version: { stdout: PIN_LINE } }));
    const p2 = makeProject(sb2);
    const r2 = runTask(sb2, p2, {});
    assert.equal(r2.status, 0, describeRun(r2));
    assert.deepStrictEqual(versions(sb2), []);
    assert.equal(fakeStarts(sb2).length, 1);
    const sb3 = makeSandbox(t);
    writePlan(sb3, threeTasks({ version: { stdout: PIN_LINE } }));
    const env3 = execEnv(sb3);
    assertSafeEnv(env3);
    const { id } = createProject(
      {
        goal: "Вымышленный сайт пекарни",
        budget_usd: 5,
        executor: "claude-cli",
      },
      { home: sb3.home },
    );
    const done = await withLimit(
      createEngine(id, { home: sb3.home, env: env3, mode: "start" }).run(),
      90_000,
    );
    assert.equal(done.status, "done");
    assert.deepStrictEqual(versions(sb3), []);
    assert.equal(fakeStarts(sb3).length, 8);
  },
);

const VERSION_REFUSALS = [
  ["a newer version", { stdout: "2.1.4 (Claude Code)\n" }],
  [
    "a longer version that starts with the pin",
    { stdout: "2.1.30 (Claude Code)\n" },
  ],
  ["an empty answer", {}],
  ["exit code 1 after the pin", { stdout: PIN_LINE, exit: 1 }],
  // ISS-0163 (b2): the first word is the pin, then a byte that is not UTF-8
  [
    "the pin followed by an invalid UTF-8 byte",
    { stdout: PIN_LINE, stdout_hex: "ff" },
  ],
  ["the pin and 5 000 bytes on stdout", { stdout: PIN_LINE, bytes: 5000 }],
  [
    "the pin and 5 000 bytes on stderr",
    { stdout: PIN_LINE, stderr_bytes: 5000 },
  ],
];
const PINNED = { SAI_TEAM_CLAUDE_VERSION: PIN };
const VERSION = "SAI_TEAM_CLAUDE_VERSION";

// The --version entries of the log, none of them a start; returns them.
function onlyVersionCalls(sb, label) {
  const log = fakeLog(sb).filter((e) => e.event !== "end");
  assert.ok(log.length >= 1, `${label}: no --version call`);
  assert.deepStrictEqual(
    [...new Set(log.map((e) => e.event))],
    ["version"],
    label,
  );
  return log;
}

test(
  "BA-3 an engine start whose answer to --version is another version, 2.1.30 for the pin 2.1.3, empty, exit 1, or beyond the byte bound on stdout or stderr ends with E_CONFIG naming SAI_TEAM_CLAUDE_VERSION; no task call; events.jsonl the same",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const [label, version] of VERSION_REFUSALS) {
      const { sb } = await refusedEngine(t, PINNED, VERSION, label, {
        plan: threeTasks({ version }),
      });
      assert.equal(onlyVersionCalls(sb, label).length, 1, label);
    }
    // SAI_TEAM_CLAUDE_BIN names a missing file: the call cannot start
    const missing = path.join(FIXTURES, "missing-claude-version");
    await refusedEngine(
      t,
      { ...PINNED, SAI_TEAM_CLAUDE_BIN: missing },
      VERSION,
      "a missing file",
    );
  },
);

test(
  "BA-3 run-task whose answer to --version is another version, empty, exit 1, or beyond the byte bound, or whose binary is missing: exit 2 with one plain line naming SAI_TEAM_CLAUDE_VERSION, no task call, events.jsonl the same",
  {
    timeout: 120_000,
  },
  (t) => {
    for (const [label, version] of VERSION_REFUSALS) {
      const sb = makeSandbox(t);
      writePlan(sb, okPlan({ version }));
      const p = makeProject(sb);
      const before = sha(p.events);
      const r = runTask(sb, p, PINNED);
      assert.equal(r.status, 2, `${label}: ${describeRun(r)}`);
      assertOneLine(r, VERSION, label);
      assert.equal(onlyVersionCalls(sb, label).length, 1, label);
      assert.equal(sha(p.events), before, label);
      assert.equal(fs.existsSync(path.join(p.dir, "writer.lock")), false);
    }
    refusedRunTask(
      t,
      {
        ...PINNED,
        SAI_TEAM_CLAUDE_BIN: path.join(FIXTURES, "missing-claude-version"),
      },
      VERSION,
      "a missing file",
    );
  },
);

test(
  "BA-3 a --version call that does not answer in time is refused by the time bound for run-task and for an engine start, and its process is gone",
  {
    timeout: 120_000,
  },
  async (t) => {
    // run-task
    const sb = makeSandbox(t);
    writePlan(sb, okPlan({ version: { stdout: PIN_LINE, hang: true } }));
    const p = makeProject(sb);
    const before = sha(p.events);
    const t0 = Date.now();
    const r = runTask(sb, p, PINNED);
    const took = Date.now() - t0;
    assert.equal(r.status, 2, describeRun(r));
    assertOneLine(r, VERSION, "run-task hang");
    assert.ok(took >= 4500 && took < 15_000, `run-task took ${took} ms`);
    assert.equal(sha(p.events), before);
    const [call] = onlyVersionCalls(sb, "run-task hang");
    assert.ok(await waitUntil(() => !pidAlive(call.pid), 3000), "still alive");
    // engine
    const t1 = Date.now();
    const e = await refusedEngine(t, PINNED, VERSION, "engine hang", {
      plan: threeTasks({ version: { stdout: PIN_LINE, hang: true } }),
    });
    const took2 = Date.now() - t1;
    assert.ok(took2 >= 4500 && took2 < 15_000, `the engine took ${took2} ms`);
    const [call2] = onlyVersionCalls(e.sb, "engine hang");
    assert.ok(await waitUntil(() => !pidAlive(call2.pid), 3000), "still alive");
  },
);

test(
  "BA-3 a project with a planted stale lock and a version mismatch: refused before the lock is touched (no LOCK_STALE_REMOVED, the lock byte for byte), for an engine start and for run-task",
  {
    timeout: 120_000,
  },
  async (t) => {
    const dead = deadPid();
    const plant = (dir) =>
      fs.writeFileSync(
        path.join(dir, "writer.lock"),
        `${JSON.stringify({ pid: dead, since: "2026-10-06T08:00:00.000Z" })}\n`,
        { mode: 0o600 },
      );
    const e = await refusedEngine(t, PINNED, VERSION, "engine, stale lock", {
      plant,
      plan: threeTasks({ version: { stdout: "2.1.4 (Claude Code)\n" } }),
    });
    assert.equal(
      readProject(path.basename(e.dir), { home: e.sb.home }).events.some(
        (x) => x.type === "LOCK_STALE_REMOVED",
      ),
      false,
    );
    const sb = makeSandbox(t);
    writePlan(sb, okPlan({ version: { stdout: "2.1.4 (Claude Code)\n" } }));
    const p = makeProject(sb);
    plant(p.dir);
    const lock = fs.readFileSync(path.join(p.dir, "writer.lock"));
    const before = sha(p.events);
    const r = runTask(sb, p, PINNED);
    assert.equal(r.status, 2, describeRun(r));
    assertOneLine(r, VERSION, "run-task, stale lock");
    assert.equal(sha(p.events), before);
    assert.deepStrictEqual(
      fs.readFileSync(path.join(p.dir, "writer.lock")),
      lock,
    );
  },
);

test(
  "BA-3 the pins 2.1, v2.1.3, «2.1.3 », 02.1.3 and an empty text are E_CONFIG naming SAI_TEAM_CLAUDE_VERSION before any process; 0.0.0 and 123456.0.1 are taken",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const pin of ["2.1", "v2.1.3", "2.1.3 ", "02.1.3", "2.1.3.4", ""]) {
      const over = { SAI_TEAM_CLAUDE_VERSION: pin };
      refusedRunTask(t, over, VERSION, JSON.stringify(pin));
      await refusedEngine(t, over, VERSION, JSON.stringify(pin));
    }
    for (const pin of ["0.0.0", "123456.0.1", PIN]) {
      assert.equal(
        readConfig({ SAI_TEAM_CLAUDE_VERSION: pin }).claudeVersion,
        pin,
      );
    }
    assert.equal(readConfig({}).claudeVersion, null);
  },
);

test("BA-3 under io.platform win32 check() and checkVersion() throw E_PLATFORM first and the fake records nothing (PLT-12 unchanged)", async (t) => {
  const sb = makeSandbox(t);
  writePlan(sb, okPlan({ version: { stdout: PIN_LINE } }));
  const p = makeProject(sb);
  const env = execEnv(sb, PINNED);
  assertSafeEnv(env);
  const io = { env, config: readConfig(env), platform: "win32" };
  const request = requestFor(sb, p.id);
  assert.throws(
    () => check(request, io),
    (err) => err.code === "E_PLATFORM",
  );
  await assert.rejects(
    () => withLimit(checkVersion(request, io)),
    (err) => err.code === "E_PLATFORM",
  );
  assert.deepStrictEqual(fakeLog(sb), []);
});

// The version call alone (a project in the request, decisions/0144 Addition 4).
async function versionCall(t, version) {
  const sb = makeSandbox(t);
  writePlan(sb, okPlan({ version }));
  const p = makeProject(sb);
  const env = execEnv(sb, PINNED);
  assertSafeEnv(env);
  const request = {
    project: { executor: "claude-cli", budget_usd: 1 },
    limits: { work_dir: p.work },
  };
  const t0 = Date.now();
  let error = null;
  try {
    await withLimit(checkVersion(request, { env, config: readConfig(env) }));
  } catch (err) {
    error = err;
  }
  return { sb, error, ms: Date.now() - t0 };
}

test(
  "BA-3 the byte bound counts stdout and stderr together: 4 096 bytes in all are taken, 4 097 are refused, on stdout and on stderr; the answer always begins with the exact pin line",
  {
    timeout: 120_000,
  },
  async (t) => {
    const rest = (total) => total - Buffer.byteLength(PIN_LINE);
    const cases = [
      ["4 096 on stdout", { stdout: PIN_LINE, bytes: rest(4096) }, true],
      ["4 097 on stdout", { stdout: PIN_LINE, bytes: rest(4097) }, false],
      [
        "4 096 with stderr",
        { stdout: PIN_LINE, stderr_bytes: rest(4096) },
        true,
      ],
      [
        "4 097 with stderr",
        { stdout: PIN_LINE, stderr_bytes: rest(4097) },
        false,
      ],
      [
        "4 097 over both",
        { stdout: PIN_LINE, bytes: 2000, stderr_bytes: rest(4097) - 2000 },
        false,
      ],
      ["the pin line alone", { stdout: PIN_LINE }, true],
      ["the pin and a space", { stdout: ` \n${PIN} build` }, true],
    ];
    for (const [label, version, taken] of cases) {
      const { sb, error } = await versionCall(t, version);
      assert.equal(onlyVersionCalls(sb, label).length, 1, label);
      if (taken) {
        assert.equal(error, null, `${label}: ${error?.message}`);
      } else {
        assert.ok(error instanceof TeamError, `${label}: ${error}`);
        assert.equal(error.code, "E_CONFIG", label);
        assert.ok(error.message.endsWith(` ${VERSION}`), label);
      }
    }
  },
);

test(
  "BA-3 the text on stderr is never part of the answer: the pin line on stderr only (stdout empty or a blank line) is E_CONFIG naming SAI_TEAM_CLAUDE_VERSION; the pin line on stdout with a warning text on stderr is taken",
  {
    timeout: 120_000,
  },
  async (t) => {
    const cases = [
      ["the pin on stderr, stdout empty", { stderr: PIN_LINE }, false],
      [
        "the pin on stderr, a blank line on stdout",
        { stdout: "\n", stderr: PIN_LINE },
        false,
      ],
      [
        "the pin on stderr before a warning, stdout empty",
        { stderr: `${PIN_LINE}предупреждение: вымышленное\n` },
        false,
      ],
      [
        "the pin on stdout, a warning on stderr",
        { stdout: PIN_LINE, stderr: "предупреждение: вымышленное\n" },
        true,
      ],
    ];
    for (const [label, version, taken] of cases) {
      const { sb, error } = await versionCall(t, version);
      assert.equal(onlyVersionCalls(sb, label).length, 1, label);
      if (taken) {
        assert.equal(error, null, `${label}: ${error?.message}`);
      } else {
        assert.ok(error instanceof TeamError, `${label}: ${error}`);
        assert.equal(error.code, "E_CONFIG", label);
        assert.ok(error.message.endsWith(` ${VERSION}`), label);
      }
    }
  },
);

test(
  "BA-3 an answer beyond the byte bound followed by a hang, on stdout and on stderr, is refused at the bound in less than 2 000 ms, and the version process is gone",
  {
    timeout: 120_000,
  },
  async (t) => {
    for (const [label, version] of [
      ["stdout", { stdout: PIN_LINE, bytes: 5000, hang: true }],
      ["stderr", { stdout: PIN_LINE, stderr_bytes: 5000, hang: true }],
    ]) {
      const { sb, error, ms } = await versionCall(t, version);
      assert.ok(error instanceof TeamError, `${label}: ${error}`);
      assert.equal(error.code, "E_CONFIG", label);
      assert.ok(ms < 2000, `${label}: refused after ${ms} ms`);
      const [call] = onlyVersionCalls(sb, label);
      assert.ok(
        await waitUntil(() => !pidAlive(call.pid), 1500),
        `${label}: the version process is alive`,
      );
    }
  },
);

test("BA-3 one place starts a process: `child_process` is named on exactly one line of tools/src/team, in executors/claude-cli.js, and `cp.spawn` on exactly one line (REQ-010 criterion 4)", () => {
  const lines = (re) => {
    const out = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir).sort()) {
        const abs = path.join(dir, name);
        if (fs.statSync(abs).isDirectory()) walk(abs);
        else if (name.endsWith(".js")) {
          fs.readFileSync(abs, "utf8")
            .split("\n")
            .forEach((line, i) => {
              if (re.test(line)) {
                out.push(`${path.relative(TEAM_SRC, abs)}:${i + 1}`);
              }
            });
        }
      }
    };
    walk(TEAM_SRC);
    return out;
  };
  const cpLines = lines(/child_process/u);
  assert.equal(cpLines.length, 1, cpLines.join(", "));
  assert.ok(
    cpLines[0].startsWith(`${path.join("executors", "claude-cli.js")}:`),
    cpLines[0],
  );
  const spawnLines = lines(/cp[.]spawn/u);
  assert.equal(spawnLines.length, 1, spawnLines.join(", "));
});
