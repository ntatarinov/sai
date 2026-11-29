import {
  MODELS,
  NOT_RETRYABLE,
  RETRYABLE,
} from "../../public/shared/ai/limits.js";
import { KINDS, validateResult } from "../../public/shared/ai/schemas.js";

// The provider contract (REQ-119 criterion 4; decisions/0127, audit R-8; the code design M2WORK, 4.10.1). A provider
// has a code, the mode it serves, the job kinds it can run, its capabilities, check(config) and run(job, ctx). run
// answers a RunOutcome: a result with its demo flag and spend entries, or a failure category of ARCH §8.5 with the
// spend known so far; an aborted signal makes it reject a WorkerError E_ABORTED with no result. checkOutcome is
// the shape the conformance suite and the loop read before a hand-back.

/**
 * @typedef {object} SpendTokens
 * @property {number} [input]
 * @property {number} [output]
 * @property {number} [cache_read]
 * @property {number} [cache_write]
 */

/**
 * One spend entry, exactly as the worker sends it to the app.
 * @typedef {object} SpendEntry
 * @property {string} ref unique per job: `msg:<response id>` or `scripted:<attempt>`
 * @property {"api" | "fake"} mode
 * @property {string} model
 * @property {number} usd at most 6 decimals
 * @property {"reported" | "assumed"} accounted
 * @property {SpendTokens} tokens
 */

/**
 * @typedef {{ ok: true, result: Record<string, unknown>, demo: boolean, spend: SpendEntry[] }
 *   | { ok: false, category: string, retryAfterMs?: number, stopWorker?: true, spend: SpendEntry[] }} RunOutcome
 */

/**
 * A claimed job as the provider sees it (the `job` of the claim answer).
 * @typedef {object} Job
 * @property {string} id
 * @property {string} kind
 * @property {string} org_kind
 * @property {number} attempt
 * @property {Record<string, unknown>} payload
 */

/**
 * @typedef {Readonly<{ mode: string, model: string | null, apiKey: string | null }>} ProviderConfig
 */

/**
 * @typedef {object} RunContext
 * @property {AbortSignal} signal
 * @property {ProviderConfig} config
 * @property {typeof fetch} fetch the transport of an outbound model call
 * @property {() => number} clock
 * @property {import("../../public/shared/ai/schemas.js").KindRegistry} [kinds]
 */

/**
 * @typedef {Readonly<{
 *   code: "api" | "scripted",
 *   mode: "api" | "fake",
 *   kinds: readonly string[],
 *   capabilities: Readonly<{ structuredOutput: boolean, tools: false, build: false }>,
 *   check: (config: unknown) => null | { code: "E_PROVIDER_CONFIG", field: string },
 *   run: (job: Job, ctx: RunContext) => Promise<RunOutcome>,
 * }>} Provider
 */

const ENTRY_KEYS = Object.freeze(
  ["accounted", "mode", "model", "ref", "tokens", "usd"].sort(),
);
const TOKEN_KEYS = Object.freeze([
  "input",
  "output",
  "cache_read",
  "cache_write",
]);
const REF = /^[A-Za-z0-9._:-]{1,80}$/;
const TOKENS_MAX = 1000000000;

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The rule a spend entry breaks, or null.
 * @param {unknown} e
 * @param {string} mode
 * @returns {string | null}
 */
export function spendEntryRule(e, mode) {
  if (!isPlainObject(e)) return "entry";
  if (JSON.stringify(Object.keys(e).sort()) !== JSON.stringify(ENTRY_KEYS))
    return "keys";
  if (typeof e.ref !== "string" || !REF.test(e.ref)) return "ref";
  if (e.mode !== mode) return "mode";
  const models = /** @type {Readonly<Record<string, readonly string[]>>} */ (
    MODELS
  )[mode];
  if (typeof e.model !== "string" || !models?.includes(e.model)) return "model";
  const usd = e.usd;
  if (
    typeof usd !== "number" ||
    !Number.isFinite(usd) ||
    usd < 0 ||
    Number(usd.toFixed(6)) !== usd ||
    (mode === "fake" && usd !== 0)
  )
    return "usd";
  if (e.accounted !== "reported" && e.accounted !== "assumed")
    return "accounted";
  if (!isPlainObject(e.tokens)) return "tokens";
  for (const [k, v] of Object.entries(e.tokens))
    if (
      !TOKEN_KEYS.includes(k) ||
      typeof v !== "number" ||
      !Number.isSafeInteger(v) ||
      v < 0 ||
      v > TOKENS_MAX
    )
      return "tokens";
  return null;
}

/**
 * The first finding of an outcome of a run of `kind` by a provider of `mode`, or null.
 * @param {string} kind
 * @param {unknown} outcome
 * @param {string} mode
 * @param {import("../../public/shared/ai/schemas.js").KindRegistry} [kinds]
 * @returns {null | { path: string, rule: string }}
 */
export function checkOutcome(kind, outcome, mode, kinds = KINDS) {
  if (!isPlainObject(outcome)) return { path: "$", rule: "type" };
  if (!Array.isArray(outcome.spend)) return { path: "$.spend", rule: "type" };
  for (let i = 0; i < outcome.spend.length; i += 1) {
    const rule = spendEntryRule(outcome.spend[i], mode);
    if (rule !== null) return { path: `$.spend[${i}]`, rule };
  }
  if (outcome.ok === true) {
    const keys = Object.keys(outcome).sort().join();
    if (keys !== "demo,ok,result,spend") return { path: "$", rule: "keys" };
    if (typeof outcome.demo !== "boolean")
      return { path: "$.demo", rule: "type" };
    if (outcome.demo !== (mode === "fake"))
      return { path: "$.demo", rule: "mode" };
    const found = validateResult(kind, outcome.result, kinds);
    return found === null
      ? null
      : { path: `$.result${found.path.slice(1)}`, rule: found.rule };
  }
  if (outcome.ok === false) {
    for (const key of Object.keys(outcome))
      if (
        !["ok", "category", "retryAfterMs", "stopWorker", "spend"].includes(key)
      )
        return { path: `$.${key}`, rule: "unknown_key" };
    if (
      typeof outcome.category !== "string" ||
      (!RETRYABLE.includes(outcome.category) &&
        !NOT_RETRYABLE.includes(outcome.category))
    )
      return { path: "$.category", rule: "value" };
    if (
      outcome.retryAfterMs !== undefined &&
      !(
        typeof outcome.retryAfterMs === "number" &&
        Number.isSafeInteger(outcome.retryAfterMs) &&
        outcome.retryAfterMs >= 0
      )
    )
      return { path: "$.retryAfterMs", rule: "type" };
    if (outcome.stopWorker !== undefined && outcome.stopWorker !== true)
      return { path: "$.stopWorker", rule: "value" };
    return null;
  }
  return { path: "$.ok", rule: "type" };
}
