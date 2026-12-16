import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { BUILD_REASONS } from "../../public/shared/ai/build-limits.js";
import { NOT_RETRYABLE } from "../../public/shared/ai/limits.js";
import { specSha256 } from "../../public/shared/spec/canonical.js";
import { installGuard } from "../../worker/guard/claude-guard.js";
import { handlerDeps } from "../../worker/handler-deps.js";
import { createBuildHandler } from "../../worker/jobs/build.js";
import { HANDLERS } from "../../worker/jobs/registry.js";
import { APP, tempDir } from "../fixtures/helpers.js";

// REQ-124 (the code design M3BUILD, 4.6 and section 7): the handler of the job kind build. The expected answers are
// literals of the tests.

const ORG = "3f9a1c2e-7b4d-4a6f-9c1b-8e2d5a7f0b3c";

/** The ТЗ body of the worker's scripted draft, in ru. */
const BODY = JSON.parse(
  fs.readFileSync(
    path.join(APP, "worker", "fixtures", "ai", "scripted-spec-draft.json"),
    "utf8",
  ),
).ru;

/** A good payload of build, with overrides. @param {Record<string, unknown>} [o] */
const buildPayload = async (o = {}) => ({
  org_id: ORG,
  start: "start",
  version: 1,
  sha256: await specSha256(BODY),
  body: structuredClone(BODY),
  ceiling_cents: 100,
  run_cap_cents: 50,
  ...o,
});

/** Every outcome a handler answered in this file. */
const outcomes = [];

/**
 * Runs a handler on a job of build with the context of a worker whose home is `home` and where nothing stands in the
 * way.
 * @param {ReturnType<typeof createBuildHandler>} handler
 * @param {string} home
 * @param {Record<string, unknown>} payload
 */
async function run(handler, home, payload) {
  const ok = async () => ({ kind: "ok", status: 200, body: {} });
  const outcome = await handler.run(
    {
      id: "0f0f0f0f-0000-4000-8000-000000000001",
      kind: "build",
      org_kind: "owner",
      attempt: 1,
      payload,
    },
    /** @type {any} */ ({
      signal: new AbortController().signal,
      config: { home, mode: "fake" },
      providerConfig: { mode: "fake", model: null, apiKey: null },
      env: {},
      clock: () => Date.UTC(2026, 11, 16, 9, 0, 0),
      timers: { sleep: async () => {} },
      log: { line: () => {} },
      view: () => ({ stopFile: false, stopping: false, failingForMs: 0 }),
      verifyGuardSync: () => null,
      send: { events: ok, file: ok, artifact: ok },
      spend: ok,
      keepSpend: () => {},
    }),
  );
  outcomes.push(outcome);
  return outcome;
}

/** Every name under a folder, sorted. @param {string} dir */
const namesUnder = (dir) =>
  fs.readdirSync(dir, { recursive: true }).map(String).sort();

test("BH-2 a payload that is not of its form is failed invalid_input, a body whose sha256 is not the named one spec_tampered and not retried, and neither touches the home", async (t) => {
  const home = tempDir(t);
  fs.mkdirSync(path.join(home, "logs"), { mode: 0o700 });
  const before = namesUnder(home);
  // The core is not there in this case: a step that reached it would answer another category.
  const handler = createBuildHandler({
    loadCore: async () => {
      throw new Error("no core in this case");
    },
  });
  const good = await buildPayload();
  const flipped = `${good.sha256.slice(0, -1)}${good.sha256.endsWith("0") ? "1" : "0"}`;
  assert.ok(NOT_RETRYABLE.includes("spec_tampered"));
  /** @type {Array<[string, Record<string, unknown>, string, string]>} name, payload, category, reason */
  const cases = [
    ["one digit", { sha256: flipped }, "spec_tampered", "sha_mismatch"],
    [
      "another body",
      { body: { ...structuredClone(BODY), title: "Another title" } },
      "spec_tampered",
      "sha_mismatch",
    ],
    ["an unknown key", { extra: 1 }, "invalid_input", "payload"],
    ["version 0", { version: 0 }, "invalid_input", "payload"],
    ["a cap over", { run_cap_cents: 101 }, "invalid_input", "payload"],
    ["a short sha256", { sha256: "ab" }, "invalid_input", "payload"],
    ["a path as org_id", { org_id: `../${ORG}` }, "invalid_input", "org_id"],
    ["no org_id", { org_id: undefined }, "invalid_input", "org_id"],
  ];
  for (const [name, over, category, reason] of cases) {
    const payload = JSON.parse(JSON.stringify({ ...good, ...over }));
    const outcome = await run(handler, home, payload);
    assert.deepEqual(outcome, { ok: false, category, reason, spend: [] }, name);
    assert.ok(BUILD_REASONS.includes(reason), name);
    assert.deepEqual(namesUnder(home), before, name);
  }
  // The control: the good payload passes both checks and is stopped only later.
  const passed = await run(handler, home, good);
  assert.equal(passed.ok, false);
  assert.equal(/** @type {any} */ (passed).category, "refused");
});

test("BH-6 no file of app/worker imports tools/ by a static import: only the core bridge reaches it, by dynamic import", () => {
  const worker = path.join(APP, "worker");
  const files = fs
    .readdirSync(worker, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".js"));
  assert.ok(files.length > 10);
  const stat = /\b(?:from|import)\s*["'](?:\.\.\/)+tools\//;
  assert.deepEqual(
    files.filter((f) =>
      stat.test(fs.readFileSync(path.join(worker, f), "utf8")),
    ),
    [],
  );
  assert.match(
    fs.readFileSync(path.join(worker, "core-bridge.js"), "utf8"),
    /import\(\s*["']\.\.\/\.\.\/tools\//,
  );
});

test("BH-38 handlerDeps on a real installed guard home answers the guard check and the STOP check at once, and hands the handlers and the environment on (POSIX)", async (t) => {
  const home = fs.realpathSync(tempDir(t));
  const guardSha256 = await installGuard(
    {
      lstat: (p) => fsp.lstat(p),
      mkdir: async (p, mode) => {
        await fsp.mkdir(p, { mode });
      },
      chmod: (p, mode) => fsp.chmod(p, mode),
      readdir: (p) => fsp.readdir(p),
      unlink: (p) => fsp.unlink(p),
      writeNew: (p, bytes, mode) =>
        fsp.writeFile(p, bytes, { flag: "wx", mode }),
      readFile: (p) => fsp.readFile(p),
    },
    home,
    "/usr/local/bin/claude",
    process.getuid?.() ?? -1,
  );
  try {
    const env = { PATH: "/usr/bin" };
    const deps = handlerDeps({ fsSync: fs, home, guardSha256, env });
    assert.equal(deps.env, env);
    assert.equal(deps.handlers, HANDLERS);
    assert.deepEqual(Object.keys(deps.handlers), ["build"]);

    const stop = path.join(home, "STOP");
    assert.equal(deps.syncFs.exists(stop), false);
    fs.writeFileSync(stop, "");
    assert.equal(deps.syncFs.exists(stop), true);
    // A name below a regular file: lstat fails with ENOTDIR, which is not «missing».
    assert.equal(deps.syncFs.exists(path.join(stop, "below")), true);

    assert.equal(deps.verifyGuardSync(), null);
    const file = path.join(home, "bin", "claude-guard");
    const bytes = fs.readFileSync(file);
    bytes[bytes.length - 1] ^= 1;
    fs.chmodSync(file, 0o700);
    fs.writeFileSync(file, bytes);
    fs.chmodSync(file, 0o500);
    assert.equal(deps.verifyGuardSync(), "guard_tampered");
  } finally {
    fs.chmodSync(path.join(home, "bin"), 0o700);
  }
});

test("BH-39 main.js wires the handlers: handlerDeps into createWorker and the handlers into the start checks", () => {
  const text = fs
    .readFileSync(path.join(APP, "worker", "main.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");
  /** The text between the parentheses of the call of `name`. */
  const argumentOf = (name) => {
    const open = text.indexOf(`${name}(`) + name.length;
    assert.ok(open >= name.length, name);
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
      if (text[i] === "(") depth += 1;
      else if (text[i] === ")") depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
    return assert.fail(name);
  };
  assert.match(
    text,
    /import\s*\{\s*handlerDeps\s*\}\s*from\s*"\.\/handler-deps\.js"/,
  );
  assert.match(
    text,
    /import\s*\{\s*HANDLERS\s*\}\s*from\s*"\.\/jobs\/registry\.js"/,
  );
  assert.match(argumentOf("createWorker"), /\.\.\.handlerDeps\(/);
  assert.match(argumentOf("runStartChecks"), /\bhandlers:\s*HANDLERS\b/);
});
