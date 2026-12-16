// The spend of a build (REQ-124; the code design M3BUILD, 4.9): one entry per BUDGET_SPENT event of the engine, and
// the queue of the entries that are not yet posted. An entry is a record of money: it leaves the queue only when the
// post that carried it was confirmed, or when the whole rest is handed over.

import { LIMITS } from "../../public/shared/ai/build-limits.js";
import { spendEntryRule } from "../../public/shared/ai/spend.js";

/** @typedef {import("../providers/contract.js").SpendEntry} SpendEntry */

/**
 * The entry of one BUDGET_SPENT event. The number of the event makes its ref, unique in the job. In the mode fake no
 * money is spent: the model is `scripted` and usd is 0. Throws when the entry would not be one the app takes: such
 * an event ends the build and is never skipped in silence.
 * @param {{ seq: number, data: { cost_usd: number, accounted: "reported" | "assumed" } }} event
 * @param {object} o
 * @param {"api" | "fake"} o.mode the mode of the worker
 * @param {string | null} o.model the model of the mode api
 * @returns {SpendEntry}
 */
export function entryOf(event, { mode, model }) {
  if (!Number.isSafeInteger(event.seq) || event.seq < 1)
    throw new Error("spend: a spend event without its number");
  const entry = /** @type {SpendEntry} */ ({
    ref: `build:${event.seq}`,
    mode,
    model: mode === "fake" ? "scripted" : model,
    usd: mode === "fake" ? 0 : event.data.cost_usd,
    accounted: event.data.accounted,
    tokens: {},
  });
  const rule = spendEntryRule(entry, mode);
  if (rule !== null)
    throw new Error(`spend: an entry of a build breaks the rule ${rule}`);
  return entry;
}

/**
 * @typedef {object} SpendQueue
 * @property {(entry: SpendEntry) => void} push
 * @property {(n?: number) => SpendEntry[]} take the oldest entries, at most 20 and at most n; they stay in the queue
 * @property {(n: number) => void} confirm removes n entries of the last take: an entry that no take handed out is
 *   never removed
 * @property {() => SpendEntry[]} rest hands every entry over, in order, and leaves the queue empty; a confirm of an
 *   earlier take then removes nothing
 */

/** @returns {SpendQueue} */
export function createSpendQueue() {
  /** @type {SpendEntry[]} */
  const held = [];
  // how many entries at the head the last take handed out and no confirm has removed yet
  let taken = 0;
  return Object.freeze({
    push(entry) {
      held.push(entry);
    },
    take(n = LIMITS.spendBatch) {
      taken = Math.min(n, LIMITS.spendBatch, held.length);
      return held.slice(0, taken);
    },
    confirm(n) {
      const gone = Math.min(n, taken);
      held.splice(0, gone);
      taken -= gone;
    },
    rest() {
      taken = 0;
      return held.splice(0);
    },
  });
}
