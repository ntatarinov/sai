import crypto from "node:crypto";
import {
  MODELS,
  NOT_RETRYABLE,
  RETRYABLE,
} from "../../public/shared/ai/limits.js";
import {
  KINDS,
  validatePayload,
  validateResult,
} from "../../public/shared/ai/schemas.js";
import { msOf } from "../db/auth-store.js";
import {
  claimOne,
  finishDone,
  finishFail,
  insertJob,
  insertSpend,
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
// interview routes of M3 will call it). The worker functions run in the request's worker transaction (the worker
// pipeline); every write is the fenced statement itself, or a row lock followed in the same transaction by the
// fenced statement, and every content check runs before the first write. A refusal is thrown, so the whole
// transaction rolls back (the sweep of the same transaction too) and the job row stays as it was. The kind
// registry is injected (`jobs.kinds`; by default the registry of public/shared/ai/schemas.js).

/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("./workers.js").LiveWorker} LiveWorker */

/**
 * The registry of the kinds a worker is served: kind → its lease length, attempts and cap (and its shapes).
 * @typedef {Readonly<Record<string, Readonly<{ leaseMs: number, maxAttempts: number, capUsd: number }>>>} KindRegistry
 */

/**
 * What the worker functions are given: the registry and whether a fake worker may take a job of an organisation
 * that is not the owner's (ALLOW_FAKE=1 with NODE_ENV=test; false otherwise).
 * @typedef {{ kinds: KindRegistry, allowFake: boolean }} JobsContext
 */

/** The poll hints of ARCH §8.6 (C13): busy, idle, and idle for ten minutes or more. */
export const POLL_BUSY_MS = 3000;
export const POLL_IDLE_MS = 30000;
export const POLL_SLEEP_MS = 60000;
export const SLEEP_AFTER_MS = 600000;

/** The base of the backoff of a requeued job: 30 s × 2^(attempts − 1). */
export const BACKOFF_BASE_MS = 30000;

const REF = /^[A-Za-z0-9._:-]{1,80}$/;
const ENTRY_KEYS = Object.freeze([
  "accounted",
  "mode",
  "model",
  "ref",
  "tokens",
  "usd",
]);
const TOKEN_KEYS = Object.freeze([
  "input",
  "output",
  "cache_read",
  "cache_write",
]);
const ACCOUNTED = Object.freeze(["reported", "assumed"]);
const TOKENS_MAX = 1000000000;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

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
 * The first rule a list of spend entries breaks, or null (4.6.1): exactly the keys ref, mode, model, usd,
 * accounted and tokens; ref of the ledger's form; the worker's mode and a model of that mode; usd a finite
 * number from 0 to the job's cap with at most 6 decimals, and 0 for a fake worker; accounted reported or assumed;
 * tokens an object of only input, output, cache_read and cache_write, each a safe integer from 0 to 10^9. Pure.
 * @param {unknown} entries
 * @param {{ worker: { mode: string }, capUsd: number }} ctx
 * @returns {null | { index: number, rule: string }}
 */
export function checkSpend(entries, { worker, capUsd }) {
  if (!Array.isArray(entries)) return { index: -1, rule: "list" };
  for (let index = 0; index < entries.length; index += 1) {
    const e = entries[index];
    const rule = entryRule(e, worker.mode, capUsd);
    if (rule !== null) return { index, rule };
  }
  return null;
}

/**
 * @param {unknown} e
 * @param {string} mode
 * @param {number} capUsd
 * @returns {string | null}
 */
function entryRule(e, mode, capUsd) {
  if (!isPlainObject(e)) return "entry";
  if (JSON.stringify(Object.keys(e).sort()) !== JSON.stringify(ENTRY_KEYS))
    return "keys";
  if (typeof e.ref !== "string" || !REF.test(e.ref)) return "ref";
  if (e.mode !== mode) return "mode";
  const models = /** @type {Readonly<Record<string, readonly string[]>>} */ (
    MODELS
  )[mode];
  if (typeof e.model !== "string" || !models || !models.includes(e.model))
    return "model";
  const usd = e.usd;
  if (typeof usd !== "number" || !Number.isFinite(usd)) return "usd";
  if (usd < 0 || usd > capUsd || Number(usd.toFixed(6)) !== usd) return "usd";
  if (mode === "fake" && usd !== 0) return "usd";
  if (typeof e.accounted !== "string" || !ACCOUNTED.includes(e.accounted))
    return "accounted";
  const tokens = e.tokens;
  if (!isPlainObject(tokens)) return "tokens";
  for (const [k, v] of Object.entries(tokens))
    if (
      !TOKEN_KEYS.includes(k) ||
      typeof v !== "number" ||
      !Number.isSafeInteger(v) ||
      v < 0 ||
      v > TOKENS_MAX
    )
      return "tokens";
  return null;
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
  if (validatePayload(kind, payload) !== null)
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
 * Complete (row W3): a done job of the same lease answers again with no write (C9); a live lease is checked
 * (the result by the kind's schema, the demo flag equal to the worker's mode, the spend entries), then done under
 * the full fence and its spend booked. The demo flag stored is the worker's mode, never the body's.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ leaseToken: string, epoch: number, result: unknown, demo: boolean, spend: unknown[] }} input
 * @param {{ now: number, mac: (label: string, text: string) => string, jobs: JobsContext }} ctx
 * @returns {Promise<{ ok: true }>}
 */
export async function complete(
  q,
  worker,
  jobId,
  { leaseToken, epoch, result, demo, spend },
  { now, mac },
) {
  const tokenHash = mac("lease", leaseToken);
  const job = await lockedLease(q, worker, jobId, tokenHash, epoch);
  if (job.status === "done") return { ok: true };
  const expires = msOf(job.lease_expires_at);
  if (job.status !== "leased" || expires === null || expires <= now)
    throw new HttpError("lease_lost");
  const fake = worker.mode === "fake";
  if (validateResult(job.kind, result) !== null || demo !== fake)
    throw new HttpError("invalid_output");
  if (checkSpend(spend, { worker, capUsd: Number(job.cap_usd) }) !== null)
    throw new HttpError("invalid_spend");
  const done = await finishDone(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
    tokenHash,
    now,
    result,
    demo: fake,
  });
  if (!done) throw new HttpError("lease_lost");
  await book(q, job, jobId, epoch, spend, now);
  return { ok: true };
}

/**
 * Fail (row W4): on a live lease, a category of the two closed sets and good spend entries, the job is queued
 * again (a retryable category with attempts left; run_after = now + max(30 s × 2^(attempts − 1), retry_after_s))
 * or failed, under the full fence, and its spend booked. The server decides retryability, never the worker.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ leaseToken: string, epoch: number, category: string, retryAfterS: number | null, spend: unknown[] }} input
 * @param {{ now: number, mac: (label: string, text: string) => string, jobs: JobsContext }} ctx
 * @returns {Promise<{ requeued: boolean, runAfter: string | null }>}
 */
export async function fail(
  q,
  worker,
  jobId,
  { leaseToken, epoch, category, retryAfterS, spend },
  { now, mac },
) {
  const tokenHash = mac("lease", leaseToken);
  const job = await lockedLease(q, worker, jobId, tokenHash, epoch);
  const expires = msOf(job.lease_expires_at);
  if (job.status !== "leased" || expires === null || expires <= now)
    throw new HttpError("lease_lost");
  const retryable = RETRYABLE.includes(category);
  if (!retryable && !NOT_RETRYABLE.includes(category))
    throw new HttpError("invalid_category");
  if (checkSpend(spend, { worker, capUsd: Number(job.cap_usd) }) !== null)
    throw new HttpError("invalid_spend");
  const attempts = Number(job.attempts);
  const requeue = retryable && attempts < Number(job.max_attempts);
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
    category,
    requeue,
    runAfter,
  });
  if (!failed) throw new HttpError("lease_lost");
  await book(q, job, jobId, epoch, spend, now);
  return { requeued: requeue, runAfter: isoOrNull(runAfter) };
}

/**
 * Spend (row W5; the rules (a)-(d) of 4.6.2): the job is read by id, the caller as the holder of the epoch it
 * names and that epoch as the job's last one, whatever the status; else 409 lease_lost. The entries are checked,
 * then booked with that epoch; a ref already booked (at any epoch, or earlier in the body) is a replay and is not
 * counted.
 * @param {Q} q
 * @param {LiveWorker} worker
 * @param {string} jobId
 * @param {{ epoch: number, spend: unknown[] }} input
 * @param {{ now: number, jobs: JobsContext }} ctx
 * @returns {Promise<{ booked: number }>}
 */
export async function bookSpend(q, worker, jobId, { epoch, spend }, { now }) {
  if (!UUID.test(jobId)) throw new HttpError("lease_lost");
  const job = await readLastEpoch(q, {
    id: jobId,
    workerId: worker.id,
    epoch,
  });
  if (job === null) throw new HttpError("lease_lost");
  if (checkSpend(spend, { worker, capUsd: Number(job.cap_usd) }) !== null)
    throw new HttpError("invalid_spend");
  return { booked: await book(q, job, jobId, epoch, spend, now) };
}
