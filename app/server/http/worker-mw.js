import { withPlatform } from "../db/tx.js";
import { touchWorker } from "../db/worker-store.js";
import { workerTransaction } from "../services/workers.js";
import { isJsonType } from "./csrf.js";
import { HttpError } from "./errors.js";
import { countRequest } from "./rate-limit.js";
import { bodyShapeOf, parseBody } from "./schema.js";

// The request pipeline of the worker routes (REQ-118, TB3 of ARCH §1.2; the code design M2WORK, 4.4.2 and C1). It
// reads only `Authorization: Bearer swk_…`: never a cookie, the CSRF token, Origin or a session. Two worker
// transactions per request share one deadline taken at the start of the request: T1 finds the live worker of the
// token and counts the request in the worker's window of 600 a minute, and commits; T2 finds the worker again
// (a token revoked in between answers 401 here), marks it seen, checks the media type and the body, and runs the
// handler. A refusal of T2 rolls back T2 only, so every request of a known worker is counted, a refused one too.
// A token of the worker form that names no live worker (unknown or revoked) is counted by T1 under the limit of
// its client address, 60 a minute (decisions/0142 Addition 7; 429 past it), and T1 commits that count before the
// 401. The answer of a missing, malformed, unknown or revoked token is one and the same 401 auth_required. A
// handler's answer may carry `after` (the complete of a done ТЗ draft, the code design M3IV, 4.8): once T2 has
// committed, it runs as T3, a platform transaction with the same deadline (the audit writer runs only under
// platform settings); a failure of T3 is the usual 503 db_unavailable or 500 server_error, and the worker's retry
// of complete runs T3 again (it is idempotent).

/** @typedef {import("./auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("../services/workers.js").LiveWorker} LiveWorker */
/** @typedef {import("../services/jobs.js").JobsContext} JobsContext */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]>, after?: (q: Q) => Promise<void> }} RouteAnswer */

/**
 * What a handler of a worker route gets.
 * @typedef {object} WorkerRequest
 * @property {Q} q the query of T2 (worker settings)
 * @property {LiveWorker} worker
 * @property {Record<string, string>} params
 * @property {Record<string, any>} body the checked body; the route's shape types each value
 * @property {number} now the clock time of the request, ms since epoch
 */

/**
 * @typedef {object} WorkerRoute
 * @property {Readonly<{ worker: boolean }>} meta
 * @property {(req: WorkerRequest) => RouteAnswer | Promise<RouteAnswer>} handler
 */

const BEARER = /^Bearer (swk_[A-Za-z0-9_-]{43})$/;

/**
 * The worker token of an Authorization header, or null.
 * @param {string | null} header
 * @returns {string | null}
 */
export function bearerOf(header) {
  const m = header === null ? null : header.match(BEARER);
  return m ? m[1] : null;
}

/**
 * Runs one request of a worker route. Throws HttpError for a refusal and DbError for a database failure (each
 * after the rollback of its transaction); answers the handler's RouteAnswer after the commit of T2.
 * @param {AuthContext & { jobs: JobsContext }} ctx
 * @param {import("../db/index.js").Db | null} db
 * @param {WorkerRoute} route
 * @param {{ method: string, headers: Headers, params: Record<string, string>, bodyBytes: Uint8Array, clientIp: string | null, startedAt: number, noteActor: (kind: "worker") => void }} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runWorkerPipeline(ctx, db, route, req) {
  // 1: the bearer token of the worker form; no statement for anything else.
  const token = bearerOf(req.headers.get("authorization"));
  if (token === null) throw new HttpError("auth_required");
  // 2: keys configured, a database present.
  if (!ctx.keys) throw new HttpError("server_config");
  if (!db) throw new HttpError("db_unavailable");
  const keys = ctx.keys;
  const now = ctx.clock();
  const deadlineAt = req.startedAt + ctx.txDeadlineMs;
  // 3 (T1): the live worker and the count of its request, or the count of an unknown token under its address;
  // T1 writes nothing else and commits.
  await workerTransaction(
    db,
    keys,
    token,
    now,
    deadlineAt,
    async (q, worker) => {
      req.noteActor("worker");
      await countRequest(q, keys.mac, "worker", worker.id, now);
    },
    (q) =>
      countRequest(
        q,
        keys.mac,
        "worker_unknown",
        req.clientIp ?? "unknown",
        now,
      ),
  );
  // 4-7 (T2): the live worker again, seen, the media type and the body, the handler.
  const answer = await workerTransaction(
    db,
    keys,
    token,
    now,
    deadlineAt,
    async (q, worker) => {
      await touchWorker(q, worker.id, now);
      if (!isJsonType(req.headers)) throw new HttpError("unsupported_type");
      const body = parseBody(req.bodyBytes, bodyShapeOf(route));
      return route.handler({ q, worker, params: req.params, body, now });
    },
  );
  // 8 (T3): the platform transaction of the answer, after the commit of T2; it is not part of the answer.
  if (answer.after === undefined) return answer;
  const { after, ...out } = answer;
  await withPlatform(db, after, { deadlineAt });
  return out;
}
