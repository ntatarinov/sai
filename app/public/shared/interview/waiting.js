// The honest waiting line of the AI interview (the code design M3IV, 4.5.6): while the analyst
// prepares a question or writes the ТЗ, the page polls the interview (every POLL_MS for the first FAST_FOR_S seconds
// of the wait, then every SLOW_POLL_MS, so two waiting tabs stay well under the session's request limit) and shows
// the whole seconds since the work was really queued (`waiting_since` of the server, the job's own creation time),
// so a reload of the page does not restart the count; from LATE_AFTER_S seconds on it adds the line that the answer
// is late. The clock is passed in, so the functions are pure and safe in a browser and in Node.

/** How often the page reads the interview again in the first FAST_FOR_S seconds of a wait, in milliseconds. */
export const POLL_MS = 2000;

/** For this many seconds of a wait the page reads every POLL_MS; after them every SLOW_POLL_MS. */
export const FAST_FOR_S = 60;

/** How often the page reads the interview again after the first FAST_FOR_S seconds of a wait, in milliseconds. */
export const SLOW_POLL_MS = 5000;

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

/**
 * The pause before the next read of a waiting page: POLL_MS while the wait is shorter than FAST_FOR_S seconds (also
 * with no known start, or one that cannot be read), else SLOW_POLL_MS.
 * @param {string | null} sinceIso the moment the work was queued, an ISO 8601 time, or null when none is known
 * @param {number} nowMs the clock of the page, in milliseconds since the epoch
 * @returns {number}
 */
export function pollDelay(sinceIso, nowMs) {
  if (sinceIso === null) return POLL_MS;
  return waitingState(sinceIso, nowMs).seconds < FAST_FOR_S
    ? POLL_MS
    : SLOW_POLL_MS;
}
