import { BUILD_REASONS } from "../public/shared/ai/build-limits.js";
import {
  FINDING_RULES,
  KIND_NAMES,
  NOT_RETRYABLE,
  RETRYABLE,
} from "../public/shared/ai/limits.js";
import { APP_CODES } from "./client.js";

// The log of the worker (REQ-119 criterion 8; the code design M2WORK, 4.10.9; ARCH §14.10): one JSON line per
// entry, with a closed set of keys and closed value forms only. There is no free text: no message, no error text,
// no field of a job, no token, key or address. An entry with any other key or a value outside its form is a
// program error: it throws a TypeError and no line is written. The event result_invalid (a result the loop refused
// before complete; the code design M3IV, 4.9.1) carries `rule`, the name of the finding's rule from the closed list
// FINDING_RULES, never its path or a value. The events failed and completed may carry `reason`, the closed code of a
// failed build from BUILD_REASONS (the code design M3BUILD, 4.13).

/** The closed list of events. */
export const EVENTS = Object.freeze([
  "start",
  "claimed",
  "completed",
  "failed",
  "lease_lost",
  "halt",
  "stop_file",
  "contact_lost",
  "contact_back",
  "backoff",
  "guard_tampered",
  "idle_exit",
  "stopping",
  "exit",
  "sdk_log",
  "spend_posted",
  "refused",
  "unbooked_kept",
  "result_invalid",
]);

/** The worker's own codes (the app's codes are those of APP_CODES). */
export const OWN_CODES = Object.freeze([
  "other",
  "network",
  "timeout",
  "booked",
  "spend_replay",
  "spend_unbookable",
  "spend_refused",
  "result_refused",
  "request_refused",
  "token_refused",
  "key_refused",
  "refused",
  "lease_lost",
  "unposted",
  "write_failed",
  "capped",
  "events_refused",
  "events_dropped",
]);

/** The codes of the event sdk_log: the name of the SDK's logger method. */
export const SDK_LOG_CODES = Object.freeze(["error", "warn", "info", "debug"]);

/** Every code a line may carry: the app's, the worker's own, the failure categories, the SDK method names. */
export const CODES = Object.freeze([
  ...new Set([
    ...APP_CODES,
    ...OWN_CODES,
    ...RETRYABLE,
    ...NOT_RETRYABLE,
    ...SDK_LOG_CODES,
  ]),
]);

const LEVELS = Object.freeze(["info", "warn", "error"]);
const KEYS = Object.freeze([
  "level",
  "event",
  "job_id",
  "kind",
  "code",
  "status",
  "ms",
  "next_poll_ms",
  "exit_code",
  "reason",
  "rule",
]);
/** The events that may carry `reason`. */
const REASON_EVENTS = Object.freeze(["failed", "completed"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * @typedef {object} LogEntry
 * @property {"info" | "warn" | "error"} [level] info by default
 * @property {string} event one of EVENTS
 * @property {string} [job_id] a uuid
 * @property {string} [kind] a kind name
 * @property {string} [code] one of CODES
 * @property {number} [status] an HTTP status, or 0 when no answer came
 * @property {number} [ms]
 * @property {number} [next_poll_ms]
 * @property {number} [exit_code] 0 to 7
 * @property {string} [reason] one of BUILD_REASONS (the events failed and completed)
 * @property {string} [rule] one of FINDING_RULES (the event result_invalid)
 */

/**
 * @param {unknown} value
 * @param {number} max
 */
const wholeUpTo = (value, max) =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= max;

/**
 * The rule an entry breaks, or null.
 * @param {Record<string, unknown>} e
 * @returns {string | null}
 */
function ruleOf(e) {
  for (const key of Object.keys(e)) if (!KEYS.includes(key)) return key;
  if (e.level !== undefined && !LEVELS.includes(/** @type {any} */ (e.level)))
    return "level";
  if (!EVENTS.includes(/** @type {any} */ (e.event))) return "event";
  if (
    e.job_id !== undefined &&
    !(typeof e.job_id === "string" && UUID.test(e.job_id))
  )
    return "job_id";
  if (e.kind !== undefined && !KIND_NAMES.includes(/** @type {any} */ (e.kind)))
    return "kind";
  if (e.code !== undefined && !CODES.includes(/** @type {any} */ (e.code)))
    return "code";
  if (
    e.event === "sdk_log" &&
    !SDK_LOG_CODES.includes(/** @type {any} */ (e.code))
  )
    return "code";
  if (e.status !== undefined && !wholeUpTo(e.status, 599)) return "status";
  if (e.ms !== undefined && !wholeUpTo(e.ms, 86400000)) return "ms";
  if (e.next_poll_ms !== undefined && !wholeUpTo(e.next_poll_ms, 86400000))
    return "next_poll_ms";
  if (e.exit_code !== undefined && !wholeUpTo(e.exit_code, 7))
    return "exit_code";
  if (
    e.reason !== undefined &&
    !(
      REASON_EVENTS.includes(/** @type {any} */ (e.event)) &&
      BUILD_REASONS.includes(/** @type {any} */ (e.reason))
    )
  )
    return "reason";
  if (
    e.rule !== undefined &&
    !FINDING_RULES.includes(/** @type {any} */ (e.rule))
  )
    return "rule";
  if (e.event === "result_invalid" && e.rule === undefined) return "rule";
  return null;
}

/**
 * A log that writes each entry as one JSON line through `write`.
 * @param {(text: string) => void} write
 * @param {() => number} [clock] ms since the epoch
 * @returns {{ line: (entry: LogEntry) => void }}
 */
export function createLog(write, clock = Date.now) {
  return Object.freeze({
    line(/** @type {LogEntry} */ entry) {
      if (entry === null || typeof entry !== "object")
        throw new TypeError("a log entry is an object");
      const rule = ruleOf(/** @type {Record<string, unknown>} */ (entry));
      if (rule !== null)
        throw new TypeError(`a log entry outside its form: ${rule}`);
      /** @type {Record<string, unknown>} */
      const out = {
        ts: new Date(clock()).toISOString(),
        level: entry.level ?? "info",
      };
      for (const key of KEYS)
        if (
          key !== "level" &&
          entry[/** @type {keyof LogEntry} */ (key)] !== undefined
        )
          out[key] = entry[/** @type {keyof LogEntry} */ (key)];
      write(`${JSON.stringify(out)}\n`);
    },
  });
}
