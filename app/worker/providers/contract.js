import {
  MODELS,
  MODES,
  NOT_RETRYABLE,
  RETRYABLE,
} from "../../public/shared/ai/limits.js";
import {
  KINDS,
  resultFinding,
  validateResult,
} from "../../public/shared/ai/schemas.js";
import {
  SPEND_ACCOUNTED,
  SPEND_REF,
  SPEND_TOKEN_KEYS,
  spendEntryRule,
} from "../../public/shared/ai/spend.js";

export { spendEntryRule };

// The provider contract (REQ-119 criterion 4; decisions/0127, audit R-8; the code design M2WORK, 4.10.1). A provider
// has a code, the mode it serves, the job kinds it can run, its capabilities, check(config) and run(job, ctx). run
// answers a RunOutcome: a result with its demo flag and spend entries, or a failure category of ARCH §8.5 with the
// spend known so far; an aborted signal makes it reject a WorkerError E_ABORTED with no result. checkOutcome is
// the shape the conformance suite reads; given the job's payload it checks the result by resultFinding, the same
// check the loop runs on every result before it completes a job (the code design M3IV, 4.9.1), and the app checks
// the content again (a refusal is a closed exit). The form of a spend entry is the one rule of
// public/shared/ai/spend.js, the same the app checks. spendRecordOf is the closed form in which the loop writes
// an entry to its unbooked file: usage numbers and closed codes only.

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

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Every model name of every mode. */
const ALL_MODELS = Object.freeze(Object.values(MODELS).flat());

/**
 * @param {unknown} value
 * @param {readonly string[]} closed
 * @returns {string | null}
 */
const closedOrNull = (value, closed) =>
  typeof value === "string" && closed.includes(value) ? value : null;

/**
 * @param {unknown} value
 * @returns {number | null}
 */
const numberOrNull = (value) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * The closed record of a spend entry for the unbooked file (decisions/0142 Addition 4 and Addition 7): exactly
 * the keys ref, mode, model, usd, accounted and tokens, whatever else the entry holds; each text kept only when
 * it is of its closed form (the ref form, a mode, a model name, a way of accounting), else null; usd and each of
 * the four token counts kept only as a finite number, else null; a token key the entry lacks stays out. No text
 * a provider put into an entry reaches the file.
 * @param {unknown} e
 * @returns {{ ref: string | null, mode: string | null, model: string | null, usd: number | null, accounted: string | null, tokens: Record<string, number | null> }}
 */
export function spendRecordOf(e) {
  const v = isPlainObject(e) ? e : {};
  const t = isPlainObject(v.tokens) ? v.tokens : {};
  /** @type {Record<string, number | null>} */
  const tokens = {};
  for (const k of SPEND_TOKEN_KEYS)
    if (Object.hasOwn(t, k)) tokens[k] = numberOrNull(t[k]);
  return {
    ref: typeof v.ref === "string" && SPEND_REF.test(v.ref) ? v.ref : null,
    mode: closedOrNull(v.mode, MODES),
    model: closedOrNull(v.model, ALL_MODELS),
    usd: numberOrNull(v.usd),
    accounted: closedOrNull(v.accounted, SPEND_ACCOUNTED),
    tokens,
  };
}

/**
 * The first finding of an outcome of a run of `kind` by a provider of `mode`, or null. Given the job's payload, the
 * result is checked by resultFinding (for spec_draft: the ТЗ body against the refs of its payload); without it, by
 * validateResult.
 * @param {string} kind
 * @param {unknown} outcome
 * @param {string} mode
 * @param {import("../../public/shared/ai/schemas.js").KindRegistry} [kinds]
 * @param {unknown} [payload] the payload of the job that was run
 * @returns {null | { path: string, rule: string }}
 */
export function checkOutcome(kind, outcome, mode, kinds = KINDS, payload) {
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
    const found =
      payload === undefined
        ? validateResult(kind, outcome.result, kinds)
        : resultFinding(kind, outcome.result, payload, kinds);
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
