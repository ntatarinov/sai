import fsSync from "node:fs";
import fs from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { CLAUDE_BIN, installGuard, verifyGuard } from "./guard/claude-guard.js";
import { handlerDeps } from "./handler-deps.js";
import { HANDLERS } from "./jobs/registry.js";
import { createLog } from "./log.js";
import { createWorker } from "./loop.js";
import { getProvider, PROVIDER_OF_MODE } from "./providers/registry.js";
import { runStartChecks } from "./start-checks.js";

// The entry of the worker container (REQ-119; the code design M2WORK, 4.10.1, 4.10.3): the start checks with the
// real Node version, platform, uid, environment and file system (the first failure is one line on stderr and exit
// 2), then the loop until it ends with its exit code. SIGINT and SIGTERM stop the loop (no further claim; a running
// job may finish); during the start checks they end the start with 0. An unexpected error prints only its code
// and ends with 1. Log lines go to stdout as JSON (log.js). The job handlers are named to the start checks, so the
// first claim carries their kinds, and are wired to the loop by handler-deps.js after the checks have passed.

/** @typedef {import("./start-checks.js").StartFacts} StartFacts */
/** @typedef {import("./providers/contract.js").Provider} Provider */

const log = createLog((text) => {
  process.stdout.write(text);
});

/**
 * A wait that ends after ms or as soon as the signal aborts.
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
const sleep = (ms, signal) =>
  delay(ms, undefined, { signal }).catch((err) => {
    if (err?.name !== "AbortError") throw err;
  });

/** The file system of the guard: exclusive creates, never through a link. */
const guardFs = Object.freeze({
  lstat: (/** @type {string} */ p) => fs.lstat(p),
  mkdir: async (/** @type {string} */ p, /** @type {number} */ mode) => {
    await fs.mkdir(p, { mode });
  },
  chmod: (/** @type {string} */ p, /** @type {number} */ mode) =>
    fs.chmod(p, mode),
  readdir: (/** @type {string} */ p) => fs.readdir(p),
  unlink: (/** @type {string} */ p) => fs.unlink(p),
  writeNew: (
    /** @type {string} */ p,
    /** @type {Uint8Array} */ bytes,
    /** @type {number} */ mode,
  ) => fs.writeFile(p, bytes, { flag: "wx", mode }),
  readFile: (/** @type {string} */ p) => fs.readFile(p),
});

/** The file system of the loop. A name that cannot be read counts as present (no claim; no overwrite). */
const loopFs = Object.freeze({
  exists: (/** @type {string} */ p) =>
    fs.lstat(p).then(
      () => true,
      (/** @type {any} */ err) => err?.code !== "ENOENT",
    ),
  writeNew: (/** @type {string} */ p, /** @type {string} */ text) =>
    fs.writeFile(p, text, { flag: "wx", mode: 0o600 }),
  rename: (/** @type {string} */ from, /** @type {string} */ to) =>
    fs.rename(from, to),
});

const stopper = new AbortController();
/** @type {{ stop: () => void } | null} */
let worker = null;
const onSignal = () => {
  stopper.abort();
  worker?.stop();
};
process.on("SIGTERM", onSignal);
process.on("SIGINT", onSignal);

/** @returns {Promise<number>} */
async function main() {
  /** @type {{ facts: StartFacts | null }} */
  const ready = { facts: null };
  const refusal = await runStartChecks({
    nodeVersion: process.versions.node,
    platform: process.platform,
    uid: typeof process.getuid === "function" ? process.getuid() : -1,
    env: process.env,
    fs: {
      lstat: (p) => fs.lstat(p),
      readFile: (p) => fs.readFile(p),
    },
    getProvider,
    providerOfMode: PROVIDER_OF_MODE,
    handlers: HANDLERS,
    installGuard: (home, uid) => installGuard(guardFs, home, CLAUDE_BIN, uid),
    fetch: globalThis.fetch,
    sleep,
    stopSignal: stopper.signal,
    log: (entry) => log.line(entry),
    onReady: (facts) => {
      ready.facts = facts;
    },
  });
  if (refusal !== null) {
    process.stderr.write(`${refusal}\n`);
    return 2;
  }
  const facts = ready.facts;
  if (facts === null) return 0;
  const loop = createWorker({
    config: facts.config,
    client: facts.client,
    provider: /** @type {Provider} */ (facts.provider),
    providerConfig: facts.providerConfig,
    fetch: globalThis.fetch,
    clock: Date.now,
    timers: { sleep },
    fs: loopFs,
    log,
    verifyGuard: () =>
      verifyGuard(guardFs, facts.config.home, facts.guardSha256),
    firstClaim: facts.firstClaim,
    ...handlerDeps({
      fsSync,
      home: facts.config.home,
      guardSha256: facts.guardSha256,
      env: process.env,
    }),
  });
  worker = loop;
  if (stopper.signal.aborted) loop.stop();
  return loop.run();
}

main().then(
  (code) => process.exit(code),
  (/** @type {any} */ err) => {
    const code =
      typeof err?.code === "string" && /^[A-Z0-9_]{1,40}$/.test(err.code)
        ? err.code
        : "unknown";
    process.stderr.write(`sai-worker: error: ${code}\n`);
    process.exit(1);
  },
);
