import { iso } from "./auth-store.js";

// Every statement of the worker tokens (REQ-118; the code design M2WORK, 4.6.3): named functions that take the
// query `q` of the caller's transaction and parameters. Every text is a constant with bound parameters (Q9);
// every time is a parameter from the app's clock, never now(). workers is a global table: the admin routes reach
// it under platform settings, the worker routes under worker settings. The services in services/workers.js hold
// the rules (DBC-1). No statement of this file reads token_hash back.

/** @typedef {import("./index.js").Q} Q */

/**
 * A new worker row (isolation host, the one value of V1); its id.
 * @param {Q} q
 * @param {{ name: string, mode: "api" | "fake", tokenHash: string, createdBy: string, now: number }} w
 * @returns {Promise<string>}
 */
export async function insertWorker(q, w) {
  const r = await q.query(
    "insert into workers (name, mode, isolation, token_hash, created_by, created_at) values ($1, $2, 'host', $3, $4, $5::timestamptz) returning id",
    [w.name, w.mode, w.tokenHash, w.createdBy, iso(w.now)],
  );
  return r.rows[0].id;
}

/**
 * The workers of the admin list, newest first, at most 100; never the token hash.
 * @param {Q} q
 * @returns {Promise<Array<{ id: string, name: string, mode: string, isolation: string, version: string | null, claude_version: string | null, last_seen_at: unknown, created_at: unknown, revoked_at: unknown }>>}
 */
export async function listWorkerRows(q) {
  const r = await q.query(
    "select id, name, mode, isolation, version, claude_version, last_seen_at, created_at, revoked_at from workers order by created_at desc, id desc limit 100",
  );
  return r.rows;
}

/**
 * Revokes a live worker: its revocation time, or null for an unknown or an already revoked one.
 * @param {Q} q
 * @param {string} id
 * @param {number} now
 * @returns {Promise<unknown | null>}
 */
export async function revokeWorkerRow(q, id, now) {
  const r = await q.query(
    "update workers set revoked_at = $2::timestamptz where id = $1 and revoked_at is null returning revoked_at",
    [id, iso(now)],
  );
  return r.rows[0]?.revoked_at ?? null;
}

/**
 * The live (not revoked) worker of a token hash, or null.
 * @param {Q} q
 * @param {string} tokenHash
 * @returns {Promise<{ id: string, mode: string, isolation: string, created_at: unknown } | null>}
 */
export async function findLiveWorker(q, tokenHash) {
  const r = await q.query(
    "select id, mode, isolation, created_at from workers where token_hash = $1 and revoked_at is null",
    [tokenHash],
  );
  return r.rows[0] ?? null;
}

/**
 * The worker was seen (step 5 of the worker pipeline).
 * @param {Q} q
 * @param {string} id
 * @param {number} now
 */
export async function touchWorker(q, id, now) {
  await q.query(
    "update workers set last_seen_at = $2::timestamptz where id = $1",
    [id, iso(now)],
  );
}

/**
 * The versions a worker sends with its claim.
 * @param {Q} q
 * @param {string} id
 * @param {string} version
 * @param {string | null} claudeVersion
 */
export async function setWorkerVersions(q, id, version, claudeVersion) {
  await q.query(
    "update workers set version = $2, claude_version = $3 where id = $1",
    [id, version, claudeVersion],
  );
}
