// The office rows of a build that wait to be sent (REQ-124; the code design M3BUILD, 4.8): pushed as the engine
// writes its journal, taken in batches and removed only once the app has them. The rows are for display, so the
// buffer is bounded: past its size the oldest rows are dropped and counted, and the build goes on.

import { LIMITS } from "../../public/shared/ai/build-limits.js";

/** @typedef {ReturnType<typeof import("../../public/shared/office/project-events.js").createProjector>} Projector */
/** @typedef {ReturnType<Projector["checksRow"]>} Row */

/**
 * @typedef {object} RowBuffer
 * @property {(rows: ReadonlyArray<Row>) => boolean} push appends; true for the one push that drops the first row of
 *   the job
 * @property {(n?: number) => Row[]} take the next batch, which stays in the buffer
 * @property {(n: number) => void} confirm removes n rows of the last take; a row that no take handed out is never
 *   removed, also when rows of the batch were dropped while it was under way
 * @property {number} size
 * @property {number} dropped the rows dropped since the start
 */

/**
 * @param {object} [o]
 * @param {() => number} [o.clock] named by the design; the buffer itself keeps no time
 * @param {number} [o.max] the most rows that wait
 * @returns {RowBuffer}
 */
export function createRowBuffer({ max = LIMITS.eventsBufferMax } = {}) {
  /** @type {Row[]} */
  const held = [];
  let dropped = 0;
  // how many rows at the head the last take handed out and no confirm has removed yet
  let taken = 0;
  return Object.freeze({
    push(rows) {
      for (const row of rows) held.push(row);
      const over = held.length - max;
      if (over <= 0) return false;
      held.splice(0, over);
      taken = Math.max(0, taken - over);
      const first = dropped === 0;
      dropped += over;
      return first;
    },
    take(n = LIMITS.eventsBatch) {
      taken = Math.min(n, held.length);
      return held.slice(0, taken);
    },
    confirm(n) {
      const gone = Math.min(n, taken);
      held.splice(0, gone);
      taken -= gone;
    },
    get size() {
      return held.length;
    },
    get dropped() {
      return dropped;
    },
  });
}
