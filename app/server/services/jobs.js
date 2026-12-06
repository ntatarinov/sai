import crypto from "node:crypto";
import { NOT_RETRYABLE, RETRYABLE } from "../../public/shared/ai/limits.js";
import {
  KINDS,
  validatePayload,
  validateResult,
} from "../../public/shared/ai/schemas.js";
import { spendEntryRule } from "../../public/shared/ai/spend.js";
import { msOf } from "../db/auth-store.js";
import {
  bookedSpend,
  claimOne,
  failOverCap,
  failQueuedAtCap,
  finishDone,
  finishFail,
  insertJob,
  insertSpend,
  lockJobProject,
  lockLease,
  pollFacts,
  readLastEpoch,
  renewLease,
  sweepExpired,
} from "../db/job-store.js";
import { UUID } from "../db/tx.js";
import { setWorkerVersions } from "../db/worker-store.js";
import { HttpError } from "../http/errors.js";

// The job queue (REQ-118; the code design M2WORK, 4.6.1, 4.6.2, C2, C7-C14). Services hold the rules and never run
// a statement: every statement is a named function of db/job-store.js. enqueue is the one way a job is made (the
// interview and ТЗ services of M3 call it). The worker functions run in the request's worker transaction (the
// worker pipeline); every write is the fenced statement itself, or a row lock followed in the same transaction by
// the fenced statement, and every content check runs before the first write. A refusal is thrown, so the whole
// transaction rolls back (the sweep of the same transaction too) and the job row stays as it was. The kind
// registry is injected (`jobs.kinds`; by default the registry of public/shared/ai/schemas.js), and so are the job
// effects (`jobs.effects`, services/job-effects.js; the code design M3IV, 4.8). complete, fail and the spend post
// first take the job's project for key share (S0), so every path takes the project, then the interview, then the
// job (4.8.1).

/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("./workers.js").LiveWorker} LiveWorker */

/**
 * The registry of the kinds a worker is served: kind → its shapes, lease length, attempts and cap (the one typedef
 * of public/shared/ai/schemas.js).
 * @typedef {import("../../public/shared/ai/schemas.js").KindRegistry} KindRegistry
 */

/**
 * The job of S0: its kind, key, organisation and project (the code design M3IV, 4.8).
 * @typedef {{ kind: string, idempotency_key: string, org_id: string, project_id: string }} JobHead
 */

/**
 * The job of a lease under its row lock, as complete reads it.
 * @typedef {NonNullable<Awaited<ReturnType<typeof lockLease>>>} LockedJob
 */

/**
 * What an effect is given: the clock time, the worker, and the accounts context (the audit key of T3; null when a
 * caller gives none).
 * @typedef {{ now: number, worker: LiveWorker, auth: import("../http/auth-mw.js").AuthContext | null }} EffectContext
 */

/**
 * The server side of a completed job of one kind (the code design M3IV, 4.8): `lock` runs after S0 and before the
 * job's row lock and returns what it locked (or null); `check` runs before the first write and throws a refusal;
 * `store` runs only after the job is done; `after` gives the body of the platform transaction T3 that the worker
 * pipeline runs once the worker transaction has committed, for a done job only.
 * @typedef {object} JobEffect
 * @property {(q: Q, head: JobHead, ctx: EffectContext) => Promise<any>} [lock]
 * @property {(q: Q, job: LockedJob, locked: any, result: any, ctx: EffectContext) => Promise<void>} check
 * @property {(q: Q, job: LockedJob, locked: any, result: any, ctx: EffectContext) => Promise<void>} store
 * @property {(job: LockedJob, ctx: EffectContext) => ((q: Q) => Promise<void>) | undefined} [after]
 */

/**
 * What the worker functions are given: the registry, whether a fake worker may take a job of an organisation
 * that is not the owner's (ALLOW_FAKE=1 with NODE_ENV=test; false otherwise), and the effects of the kinds.
 * @typedef {{ kinds: KindRegistry, allowFake: boolean, effects?: Readonly<Record<string, JobEffect>> }} JobsContext
 */

/** The poll hints of ARCH §8.6 (C13): busy, idle, and idle for ten minutes or more. */
export const POLL_BUSY_MS = 3000;
export const POLL_IDLE_MS = 30000;
export const POLL_SLEEP_MS = 60000;
export const SLEEP_AFTER_MS = 600000;

/** The base of the backoff of a requeued job: 30 s × 2^(attempts − 1). */
export const BACKOFF_BASE_MS = 30000;

/** @param {unknown} value */
const isoOrNull = (value) => {
  const ms = msOf(value);
  return ms === null ? null : new Date(ms).toISOString();
};

/**
 * The kinds of a registry and their lease lengths, as the two parallel arrays of the statements.
 * @param {KindRegistry} kinds
 * @param {readonly string[]} names
 */
const leaseArrays = (kinds, names) => ({
  kinds: [...names],
  leaseMs: names.map((k) => kinds[k].leaseMs),
});

/**
 * The first rule a list of spend entries breaks, or null (4.6.1): each entry by the one shared rule of
 * public/shared/ai/spend.js (its keys, ref, the worker's mode and a model of it, usd, accounted, tokens). The cap
 * of the job is not a rule of one entry: spendAgainstCap checks it on the job's total. Pure.
 * @param {unknown} entries
 * @param {{ worker: { mode: string } }} ctx
 * @returns {null | { index: number, rule: string }}
 */
export function checkSpend(entries, { worker }) {
  if (!Array.isArray(entries)) return { index: -1, rule: "list" };
  for (let index = 0; index < entries.length; index += 1) {
    const rule = spendEntryRule(entries[index], worker.mode);
    if (rule !== null) return { index, rule };
  }
  return null;
}

/**
 * A whole number of micro-dollars (10^-6 USD) of a value of at most 6 decimals (a number, or the text of a
 * numeric column): the unit in which a sum is compared with a cap without a rounding error.
 * @param {unknown} value
 * @returns {number}
 */
const microUsd = (value) => Math.round(Number(value) * 1000000);

/**
 * Where the job's total booked spend would stand against its cap once `spend` is booked (decisions/0142
 * Additions 7 and 9: the cap of a job is checked on its total, not per entry): `over` when the post adds spend
 * and the total would then exceed the cap (a post that adds nothing, a replay or entries of 0, never crosses it,
 * also once an honest crossing has taken the total past the cap), `reached` when the total would be above 0 and
 * at or over it (a job that has booked nothing has used none of its cap, also a cap of 0). The entries whose ref is booked already, at any epoch, and a ref repeated in the body after its first entry
 * add no row and are not counted. Read in the request's transaction after the row lock on the job and before its
 * first write.
 * @param {Q} q
 * @param {{ cap_usd: unknown }} job
 * @param {string} jobId
 * @param {readonly { ref: string, usd: number }[]} spend
 * @returns {Promise<{ over: boolean, reached: boolean }>}
 */
async function capStanding(q, job, jobId, spend) {
  const facts = await bookedSpend(q, {
    jobId,
    refs: spend.map((e) => e.ref),
  });
  const seen = new Set(facts.booked);
  let added = 0;
  for (const e of spend) {
    if (seen.has(e.ref)) continue;
    seen.add(e.ref);
    added += microUsd(e.usd);
  }
  const total = microUsd(facts.total) + added;
  const cap = microUsd(job.cap_usd);
  return { over: added > 0 && total > cap, reached: total > 0 && total >= cap };
}

/**
 * The content check of the spend of a request, before its first write: the form of each entry (a refusal is 422
 * invalid_spend and nothing is written), then where the job's total would stand against its cap. What a post over
 * the cap leads to is decided by its caller (decisions/0142 Addition 9): from the holder of the current live
 * lease it is booked and the job ends failed with category budget; any other post over the cap is refused whole.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {{ cap_usd: unknown }} job
 * @param {string} jobId
 * @param {unknown[]} spend
 * @returns {Promise<{ over: boolean, reached: boolean }>}
 */
async function spendAgainstCap(q, worker, job, jobId, spend) {
  if (checkSpend(spend, { worker }) !== null)
    throw new HttpError("invalid_spend");
  return capStanding(q, job, jobId, /** @type {any[]} */ (spend));
}

/**
 * Puts a job into the queue (the one enqueue service). A kind not in the registry, a payload its schema refuses,
 * an idempotency key outside 1-200 characters or an id that is not a uuid is a program error (TypeError, no
 * statement). The organisation's ai_allowed is read in the insert itself: null when it is false. A second call
 * with the same key in the same organisation answers the same job.
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, kind: string, payload: unknown, idempotencyKey: string, now: number }} input
 * @param {KindRegistry} [kinds]
 * @returns {Promise<{ id: string, created: boolean } | null>}
 */
export async function enqueue(
  q,
  { orgId, projectId, kind, payload, idempotencyKey, now },
  kinds = KINDS,
) {
  if (!UUID.test(orgId) || !UUID.test(projectId))
    throw new TypeError("enqueue: an id that is not a uuid");
  if (!Object.hasOwn(kinds, kind))
    throw new TypeError("enqueue: a kind that is not registered");
  if (validatePayload(kind, payload, kinds) !== null)
    throw new TypeError("enqueue: a payload the kind's schema refuses");
  const length =
    typeof idempotencyKey === "string" ? [...idempotencyKey].length : 0;
  if (length < 1 || length > 200)
    throw new TypeError("enqueue: an idempotency key outside 1-200 characters");
  const spec = kinds[kind];
  return insertJob(q, {
    orgId,
    projectId,
    kind,
    payload,
    key: idempotencyKey,
    now,
    maxAttempts: spec.maxAttempts,
    capUsd: spec.capUsd,
  });
}

/**
 * The poll hint of a worker (C13): 3 000 while a job it could take is queued or leased; else 60 000 once ten
 * minutes have passed since the later of its creation and the newest finished job of its filter, else 30 000.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {readonly string[]} kinds the kinds the worker is served
 * @param {{ now: number, jobs: JobsContext }} ctx
 * @returns {Promise<number>}
 */
export async function nextPollMs(q, worker, kinds, { now, jobs }) {
  const facts = await pollFacts(q, {
    kinds: [...kinds],
    mode: worker.mode,
    isolation: worker.isolation,
    fakeAllowed: jobs.allowFake,
  });
  if (facts.busy === true) return POLL_BUSY_MS;
  const idleSince = Math.max(
    worker.createdAt,
    msOf(facts.last_done) ?? -Infinity,
  );
  return now - idleSince >= SLEEP_AFTER_MS ? POLL_SLEEP_MS : POLL_IDLE_MS;
}

/**
 * One claim (row W1): the sweep of expired leases, the worker's versions, then the claim of one job of the
 * body's kinds that the registry serves (an empty intersection or the kill switch is a 204). Every answer carries
 * the poll hint.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {{ kinds: readonly string[], version: string, claudeVersion: string | null }} body
 * @param {{ now: number, mac: (label: string, text: string) => string, jobs: JobsContext }} ctx
 * @returns {Promise<{ status: 200, body: Record<string, unknown> } | { status: 204, nextPollMs: number }>}
 */
export async function claim(q, worker, body, { now, mac, jobs }) {
  await sweepExpired(q, now);
  await setWorkerVersions(q, worker.id, body.version, body.claudeVersion);
  const served = body.kinds.filter((k) => Object.hasOwn(jobs.kinds, k));
  const hint = () => nextPollMs(q, worker, served, { now, jobs });
  if (served.length === 0) return { status: 204, nextPollMs: await hint() };
  const leaseToken = crypto.randomBytes(32).toString("base64url");
  const row = await claimOne(q, {
    workerId: worker.id,
    tokenHash: mac("lease", leaseToken),
    now,
    ...leaseArrays(jobs.kinds, served),
    mode: worker.mode,
    isolation: worker.isolation,
    fakeAllowed: jobs.allowFake,
  });
  if (row === null) return { status: 204, nextPollMs: await hint() };
  return {
    status: 200,
    body: {
      job: {
        id: row.id,
        kind: row.kind,
        org_kind: row.org_kind,
        attempt: Number(row.attempts),
        payload: row.payload,
      },
      lease_token: leaseToken,
      epoch: Number(row.lease_epoch),
      lease_expires_at: isoOrNull(row.lease_expires_at),
      next_poll_ms: await hint(),
    },
  };
}

/**
 * A heartbeat (row W2): the sweep, then the renewal under the full fence; `halt` while the kill switch is on (the
 * lease is renewed either way). No such live lease → 409 lease_lost.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ leaseToken: string, epoch: number }} lease
 * @param {{ now: number, mac: (label: string, text: string) => string, jobs: JobsContext }} ctx
 * @returns {Promise<{ leaseExpiresAt: string, control: "continue" | "halt" }>}
 */
export async function heartbeat(
  q,
  worker,
  jobId,
  { leaseToken, epoch },
  { now, mac, jobs },
) {
  if (!UUID.test(jobId)) throw new HttpError("lease_lost");
  await sweepExpired(q, now);
  const renewed = await renewLease(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
    tokenHash: mac("lease", leaseToken),
    now,
    ...leaseArrays(jobs.kinds, Object.keys(jobs.kinds)),
  });
  if (renewed === null) throw new HttpError("lease_lost");
  return {
    leaseExpiresAt: /** @type {string} */ (isoOrNull(renewed.lease_expires_at)),
    control: renewed.halt === true ? "halt" : "continue",
  };
}

/**
 * S0 of complete, fail and the spend post: the project of the job the worker names by its id and the worker and
 * epoch of its lease, locked for key share before any other lock (the order of 4.8.1); else 409 lease_lost, the
 * answer the fence gives today.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {number} epoch
 * @returns {Promise<JobHead>}
 */
async function lockedProject(q, worker, jobId, epoch) {
  if (!UUID.test(jobId)) throw new HttpError("lease_lost");
  const head = await lockJobProject(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
  });
  if (head === null) throw new HttpError("lease_lost");
  return head;
}

/**
 * The effect of a kind, or undefined.
 * @param {JobsContext} jobs
 * @param {string} kind
 * @returns {JobEffect | undefined}
 */
const effectOf = (jobs, kind) =>
  jobs.effects !== undefined && Object.hasOwn(jobs.effects, kind)
    ? jobs.effects[kind]
    : undefined;

/**
 * The job of a live lease under its row lock (complete and fail): the fence of the lease, else 409 lease_lost.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {string} tokenHash
 * @param {number} epoch
 */
async function lockedLease(q, worker, jobId, tokenHash, epoch) {
  if (!UUID.test(jobId)) throw new HttpError("lease_lost");
  const job = await lockLease(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
    tokenHash,
  });
  if (job === null) throw new HttpError("lease_lost");
  return job;
}

/**
 * Books the spend entries of a request with the epoch the caller held; a ref already booked adds no row. The
 * number of newly booked entries.
 * @param {Q} q
 * @param {{ org_id: string, project_id: string }} job
 * @param {string} jobId
 * @param {number} epoch
 * @param {any[]} spend entries checked by checkSpend
 * @param {number} now
 */
async function book(q, job, jobId, epoch, spend, now) {
  let booked = 0;
  for (const entry of spend)
    if (
      await insertSpend(q, {
        orgId: job.org_id,
        projectId: job.project_id,
        jobId,
        epoch,
        entry,
        now,
      })
    )
      booked += 1;
  return booked;
}

/**
 * Complete (row W3): S0 (the job's project for key share), then the effect's lock of the kind (an interview turn
 * locks its interview), then the job's row lock. A done job of the same lease answers again with no write (C9); a
 * live lease is checked (the result by the schema of the kind of the injected registry, the demo flag equal to the
 * worker's mode, the effect's check, the spend entries), then done under the full fence, the effect's store, and
 * its spend booked. The demo flag stored is the worker's mode, never the body's. Spend that would take the job's
 * total over its cap is the honest spend of the current lease (decisions/0142 Addition 9): it is booked, and in the
 * same transaction the job ends failed with category budget instead of done (terminal, never retried; the result
 * is not stored, the effect stores nothing); the answer says so with `budget: true`. `after`, the body of the
 * platform transaction T3 of the effect, is answered only for a done job: after the first done, and again on the
 * replay of a done job (the code design M3IV, 4.8; never on a budget end, C18).
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ leaseToken: string, epoch: number, result: unknown, demo: boolean, spend: unknown[] }} input
 * @param {{ now: number, mac: (label: string, text: string) => string, jobs: JobsContext, auth?: import("../http/auth-mw.js").AuthContext }} ctx
 * @returns {Promise<{ ok: true, budget?: true, after?: (q: Q) => Promise<void> }>}
 */
export async function complete(
  q,
  worker,
  jobId,
  { leaseToken, epoch, result, demo, spend },
  { now, mac, jobs, auth },
) {
  const tokenHash = mac("lease", leaseToken);
  const head = await lockedProject(q, worker, jobId, epoch);
  const effect = effectOf(jobs, head.kind);
  /** @type {EffectContext} */
  const ectx = { now, worker, auth: auth ?? null };
  const locked = effect?.lock ? await effect.lock(q, head, ectx) : null;
  const job = await lockedLease(q, worker, jobId, tokenHash, epoch);
  const doneAnswer = () => {
    const after = effect?.after?.(job, ectx);
    return after === undefined
      ? /** @type {{ ok: true }} */ ({ ok: true })
      : { ok: /** @type {const} */ (true), after };
  };
  if (job.status === "done") return doneAnswer();
  const expires = msOf(job.lease_expires_at);
  if (job.status !== "leased" || expires === null || expires <= now)
    throw new HttpError("lease_lost");
  const fake = worker.mode === "fake";
  if (validateResult(job.kind, result, jobs.kinds) !== null || demo !== fake)
    throw new HttpError("invalid_output");
  if (effect) await effect.check(q, job, locked, result, ectx);
  const cap = await spendAgainstCap(q, worker, job, jobId, spend);
  const fence = { id: jobId, workerId: worker.id, epoch, tokenHash, now };
  if (cap.over) {
    const failed = await finishFail(q, {
      ...fence,
      category: "budget",
      requeue: false,
      runAfter: null,
    });
    if (!failed) throw new HttpError("lease_lost");
    await book(q, job, jobId, epoch, spend, now);
    return { ok: true, budget: true };
  }
  if (!(await finishDone(q, { ...fence, result, demo: fake })))
    throw new HttpError("lease_lost");
  if (effect) await effect.store(q, job, locked, result, ectx);
  await book(q, job, jobId, epoch, spend, now);
  return doneAnswer();
}

/**
 * Fail (row W4): S0 (the job's project for key share), then on a live lease, a category of the two closed sets
 * and good spend entries, the job is queued again (a retryable category with attempts left; run_after = now +
 * max(30 s × 2^(attempts − 1), retry_after_s)) or failed, under the full fence, and its spend booked. The server
 * decides retryability, never the worker. The cap of the job's total (decisions/0142 Addition 9): spend that would
 * take the total over the cap is booked and the job ends failed with category budget, whatever the category; a
 * retryable fail whose total is then at or over the cap also ends failed with budget instead of being queued
 * again. The answer says so with `budget: true`.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ leaseToken: string, epoch: number, category: string, retryAfterS: number | null, spend: unknown[] }} input
 * @param {{ now: number, mac: (label: string, text: string) => string, jobs: JobsContext }} ctx
 * @returns {Promise<{ requeued: boolean, runAfter: string | null, budget: boolean }>}
 */
export async function fail(
  q,
  worker,
  jobId,
  { leaseToken, epoch, category, retryAfterS, spend },
  { now, mac },
) {
  const tokenHash = mac("lease", leaseToken);
  await lockedProject(q, worker, jobId, epoch);
  const job = await lockedLease(q, worker, jobId, tokenHash, epoch);
  const expires = msOf(job.lease_expires_at);
  if (job.status !== "leased" || expires === null || expires <= now)
    throw new HttpError("lease_lost");
  const retryable = RETRYABLE.includes(category);
  if (!retryable && !NOT_RETRYABLE.includes(category))
    throw new HttpError("invalid_category");
  const cap = await spendAgainstCap(q, worker, job, jobId, spend);
  const budget = cap.over || (retryable && cap.reached);
  const attempts = Number(job.attempts);
  const requeue = !budget && retryable && attempts < Number(job.max_attempts);
  const runAfter = requeue
    ? now +
      Math.max(BACKOFF_BASE_MS * 2 ** (attempts - 1), (retryAfterS ?? 0) * 1000)
    : null;
  const failed = await finishFail(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
    tokenHash,
    now,
    category: budget ? "budget" : category,
    requeue,
    runAfter,
  });
  if (!failed) throw new HttpError("lease_lost");
  await book(q, job, jobId, epoch, spend, now);
  return { requeued: requeue, runAfter: isoOrNull(runAfter), budget };
}

/**
 * Spend (row W5; the rules (a)-(d) of 4.6.2): S0 (the job's project for key share), then the job is read by id
 * under its row lock, the caller as the holder of the epoch it names and that epoch as the job's last one,
 * whatever the status; else 409 lease_lost. The entries are checked by their form, then booked with that epoch; a ref already booked (at any epoch, or earlier
 * in the body) is a replay and is not counted. Entries that would take the job's total over its cap
 * (decisions/0142 Addition 9): from the holder of the current live lease (the job leased to this worker and epoch,
 * not expired) they are booked and the job ends failed with category budget in the same transaction (S12), the
 * answer saying `budget: true`; any other such post (after done or failed, after a requeue, an expired lease) is
 * refused whole with 422 invalid_spend and nothing is booked, so the last epoch cannot book past the cap after done.
 * A post that is booked and leaves a queued job (a lease the sweep requeued) at or over its cap ends that job
 * failed with category budget in the same transaction (S13), since no claim would take it again (ISS-0154); the
 * answer keeps its form.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ epoch: number, spend: unknown[] }} input
 * @param {{ now: number, jobs: JobsContext }} ctx
 * @returns {Promise<{ booked: number, budget?: true }>}
 */
export async function bookSpend(q, worker, jobId, { epoch, spend }, { now }) {
  await lockedProject(q, worker, jobId, epoch);
  const job = await readLastEpoch(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
  });
  if (job === null) throw new HttpError("lease_lost");
  const cap = await spendAgainstCap(q, worker, job, jobId, spend);
  if (!cap.over) {
    const booked = await book(q, job, jobId, epoch, spend, now);
    if (job.status === "queued" && cap.reached)
      await failQueuedAtCap(q, { id: jobId, now });
    return { booked };
  }
  const expires = msOf(job.lease_expires_at);
  if (job.status !== "leased" || expires === null || expires <= now)
    throw new HttpError("invalid_spend");
  if (!(await failOverCap(q, { id: jobId, workerId: worker.id, epoch, now })))
    throw new HttpError("lease_lost");
  return {
    booked: await book(q, job, jobId, epoch, spend, now),
    budget: true,
  };
}
