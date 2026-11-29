import crypto from "node:crypto";
import { msOf } from "../db/auth-store.js";
import { withWorker, UUID } from "../db/tx.js";
import {
  findLiveWorker,
  insertWorker,
  listWorkerRows,
  revokeWorkerRow,
} from "../db/worker-store.js";
import { HttpError } from "../http/errors.js";
import { appendAudit } from "./audit.js";

// The worker tokens (REQ-118; the code design M2WORK, 4.6.1, C5 and C6). Services hold the rules and never run a
// statement: every statement is a named function of db/worker-store.js. createWorker, listWorkers and revokeWorker
// run in the platform transaction of the admin pipeline, so the audit row commits with the action; the token text
// is returned once and is never stored, logged or audited (only its HMAC is kept). workerTransaction is the one
// place that opens a worker transaction (the helper of db/tx.js): the worker pipeline calls it twice per request.

/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("../db/index.js").Db} Db */
/** @typedef {import("../auth/keys.js").Keys} Keys */

/**
 * A worker as the worker routes see it (the code design M2WORK, 4.4.2).
 * @typedef {{ id: string, mode: "api" | "fake", isolation: "host", createdAt: number }} LiveWorker
 */

/**
 * A worker of the admin list (row A1): never its token hash.
 * @typedef {{ id: string, name: string, mode: string, isolation: string, version: string | null, claude_version: string | null, last_seen_at: string | null, created_at: string, revoked_at: string | null }} WorkerView
 */

/** The form of a worker token: `swk_` and 43 base64url characters (256 random bits). */
export const WORKER_TOKEN = /^swk_[A-Za-z0-9_-]{43}$/;

const MODES = Object.freeze(["api", "fake"]);

/** @param {unknown} value */
const isoOrNull = (value) => {
  const ms = msOf(value);
  return ms === null ? null : new Date(ms).toISOString();
};

/**
 * A new worker token: one workers row with the token's HMAC and one audit row `worker.create` (details: the
 * mode and the re-auth id). The token is returned once.
 * @param {Q} q
 * @param {Keys} keys
 * @param {{ name: string, mode: "api" | "fake", adminId: string, reauthId: string, ip: string | null, now: number }} input
 * @returns {Promise<{ id: string, token: string, mode: "api" | "fake", isolation: "host" }>}
 */
export async function createWorker(
  q,
  keys,
  { name, mode, adminId, reauthId, ip, now },
) {
  // The body's shape already holds the mode to api or fake; a program error is no token.
  if (!MODES.includes(mode))
    throw new TypeError("createWorker: a mode outside api and fake");
  const token = `swk_${crypto.randomBytes(32).toString("base64url")}`;
  const id = await insertWorker(q, {
    name,
    mode,
    tokenHash: keys.mac("worker", token),
    createdBy: adminId,
    now,
  });
  await appendAudit(
    q,
    {
      orgId: null,
      actorKind: "admin",
      actorId: adminId,
      action: "worker.create",
      targetKind: "worker",
      targetId: id,
      ip,
      details: { mode, reauth_id: reauthId },
    },
    { now, mac: keys.mac },
  );
  return { id, token, mode, isolation: "host" };
}

/**
 * The admin list of workers, newest first.
 * @param {Q} q
 * @returns {Promise<WorkerView[]>}
 */
export async function listWorkers(q) {
  const rows = await listWorkerRows(q);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    mode: r.mode,
    isolation: r.isolation,
    version: r.version,
    claude_version: r.claude_version,
    last_seen_at: isoOrNull(r.last_seen_at),
    created_at: /** @type {string} */ (isoOrNull(r.created_at)),
    revoked_at: isoOrNull(r.revoked_at),
  }));
}

/**
 * Revokes a live worker and appends one audit row `worker.revoke` (details: the re-auth id); null for an id that
 * is not a uuid, an unknown worker or an already revoked one (no row is written).
 * @param {Q} q
 * @param {Keys} keys
 * @param {{ id: string, adminId: string, reauthId: string, ip: string | null, now: number }} input
 * @returns {Promise<{ revokedAt: string } | null>}
 */
export async function revokeWorker(
  q,
  keys,
  { id, adminId, reauthId, ip, now },
) {
  if (!UUID.test(id)) return null;
  const revoked = await revokeWorkerRow(q, id, now);
  if (revoked === null) return null;
  await appendAudit(
    q,
    {
      orgId: null,
      actorKind: "admin",
      actorId: adminId,
      action: "worker.revoke",
      targetKind: "worker",
      targetId: id,
      ip,
      details: { reauth_id: reauthId },
    },
    { now, mac: keys.mac },
  );
  return { revokedAt: /** @type {string} */ (isoOrNull(revoked)) };
}

/** The mark of a worker transaction that found no live worker and committed its `unknown` step. */
const NO_WORKER = Object.freeze({ noWorker: true });

/**
 * One worker transaction of a request (the code design M2WORK, 4.4.2 steps 3 and 4): worker settings, the live
 * worker of the token (a missing, unknown or revoked one throws 401 auth_required, the same for all), then `fn`
 * with the query of the transaction and the worker. A throw rolls the whole transaction back. With `unknown`, a
 * token that names no live worker first runs `unknown` in the same transaction, which commits (the count of the
 * per-address limit of such tokens, decisions/0142 Addition 7), and then throws the same 401; a throw of
 * `unknown` (429 past the limit) rolls it back.
 * @template T
 * @param {Db} db
 * @param {Keys} keys
 * @param {string} token a text of the form WORKER_TOKEN
 * @param {number} now
 * @param {number} deadlineAt the request's deadline on the clock of performance.now()
 * @param {(q: Q, worker: LiveWorker) => Promise<T>} fn
 * @param {(q: Q) => Promise<void>} [unknown]
 * @returns {Promise<T>}
 */
export async function workerTransaction(
  db,
  keys,
  token,
  now,
  deadlineAt,
  fn,
  unknown,
) {
  const out = await withWorker(
    db,
    async (q) => {
      const row = WORKER_TOKEN.test(token)
        ? await findLiveWorker(q, keys.mac("worker", token))
        : null;
      if (!row) {
        if (unknown === undefined) throw new HttpError("auth_required");
        await unknown(q);
        return NO_WORKER;
      }
      return fn(q, {
        id: row.id,
        mode: /** @type {"api" | "fake"} */ (row.mode),
        isolation: "host",
        createdAt: /** @type {number} */ (msOf(row.created_at)),
      });
    },
    { deadlineAt },
  );
  if (out === NO_WORKER) throw new HttpError("auth_required");
  return /** @type {T} */ (out);
}
