// Stable error codes of the JSON API (ARCH §13): the body is always {"error": "<code>"}.

/** @typedef {"not_found" | "bad_request" | "body_too_large" | "bad_encoding" | "site_closed" | "server_error" | "server_config" | "bad_json" | "bad_body" | "bad_answers" | "unknown_question" | "unknown_option" | "wrong_kind" | "demo_unavailable" | "auth_required" | "invalid_credentials" | "totp_required" | "totp_invalid" | "origin_refused" | "csrf_refused" | "reauth_required" | "unsupported_type" | "password_rules" | "unknown_purpose" | "reset_invalid" | "totp_state" | "locked" | "reauth_locked" | "rate_limited" | "db_unavailable" | "personal_data_gate" | "registration_closed" | "forbidden" | "owner_identity_required" | "consent_required" | "consent_stale" | "account_exists" | "lease_lost" | "invalid_output" | "invalid_spend" | "invalid_category" | "ai_not_enabled" | "wrong_stage" | "interview_closed" | "question_closed" | "bad_answer" | "spec_invalid" | "spec_unchanged" | "not_newest" | "sha_mismatch" | "confirm_needed" | "nothing_to_retry" | "draft_limit"} ErrorCode */

/** @type {Readonly<Record<ErrorCode, number>>} */
export const ERROR_STATUS = Object.freeze({
  not_found: 404,
  bad_request: 400,
  body_too_large: 413,
  bad_encoding: 400,
  site_closed: 503,
  server_error: 500,
  server_config: 503,
  // The demo routes (the code design of the public landing, 4.7): a result body that is not JSON, not an
  // object with exactly the key answers, or answers that are not an object; the three refusals of the
  // engine that a page can cause; and an intake that is missing or broken, or an engine that throws.
  bad_json: 400,
  bad_body: 400,
  bad_answers: 400,
  unknown_question: 400,
  unknown_option: 400,
  wrong_kind: 400,
  demo_unavailable: 503,
  // Accounts (the code design M2AUTH, 4.8): the request pipeline and the auth and admin routes.
  auth_required: 401,
  invalid_credentials: 401,
  totp_required: 401,
  totp_invalid: 401,
  origin_refused: 403,
  csrf_refused: 403,
  reauth_required: 403,
  unsupported_type: 415,
  password_rules: 400,
  unknown_purpose: 400,
  reset_invalid: 400,
  totp_state: 409,
  locked: 429,
  reauth_locked: 429,
  rate_limited: 429,
  db_unavailable: 503,
  // Invitations, consent and projects (the code design M2PROJ, 4.3.4).
  personal_data_gate: 403,
  registration_closed: 403,
  forbidden: 403,
  owner_identity_required: 400,
  consent_required: 400,
  consent_stale: 400,
  account_exists: 409,
  // The worker routes (the code design M2WORK, 4.5): a write on a lease the worker no longer holds, and the
  // three content refusals of the services (a result, a spend entry, a failure category).
  lease_lost: 409,
  invalid_output: 422,
  invalid_spend: 422,
  invalid_category: 422,
  // The interview and ТЗ routes (the code design M3IV, 4.6.2; draft_limit by decisions/0146 Addition 7).
  ai_not_enabled: 403,
  wrong_stage: 409,
  interview_closed: 409,
  question_closed: 409,
  bad_answer: 422,
  spec_invalid: 422,
  spec_unchanged: 422,
  not_newest: 409,
  sha_mismatch: 409,
  confirm_needed: 409,
  nothing_to_retry: 409,
  draft_limit: 409,
});

/**
 * Every code that the auth, admin, invitation and project routes (rows 4-29 of the route table) can answer, including the codes
 * the app answers before any route (the body limit, the site gate); the pages map each to
 * `auth_err_<code>` (the code design M2AUTH, 4.8).
 * @type {ReadonlyArray<ErrorCode>}
 */
export const AUTH_CODES = Object.freeze([
  "not_found",
  "body_too_large",
  "site_closed",
  "bad_json",
  "bad_body",
  "server_error",
  "server_config",
  "auth_required",
  "invalid_credentials",
  "totp_required",
  "totp_invalid",
  "origin_refused",
  "csrf_refused",
  "reauth_required",
  "unsupported_type",
  "password_rules",
  "unknown_purpose",
  "reset_invalid",
  "totp_state",
  "locked",
  "reauth_locked",
  "rate_limited",
  "db_unavailable",
  // The eight codes of the invitation, consent, deletion and project routes (the code design M2PROJ, 4.3.4).
  "personal_data_gate",
  "registration_closed",
  "forbidden",
  "owner_identity_required",
  "consent_required",
  "consent_stale",
  "account_exists",
  "bad_request",
  // The twelve codes of the interview and ТЗ routes (the code design M3IV, 4.6.2; draft_limit by decisions/0146
  // Addition 7).
  "ai_not_enabled",
  "wrong_stage",
  "interview_closed",
  "question_closed",
  "bad_answer",
  "spec_invalid",
  "spec_unchanged",
  "not_newest",
  "sha_mismatch",
  "confirm_needed",
  "nothing_to_retry",
  "draft_limit",
]);

/**
 * Every code a worker route can answer (the code design M2WORK, 4.5), including the codes the app answers
 * before any route (the body limit, the site gate) and the uniform 404 of a path the router does not know. No
 * page shows them: a worker reads them, so they have no page text and AUTH_CODES stays as it is.
 * @type {ReadonlyArray<ErrorCode>}
 */
export const WORKER_CODES = Object.freeze([
  "auth_required",
  "rate_limited",
  "unsupported_type",
  "bad_json",
  "bad_body",
  "body_too_large",
  "site_closed",
  "server_config",
  "db_unavailable",
  "server_error",
  "not_found",
  "lease_lost",
  "invalid_output",
  "invalid_spend",
  "invalid_category",
]);

export class HttpError extends Error {
  /**
   * @param {ErrorCode} code
   * @param {{ retryAfter?: number }} [extra] the seconds of a Retry-After header (a 429 answer)
   */
  constructor(code, extra = {}) {
    super(code);
    this.code = code;
    this.status = ERROR_STATUS[code];
    /** @type {number | undefined} */
    this.retryAfter = extra.retryAfter;
  }
}

/**
 * @param {ErrorCode} code
 * @returns {string}
 */
export function errorBody(code) {
  return JSON.stringify({ error: code });
}

/** The uniform 404 of every unknown /api address (REQ-108, criterion 5). */
export const UNIFORM_404 = errorBody("not_found");
