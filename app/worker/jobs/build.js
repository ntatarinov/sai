import { validatePayload } from "../../public/shared/ai/schemas.js";
import { specSha256 } from "../../public/shared/spec/canonical.js";

// The handler of the job kind build (REQ-124; the code design M3BUILD, 4.6): a job handler, not a model provider.
// Built so far: the check of the payload and of the sha256 of its body, both before anything is written on the disk.
// The later steps of 4.6 are not built yet, so a payload that passes is refused with the reason internal.

/** @typedef {import("./contract.js").JobHandler} JobHandler */
/** @typedef {import("./contract.js").HandlerOutcome} HandlerOutcome */

/**
 * A failed outcome with its closed category and reason, and no spend.
 * @param {string} category
 * @param {string} reason one of BUILD_REASONS
 * @returns {HandlerOutcome}
 */
const failed = (category, reason) => ({
  ok: false,
  category,
  reason,
  spend: [],
});

/**
 * @returns {JobHandler}
 */
export function createBuildHandler() {
  return Object.freeze({
    kind: "build",
    async run(/** @type {import("./contract.js").Job} */ job) {
      // (1) the payload.
      const finding = validatePayload("build", job.payload);
      if (finding !== null)
        return failed(
          "invalid_input",
          finding.path === "$.org_id" ? "org_id" : "payload",
        );
      // (2) the sha256 of the body, before any write.
      const { body, sha256 } =
        /** @type {{ body: unknown, sha256: string }} */ (job.payload);
      if ((await specSha256(body)) !== sha256)
        return failed("spec_tampered", "sha_mismatch");
      return failed("refused", "internal");
    },
  });
}
