import { keysOf } from "../http/auth-mw.js";
import { HttpError } from "../http/errors.js";
import { withBody } from "../http/schema.js";
import {
  createWorker,
  listWorkers,
  revokeWorker,
} from "../services/workers.js";

// The admin routes of the worker tokens (REQ-118; the code design M2WORK, 4.4 rows A1-A3), for the section
// «Программы-исполнители» of the admin page. Only the platform admin reaches them: everyone else, an anonymous
// caller too, gets the uniform 404 before any other check (meta.admin). Creation and revocation consume a re-auth
// token of the purpose worker_token in the transaction of the action and write one audit row each; the token is
// shown once in the answer of the creation and is never stored but as its HMAC.

/** @typedef {import("../http/auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../http/auth-mw.js").PipelineRequest} PipelineRequest */
/** @typedef {import("../auth/sessions.js").Session} Session */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]> }} RouteAnswer */

/**
 * @param {string | null} reauth
 */
const adminMeta = (reauth) =>
  Object.freeze({
    tenant: false,
    admin: true,
    reauth,
    worker: false,
    session: true,
    rateLimit: /** @type {"user"} */ ("user"),
  });

/**
 * @param {AuthContext} ctx
 */
export function adminWorkerRoutes(ctx) {
  /** GET /api/admin/workers (A1). @param {PipelineRequest} req @returns {Promise<RouteAnswer>} */
  async function list(req) {
    return { status: 200, body: { workers: await listWorkers(req.q) } };
  }

  /** POST /api/admin/workers (A2). @param {PipelineRequest} req @returns {Promise<RouteAnswer>} */
  async function create(req) {
    const session = /** @type {Session} */ (req.session);
    const r = await createWorker(req.q, keysOf(ctx), {
      name: req.body.name,
      mode: req.body.mode,
      adminId: session.userId,
      reauthId: /** @type {string} */ (req.reauthId),
      ip: req.clientIp,
      now: req.now,
    });
    return {
      status: 201,
      body: { id: r.id, token: r.token, mode: r.mode, isolation: r.isolation },
    };
  }

  /** DELETE /api/admin/workers/:id (A3). @param {PipelineRequest} req @returns {Promise<RouteAnswer>} */
  async function revoke(req) {
    const session = /** @type {Session} */ (req.session);
    const r = await revokeWorker(req.q, keysOf(ctx), {
      id: req.params.id ?? "",
      adminId: session.userId,
      reauthId: /** @type {string} */ (req.reauthId),
      ip: req.clientIp,
      now: req.now,
    });
    if (r === null) throw new HttpError("not_found");
    return { status: 200, body: { ok: true, revoked_at: r.revokedAt } };
  }

  const row = (
    /** @type {string} */ method,
    /** @type {string} */ path,
    /** @type {string | null} */ reauth,
    /** @type {(req: PipelineRequest) => Promise<RouteAnswer>} */ handler,
    /** @type {import("../http/schema.js").Shape} */ shape,
  ) =>
    withBody(
      Object.freeze({ method, path, meta: adminMeta(reauth), handler }),
      shape,
    );

  return [
    row("GET", "/api/admin/workers", null, list, {}),
    row("POST", "/api/admin/workers", "worker_token", create, {
      name: { kind: "text", min: 1, max: 60 },
      mode: { kind: "enum", values: ["api", "fake"] },
      isolation: { kind: "enum", values: ["host"], optional: true },
    }),
    row("DELETE", "/api/admin/workers/:id", "worker_token", revoke, {}),
  ];
}
