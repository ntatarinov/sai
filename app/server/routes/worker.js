import { KIND_NAMES } from "../../public/shared/ai/limits.js";
import { keysOf } from "../http/auth-mw.js";
import { withBody } from "../http/schema.js";
import {
  bookSpend,
  claim,
  complete,
  fail,
  heartbeat,
} from "../services/jobs.js";

// The worker routes (REQ-118, ARCH §8.2; the code design M2WORK, 4.4 rows W1-W5). They take the worker pipeline of
// server/http/worker-mw.js (meta.worker): the bearer token of a live worker, the count of 600 a minute, the strict
// body by the shape of each row (a shape error is 400 bad_body), then the handler in the worker transaction. The
// services check the content (422) and fence every write (409 lease_lost, a body with no field of the job). The
// organisation of a job always comes from the job row, never from a body. A hand-back or a spend post whose
// honest spend took the job over its cap and ended it (failed, category budget; decisions/0142 Addition 9) answers
// 200 with the one extra field `budget: true`; every other answer keeps its form. The complete of a done job whose
// kind has an effect with a platform transaction (a ТЗ draft, the code design M3IV, 4.8) hands its body `after` on
// to the worker pipeline, which runs it after the worker transaction has committed; it is never part of the answer.

/** @typedef {import("../http/auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../services/jobs.js").JobsContext} JobsContext */
/** @typedef {import("../http/worker-mw.js").WorkerRequest} WorkerRequest */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]>, after?: (q: import("../db/index.js").Q) => Promise<void> }} RouteAnswer */

/** The header of the poll hint on a 204 answer, which can carry no body (the code design M2WORK, C3). */
export const POLL_HEADER = "Sai-Next-Poll-Ms";

const WORKER_META = Object.freeze({
  tenant: false,
  admin: false,
  reauth: null,
  worker: true,
  session: false,
  rateLimit: /** @type {"worker"} */ ("worker"),
});

const VERSION = /^[0-9A-Za-z._+-]{1,40}$/;
const LEASE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CATEGORY = /^[a-z_]{1,40}$/;

/** @type {import("../http/schema.js").Field} */
const EPOCH = { kind: "int", min: 1, max: 2147483647 };

/**
 * @param {AuthContext & { jobs: JobsContext }} ctx
 */
export function workerRoutes(ctx) {
  const deps = (/** @type {WorkerRequest} */ req) => ({
    now: req.now,
    mac: keysOf(ctx).mac,
    jobs: ctx.jobs,
    auth: ctx,
  });

  /** POST /api/worker/claim (W1). @param {WorkerRequest} req @returns {Promise<RouteAnswer>} */
  async function claimJob(req) {
    const r = await claim(
      req.q,
      req.worker,
      {
        kinds: req.body.kinds,
        version: req.body.version,
        claudeVersion: req.body.claude_version ?? null,
      },
      deps(req),
    );
    if (r.status === 204)
      return {
        status: 204,
        body: null,
        headers: [[POLL_HEADER, String(r.nextPollMs)]],
      };
    return { status: 200, body: r.body };
  }

  /** POST /api/worker/jobs/:id/heartbeat (W2). @param {WorkerRequest} req @returns {Promise<RouteAnswer>} */
  async function beat(req) {
    const r = await heartbeat(
      req.q,
      req.worker,
      req.params.id ?? "",
      { leaseToken: req.body.lease_token, epoch: req.body.epoch },
      deps(req),
    );
    return {
      status: 200,
      body: { lease_expires_at: r.leaseExpiresAt, control: r.control },
    };
  }

  /** POST /api/worker/jobs/:id/complete (W3). @param {WorkerRequest} req @returns {Promise<RouteAnswer>} */
  async function done(req) {
    const r = await complete(
      req.q,
      req.worker,
      req.params.id ?? "",
      {
        leaseToken: req.body.lease_token,
        epoch: req.body.epoch,
        result: req.body.result,
        demo: req.body.demo,
        spend: req.body.spend,
      },
      deps(req),
    );
    const body = r.budget === true ? { ok: true, budget: true } : { ok: true };
    return r.after === undefined
      ? { status: 200, body }
      : { status: 200, body, after: r.after };
  }

  /** POST /api/worker/jobs/:id/fail (W4). @param {WorkerRequest} req @returns {Promise<RouteAnswer>} */
  async function failed(req) {
    const r = await fail(
      req.q,
      req.worker,
      req.params.id ?? "",
      {
        leaseToken: req.body.lease_token,
        epoch: req.body.epoch,
        category: req.body.category,
        retryAfterS: req.body.retry_after_s ?? null,
        spend: req.body.spend,
      },
      deps(req),
    );
    const body = { requeued: r.requeued, run_after: r.runAfter };
    return {
      status: 200,
      body: r.budget ? { ...body, budget: true } : body,
    };
  }

  /** POST /api/worker/jobs/:id/spend (W5). @param {WorkerRequest} req @returns {Promise<RouteAnswer>} */
  async function spend(req) {
    const r = await bookSpend(
      req.q,
      req.worker,
      req.params.id ?? "",
      { epoch: req.body.epoch, spend: req.body.spend },
      deps(req),
    );
    return {
      status: 200,
      body:
        r.budget === true
          ? { booked: r.booked, budget: true }
          : { booked: r.booked },
    };
  }

  const row = (
    /** @type {string} */ path,
    /** @type {(req: WorkerRequest) => Promise<RouteAnswer>} */ handler,
    /** @type {import("../http/schema.js").Shape} */ shape,
  ) =>
    withBody(
      Object.freeze({ method: "POST", path, meta: WORKER_META, handler }),
      shape,
    );

  /** @type {import("../http/schema.js").Shape} */
  const lease = {
    lease_token: { kind: "form", re: LEASE_TOKEN },
    epoch: EPOCH,
  };

  return [
    row("/api/worker/claim", claimJob, {
      version: { kind: "form", re: VERSION },
      claude_version: { kind: "form", re: VERSION, optional: true },
      kinds: { kind: "list", values: KIND_NAMES, min: 1, max: 4 },
    }),
    row("/api/worker/jobs/:id/heartbeat", beat, lease),
    row("/api/worker/jobs/:id/complete", done, {
      ...lease,
      result: { kind: "json", type: "object" },
      demo: { kind: "bool" },
      spend: { kind: "json", type: "array", maxItems: 20 },
    }),
    row("/api/worker/jobs/:id/fail", failed, {
      ...lease,
      category: { kind: "form", re: CATEGORY },
      retry_after_s: { kind: "int", min: 0, max: 3600, optional: true },
      spend: { kind: "json", type: "array", maxItems: 20 },
    }),
    row("/api/worker/jobs/:id/spend", spend, {
      epoch: EPOCH,
      spend: { kind: "json", type: "array", minItems: 1, maxItems: 20 },
    }),
  ];
}
