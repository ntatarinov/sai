import { iso } from "./auth-store.js";

// Every statement of the job queue and the spend ledger (REQ-118; the code design M2WORK, 4.6.2, S1-S12): named
// functions that take the query `q` of the caller's transaction and parameters. Every text is a constant with
// bound parameters (Q9); every time is a parameter from the app's clock, never now(); the kinds and their lease
// lengths are two bound arrays, read by the kind's position, so no lease length stands in a text. The worker
// routes run them under worker settings (every organisation's rows are visible): the fence of each statement is
// what limits a worker to the job it holds. The rules stand in services/jobs.js (DBC-1).

/** @typedef {import("./index.js").Q} Q */

/**
 * The fence of a lease (S3-S6): the job, the worker that holds it, its epoch and the hash of its lease token.
 * @typedef {{ id: string, workerId: string, epoch: number, tokenHash: string }} Fence
 */

/**
 * S1: the expired leases (locked with skip locked, so parallel claimers do not queue behind one sweep): a build
 * becomes interrupted (timeout); a text kind that has booked spend and whose total is at or over its cap failed
 * with budget (the sweep's requeue is a retryable fail, and a retryable fail at the cap ends the job:
 * decisions/0142 Addition 9); one at its last attempt failed (timeout); any other queued again with run_after = now + 30 s × 2^(attempts − 1).
 * The lease token and expiry are cleared; lease_worker_id and lease_epoch are kept (the holder of the last epoch
 * may still post spend).
 * @param {Q} q
 * @param {number} now
 */
export async function sweepExpired(q, now) {
  await q.query(
    "update jobs j set status = case when j.kind = 'build' then 'interrupted' when t.capped or j.attempts >= j.max_attempts then 'failed' else 'queued' end, run_after = case when j.kind <> 'build' and not t.capped and j.attempts < j.max_attempts then $1::timestamptz + 30 * power(2, j.attempts - 1) * interval '1 second' else j.run_after end, finished_at = case when j.kind = 'build' or t.capped or j.attempts >= j.max_attempts then $1::timestamptz else j.finished_at end, error_category = case when j.kind = 'build' then 'timeout' when t.capped then 'budget' when j.attempts >= j.max_attempts then 'timeout' else j.error_category end, lease_token_hash = null, lease_expires_at = null from (select x.id, exists (select 1 from spend_ledger l where l.job_id = x.id having sum(l.usd) > 0 and sum(l.usd) >= x.cap_usd) as capped from jobs x where x.status = 'leased' and x.lease_expires_at < $1::timestamptz for update of x skip locked) t where j.id = t.id",
    [iso(now)],
  );
}

/**
 * S2: one claim in one UPDATE. The row is chosen by a sub-select `for update of jobs skip locked limit 1` in the
 * order priority, run_after, created_at, under the whole filter: queued, due, a kind of `kinds`, an organisation
 * with ai_allowed, the api branch (a build only for the owner organisation or a container worker) or the fake
 * branch (the owner organisation, or any with `fakeAllowed`), no booked spend that has reached the job's cap (the
 * sum of its spend_ledger rows, when above 0, at or over cap_usd: such a job is never claimed again, decisions/0142
 * Addition 9; a job that has booked nothing has used none of its cap, also when the cap is 0), and no kill switch
 * (a platform_settings row kill_switch whose value is anything but jsonb false). The lease length is the entry of
 * `leaseMs` at the kind's position in `kinds`. The claimed job, or null.
 * @param {Q} q
 * @param {{ workerId: string, tokenHash: string, now: number, kinds: string[], leaseMs: number[], mode: string, isolation: string, fakeAllowed: boolean }} c
 * @returns {Promise<{ id: string, kind: string, org_kind: string, attempts: number, lease_epoch: number, lease_expires_at: unknown, payload: unknown } | null>}
 */
export async function claimOne(q, c) {
  const r = await q.query(
    "update jobs j set status = 'leased', lease_worker_id = $1, lease_token_hash = $2, lease_epoch = j.lease_epoch + 1, lease_expires_at = $3::timestamptz + ($5::int[])[array_position($4::text[], j.kind)] * interval '1 millisecond', attempts = j.attempts + 1, claimed_at = $3::timestamptz from orgs o where o.id = j.org_id and j.status = 'queued' and j.id = (select j2.id from jobs j2 join orgs o2 on o2.id = j2.org_id where j2.status = 'queued' and j2.run_after <= $3::timestamptz and j2.kind = any($4::text[]) and o2.ai_allowed and (($6::text = 'api' and (j2.kind <> 'build' or o2.kind = 'owner' or $7::text = 'container')) or ($6::text = 'fake' and (o2.kind = 'owner' or $8::boolean))) and not exists (select 1 from spend_ledger l where l.job_id = j2.id having sum(l.usd) > 0 and sum(l.usd) >= j2.cap_usd) and not exists (select 1 from platform_settings s where s.key = 'kill_switch' and s.value is distinct from 'false'::jsonb) order by j2.priority, j2.run_after, j2.created_at limit 1 for update of j2 skip locked) returning j.id, j.kind, o.kind as org_kind, j.attempts, j.lease_epoch, j.lease_expires_at, j.payload",
    [
      c.workerId,
      c.tokenHash,
      iso(c.now),
      c.kinds,
      c.leaseMs,
      c.mode,
      c.isolation,
      c.fakeAllowed,
    ],
  );
  return r.rows[0] ?? null;
}

/**
 * S3: the heartbeat's renewal under the full fence (live, leased, this worker, epoch and token): the new expiry
 * and whether the kill switch is on, or null when the fence holds no row.
 * @param {Q} q
 * @param {Fence & { now: number, kinds: string[], leaseMs: number[] }} f
 * @returns {Promise<{ lease_expires_at: unknown, halt: boolean } | null>}
 */
export async function renewLease(q, f) {
  const r = await q.query(
    "update jobs set lease_expires_at = $5::timestamptz + ($7::int[])[array_position($6::text[], kind)] * interval '1 millisecond' where id = $1 and lease_worker_id = $2 and lease_epoch = $3 and lease_token_hash = $4 and status = 'leased' and lease_expires_at > $5::timestamptz returning lease_expires_at, exists (select 1 from platform_settings s where s.key = 'kill_switch' and s.value is distinct from 'false'::jsonb) as halt",
    [f.id, f.workerId, f.epoch, f.tokenHash, iso(f.now), f.kinds, f.leaseMs],
  );
  return r.rows[0] ?? null;
}

/**
 * S0 (the code design M3IV, 4.7.3 and 4.8.1): the project of the job a worker names by its id and the worker and
 * epoch of its lease, locked `for key share` (the project row only; the job row is not locked), before any other
 * lock of complete, fail and the spend post, so every path takes the project, then the interview, then the job.
 * The job's kind, key, organisation and project, or null when the fence holds no row.
 * @param {Q} q
 * @param {{ id: string, workerId: string, epoch: number }} e
 * @returns {Promise<{ kind: string, idempotency_key: string, org_id: string, project_id: string } | null>}
 */
export async function lockJobProject(q, e) {
  const r = await q.query(
    "select j.kind, j.idempotency_key, j.org_id, j.project_id from jobs j join projects p on p.org_id = j.org_id and p.id = j.project_id where j.id = $1 and j.lease_worker_id = $2 and j.lease_epoch = $3 for key share of p",
    [e.id, e.workerId, e.epoch],
  );
  return r.rows[0] ?? null;
}

/**
 * S4: the job of a lease under a row lock (`for update`), by id, worker, epoch and token, whatever its status:
 * what complete and fail decide on before their fenced UPDATE of the same transaction.
 * @param {Q} q
 * @param {Fence} f
 * @returns {Promise<{ id: string, idempotency_key: string, status: string, kind: string, cap_usd: unknown, lease_expires_at: unknown, attempts: number, max_attempts: number, org_id: string, project_id: string } | null>}
 */
export async function lockLease(q, f) {
  const r = await q.query(
    "select id, idempotency_key, status, kind, cap_usd, lease_expires_at, attempts, max_attempts, org_id, project_id from jobs where id = $1 and lease_worker_id = $2 and lease_epoch = $3 and lease_token_hash = $4 for update",
    [f.id, f.workerId, f.epoch, f.tokenHash],
  );
  return r.rows[0] ?? null;
}

/**
 * A queued or leased job of an organisation is cancelled (the code design M3IV, 4.7.3: «Хватит» ends the interview
 * while its question is still asked): finished now, the lease token and expiry cleared, so a late complete or
 * fail of its lease answers 409 lease_lost; the worker and the epoch are kept (its spend can still be posted).
 * Whether one row changed.
 * @param {Q} q
 * @param {{ id: string, orgId: string, now: number }} c
 * @returns {Promise<boolean>}
 */
export async function cancelJob(q, c) {
  const r = await q.query(
    "update jobs set status = 'cancelled', finished_at = $3::timestamptz, lease_token_hash = null, lease_expires_at = null where id = $1 and org_id = $2 and status in ('queued', 'leased') returning id",
    [c.id, c.orgId, iso(c.now)],
  );
  return r.rows.length === 1;
}

/**
 * A done job by id for the platform transaction that applies a done ТЗ draft (the code design M3IV, 4.8, T3): its
 * kind, status, organisation, project, key, result, demo flag and finish time, or null when no job of that id is done.
 * @param {Q} q
 * @param {string} id
 * @returns {Promise<{ kind: string, status: string, org_id: string, project_id: string, key: string, result: unknown, demo: boolean, finished_at: unknown } | null>}
 */
export async function readDoneJob(q, id) {
  const r = await q.query(
    "select kind, status, org_id, project_id, idempotency_key as key, result, demo, finished_at from jobs where id = $1 and status = 'done'",
    [id],
  );
  return r.rows[0] ?? null;
}

/**
 * S5: the job is done, under the full fence of S3; the lease token hash is kept (a second complete with it is
 * answered without a write). Whether one row changed.
 * @param {Q} q
 * @param {Fence & { now: number, result: unknown, demo: boolean }} f
 * @returns {Promise<boolean>}
 */
export async function finishDone(q, f) {
  const r = await q.query(
    "update jobs set status = 'done', result = $6::jsonb, demo = $7, finished_at = $5::timestamptz, lease_expires_at = null where id = $1 and lease_worker_id = $2 and lease_epoch = $3 and lease_token_hash = $4 and status = 'leased' and lease_expires_at > $5::timestamptz returning id",
    [
      f.id,
      f.workerId,
      f.epoch,
      f.tokenHash,
      iso(f.now),
      JSON.stringify(f.result),
      f.demo,
    ],
  );
  return r.rows.length === 1;
}

/**
 * S6: the job failed, under the full fence of S3: queued again with `runAfter`, or failed with finished_at; the
 * category stored; the lease token and expiry cleared. Whether one row changed.
 * @param {Q} q
 * @param {Fence & { now: number, category: string, requeue: boolean, runAfter: number | null }} f
 * @returns {Promise<boolean>}
 */
export async function finishFail(q, f) {
  const r = await q.query(
    "update jobs set status = case when $6::boolean then 'queued' else 'failed' end, run_after = case when $6::boolean then $7::timestamptz else run_after end, finished_at = case when $6::boolean then finished_at else $5::timestamptz end, error_category = $8, lease_token_hash = null, lease_expires_at = null where id = $1 and lease_worker_id = $2 and lease_epoch = $3 and lease_token_hash = $4 and status = 'leased' and lease_expires_at > $5::timestamptz returning id",
    [
      f.id,
      f.workerId,
      f.epoch,
      f.tokenHash,
      iso(f.now),
      f.requeue,
      f.runAfter === null ? null : iso(f.runAfter),
      f.category,
    ],
  );
  return r.rows.length === 1;
}

/**
 * S7: one spend entry, booked with the epoch the caller held; a ref already booked for the job (at any epoch, or
 * earlier in the same transaction) adds no row. Whether the entry was newly booked.
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, jobId: string, epoch: number, entry: { ref: string, mode: string, model: string, usd: number, accounted: string, tokens: Record<string, number> }, now: number }} s
 * @returns {Promise<boolean>}
 */
export async function insertSpend(q, s) {
  const r = await q.query(
    "insert into spend_ledger (org_id, project_id, job_id, epoch, ref, mode, model, usd, accounted, tokens, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::timestamptz) on conflict (job_id, ref) do nothing returning id",
    [
      s.orgId,
      s.projectId,
      s.jobId,
      s.epoch,
      s.entry.ref,
      s.entry.mode,
      s.entry.model,
      s.entry.usd.toFixed(6),
      s.entry.accounted,
      JSON.stringify(s.entry.tokens),
      iso(s.now),
    ],
  );
  return r.rows.length === 1;
}

/**
 * S8: the job whose last epoch is `epoch` and whose holder of it is the worker, whatever its status (the spend of
 * a lost or finished lease), under a row lock (`for update`), so two spend posts of one job, or a post and a
 * complete or fail, check the cap on the job's total one after the other. Its organisation, project, cap, status
 * and lease expiry (whether the caller still holds the current live lease), or null.
 * @param {Q} q
 * @param {{ id: string, workerId: string, epoch: number }} e
 * @returns {Promise<{ org_id: string, project_id: string, cap_usd: unknown, status: string, lease_expires_at: unknown } | null>}
 */
export async function readLastEpoch(q, e) {
  const r = await q.query(
    "select org_id, project_id, cap_usd, status, lease_expires_at from jobs where id = $1 and lease_worker_id = $2 and lease_epoch = $3 for update",
    [e.id, e.workerId, e.epoch],
  );
  return r.rows[0] ?? null;
}

/**
 * S11: the spend booked for a job so far: the total of its rows (the text of the numeric sum, 0 with no row) and
 * which of `refs` are booked already (at any epoch). Read by the cap check before the first write of a request,
 * after the row lock of S4 or S8 on the job.
 * @param {Q} q
 * @param {{ jobId: string, refs: string[] }} s
 * @returns {Promise<{ total: string, booked: string[] }>}
 */
export async function bookedSpend(q, s) {
  const r = await q.query(
    "select coalesce(sum(usd), 0)::text as total, coalesce(array_agg(ref) filter (where ref = any($2::text[])), '{}'::text[]) as booked from spend_ledger where job_id = $1",
    [s.jobId, s.refs],
  );
  return r.rows[0];
}

/**
 * S12: the job of a current live lease ends failed with category budget (a spend post of /spend that crossed the
 * job's cap, decisions/0142 Addition 9), under the fence of the lease without its token (the body of /spend carries
 * none: the worker and the epoch of S8, leased, not expired), after the row lock of S8 in the same transaction.
 * The lease token and expiry are cleared. Whether one row changed.
 * @param {Q} q
 * @param {{ id: string, workerId: string, epoch: number, now: number }} f
 * @returns {Promise<boolean>}
 */
export async function failOverCap(q, f) {
  const r = await q.query(
    "update jobs set status = 'failed', error_category = 'budget', finished_at = $4::timestamptz, lease_token_hash = null, lease_expires_at = null where id = $1 and lease_worker_id = $2 and lease_epoch = $3 and status = 'leased' and lease_expires_at > $4::timestamptz returning id",
    [f.id, f.workerId, f.epoch, iso(f.now)],
  );
  return r.rows.length === 1;
}

/**
 * S13: a queued job (a lease the sweep requeued) ends failed with category budget when a late spend post of its
 * last epoch took its total to its cap: no claim takes a job at its cap, so it would stay queued forever (the
 * claim and the sweep treat a job at its cap the same way, decisions/0142 Addition 9; ISS-0154). After the row
 * lock of S8 in the same transaction. Whether one row changed.
 * @param {Q} q
 * @param {{ id: string, now: number }} f
 * @returns {Promise<boolean>}
 */
export async function failQueuedAtCap(q, f) {
  const r = await q.query(
    "update jobs set status = 'failed', error_category = 'budget', finished_at = $2::timestamptz where id = $1 and status = 'queued' returning id",
    [f.id, iso(f.now)],
  );
  return r.rows.length === 1;
}

/**
 * S9: a new queued job, inserted only when the organisation has ai_allowed (read in the insert itself), or the
 * existing job of the same organisation and key. The id and whether it is new, or null when the organisation is
 * not allowed (or unknown).
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, kind: string, payload: unknown, key: string, now: number, maxAttempts: number, capUsd: number }} j
 * @returns {Promise<{ id: string, created: boolean } | null>}
 */
export async function insertJob(q, j) {
  const r = await q.query(
    "insert into jobs (org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at) select o.id, $2::uuid, $3::text, $4::jsonb, 'queued', 100, $6::timestamptz, 0, $7::integer, $8::numeric, $5::text, $6::timestamptz from orgs o where o.id = $1 and o.ai_allowed on conflict (org_id, idempotency_key) do nothing returning id",
    [
      j.orgId,
      j.projectId,
      j.kind,
      JSON.stringify(j.payload),
      j.key,
      iso(j.now),
      j.maxAttempts,
      j.capUsd,
    ],
  );
  if (r.rows.length === 1) return { id: r.rows[0].id, created: true };
  const found = await q.query(
    "select j.id from jobs j join orgs o on o.id = j.org_id where j.org_id = $1 and j.idempotency_key = $2 and o.ai_allowed",
    [j.orgId, j.key],
  );
  return found.rows.length === 1
    ? { id: found.rows[0].id, created: false }
    : null;
}

/**
 * S10: the facts of the poll hint, under the filter of S2 without run_after (with its cap condition, so a job at
 * its cap, which no claim takes, keeps no worker at the busy hint): whether a job the worker could take
 * is queued or leased (and the kill switch is off), and the newest finished_at of a job of the same filter.
 * @param {Q} q
 * @param {{ kinds: string[], mode: string, isolation: string, fakeAllowed: boolean }} p
 * @returns {Promise<{ busy: boolean, last_done: unknown }>}
 */
export async function pollFacts(q, p) {
  const r = await q.query(
    "select exists (select 1 from jobs j join orgs o on o.id = j.org_id where j.status in ('queued', 'leased') and j.kind = any($1::text[]) and o.ai_allowed and (($2::text = 'api' and (j.kind <> 'build' or o.kind = 'owner' or $3::text = 'container')) or ($2::text = 'fake' and (o.kind = 'owner' or $4::boolean))) and not exists (select 1 from spend_ledger l where l.job_id = j.id having sum(l.usd) > 0 and sum(l.usd) >= j.cap_usd) and not exists (select 1 from platform_settings s where s.key = 'kill_switch' and s.value is distinct from 'false'::jsonb)) as busy, (select max(j.finished_at) from jobs j join orgs o on o.id = j.org_id where j.kind = any($1::text[]) and o.ai_allowed and (($2::text = 'api' and (j.kind <> 'build' or o.kind = 'owner' or $3::text = 'container')) or ($2::text = 'fake' and (o.kind = 'owner' or $4::boolean)))) as last_done",
    [p.kinds, p.mode, p.isolation, p.fakeAllowed],
  );
  return r.rows[0];
}
