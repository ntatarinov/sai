import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { readWorkerConfig } from "../../worker/config.js";
import { WorkerError } from "../../worker/errors.js";
import { HANDLERS } from "../../worker/jobs/registry.js";
import {
  getProvider,
  PROVIDER_OF_MODE,
} from "../../worker/providers/registry.js";
import {
  CHECKS,
  NODE_FLOOR,
  runStartChecks,
} from "../../worker/start-checks.js";
import { APP, childEnv } from "../fixtures/helpers.js";
import { captureStdio, HOME, PLANTED } from "../fixtures/worker/kit.js";

// REQ-119 criterion 1 (the code design M2WORK, 4.10.2, 4.10.3 and 7.2; decisions/0142 Additions 1 and 7): the
// configuration and the start checks of app/worker/start-checks.js with every effect injected (the Node version,
// the platform, the uid, the environment, an in-memory file system, the guard install, the fetch of the first
// claim). Each refusal is one line `sai-worker: refused: <check>: <reason>` naming the check and the variable,
// never a value, and no request reaches the app before the last check. WSC-4 runs the real entry worker/main.js
// as a child (on Linux and macOS: the platform check refuses win32 first) for the line on stderr and the exit 2.

const TOKEN_FILE = "/run/secrets/sai/worker_token";
const KEY_FILE = "/run/secrets/sai/anthropic_api_key";

const dirStat = (mode = 0o700, uid = 1000) => ({
  isDirectory: () => true,
  isFile: () => false,
  isSymbolicLink: () => false,
  mode: 0o40000 | mode,
  uid,
  size: 4096,
});
const fileStat = (size, mode = 0o600, uid = 1000) => ({
  isDirectory: () => false,
  isFile: () => true,
  isSymbolicLink: () => false,
  mode: 0o100000 | mode,
  uid,
  size,
});
const linkStat = () => ({
  isDirectory: () => false,
  isFile: () => false,
  isSymbolicLink: () => true,
  mode: 0o120777,
  uid: 1000,
  size: 20,
});

/**
 * An in-memory file system of the start: a name maps to a stat, or to [stat, text]; null or absent is ENOENT
 * (with a planted path in the error's message), "EACCES" an error of access.
 * @param {Record<string, any>} [over]
 */
function startFs(over = {}) {
  /** @type {Record<string, any>} */
  const names = {
    [HOME]: dirStat(),
    [TOKEN_FILE]: [fileStat(PLANTED.token.length + 1), `${PLANTED.token}\n`],
    [KEY_FILE]: [fileStat(PLANTED.key.length), PLANTED.key],
    ...over,
  };
  return {
    lstat: async (/** @type {string} */ p) => {
      const v = names[p];
      if (v === undefined || v === null)
        throw Object.assign(new Error(`ENOENT planted-path ${p}`), {
          code: "ENOENT",
        });
      if (v === "EACCES")
        throw Object.assign(new Error("EACCES planted-path"), {
          code: "EACCES",
        });
      return Array.isArray(v) ? v[0] : v;
    },
    readFile: async (/** @type {string} */ p) =>
      Buffer.from(Array.isArray(names[p]) ? names[p][1] : ""),
  };
}

const ENV = Object.freeze({
  SAI_APP_URL: "https://sai.example",
  SAI_WORKER_MODE: "fake",
  SAI_WORKER_HOME: HOME,
  SAI_WORKER_TOKEN_FILE: TOKEN_FILE,
});
const API_ENV = Object.freeze({
  ...ENV,
  SAI_WORKER_MODE: "api",
  SAI_ANTHROPIC_API_KEY_FILE: KEY_FILE,
  SAI_MODEL: "claude-sonnet-5-5",
});

/**
 * Runs the start checks with the options of a row; records the requests of the first claim.
 * @param {{ node?: string, platform?: string, env?: Record<string, string>, fs?: any, installGuard?: any, claim?: Array<() => Response | Promise<Response>>, handlers?: typeof HANDLERS }} [o]
 */
async function start(o = {}) {
  /** @type {{ url: string, init: any }[]} */
  const calls = [];
  /** @type {number[]} */
  const waits = [];
  /** @type {any[]} */
  const logs = [];
  /** @type {any} */
  let ready = null;
  const answers = [
    ...(o.claim ?? [
      () =>
        new Response(null, {
          status: 204,
          headers: { "Sai-Next-Poll-Ms": "30000" },
        }),
    ]),
  ];
  const line = await runStartChecks({
    nodeVersion: o.node ?? "22.23.4",
    platform: o.platform ?? "linux",
    uid: 1000,
    env: o.env ?? { ...ENV },
    fs: o.fs ?? startFs(),
    getProvider,
    providerOfMode: PROVIDER_OF_MODE,
    installGuard: o.installGuard ?? (async () => "a".repeat(64)),
    fetch: /** @type {any} */ (
      async (/** @type {string} */ url, /** @type {any} */ init) => {
        calls.push({ url, init });
        const next = answers.length > 1 ? answers.shift() : answers[0];
        return /** @type {() => Response} */ (next)();
      }
    ),
    sleep: async (/** @type {number} */ ms) => {
      waits.push(ms);
    },
    log: (entry) => logs.push(entry),
    onReady: (facts) => {
      ready = facts;
    },
    handlers: o.handlers,
  });
  return { line, calls, waits, logs, ready };
}

const answer =
  (/** @type {number} */ status, /** @type {string} */ code) => () =>
    new Response(JSON.stringify({ error: code }), {
      status,
      headers: { "content-type": "application/json" },
    });

const guardRefusal = (/** @type {string} */ reason) => async () => {
  throw new WorkerError("E_START", `the guard install was refused: ${reason}`, {
    reason,
  });
};

/** [label, options, the check named by the line, the requests the fetch records] */
const ROWS = [
  ["Node 22.23.3", { node: "22.23.3" }, "node"],
  ["Node 24.0.0 (the floor is on the 22 line)", { node: "24.0.0" }, "node"],
  ["Node 22.22.9", { node: "22.22.9" }, "node"],
  ["platform win32", { platform: "win32" }, "platform"],
  [
    "mode owner-local",
    { env: { ...ENV, SAI_WORKER_MODE: "owner-local" } },
    "config",
  ],
  [
    "mode subscription",
    { env: { ...ENV, SAI_WORKER_MODE: "subscription" } },
    "config",
  ],
  ["mode empty", { env: { ...ENV, SAI_WORKER_MODE: "" } }, "config"],
  [
    "SAI_APP_URL http://example.test",
    { env: { ...ENV, SAI_APP_URL: "http://example.test" } },
    "config",
  ],
  [
    "SAI_APP_URL http://127.0.0.1:1 without NODE_ENV=test",
    { env: { ...ENV, SAI_APP_URL: "http://127.0.0.1:1" } },
    "config",
  ],
  [
    "SAI_APP_URL http://localhost:1 with NODE_ENV=test",
    { env: { ...ENV, SAI_APP_URL: "http://localhost:1", NODE_ENV: "test" } },
    "config",
  ],
  [
    "SAI_APP_URL with a path",
    { env: { ...ENV, SAI_APP_URL: "https://sai.example/x" } },
    "config",
  ],
  ["SAI_APP_URL not set", { env: { ...ENV, SAI_APP_URL: "" } }, "config"],
  [
    "a relative home",
    { env: { ...ENV, SAI_WORKER_HOME: "var/lib/sai-worker" } },
    "config",
  ],
  [
    "a home with a .. part",
    { env: { ...ENV, SAI_WORKER_HOME: "/var/lib/../etc" } },
    "config",
  ],
  ["a home of mode 0755", { fs: startFs({ [HOME]: dirStat(0o755) }) }, "home"],
  ["a home of mode 0750", { fs: startFs({ [HOME]: dirStat(0o750) }) }, "home"],
  [
    "a home of another uid",
    { fs: startFs({ [HOME]: dirStat(0o700, 0) }) },
    "home",
  ],
  ["a home that is a link", { fs: startFs({ [HOME]: linkStat() }) }, "home"],
  ["a home that does not exist", { fs: startFs({ [HOME]: null }) }, "home"],
  [
    ".git in the home",
    { fs: startFs({ [`${HOME}/.git`]: dirStat() }) },
    "home",
  ],
  [".git in a parent", { fs: startFs({ "/var/lib/.git": dirStat() }) }, "home"],
  [
    "CLAUDE.md in the home",
    { fs: startFs({ [`${HOME}/CLAUDE.md`]: fileStat(3) }) },
    "home",
  ],
  [
    "CLAUDE.md in a parent",
    { fs: startFs({ "/var/lib/CLAUDE.md": fileStat(3) }) },
    "home",
  ],
  [
    ".mcp.json in the home",
    { fs: startFs({ [`${HOME}/.mcp.json`]: fileStat(3) }) },
    "home",
  ],
  [".mcp.json in /", { fs: startFs({ "/.mcp.json": fileStat(3) }) }, "home"],
  [
    "CLAUDE.local.md in a parent",
    { fs: startFs({ "/var/CLAUDE.local.md": fileStat(3) }) },
    "home",
  ],
  [
    ".claude in the home",
    { fs: startFs({ [`${HOME}/.claude`]: dirStat() }) },
    "home",
  ],
  [
    "a link named CLAUDE.md in a parent",
    { fs: startFs({ "/var/lib/CLAUDE.md": linkStat() }) },
    "home",
  ],
  [
    "a parent that cannot be read",
    { fs: startFs({ "/var/.git": "EACCES" }) },
    "home",
  ],
  [
    "the token file missing",
    { fs: startFs({ [TOKEN_FILE]: null }) },
    "token file",
  ],
  [
    "the token file a link",
    { fs: startFs({ [TOKEN_FILE]: [linkStat(), PLANTED.token] }) },
    "token file",
  ],
  [
    "the token file a folder",
    { fs: startFs({ [TOKEN_FILE]: dirStat(0o700) }) },
    "token file",
  ],
  [
    "the token file empty",
    { fs: startFs({ [TOKEN_FILE]: [fileStat(0), ""] }) },
    "token file",
  ],
  [
    "the token file over 4096 bytes",
    { fs: startFs({ [TOKEN_FILE]: [fileStat(4097), PLANTED.token] }) },
    "token file",
  ],
  ...[0o644, 0o640, 0o604, 0o660, 0o620, 0o602, 0o601, 0o610].map((mode) => [
    `the token file of mode 0${mode.toString(8)}`,
    {
      fs: startFs({ [TOKEN_FILE]: [fileStat(48, mode), `${PLANTED.token}\n`] }),
    },
    "token file",
  ]),
  [
    "the token file not swk_ and 43 signs",
    { fs: startFs({ [TOKEN_FILE]: [fileStat(10), "swk_short\n"] }) },
    "token file",
  ],
  [
    "the token file with 44 signs",
    { fs: startFs({ [TOKEN_FILE]: [fileStat(49), `${PLANTED.token}x\n`] }) },
    "token file",
  ],
  [
    "the token file with two lines",
    { fs: startFs({ [TOKEN_FILE]: [fileStat(49), `${PLANTED.token}\n\n`] }) },
    "token file",
  ],
  [
    "the token file under the home",
    { env: { ...ENV, SAI_WORKER_TOKEN_FILE: `${HOME}/worker_token` } },
    "config",
  ],
  [
    "the token file under a home given with a trailing slash",
    {
      env: {
        ...ENV,
        SAI_WORKER_HOME: `${HOME}/`,
        SAI_WORKER_TOKEN_FILE: `${HOME}/t`,
      },
    },
    "config",
  ],
  [
    "the token file under the home through a ./ part",
    { env: { ...ENV, SAI_WORKER_TOKEN_FILE: "/var/lib/./sai-worker/t" } },
    "config",
  ],
  [
    "the token file the home itself",
    { env: { ...ENV, SAI_WORKER_TOKEN_FILE: HOME } },
    "config",
  ],
  [
    "the key file deeper under the home",
    { env: { ...API_ENV, SAI_ANTHROPIC_API_KEY_FILE: `${HOME}/a/b/key` } },
    "config",
  ],
  ...[
    ["SAI_WORKER_TOKEN", PLANTED.token],
    ["CLAUDE_CODE_OAUTH_TOKEN", PLANTED.token],
    ["ANTHROPIC_API_KEY", PLANTED.key],
    ["ANTHROPIC_AUTH_TOKEN", PLANTED.key],
    ["ANTHROPIC_BASE_URL", "https://planted.example"],
    ["ANTHROPIC_LOG", "debug"],
    ["ANTHROPIC_LOG", ""],
    ["ANTHROPIC_CUSTOM_HEADERS", `X-Planted: ${PLANTED.key}`],
    ["ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE", "full"],
    ["ANTHROPIC_ZZ_TEST", "planted-zz"],
  ].map(([name, value]) => [
    `${name}=${value === "" ? "(empty)" : "…"} set`,
    { env: { ...ENV, [name]: value } },
    "config",
  ]),
  [
    "SAI_WORKER_CONCURRENCY 2",
    { env: { ...ENV, SAI_WORKER_CONCURRENCY: "2" } },
    "config",
  ],
  [
    "SAI_WORKER_IDLE_EXIT_MIN 0",
    { env: { ...ENV, SAI_WORKER_IDLE_EXIT_MIN: "0" } },
    "config",
  ],
  [
    "SAI_WORKER_IDLE_EXIT_MIN 1441",
    { env: { ...ENV, SAI_WORKER_IDLE_EXIT_MIN: "1441" } },
    "config",
  ],
  [
    "SAI_WORKER_IDLE_EXIT_MIN 1.5",
    { env: { ...ENV, SAI_WORKER_IDLE_EXIT_MIN: "1.5" } },
    "config",
  ],
  ...[
    "bin",
    "bin_entries",
    "file",
    "write",
    "logs",
    "quarantine",
    "guard_log",
  ].map((reason) => [
    `the guard install refused: ${reason}`,
    { installGuard: guardRefusal(reason) },
    `guard: ${reason}`,
  ]),
  [
    "a guard install that throws another error (reason write)",
    {
      installGuard: async () => {
        throw new Error(`planted-path ${PLANTED.key}`);
      },
    },
    "guard: write",
  ],
  [
    "mode api without the key file",
    { env: API_ENV, fs: startFs({ [KEY_FILE]: null }) },
    "key file",
  ],
  [
    "mode api with a key file of mode 0640",
    {
      env: API_ENV,
      fs: startFs({
        [KEY_FILE]: [fileStat(PLANTED.key.length, 0o640), PLANTED.key],
      }),
    },
    "key file",
  ],
  [
    "mode api with a key file not of the form sk-ant-",
    { env: API_ENV, fs: startFs({ [KEY_FILE]: [fileStat(10), "nokey12345"] }) },
    "key file",
  ],
  [
    "mode api with SAI_MODEL outside the list",
    { env: { ...API_ENV, SAI_MODEL: "claude-3-opus" } },
    "config",
  ],
  [
    "mode api without SAI_MODEL",
    { env: { ...API_ENV, SAI_MODEL: "" } },
    "config",
  ],
  [
    "mode api without SAI_ANTHROPIC_API_KEY_FILE",
    { env: { ...API_ENV, SAI_ANTHROPIC_API_KEY_FILE: "" } },
    "config",
  ],
  [
    "the first claim answering 401",
    { claim: [answer(401, "auth_required")] },
    "first claim",
    1,
  ],
  [
    "the first claim answering 400",
    { claim: [answer(400, "bad_body")] },
    "first claim",
    1,
  ],
  [
    "the first claim answering 403",
    { claim: [answer(403, "other")] },
    "first claim",
    1,
  ],
  [
    "the first claim answering 404",
    { claim: [answer(404, "not_found")] },
    "first claim",
    1,
  ],
];

/** Whether a text holds a planted value or a stack. */
const leaks = (/** @type {string} */ text) =>
  [
    PLANTED.token,
    PLANTED.key,
    "plantedTok",
    "plantedKey",
    "planted-path",
    "planted.example",
    "planted-zz",
    "X-Planted",
  ].some((v) => text.includes(v)) || /\n|\bat .*\(|Error:/.test(text);

test("WSC-1 each refused start answers exactly one plain line «sai-worker: refused: <check>: …» with no stack, no value and no request to the app (the first-claim rows: the one claim itself)", async () => {
  assert.equal(ROWS.length, 82);
  for (const [label, o, check, requests = 0] of /** @type {any[]} */ (ROWS)) {
    const r = await start(o);
    assert.equal(typeof r.line, "string", label);
    assert.match(r.line, /^sai-worker: refused: [^\n]+$/, label);
    assert.ok(
      r.line.startsWith(`sai-worker: refused: ${check}`),
      `${label}: ${r.line}`,
    );
    assert.ok(!leaks(r.line), `${label}: ${r.line}`);
    assert.equal(r.calls.length, requests, `${label}: requests`);
    assert.equal(r.ready, null, label);
  }
  // The refused variable is named; with several, the first in sorted order.
  const named = await start({
    env: { ...ENV, ANTHROPIC_LOG: "debug", SAI_WORKER_TOKEN: PLANTED.token },
  });
  assert.ok(named.line?.includes("ANTHROPIC_LOG"), named.line ?? "");
  assert.ok(!named.line?.includes("SAI_WORKER_TOKEN"));
  const first400 = await start({ claim: [answer(400, "bad_body")] });
  assert.equal(first400.line, "sai-worker: refused: first claim: 400");
  const guard = await start({ installGuard: guardRefusal("bin_entries") });
  assert.equal(guard.line, "sai-worker: refused: guard: bin_entries");
});

test("WSC-2 with the planted token and key in the secret files and in refused variables, no refusal line, log entry, stdout or stderr write holds either", async () => {
  /** @type {string[]} */
  const seen = [];
  // Every write to stdout and stderr is captured; under node --test only the runner's own frames to its parent are
  // kept apart (runnerFrames of the kit), and they are searched too.
  const { text: written, frames } = await captureStdio(async () => {
    for (const [, o] of /** @type {any[]} */ (ROWS)) {
      const r = await start(o);
      seen.push(String(r.line), JSON.stringify(r.logs));
    }
    const ok = await start({ env: { ...API_ENV } });
    seen.push(
      JSON.stringify(ok.logs),
      JSON.stringify(ok.calls.map((c) => c.init.body)),
    );
    const slow = await start({
      claim: [
        answer(503, "db_unavailable"),
        answer(429, "rate_limited"),
        () => new Response(null, { status: 204 }),
      ],
    });
    seen.push(JSON.stringify(slow.logs));
  });
  const all = [...seen, ...written, JSON.stringify(frames)].join("\n");
  for (const v of [PLANTED.token, PLANTED.key, "plantedTok", "plantedKey"])
    assert.ok(!all.includes(v), v);
});

test("WSC-3 a start with every check passing makes exactly one claim, with the token only in the Authorization header, and hands the facts to the loop", async () => {
  const r = await start();
  assert.equal(r.line, null);
  assert.equal(r.calls.length, 1);
  const [{ url, init }] = r.calls;
  assert.equal(url, "https://sai.example/api/worker/claim");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers.authorization, `Bearer ${PLANTED.token}`);
  assert.deepEqual(JSON.parse(init.body), {
    version: "m3.3",
    kinds: ["interview_turn", "spec_draft"],
  });
  assert.ok(!init.body.includes(PLANTED.token));
  assert.equal(r.ready.token, PLANTED.token);
  assert.equal(r.ready.guardSha256, "a".repeat(64));
  assert.equal(r.ready.firstClaim.status, 204);
  assert.equal(r.ready.firstClaim.nextPollMs, 30000);
  assert.equal(r.ready.provider.mode, "fake");
  const api = await start({ env: { ...API_ENV } });
  assert.equal(api.line, null);
  assert.equal(api.calls.length, 1);
  assert.deepEqual(JSON.parse(api.calls[0].init.body), {
    version: "m3.3",
    kinds: ["interview_turn", "spec_draft"],
  });
  assert.equal(api.ready.providerConfig.apiKey, PLANTED.key);
  assert.equal(api.ready.providerConfig.model, "claude-sonnet-5-5");
  assert.ok(!JSON.stringify(api.calls[0].init).includes(PLANTED.key));
  // The secret files may stand in a sibling folder of the home; the 0400 mode passes too.
  const sibling = await start({
    env: { ...ENV, SAI_WORKER_TOKEN_FILE: `${HOME}-secrets/worker_token` },
    fs: startFs({
      [`${HOME}-secrets/worker_token`]: [
        fileStat(48, 0o400),
        `${PLANTED.token}\n`,
      ],
    }),
  });
  assert.equal(sibling.line, null);
  assert.equal(sibling.calls.length, 1);
  const local = await start({
    env: { ...ENV, SAI_APP_URL: "http://127.0.0.1:8080", NODE_ENV: "test" },
  });
  assert.equal(local.line, null);
  assert.equal(local.calls[0].url, "http://127.0.0.1:8080/api/worker/claim");
  assert.deepEqual(CHECKS, [
    "node",
    "platform",
    "config",
    "home",
    "token file",
    "key file",
    "provider",
    "guard",
    "first claim",
  ]);
  assert.equal(NODE_FLOOR, "22.23.4");
  const later = await start({ node: "22.24.0" });
  assert.equal(later.line, null);
});

test("WSC-4 the entry worker/main.js prints a refused start as exactly one line on stderr, nothing on stdout, exit 2, naming the variable and never its value (POSIX: the child runs on linux or darwin)", () => {
  const base = {
    SAI_APP_URL: "https://sai.example",
    SAI_WORKER_MODE: "fake",
    SAI_WORKER_HOME: HOME,
    SAI_WORKER_TOKEN_FILE: TOKEN_FILE,
  };
  const rows = [
    [{ ...base, SAI_WORKER_TOKEN: PLANTED.token }, "SAI_WORKER_TOKEN"],
    [{ ...base, ANTHROPIC_API_KEY: PLANTED.key }, "ANTHROPIC_API_KEY"],
    [{ ...base, ANTHROPIC_LOG: "debug" }, "ANTHROPIC_LOG"],
    [
      { ...base, ANTHROPIC_CUSTOM_HEADERS: `X-Planted: ${PLANTED.key}` },
      "ANTHROPIC_CUSTOM_HEADERS",
    ],
    [{ ...base, SAI_WORKER_MODE: "owner-local" }, "SAI_WORKER_MODE"],
    [{ ...base, SAI_APP_URL: "http://example.test" }, "SAI_APP_URL"],
  ];
  for (const [env, name] of rows) {
    const r = spawnSync(process.execPath, ["worker/main.js"], {
      cwd: APP,
      env: childEnv(env),
      encoding: "utf8",
      timeout: 20000,
    });
    assert.equal(r.status, 2, `${name}: ${r.stderr}`);
    assert.equal(r.stdout, "", name);
    assert.match(r.stderr, /^sai-worker: refused: config: [^\n]+\n$/, name);
    assert.ok(r.stderr.includes(name), name);
    assert.ok(!leaks(r.stderr.trimEnd()), `${name}: ${r.stderr}`);
  }
});

test("WSC-5 the configuration: http://127.0.0.1:<port> only with NODE_ENV=test, allowFake only with ALLOW_FAKE=1 and NODE_ENV=test, an empty value as not set, the idle default 60 and its bounds, secrets outside the home", () => {
  const c = readWorkerConfig({ ...ENV });
  assert.deepEqual(
    { ...c },
    {
      appUrl: "https://sai.example",
      mode: "fake",
      home: HOME,
      tokenFile: TOKEN_FILE,
      keyFile: null,
      model: null,
      idleExitMin: 60,
      allowFake: false,
      test: false,
    },
  );
  assert.ok(Object.isFrozen(c));
  assert.equal(
    readWorkerConfig({ ...ENV, ALLOW_FAKE: "1", NODE_ENV: "test" }).allowFake,
    true,
  );
  assert.equal(
    readWorkerConfig({ ...ENV, ALLOW_FAKE: "1", NODE_ENV: "production" })
      .allowFake,
    false,
  );
  assert.equal(readWorkerConfig({ ...ENV, ALLOW_FAKE: "1" }).allowFake, false);
  assert.equal(
    readWorkerConfig({ ...ENV, ALLOW_FAKE: "true", NODE_ENV: "test" })
      .allowFake,
    false,
  );
  assert.equal(
    readWorkerConfig({
      ...ENV,
      SAI_APP_URL: "http://127.0.0.1:8080",
      NODE_ENV: "test",
    }).appUrl,
    "http://127.0.0.1:8080",
  );
  assert.equal(
    readWorkerConfig({ ...ENV, SAI_WORKER_IDLE_EXIT_MIN: "1440" }).idleExitMin,
    1440,
  );
  assert.equal(
    readWorkerConfig({ ...ENV, SAI_WORKER_IDLE_EXIT_MIN: "1" }).idleExitMin,
    1,
  );
  assert.equal(
    readWorkerConfig({ ...ENV, SAI_WORKER_IDLE_EXIT_MIN: "" }).idleExitMin,
    60,
  );
  assert.equal(
    readWorkerConfig({ ...ENV, SAI_WORKER_CONCURRENCY: "1" }).mode,
    "fake",
  );
  assert.equal(
    readWorkerConfig({ ...ENV, SAI_MODEL: "", SAI_WORKER_CONCURRENCY: "" })
      .model,
    null,
  );
  const api = readWorkerConfig({ ...API_ENV });
  assert.equal(api.keyFile, KEY_FILE);
  assert.equal(api.model, "claude-sonnet-5-5");
  assert.equal(
    readWorkerConfig({ ...API_ENV, SAI_MODEL: "claude-opus-5-5" }).model,
    "claude-opus-5-5",
  );
  // fake ignores the key file and the model
  assert.equal(
    readWorkerConfig({
      ...ENV,
      SAI_MODEL: "claude-3-opus",
      SAI_ANTHROPIC_API_KEY_FILE: `${HOME}/k`,
    }).keyFile,
    null,
  );
  assert.equal(
    readWorkerConfig({ ...ENV, SAI_WORKER_TOKEN_FILE: `${HOME}-secrets/t` })
      .tokenFile,
    `${HOME}-secrets/t`,
  );
  for (const bad of [
    { ...ENV, SAI_WORKER_TOKEN_FILE: `${HOME}/t` },
    { ...ENV, SAI_WORKER_TOKEN_FILE: `${HOME}//t` },
    { ...ENV, SAI_WORKER_TOKEN_FILE: "/var/lib/sai-worker/./t" },
    {
      ...ENV,
      SAI_WORKER_HOME: "/var/lib/sai-worker/.",
      SAI_WORKER_TOKEN_FILE: `${HOME}/t`,
    },
    { ...API_ENV, SAI_ANTHROPIC_API_KEY_FILE: `${HOME}/key` },
  ]) {
    assert.throws(
      () => readWorkerConfig(bad),
      (e) =>
        e instanceof WorkerError &&
        e.code === "E_CONFIG" &&
        e.message.includes("SAI_WORKER_HOME"),
    );
  }
});

test("WSC-6 a first claim answering 429, a 5xx or no answer is waited out (Retry-After, then the backoff 2 s, 4 s …) and claimed again; a stop during the wait ends the start without a refusal", async () => {
  const r = await start({
    claim: [
      () =>
        new Response(JSON.stringify({ error: "rate_limited" }), {
          status: 429,
          headers: { "retry-after": "3" },
        }),
      answer(503, "db_unavailable"),
      () => Promise.reject(new TypeError("fetch failed")),
      () =>
        new Response(null, {
          status: 204,
          headers: { "Sai-Next-Poll-Ms": "3000" },
        }),
    ],
  });
  assert.equal(r.line, null);
  assert.equal(r.calls.length, 4);
  assert.deepEqual(r.waits, [3000, 2000, 4000]);
  assert.deepEqual(
    r.logs.map((l) => [l.event, l.code, l.status]),
    [
      ["backoff", "rate_limited", 429],
      ["backoff", "db_unavailable", 503],
      ["backoff", "network", 0],
    ],
  );
  assert.equal(r.ready.firstClaim.nextPollMs, 3000);
  const stopper = new AbortController();
  let calls = 0;
  const line = await runStartChecks({
    nodeVersion: "22.23.4",
    platform: "linux",
    uid: 1000,
    env: { ...ENV },
    fs: startFs(),
    getProvider,
    providerOfMode: PROVIDER_OF_MODE,
    installGuard: async () => "a".repeat(64),
    fetch: /** @type {any} */ (
      async () => {
        calls += 1;
        return new Response(null, { status: 503 });
      }
    ),
    sleep: async () => {
      stopper.abort();
    },
    stopSignal: stopper.signal,
    onReady: () => {
      throw new Error("no facts after a stop");
    },
  });
  assert.equal(line, null);
  assert.equal(calls, 1);
});

// REQ-124 criterion 1 (the code design M3BUILD, 4.2): the first claim of the start checks names the kinds of the
// job handlers too.

test("WSC-7 with the job handlers the first claim names build once, after the provider's kinds, in mode fake and in mode api", async () => {
  for (const env of [ENV, API_ENV]) {
    const r = await start({ env: { ...env }, handlers: HANDLERS });
    assert.equal(r.line, null, env.SAI_WORKER_MODE);
    assert.equal(r.calls.length, 1, env.SAI_WORKER_MODE);
    assert.deepEqual(
      JSON.parse(r.calls[0].init.body),
      { version: "m3.3", kinds: ["interview_turn", "spec_draft", "build"] },
      env.SAI_WORKER_MODE,
    );
  }
});
