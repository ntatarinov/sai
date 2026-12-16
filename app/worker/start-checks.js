import path from "node:path";
import {
  backoffMs,
  createClient,
  retryAfterWaitMs,
  WORKER_VERSION,
} from "./client.js";
import { readWorkerConfig } from "./config.js";
import { WorkerError } from "./errors.js";
import { claimKinds } from "./jobs/registry.js";

// The start checks of the worker (REQ-119 criterion 1; the code design M2WORK, 4.10.3). They run in a fixed order
// before the loop; the first failure ends the start with one line `sai-worker: refused: <check>: <reason>` (exit 2
// in main.js), English, naming the check and the variable, never a value and never a stack, and no request is sent
// to the app before the last check. Every effect is injected: the Node version text, the platform, the uid, the
// environment, the file system, the guard install, the provider registry, the fetch of the first claim and the
// sleep of its waits.

/** The check names, in their order. */
export const CHECKS = Object.freeze([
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

/** The Node floor of the worker (enforced by main.js through the injected version text only). */
export const NODE_FLOOR = "22.23.4";

/** The names that may not stand in the home or in any parent of it (no git binary in the image: ARCH §8.7). */
const MARKERS = Object.freeze([
  ".git",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".claude",
  ".mcp.json",
]);

const TOKEN_SHAPE = /^swk_[A-Za-z0-9_-]{43}\n?$/;
const KEY_SHAPE = /^sk-ant-[A-Za-z0-9_-]{16,256}\n?$/;
const SECRET_MAX_BYTES = 4096;
const PLATFORMS = Object.freeze(["linux", "darwin"]);

/**
 * @typedef {object} Stat
 * @property {() => boolean} isDirectory
 * @property {() => boolean} isFile
 * @property {() => boolean} isSymbolicLink
 * @property {number} mode
 * @property {number} uid
 * @property {number} size
 */

/**
 * @typedef {object} StartFs
 * @property {(p: string) => Promise<Stat>} lstat rejects with code ENOENT for a missing name
 * @property {(p: string) => Promise<Uint8Array>} readFile
 */

/**
 * What the start needs of a provider (the whole contract is providers/contract.js).
 * @typedef {{ kinds: readonly string[], check: (config: any) => null | { code: string, field: string } }} StartProvider
 */

/**
 * The facts a passing start hands to the loop.
 * @typedef {object} StartFacts
 * @property {import("./config.js").WorkerConfig} config
 * @property {string} token the worker token (kept in memory only)
 * @property {Readonly<{ mode: string, model: string | null, apiKey: string | null }>} providerConfig
 * @property {StartProvider} provider
 * @property {string} guardSha256 the sha256 of the guard file just written
 * @property {import("./client.js").Client} client
 * @property {import("./client.js").Answer} firstClaim the 200 or 204 answer of the first claim
 */

/**
 * @typedef {object} StartDeps
 * @property {string} [nodeVersion] the running Node version (main.js only; tests inject it; absent: not checked)
 * @property {string} platform
 * @property {number} uid the process uid
 * @property {Record<string, string | undefined>} env
 * @property {StartFs} fs
 * @property {(code: string) => StartProvider} getProvider
 * @property {Readonly<Record<string, string>>} providerOfMode
 * @property {(home: string, uid: number) => Promise<string>} installGuard the sha256 of the written guard file;
 *   rejects with a WorkerError E_START whose `reason` is one of the closed guard reasons
 * @property {typeof fetch} fetch the transport of the first claim
 * @property {(ms: number, signal?: AbortSignal) => Promise<void>} sleep resolves after ms or when the signal aborts
 * @property {AbortSignal} [stopSignal] a stop asked for during the waits of the first claim
 * @property {(entry: import("./log.js").LogEntry) => void} [log]
 * @property {(facts: StartFacts) => void} [onReady]
 * @property {Readonly<Record<string, import("./jobs/contract.js").JobHandler>>} [handlers] the job handlers the loop
 *   will serve: the first claim names their kinds too; none by default
 */

class Refusal extends Error {
  /**
   * @param {string} check
   * @param {string} reason
   */
  constructor(check, reason) {
    super(`sai-worker: refused: ${check}: ${reason}`);
  }
}

/**
 * @param {string} check
 * @param {string} reason
 * @returns {never}
 */
const refuse = (check, reason) => {
  throw new Refusal(check, reason);
};

/**
 * Whether a version text is at or above the floor on the 22 line.
 * @param {string} version
 */
function meetsFloor(version) {
  const parts = (/** @type {string} */ v) => {
    const m = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(v);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const floor = parts(NODE_FLOOR);
  const got = parts(version);
  if (floor === null || got === null || got[0] !== floor[0]) return false;
  if (got[1] !== floor[1]) return got[1] > floor[1];
  return got[2] >= floor[2];
}

/**
 * The stat of a name, or null when it does not exist; any other error is the refusal of `check`.
 * @param {StartFs} fs
 * @param {string} p
 * @param {string} check
 * @param {string} reason
 * @returns {Promise<Stat | null>}
 */
async function statOrNull(fs, p, check, reason) {
  try {
    return await fs.lstat(p);
  } catch (err) {
    if (/** @type {{ code?: unknown }} */ (err)?.code === "ENOENT") return null;
    return refuse(check, reason);
  }
}

/**
 * A secret file: a regular file (not a link), 1 to 4 096 bytes, with no permission for its group or others
 * (`mode & 0o077` is 0; decisions/0142 Addition 7), of its shape. Its text without the line end.
 * @param {StartFs} fs
 * @param {string} file
 * @param {string} check
 * @param {string} name the variable that names the file
 * @param {RegExp} shape
 * @param {string} shapeText
 * @returns {Promise<string>}
 */
async function secretFile(fs, file, check, name, shape, shapeText) {
  const st = await statOrNull(fs, file, check, `${name} cannot be read`);
  if (st === null) return refuse(check, `the file of ${name} does not exist`);
  if (st.isSymbolicLink())
    return refuse(check, `the file of ${name} is a link`);
  if (!st.isFile())
    return refuse(check, `the file of ${name} is not a regular file`);
  if (st.size < 1 || st.size > SECRET_MAX_BYTES)
    return refuse(check, `the file of ${name} is empty or over 4096 bytes`);
  if ((st.mode & 0o077) !== 0)
    return refuse(
      check,
      `the file of ${name} gives a permission to its group or others (it must be 0600 or 0400)`,
    );
  let text;
  try {
    text = Buffer.from(await fs.readFile(file)).toString("utf8");
  } catch {
    return refuse(check, `the file of ${name} cannot be read`);
  }
  if (!shape.test(text))
    return refuse(check, `the file of ${name} is not of the form ${shapeText}`);
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/**
 * The home: an existing folder (not a link) of mode 0700 owned by the process user, with none of the markers
 * in it or in any parent up to /.
 * @param {StartFs} fs
 * @param {string} home
 * @param {number} uid
 */
async function checkHome(fs, home, uid) {
  const st = await statOrNull(
    fs,
    home,
    "home",
    "SAI_WORKER_HOME cannot be read",
  );
  if (st === null) return refuse("home", "SAI_WORKER_HOME does not exist");
  if (st.isSymbolicLink() || !st.isDirectory())
    return refuse("home", "SAI_WORKER_HOME is not a folder (or is a link)");
  if ((st.mode & 0o777) !== 0o700)
    return refuse("home", "SAI_WORKER_HOME must have mode 0700");
  if (st.uid !== uid)
    return refuse("home", "SAI_WORKER_HOME is not owned by the worker's user");
  let dir = path.posix.normalize(home);
  for (;;) {
    for (const name of MARKERS) {
      const found = await statOrNull(
        fs,
        path.posix.join(dir, name),
        "home",
        "a parent of SAI_WORKER_HOME cannot be read",
      );
      if (found !== null)
        refuse(
          "home",
          `${name} stands in SAI_WORKER_HOME or in a parent of it`,
        );
    }
    const up = path.posix.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
}

/**
 * Runs the start checks in order. Answers null when every check passed (after `onReady` got the facts), or the
 * one refusal line (no line end). A stop asked for while the first claim waits also answers null, without
 * `onReady`.
 * @param {StartDeps} deps
 * @returns {Promise<string | null>}
 */
export async function runStartChecks(deps) {
  try {
    if (deps.nodeVersion !== undefined && !meetsFloor(deps.nodeVersion))
      refuse("node", `Node ${NODE_FLOOR} or a later 22.x is needed`);
    if (!PLATFORMS.includes(deps.platform))
      refuse("platform", "the worker runs on linux or darwin only");
    let config;
    try {
      config = readWorkerConfig(deps.env);
    } catch (err) {
      if (err instanceof WorkerError) return refuse("config", err.message);
      throw err;
    }
    await checkHome(deps.fs, config.home, deps.uid);
    const token = await secretFile(
      deps.fs,
      config.tokenFile,
      "token file",
      "SAI_WORKER_TOKEN_FILE",
      TOKEN_SHAPE,
      "swk_ and 43 signs",
    );
    let apiKey = null;
    if (config.mode === "api")
      apiKey = await secretFile(
        deps.fs,
        /** @type {string} */ (config.keyFile),
        "key file",
        "SAI_ANTHROPIC_API_KEY_FILE",
        KEY_SHAPE,
        "sk-ant- and 16 to 256 signs",
      );
    const providerConfig = Object.freeze({
      mode: config.mode,
      model: config.model,
      apiKey,
    });
    let provider;
    try {
      provider = deps.getProvider(deps.providerOfMode[config.mode] ?? "");
    } catch {
      return refuse("provider", "no provider serves this mode");
    }
    const found = provider.check(providerConfig);
    if (found !== null)
      refuse("provider", `the configuration lacks ${found.field}`);
    let guardSha256;
    try {
      guardSha256 = await deps.installGuard(config.home, deps.uid);
    } catch (err) {
      const reason =
        err instanceof WorkerError && err.code === "E_START" && err.reason
          ? err.reason
          : "write";
      return refuse("guard", reason);
    }
    const client = createClient({
      baseUrl: config.appUrl,
      token,
      fetch: deps.fetch,
    });
    const body = {
      version: WORKER_VERSION,
      kinds: claimKinds(provider, deps.handlers ?? {}),
    };
    let failures = 0;
    for (;;) {
      if (deps.stopSignal?.aborted) return null;
      const answer = await client.claim(body);
      if (answer.status === 200 || answer.status === 204) {
        deps.onReady?.({
          config,
          token,
          providerConfig,
          provider,
          guardSha256,
          client,
          firstClaim: answer,
        });
        return null;
      }
      if (answer.status === 401)
        refuse("first claim", "the worker token was refused");
      let wait;
      if (answer.status === 429) {
        wait = retryAfterWaitMs(answer);
        deps.log?.({
          level: "warn",
          event: "backoff",
          code: "rate_limited",
          status: 429,
          ms: wait,
        });
      } else if (answer.status === 0 || answer.status >= 500) {
        failures += 1;
        wait = backoffMs(failures);
        const code =
          "error" in answer ? answer.error : (answer.code ?? "other");
        deps.log?.({
          level: "warn",
          event: "backoff",
          code,
          status: answer.status,
          ms: wait,
        });
      } else return refuse("first claim", String(answer.status));
      await deps.sleep(wait, deps.stopSignal);
    }
  } catch (err) {
    if (err instanceof Refusal) return err.message;
    throw err;
  }
}
