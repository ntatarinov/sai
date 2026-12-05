import { REASON_MAX } from "../../public/shared/spec/edit.js";
import { HttpError } from "../http/errors.js";
import { withPlan } from "../http/plan.js";
import { withBody } from "../http/schema.js";
import {
  diffSpec,
  listSpecs,
  planApprove,
  planEdit,
  readSpec,
  runApprove,
  runDraftRetry,
  runEdit,
} from "../services/specs.js";

// The tenant routes of the ТЗ versions (REQ-123; the code design M3IV, 4.6.1 rows T1-T6): the list, one version,
// the comparison of two versions, the edit (version n + 1 with a reason), the approval (org_owner, by sha256) and
// the retry of a failed draft, all of the session's own organisation (a project of another organisation answers the
// same 404 as a missing one). The edit and the approval have a plan (http/plan.js): it runs on the platform settings
// of the request transaction, its audit row is appended, then the handler runs under tenant settings, so the audit
// row commits with the action. The organisation is the session's, never a body key.

/** @typedef {import("../http/auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../http/auth-mw.js").PipelineRequest} PipelineRequest */
/** @typedef {import("../auth/sessions.js").Session} Session */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]> }} RouteAnswer */

const TENANT_META = Object.freeze({
  tenant: true,
  admin: false,
  reauth: null,
  worker: false,
  session: true,
  rateLimit: /** @type {"user"} */ ("user"),
});

/** The sha256 of a body: 64 lower-case hex signs. */
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * @param {AuthContext} ctx
 */
export function specRoutes(ctx) {
  /** The organisation of the session. @param {PipelineRequest} req */
  const orgOf = (req) =>
    /** @type {string} */ (/** @type {Session} */ (req.session).orgId);

  /** GET /api/projects/:id/specs (T1). @param {PipelineRequest} req */
  async function list(req) {
    const specs = await listSpecs(
      req.q,
      req.params.id ?? "",
      orgOf(req),
      req.now,
    );
    if (!specs) throw new HttpError("not_found");
    return { status: 200, body: specs };
  }

  /** GET /api/projects/:id/specs/:v (T2). @param {PipelineRequest} req */
  async function read(req) {
    const spec = await readSpec(
      req.q,
      req.params.id ?? "",
      orgOf(req),
      req.params.v ?? "",
    );
    if (!spec) throw new HttpError("not_found");
    return { status: 200, body: spec };
  }

  /** GET /api/projects/:id/specs/:v/diff/:from (T3). @param {PipelineRequest} req */
  async function diff(req) {
    const d = await diffSpec(
      req.q,
      req.params.id ?? "",
      orgOf(req),
      req.params.v ?? "",
      req.params.from ?? "",
    );
    if (!d) throw new HttpError("not_found");
    return { status: 200, body: d };
  }

  const row = (
    /** @type {string} */ method,
    /** @type {string} */ path,
    /** @type {(req: PipelineRequest) => Promise<RouteAnswer>} */ handler,
    /** @type {import("../http/schema.js").Shape} */ shape,
  ) =>
    withBody(
      Object.freeze({ method, path, meta: TENANT_META, handler }),
      shape,
    );

  return [
    row("GET", "/api/projects/:id/specs", list, {}),
    row("GET", "/api/projects/:id/specs/:v", read, {}),
    row("GET", "/api/projects/:id/specs/:v/diff/:from", diff, {}),
    withPlan(
      row("POST", "/api/projects/:id/specs", runEdit, {
        base_version: { kind: "int", min: 1, max: 10000 },
        body: { kind: "json", type: "object" },
        reason: { kind: "text", min: 1, max: REASON_MAX },
      }),
      planEdit,
    ),
    withPlan(
      row("POST", "/api/projects/:id/specs/:v/approve", runApprove, {
        sha256: { kind: "form", re: SHA256 },
        confirm_blocking: { kind: "bool", optional: true },
      }),
      (req) => planApprove(ctx, req),
    ),
    row("POST", "/api/projects/:id/specs/retry", runDraftRetry, {}),
  ];
}
