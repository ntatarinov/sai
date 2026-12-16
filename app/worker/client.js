// The client of the app's worker routes (REQ-119 criterion 2; the code design M2WORK, 4.10.1 and 4.10.4). Every
// request has a timeout and never follows a redirect (`redirect: "error"`, so a redirect reads as status 0
// `network`, like a lost connection). The worker token goes only into the Authorization header of the worker
// routes; the health probe carries no token. An answer is never thrown: it is `{ status, body, code? }`, with
// the poll hint of a 204 and the wait of a 429, or `{ status: 0, error: "network" | "timeout" }`.

/**
 * Every code a worker route of the app can answer, the copy of WORKER_CODES of the server (the worker imports
 * nothing of app/server). An error code outside this list is read as "other".
 */
export const APP_CODES = Object.freeze([
  "auth_required",
  "rate_limited",
  "unsupported_type",
  "bad_json",
  "bad_body",
  "body_too_large",
  "site_closed",
  "server_config",
  "db_unavailable",
  "server_error",
  "not_found",
  "lease_lost",
  "invalid_output",
  "invalid_spend",
  "invalid_category",
]);

/** The header of the poll hint on a 204 answer of the claim. */
export const POLL_HEADER = "Sai-Next-Poll-Ms";

/** The timeout of one request to the app, ms. */
export const REQUEST_TIMEOUT_MS = 15000;

/** The version text the worker reports with every claim (the form of the claim body). */
export const WORKER_VERSION = "m3.3";

/** The first wait after a 5xx, a timeout or a network error, ms; each further failure doubles it. */
export const BACKOFF_START_MS = 2000;

/** The longest wait of the backoff and of a Retry-After, ms. */
export const BACKOFF_MAX_MS = 60000;

/** The shortest wait of a Retry-After, ms. */
export const RETRY_AFTER_MIN_MS = 1000;

/**
 * The wait after the n-th failure in a row (n ≥ 1): 2 000, 4 000, 8 000 … ms, at most BACKOFF_MAX_MS.
 * @param {number} n
 * @returns {number}
 */
export const backoffMs = (n) =>
  Math.min(
    BACKOFF_START_MS * 2 ** Math.min(Math.max(n, 1) - 1, 30),
    BACKOFF_MAX_MS,
  );

/**
 * The wait a 429 asks for: its Retry-After, at least RETRY_AFTER_MIN_MS and at most BACKOFF_MAX_MS.
 * @param {{ retryAfterMs?: number }} answer
 * @returns {number}
 */
export const retryAfterWaitMs = (answer) =>
  Math.min(
    Math.max(answer.retryAfterMs ?? RETRY_AFTER_MIN_MS, RETRY_AFTER_MIN_MS),
    BACKOFF_MAX_MS,
  );

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * @typedef {{ status: number, body: any, code?: string, nextPollMs?: number, retryAfterMs?: number }
 *   | { status: 0, error: "network" | "timeout" }} Answer
 */

/**
 * @typedef {object} Client
 * @property {(body: object) => Promise<Answer>} claim
 * @property {(id: string, body: object) => Promise<Answer>} heartbeat
 * @property {(id: string, body: object) => Promise<Answer>} complete
 * @property {(id: string, body: object) => Promise<Answer>} fail
 * @property {(id: string, body: object) => Promise<Answer>} spend
 * @property {(id: string, body: object) => Promise<Answer>} events a batch of office rows of a build
 * @property {(id: string, body: object) => Promise<Answer>} file one file of a built tree (PUT)
 * @property {(id: string, body: object) => Promise<Answer>} artifact the manifest of a built tree
 * @property {() => Promise<Answer>} health
 */

/**
 * A whole number of ms from a header text of digits, or undefined.
 * @param {string | null} text
 * @param {number} scale
 * @returns {number | undefined}
 */
function wholeOf(text, scale) {
  if (text === null || !/^[0-9]{1,9}$/.test(text.trim())) return undefined;
  return Number(text.trim()) * scale;
}

/**
 * @param {{ baseUrl: string, token: string, fetch: typeof fetch, timeoutMs?: number }} o
 * @returns {Client}
 */
export function createClient({
  baseUrl,
  token,
  fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  /**
   * @param {"GET" | "POST" | "PUT"} method
   * @param {string} path
   * @param {object | null} body
   * @returns {Promise<Answer>}
   */
  async function send(method, path, body) {
    const signal = AbortSignal.timeout(timeoutMs);
    /** @type {Record<string, string>} */
    const headers = {};
    if (body !== null) {
      headers.authorization = `Bearer ${token}`;
      headers["content-type"] = "application/json";
    }
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === null ? undefined : JSON.stringify(body),
        redirect: "error",
        signal,
      });
      const text = await res.text();
      /** @type {any} */
      let parsed = null;
      try {
        parsed = text === "" ? null : JSON.parse(text);
      } catch {
        parsed = null;
      }
      /** @type {Answer} */
      const answer = { status: res.status, body: parsed };
      if (res.status >= 400) {
        const code =
          parsed !== null && typeof parsed === "object"
            ? parsed.error
            : undefined;
        answer.code = APP_CODES.includes(code) ? code : "other";
      }
      if (res.status === 204) {
        const ms = wholeOf(res.headers.get(POLL_HEADER), 1);
        if (ms !== undefined) answer.nextPollMs = ms;
      }
      if (res.status === 429) {
        const ms = wholeOf(res.headers.get("retry-after"), 1000);
        if (ms !== undefined) answer.retryAfterMs = ms;
      }
      return answer;
    } catch (err) {
      const name =
        err !== null && typeof err === "object" && "name" in err
          ? err.name
          : "";
      return {
        status: 0,
        error:
          name === "TimeoutError" || signal.aborted ? "timeout" : "network",
      };
    }
  }

  /**
   * @param {string} id
   * @param {string} action
   */
  const jobPath = (id, action) => {
    if (!UUID.test(id)) throw new TypeError("a job id that is not a uuid");
    return `/api/worker/jobs/${id}/${action}`;
  };

  return Object.freeze({
    claim: (/** @type {object} */ body) =>
      send("POST", "/api/worker/claim", body),
    heartbeat: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("POST", jobPath(id, "heartbeat"), body),
    complete: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("POST", jobPath(id, "complete"), body),
    fail: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("POST", jobPath(id, "fail"), body),
    spend: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("POST", jobPath(id, "spend"), body),
    events: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("POST", jobPath(id, "events"), body),
    file: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("PUT", jobPath(id, "files"), body),
    artifact: (/** @type {string} */ id, /** @type {object} */ body) =>
      send("POST", jobPath(id, "artifact"), body),
    health: () => send("GET", "/api/health", null),
  });
}
