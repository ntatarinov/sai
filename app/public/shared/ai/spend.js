// The form of one spend entry (the code design M2WORK, 4.6.1 and 4.10.1): the one rule that the server checks
// on every entry a worker posts and that the worker reads in its provider contract, so neither side keeps a
// second copy. Plain data and a pure function, safe in a browser. The cap of a job is not a rule of one entry:
// the server checks it against the job's total booked spend.

import { MODELS } from "./limits.js";

/** The keys of a spend entry, sorted: exactly these, no other. */
export const SPEND_ENTRY_KEYS = Object.freeze([
  "accounted",
  "mode",
  "model",
  "ref",
  "tokens",
  "usd",
]);

/** The keys the tokens of an entry may have, each a whole number. */
export const SPEND_TOKEN_KEYS = Object.freeze([
  "input",
  "output",
  "cache_read",
  "cache_write",
]);

/** How an entry's usage was counted: reported by the model's answer, or assumed. */
export const SPEND_ACCOUNTED = Object.freeze(["reported", "assumed"]);

/** The form of the ref of an entry, unique per job (the key of the ledger). */
export const SPEND_REF = /^[A-Za-z0-9._:-]{1,80}$/;

/**
 * The largest usd of one entry: the largest value the ledger column (numeric(12, 6)) holds. The server books the
 * honest spend of a post that crosses a job's cap, so an entry's value must be one the ledger can store: a larger
 * one is refused as a form, never answered by a database error.
 */
export const SPEND_USD_MAX = 999999.999999;

/** The largest token count of one key. */
export const SPEND_TOKENS_MAX = 1000000000;

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The rule a spend entry of a worker of `mode` breaks, or null: exactly the keys of SPEND_ENTRY_KEYS; ref of
 * the form SPEND_REF; the worker's mode and a model of that mode; usd a finite number from 0 to SPEND_USD_MAX
 * with at most 6 decimals, and 0 in mode fake; accounted one of SPEND_ACCOUNTED; tokens an object of only the keys of
 * SPEND_TOKEN_KEYS, each a safe integer from 0 to SPEND_TOKENS_MAX.
 * @param {unknown} e
 * @param {string} mode
 * @returns {string | null}
 */
export function spendEntryRule(e, mode) {
  if (!isPlainObject(e)) return "entry";
  if (
    JSON.stringify(Object.keys(e).sort()) !== JSON.stringify(SPEND_ENTRY_KEYS)
  )
    return "keys";
  if (typeof e.ref !== "string" || !SPEND_REF.test(e.ref)) return "ref";
  if (e.mode !== mode) return "mode";
  const models = /** @type {Readonly<Record<string, readonly string[]>>} */ (
    MODELS
  )[mode];
  if (typeof e.model !== "string" || !models || !models.includes(e.model))
    return "model";
  const usd = e.usd;
  if (
    typeof usd !== "number" ||
    !Number.isFinite(usd) ||
    usd < 0 ||
    usd > SPEND_USD_MAX ||
    Number(usd.toFixed(6)) !== usd ||
    (mode === "fake" && usd !== 0)
  )
    return "usd";
  if (typeof e.accounted !== "string" || !SPEND_ACCOUNTED.includes(e.accounted))
    return "accounted";
  if (!isPlainObject(e.tokens)) return "tokens";
  for (const [k, v] of Object.entries(e.tokens))
    if (
      !SPEND_TOKEN_KEYS.includes(k) ||
      typeof v !== "number" ||
      !Number.isSafeInteger(v) ||
      v < 0 ||
      v > SPEND_TOKENS_MAX
    )
      return "tokens";
  return null;
}
