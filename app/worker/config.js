import path from "node:path";
import { MODELS } from "../public/shared/ai/limits.js";
import { WorkerError } from "./errors.js";

// The configuration of the worker (REQ-119 criterion 1; the code design M2WORK, 4.10.2), read once from the
// environment of the container. The secrets are never values of the environment: the worker token and the API
// key are files under the read-only mount, named here by their paths only, and a secret file that lies under
// SAI_WORKER_HOME (the writable volume) refuses the start (decisions/0142 Addition 7). A refusal names the
// variable and the rule, never the value. A variable that is set to the empty text counts as not set (compose
// passes `${X:-}` as an empty value), except for the refused names below, where any presence refuses the start.

/** The names that refuse the start when present at all (an empty value included). */
export const REFUSED_ENV = Object.freeze([
  "SAI_WORKER_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
]);

/**
 * Every name with this prefix refuses the start: the SDK reads such names by itself (the key, an auth token, a
 * base address, its log level, extra headers, profiles, the content mode of its traces), so none may reach it.
 */
export const REFUSED_PREFIX = "ANTHROPIC_";

/** A path the generated guard script can hold without quoting: absolute, only these signs. */
const SAFE_PATH = /^\/[A-Za-z0-9._/-]{1,200}$/;

const MODES = Object.freeze(["api", "fake"]);
const IDLE_DEFAULT_MIN = 60;

/** The one version of the claude CLI the worker takes (the code design M3BUILD, 4.13 and C14). */
export const CLAUDE_VERSION = "2.1.332";

/**
 * The registry's dist.integrity of the wrapper package @anthropic-ai/claude-code and of its linux-x64 package at
 * CLAUDE_VERSION. A global install has no lock file, so these strings are the pin of the content; they change only
 * together with the version.
 */
export const CLAUDE_INTEGRITY = Object.freeze({
  wrapper:
    "sha512-tvSh6bLvEbd97APD31AnojOrRC3AmcRj5R8sF8QIQitu3x2ucOb1kKmTkGDw41kjva+CGJfpkt+wYouk6yv56Q==",
  linux_x64:
    "sha512-f4JWhzwYutJIHScC7/dYOPX6s28tt7ZADhsOi8zwOHq5fFPEuUeChh2NMfinSg0GrUckYxaeebC4h0DqiKzLcw==",
});

/**
 * @typedef {object} WorkerConfig
 * @property {string} appUrl the origin of the app, without a trailing slash
 * @property {"api" | "fake"} mode
 * @property {string} home the worker's home folder (a volume)
 * @property {string} tokenFile the path of the worker token file
 * @property {string | null} keyFile the path of the API key file (mode api only)
 * @property {string | null} model the model of mode api, one of MODELS.api
 * @property {number} idleExitMin minutes without a job before the worker ends with 0
 * @property {boolean} allowFake ALLOW_FAKE=1 with NODE_ENV=test: a fake worker may run a job of an organisation
 *   that is not the owner's (the worker's half of the demo rule)
 * @property {boolean} test NODE_ENV=test: the app may be reached at http://127.0.0.1:<port>
 */

/**
 * @param {string} message
 * @returns {never}
 */
const refuse = (message) => {
  throw new WorkerError("E_CONFIG", message);
};

/**
 * A value that is set and not empty, or null.
 * @param {string | undefined} value
 * @returns {string | null}
 */
const given = (value) =>
  typeof value === "string" && value !== "" ? value : null;

/**
 * The first refused name present in the environment, in sorted order, or null. The names are read by one
 * pass over the keys; no refused name is read by name.
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function refusedName(env) {
  for (const name of Object.keys(env).sort())
    if (REFUSED_ENV.includes(name) || name.startsWith(REFUSED_PREFIX))
      return name;
  return null;
}

/**
 * The origin of the app: https, or http://127.0.0.1:<port> only when `test`.
 * @param {string | null} text
 * @param {boolean} test
 * @returns {string}
 */
function appOrigin(text, test) {
  if (text === null) return refuse("SAI_APP_URL is not set");
  let url;
  try {
    url = new URL(text);
  } catch {
    return refuse("SAI_APP_URL is not an address");
  }
  if (url.origin !== text)
    return refuse(
      "SAI_APP_URL must be an origin: a scheme, a host and an optional port, nothing after them",
    );
  if (url.protocol === "https:") return url.origin;
  if (
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    url.port !== "" &&
    test
  )
    return url.origin;
  return refuse(
    "SAI_APP_URL must use https (http://127.0.0.1:<port> only with NODE_ENV=test)",
  );
}

/**
 * @param {string | null} text
 * @param {string} name
 * @returns {string}
 */
function safePath(text, name) {
  if (text === null) return refuse(`${name} is not set`);
  if (!SAFE_PATH.test(text) || text.split("/").includes(".."))
    return refuse(
      `${name} must be an absolute path of letters, digits and . _ - / with no .. part`,
    );
  return text;
}

/**
 * Refuses a secret file that is the home or lies under it: the home is the writable volume, the secrets come only
 * from the read-only mount.
 * @param {string} file
 * @param {string} home
 * @param {string} name
 */
function outsideHome(file, home, name) {
  const h = path.posix.normalize(home).replace(/\/+$/, "");
  const f = path.posix.normalize(file);
  if (f === h || f.startsWith(`${h}/`))
    refuse(
      `${name} must not lie under SAI_WORKER_HOME; secrets come only from the read-only mount`,
    );
}

/**
 * Reads the configuration of the worker from an environment. Throws E_CONFIG naming the variable.
 * @param {Record<string, string | undefined>} env
 * @returns {WorkerConfig}
 */
export function readWorkerConfig(env) {
  const refused = refusedName(env);
  if (refused !== null)
    refuse(
      `${refused} is set; secrets and SDK settings come only from the secret files`,
    );
  const test = env.NODE_ENV === "test";
  const appUrl = appOrigin(given(env.SAI_APP_URL), test);
  const modeText = given(env.SAI_WORKER_MODE);
  if (modeText === null || !MODES.includes(modeText))
    refuse("SAI_WORKER_MODE must be api or fake");
  const mode = /** @type {"api" | "fake"} */ (modeText);
  const home = safePath(given(env.SAI_WORKER_HOME), "SAI_WORKER_HOME");
  const tokenFile = safePath(
    given(env.SAI_WORKER_TOKEN_FILE),
    "SAI_WORKER_TOKEN_FILE",
  );
  outsideHome(tokenFile, home, "SAI_WORKER_TOKEN_FILE");
  let keyFile = null;
  let model = null;
  if (mode === "api") {
    keyFile = safePath(
      given(env.SAI_ANTHROPIC_API_KEY_FILE),
      "SAI_ANTHROPIC_API_KEY_FILE",
    );
    outsideHome(keyFile, home, "SAI_ANTHROPIC_API_KEY_FILE");
    model = given(env.SAI_MODEL);
    if (model === null || !MODELS.api.includes(model))
      refuse("SAI_MODEL must be one of the models of mode api");
  }
  const concurrency = given(env.SAI_WORKER_CONCURRENCY);
  if (concurrency !== null && concurrency !== "1")
    refuse("SAI_WORKER_CONCURRENCY must be 1 or not set");
  const idleText = given(env.SAI_WORKER_IDLE_EXIT_MIN);
  let idleExitMin = IDLE_DEFAULT_MIN;
  if (idleText !== null) {
    idleExitMin = /^[1-9][0-9]{0,3}$/.test(idleText) ? Number(idleText) : 0;
    if (idleExitMin < 1 || idleExitMin > 1440)
      refuse("SAI_WORKER_IDLE_EXIT_MIN must be a whole number from 1 to 1440");
  }
  return Object.freeze({
    appUrl,
    mode,
    home,
    tokenFile,
    keyFile,
    model,
    idleExitMin,
    allowFake: env.ALLOW_FAKE === "1" && test,
    test,
  });
}
