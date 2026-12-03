// The honest waiting line of the AI interview (the code design M3IV, 4.5.6): while the analyst
// prepares a question or writes the ТЗ, the page polls the interview every POLL_MS and shows the whole seconds since
// the work was really queued (`waiting_since` of the server, the job's own creation time), so a reload of the page
// does not restart the count; from LATE_AFTER_S seconds on it adds the line that the answer is late. The clock is
// passed in, so the function is pure and safe in a browser and in Node.

/** How often the page reads the interview again while a job is queued or running, in milliseconds. */
export const POLL_MS = 2000;

/** From this many seconds of waiting on, the page says that the answer is late. */
export const LATE_AFTER_S = 120;

/**
 * The seconds waited and whether the answer is late: seconds = max(0, floor((nowMs − the time of sinceIso) / 1000)),
 * late = seconds ≥ LATE_AFTER_S. A time that cannot be read counts as no wait (0 s, not late).
 * @param {string} sinceIso the moment the work was queued, an ISO 8601 time
 * @param {number} nowMs the clock of the page, in milliseconds since the epoch
 * @returns {{ seconds: number, late: boolean }}
 */
export function waitingState(sinceIso, nowMs) {
  const since = Date.parse(sinceIso);
  const seconds =
    Number.isFinite(since) && Number.isFinite(nowMs)
      ? Math.max(0, Math.floor((nowMs - since) / 1000))
      : 0;
  return { seconds, late: seconds >= LATE_AFTER_S };
}
