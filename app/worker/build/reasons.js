// Why a build ends without its result (REQ-124; the code design M3BUILD, 4.6): closed codes only, no text. The
// message of an error is looked at for one setting name and is never passed on.

import { WAIT_REASONS } from "../../public/shared/ai/build-limits.js";

/**
 * The category and the reason of a failure of the engine or of a step of the build.
 * @param {unknown} err
 * @returns {{ category: string, reason: string }}
 */
export function failureOf(err) {
  const e =
    /** @type {{ name?: unknown, code?: unknown, message?: unknown } | null | undefined} */ (
      err
    );
  // the refusal of a setting by the core
  if (e?.name === "TeamError" && e.code === "E_CONFIG") {
    if (String(e.message).includes("SAI_TEAM_CLAUDE_VERSION"))
      return { category: "version_mismatch", reason: "cli_version" };
    return { category: "refused", reason: "cli_refused" };
  }
  return { category: "refused", reason: "internal" };
}

/**
 * The outcome of a build whose engine waits: for money it is the outcome budget, for anything else the build failed.
 * @param {string} reason the reason code of the wait
 * @returns {{ outcome: "budget" } | { outcome: "failed", reason: string }}
 */
export function waitOutcomeOf(reason) {
  if (reason === "budget") return { outcome: "budget" };
  return {
    outcome: "failed",
    reason: WAIT_REASONS.includes(reason) ? reason : "internal",
  };
}
