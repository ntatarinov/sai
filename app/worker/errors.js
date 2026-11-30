// The errors of the worker (REQ-119; the code design M2WORK, 4.10.1). A WorkerError carries a closed code and a
// message that names a variable, a check or a rule, never a value: no token, key, path content or customer text
// is ever put into an error, so a line built from one can be printed.

/** The closed list of the worker's error codes. */
export const WORKER_ERROR_CODES = Object.freeze([
  "E_CONFIG",
  "E_START",
  "E_PROVIDER",
  "E_PROVIDER_CONFIG",
  "E_ABORTED",
  "E_GUARD_TAMPERED",
  "E_TOKEN_REFUSED",
]);

/** @typedef {"E_CONFIG" | "E_START" | "E_PROVIDER" | "E_PROVIDER_CONFIG" | "E_ABORTED" | "E_GUARD_TAMPERED" | "E_TOKEN_REFUSED"} WorkerErrorCode */

export class WorkerError extends Error {
  /**
   * @param {WorkerErrorCode} code
   * @param {string} message names a variable, a check or a rule, never a value
   * @param {{ reason?: string, spend?: ReadonlyArray<unknown> }} [extra] the closed reason of a guard refusal; the
   *   spend entries an aborted run already knows
   */
  constructor(code, message, extra = {}) {
    super(message);
    this.name = "WorkerError";
    /** @type {WorkerErrorCode} */
    this.code = code;
    /** @type {string | undefined} */
    this.reason = extra.reason;
    /** @type {ReadonlyArray<unknown>} */
    this.spend = extra.spend ?? [];
  }
}
