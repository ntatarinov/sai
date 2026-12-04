import fs from "node:fs";
import path from "node:path";
import { APP } from "../helpers.js";

// A stand-in of the Messages API for the tests of the api provider (REQ-119 criteria 4 and 5; the code design
// M2WORK, 4.10.6; no test here): an injected fetch that answers the recorded answers of app/worker/fixtures/ai/
// (or a planted status, a dropped connection, a timeout) without any network. Any address but the one constant
// address of the Messages API fails the test; every request is recorded with its headers and body.

export const API_URL = "https://api.anthropic.com/v1/messages";

/** A recorded answer of app/worker/fixtures/ai/ as an object. */
export const recorded = (/** @type {string} */ name) =>
  JSON.parse(
    fs.readFileSync(path.join(APP, "worker", "fixtures", "ai", name), "utf8"),
  );

const json = (
  /** @type {number} */ status,
  /** @type {unknown} */ body,
  /** @type {Record<string, string>} */ headers = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "request-id": "req_stub_0001",
      ...headers,
    },
  });

const apiError = (
  /** @type {number} */ status,
  /** @type {string} */ type,
  /** @type {string} */ message,
) => json(status, { type: "error", error: { type, message } });

/**
 * The answers of the stand-in by name. `message` answers any message body; the others answer a status.
 * @type {Record<string, (planted: string) => Response | Promise<never>>}
 */
const ANSWERS = {
  question: () => json(200, recorded("api-interview-turn-question.json")),
  done: () => json(200, recorded("api-interview-turn-done.json")),
  refusal: () => json(200, recorded("api-refusal.json")),
  bad: () => json(200, recorded("api-bad-schema.json")),
  "spec-draft": () => json(200, recorded("api-spec-draft.json")),
  "spec-draft-bad": () => json(200, recorded("api-spec-draft-bad.json")),
  429: (planted) =>
    json(
      429,
      {
        type: "error",
        error: { type: "rate_limit_error", message: `Planted ${planted}` },
      },
      { "retry-after": "7" },
    ),
  "429-no-header": () => apiError(429, "rate_limit_error", "x"),
  500: (planted) => apiError(500, "api_error", `Planted 500 ${planted}`),
  529: () => apiError(529, "overloaded_error", "x"),
  401: (planted) => apiError(401, "authentication_error", `Planted ${planted}`),
  403: () => apiError(403, "permission_error", "x"),
  402: () => apiError(402, "billing_error", "x"),
  400: (planted) =>
    apiError(400, "invalid_request_error", `Planted ${planted}`),
  404: () => apiError(404, "not_found_error", "x"),
  413: () => apiError(413, "request_too_large", "x"),
  network: () => Promise.reject(new TypeError("fetch failed")),
  timeout: () =>
    Promise.reject(
      new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      ),
    ),
};

/**
 * The stand-in. `mode` names an answer of ANSWERS, or `{ message }` answers that message body with 200, or
 * "hang" waits until the request's signal aborts.
 * @param {string} [planted] a text the error answers carry (it must never reach a result or a log)
 */
export function apiStub(planted = "") {
  /** @type {{ url: string, method: string, headers: Record<string, string>, body: any, text: string }[]} */
  const seen = [];
  let foreign = 0;
  /** @type {string | { message: unknown }} */
  let mode = "question";
  /** @type {typeof fetch} */
  const fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(API_URL)) {
      foreign += 1;
      throw new Error("an address other than the Messages API was asked for");
    }
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const text = typeof init.body === "string" ? init.body : "";
    seen.push({
      url,
      method: String(init.method),
      headers,
      body: text === "" ? null : JSON.parse(text),
      text,
    });
    if (typeof mode === "object") return json(200, mode.message);
    if (mode === "hang")
      return new Promise((_, reject) => {
        const signal = /** @type {AbortSignal} */ (init.signal);
        signal.addEventListener("abort", () =>
          reject(new DOMException("This operation was aborted", "AbortError")),
        );
      });
    return ANSWERS[mode](planted);
  };
  return {
    fetch,
    seen,
    foreign: () => foreign,
    set: (/** @type {string | { message: unknown }} */ m) => {
      mode = m;
    },
  };
}
