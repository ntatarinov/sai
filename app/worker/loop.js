import { BUILD_REASONS } from "../public/shared/ai/build-limits.js";
import { KINDS, resultFinding } from "../public/shared/ai/schemas.js";
import {
  APP_CODES,
  backoffMs,
  BACKOFF_MAX_MS,
  REQUEST_TIMEOUT_MS,
  retryAfterWaitMs,
  WORKER_VERSION,
} from "./client.js";
import { WorkerError } from "./errors.js";
import { claimKinds } from "./jobs/registry.js";
import { spendRecordOf } from "./providers/contract.js";

// The loop of the worker (REQ-119 criteria 2 and 3; the code design M2WORK, 4.10.4; decisions/0142 Addition 3). One
// job at a time: claim with the kinds of the mode's provider and of the job handlers, run it (a handler's kind by its
// handler, the code design M3BUILD, 4.2) with a heartbeat, hand back the result or the failure with its spend, post
// the spend of a lost lease to /spend. A handler gets from the loop a context of its job: the signal, the loop's state,
// the guard check, and requests that go through the loop, so their answers count for the contact and a lost lease, a
// refused token or the job's cap ends the job here. Each turn runs the same checks in a fixed order,
// also while spend is pending: (1) the guard, (2) the idle exit, (3) the contact rule (no claim and no post while
// the requests to the app have been failing for CONTACT_PAUSE_MS; a health probe instead), (4) the pending spend
// post, (5) the STOP file, (6) the claim, sent only with nothing pending. Every answer of the app is read by one
// closed table, ANSWERS (route × status → action, log line, exit): a refused hand-back stops the worker with a
// closed exit code after its spend entries are written to an unbooked file of logs/ (fail closed: never dropped,
// never repeated). Every exit first writes the entries still pending to the unbooked file (each entry in the closed
// form of spendRecordOf). A hand-back or spend post answered 200 with `budget: true` (the job's cap ended the job,
// failed with category budget; decisions/0142 Addition 9) is logged with the code budget and the loop goes on. After
// a stop (SIGINT, SIGTERM) no wait is taken and no failed request is repeated, and a job that a claim answers after
// the stop began is handed back at once (a fail of category timeout with no spend) without a provider call, so the
// whole stop path ends below the compose grace of 120 s. The clock, the timers, the client, the file system, the
// provider and the log are injected.

export { BACKOFF_MAX_MS };

/**
 * When the requests to the app have been failing (a 5xx or no answer, with no other answer between) for this long
 * since the first of them, no claim and no spend post is sent (C18; decisions/0142 Addition 7: «60 s without
 * contact» is counted from the first failing request, never from the last success, so an idle worker that waits
 * the app's poll hint, or one behind the STOP file after an answer that was not a failure, never loses contact).
 * The STOP file sends no request and leaves the time of failing as it was: when the last request before the file
 * failed, the worker logs contact_lost once the file goes, sends one health probe and logs contact_back on its
 * answer.
 */
export const CONTACT_PAUSE_MS = 60000;

/** When the requests to the app have been failing for this long, the running job is aborted and not completed. */
export const CONTACT_ABORT_MS = 150000;

/** The interval of the heartbeat of a running job. */
export const HEARTBEAT_MS = 20000;

/**
 * After SIGINT or SIGTERM a running job may finish for this long; then it is aborted and failed as retryable. The
 * fail is sent once (no wait and no repeat after a stop), and no heartbeat is sent that could still be under way
 * when the grace ends, so the whole stop path ends within STOP_GRACE_MS + REQUEST_TIMEOUT_MS (115 s) and the write
 * of the unbooked file: below the stop_grace_period of 120 s of the compose service, before the kill.
 */
export const STOP_GRACE_MS = 100000;

/** The wait between claims before the app has named one. */
export const DEFAULT_POLL_MS = 30000;

/** The exit codes of the worker (4.10.3), a closed list. */
export const EXIT_CODES = Object.freeze({
  stopped: 0,
  unexpected: 1,
  start_refused: 2,
  guard_tampered: 3,
  token_refused: 4,
  spend_refused: 5,
  result_refused: 6,
  request_refused: 7,
});

/** The statuses of a refused request (no content rule involved). */
const REFUSED = Object.freeze([400, 404, 413, 415]);

/**
 * One row of the table of the app's answers.
 * @typedef {object} AnswerRow
 * @property {"any" | "claim" | "heartbeat" | "complete" | "fail" | "spend" | "send"} route "send": a request of a
 *   job handler (events, files, artifact)
 * @property {readonly number[] | "server" | "other"} statuses "server": a 5xx or status 0 (no answer)
 * @property {string | null} appCode the error code of the body the row asks for, or any
 * @property {"exit" | "retry_after" | "backoff" | "ok" | "lease_lost" | "unbookable" | "refuse"} action
 * @property {string | null} event the log event
 * @property {string | null} code the log code; null: the code of the answer
 * @property {number | null} exit the exit code, or none
 */

/**
 * @param {AnswerRow["route"]} route
 * @param {AnswerRow["statuses"]} statuses
 * @param {string | null} appCode
 * @param {AnswerRow["action"]} action
 * @param {string | null} event
 * @param {string | null} code
 * @param {number | null} exit
 * @returns {Readonly<AnswerRow>}
 */
const row = (route, statuses, appCode, action, event, code, exit) =>
  Object.freeze({ route, statuses, appCode, action, event, code, exit });

/**
 * The answers of the app (the table of 4.10.4), read from the top: the first row of the route (or of "any")
 * whose statuses and code match decides. The last row of each route is «any other status». On the route "send" a
 * refusal logs no line and ends nothing: the handler that sent the request decides.
 */
export const ANSWERS = Object.freeze([
  row("any", Object.freeze([401]), null, "exit", "exit", "token_refused", 4),
  row(
    "any",
    Object.freeze([429]),
    null,
    "retry_after",
    "backoff",
    "rate_limited",
    null,
  ),
  row("any", "server", null, "backoff", "backoff", null, null),
  row("claim", Object.freeze([200, 204]), null, "ok", "claimed", null, null),
  row("claim", REFUSED, null, "refuse", "refused", "request_refused", 7),
  row("heartbeat", Object.freeze([200]), null, "ok", null, null, null),
  row(
    "heartbeat",
    Object.freeze([409]),
    null,
    "lease_lost",
    "lease_lost",
    "lease_lost",
    null,
  ),
  row("heartbeat", REFUSED, null, "refuse", "refused", "request_refused", 7),
  row("complete", Object.freeze([200]), null, "ok", "completed", null, null),
  row("fail", Object.freeze([200]), null, "ok", "failed", null, null),
  row(
    "complete",
    Object.freeze([409]),
    null,
    "lease_lost",
    "lease_lost",
    "lease_lost",
    null,
  ),
  row(
    "fail",
    Object.freeze([409]),
    null,
    "lease_lost",
    "lease_lost",
    "lease_lost",
    null,
  ),
  row(
    "complete",
    Object.freeze([422]),
    "invalid_spend",
    "refuse",
    "refused",
    "spend_refused",
    5,
  ),
  row(
    "fail",
    Object.freeze([422]),
    "invalid_spend",
    "refuse",
    "refused",
    "spend_refused",
    5,
  ),
  row(
    "complete",
    Object.freeze([...REFUSED, 422]),
    null,
    "refuse",
    "refused",
    "result_refused",
    6,
  ),
  row(
    "fail",
    Object.freeze([...REFUSED, 422]),
    null,
    "refuse",
    "refused",
    "result_refused",
    6,
  ),
  row("spend", Object.freeze([200]), null, "ok", "spend_posted", null, null),
  row(
    "spend",
    Object.freeze([409]),
    null,
    "unbookable",
    "lease_lost",
    "spend_unbookable",
    null,
  ),
  row(
    "spend",
    Object.freeze([...REFUSED, 422]),
    null,
    "refuse",
    "refused",
    "spend_refused",
    5,
  ),
  row("send", Object.freeze([200]), null, "ok", null, null, null),
  row(
    "send",
    Object.freeze([409]),
    null,
    "lease_lost",
    "lease_lost",
    "lease_lost",
    null,
  ),
  row("send", "other", null, "refuse", null, null, null),
  row("claim", "other", null, "refuse", "refused", "request_refused", 7),
  row("heartbeat", "other", null, "refuse", "refused", "request_refused", 7),
  row("complete", "other", null, "refuse", "refused", "result_refused", 6),
  row("fail", "other", null, "refuse", "refused", "result_refused", 6),
  row("spend", "other", null, "refuse", "refused", "spend_refused", 5),
]);

/** @typedef {import("./client.js").Answer} Answer */
/** @typedef {import("./client.js").Client} Client */
/** @typedef {import("./providers/contract.js").Provider} Provider */
/** @typedef {import("./providers/contract.js").SpendEntry} SpendEntry */
/** @typedef {import("./providers/contract.js").Job} Job */
/** @typedef {import("./log.js").LogEntry} LogEntry */
/** @typedef {import("./jobs/contract.js").JobHandler} JobHandler */
/** @typedef {import("./jobs/contract.js").HandlerContext} HandlerContext */
/** @typedef {import("./jobs/contract.js").HandlerOutcome} HandlerOutcome */
/** @typedef {import("./jobs/contract.js").HandlerAnswer} HandlerAnswer */

/**
 * Why the loop ends a running job before its handler or provider answers.
 * @typedef {"lease_lost" | "halt" | "contact" | "token" | "refused" | "grace" | "capped"} EndReason
 */

/**
 * The row of the table that decides an answer. `malformed` (a 200 whose body is not of its form) reads the
 * answer as «any other status» of its route.
 * @param {"claim" | "heartbeat" | "complete" | "fail" | "spend" | "send"} route
 * @param {Answer} answer
 * @param {boolean} [malformed]
 * @returns {Readonly<AnswerRow>}
 */
export function decide(route, answer, malformed = false) {
  const status = answer.status;
  const code = "code" in answer ? answer.code : undefined;
  for (const r of ANSWERS) {
    if (r.route !== route && r.route !== "any") continue;
    if (malformed) {
      if (r.statuses === "other" && r.route === route) return r;
      continue;
    }
    const fits =
      r.statuses === "other" ||
      (r.statuses === "server"
        ? status === 0 || status >= 500
        : r.statuses.includes(status));
    if (fits && (r.appCode === null || r.appCode === code)) return r;
  }
  throw new TypeError("the table of answers has no row");
}

/**
 * @typedef {object} LoopFs
 * @property {(p: string) => Promise<boolean>} exists whether a name exists (a link counts; never followed)
 * @property {(p: string, text: string) => Promise<void>} writeNew an exclusive create (`wx`), never through a link;
 *   rejects with code EEXIST when the name exists
 * @property {(from: string, to: string) => Promise<void>} rename
 */

/**
 * @typedef {object} LoopDeps
 * @property {import("./config.js").WorkerConfig} config
 * @property {Client} client
 * @property {Provider} provider
 * @property {import("./providers/contract.js").ProviderConfig} providerConfig
 * @property {typeof fetch} fetch the transport of the provider's outbound call
 * @property {() => number} clock ms since the epoch
 * @property {{ sleep: (ms: number, signal: AbortSignal) => Promise<void> }} timers sleep resolves after ms or as
 *   soon as the signal aborts
 * @property {LoopFs} fs
 * @property {{ line: (entry: LogEntry) => void }} log
 * @property {() => Promise<null | "guard_tampered">} verifyGuard
 * @property {Answer} [firstClaim] the 200 or 204 answer of the first claim of the start checks
 * @property {import("../public/shared/ai/schemas.js").KindRegistry} [kinds]
 * @property {Readonly<Record<string, JobHandler>>} [handlers] the job handlers by kind; none by default, so only the
 *   provider's kinds are claimed
 * @property {{ exists: (p: string) => boolean }} [syncFs] whether a name exists, answered at once (the STOP file);
 *   needed with a handler
 * @property {() => null | "guard_tampered"} [verifyGuardSync] the guard check, answered at once; needed with a handler
 * @property {Record<string, string>} [env] the environment a handler gets; empty by default
 */

/**
 * A spend post still to send: the entries of one job and epoch (at most 20).
 * @typedef {{ jobId: string, epoch: number, spend: SpendEntry[], lastStatus: number, lastCode: string }} Pending
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LEASE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SPEND_PER_POST = 20;
const TICK = Symbol("tick");

/**
 * @param {unknown} v
 * @param {number} min
 * @param {number} max
 */
const wholeIn = (v, min, max) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;

/**
 * Whether a 200 answer of the claim has the form of 4.4.3 W1.
 * @param {any} b
 */
const claimForm = (b) =>
  b !== null &&
  typeof b === "object" &&
  b.job !== null &&
  typeof b.job === "object" &&
  typeof b.job.id === "string" &&
  UUID.test(b.job.id) &&
  typeof b.job.kind === "string" &&
  typeof b.job.org_kind === "string" &&
  wholeIn(b.job.attempt, 1, 1000) &&
  b.job.payload !== null &&
  typeof b.job.payload === "object" &&
  typeof b.lease_token === "string" &&
  LEASE_TOKEN.test(b.lease_token) &&
  wholeIn(b.epoch, 1, 2147483647) &&
  wholeIn(b.next_poll_ms, 0, 3600000);

/**
 * The compact UTC stamp of a time: 20261129T183839Z.
 * @param {number} ms
 */
const stampOf = (ms) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/**
 * @param {LoopDeps} deps
 * @returns {{ run: () => Promise<number>, stop: () => void }}
 */
export function createWorker(deps) {
  const { config, client, provider, clock, fs, log } = deps;
  const kinds = deps.kinds ?? KINDS;
  const logs = `${config.home}/logs`;
  const stopFile = `${config.home}/STOP`;
  const idleMs = config.idleExitMin * 60000;
  const handlers = deps.handlers ?? {};
  // Fail closed, before any claim: a handler's job is never run without the checks it can ask at once.
  if (
    Object.keys(handlers).length > 0 &&
    (typeof deps.syncFs?.exists !== "function" ||
      typeof deps.verifyGuardSync !== "function")
  )
    throw new WorkerError(
      "E_CONFIG",
      "a job handler needs syncFs and verifyGuardSync",
      { reason: "handler_deps" },
    );
  const served = claimKinds(provider, handlers);
  const claimBody = Object.freeze({
    version: WORKER_VERSION,
    kinds: served,
  });

  let stopping = false;
  /** @type {number | null} */
  let stopAt = null;
  /** @type {Set<AbortController>} */
  const sleeping = new Set();
  /** The time of the first failing request since the last answer that was not a failure, or null. */
  /** @type {number | null} */
  let failingSince = null;
  let contactLost = false;
  let failures = 0;
  let idleSince = clock();
  let pollMs = DEFAULT_POLL_MS;
  let stopSeen = false;
  /** @type {number | null} */
  let drainExit = null;
  /** @type {Pending[]} */
  let pending = [];
  /** @type {Answer | null} */
  let nextAnswer = deps.firstClaim ?? null;

  /**
   * A wait that a stop ends early; after a stop no wait is taken at all.
   * @param {number} ms
   */
  async function pause(ms) {
    if (ms <= 0 || stopping) return;
    const c = new AbortController();
    sleeping.add(c);
    try {
      await deps.timers.sleep(ms, c.signal);
    } finally {
      sleeping.delete(c);
    }
  }

  /**
   * Counts an answer for the contact and the backoff: a 5xx or no answer is a failure (the first one of a row
   * starts the time of failing), any other answer is contact.
   * @param {Answer} a
   */
  function note(a) {
    if (a.status === 0 || a.status >= 500) {
      failures += 1;
      if (failingSince === null) failingSince = clock();
      return;
    }
    failures = 0;
    failingSince = null;
    if (contactLost) {
      contactLost = false;
      log.line({ event: "contact_back" });
    }
  }

  /**
   * Whether the requests to the app have been failing for at least `ms`.
   * @param {number} ms
   */
  const failingFor = (ms) =>
    failingSince !== null && clock() - failingSince >= ms;

  /** @param {Answer} a */
  const codeOf = (a) =>
    "error" in a ? a.error : /** @type {any} */ (a.code ?? "other");

  /** @param {Answer} a @returns {number} */
  function backoff(a) {
    const ms = backoffMs(failures);
    log.line({
      level: "warn",
      event: "backoff",
      code: codeOf(a),
      status: a.status,
      ms,
    });
    return ms;
  }

  /** @param {Answer} a @returns {number} */
  function rateLimited(a) {
    const ms = retryAfterWaitMs(/** @type {any} */ (a));
    log.line({
      level: "warn",
      event: "backoff",
      code: "rate_limited",
      status: 429,
      ms,
    });
    return ms;
  }

  /**
   * Writes the entries of one job and epoch to `logs/unbooked-<stamp>-<job>-<epoch>.json`, whole or not at all
   * (an exclusive create of a temporary name, then a rename); an existing name gets the suffix -2, -3 …
   * @param {"refused" | "lease_lost" | "unposted"} reason
   * @param {"spend" | "complete" | "fail"} route
   * @param {number} status
   * @param {string} code
   * @param {string} jobId
   * @param {number} epoch
   * @param {SpendEntry[]} spend
   */
  async function writeUnbooked(
    reason,
    route,
    status,
    code,
    jobId,
    epoch,
    spend,
  ) {
    const text = `${JSON.stringify(
      {
        ts: new Date(clock()).toISOString(),
        reason,
        route,
        status,
        code: APP_CODES.includes(code) ? code : "other",
        job_id: jobId,
        epoch,
        spend: spend.map(spendRecordOf),
      },
      null,
      2,
    )}\n`;
    const base = `unbooked-${stampOf(clock())}-${jobId}-${epoch}`;
    for (let n = 1; n <= 100; n += 1) {
      const name = n === 1 ? base : `${base}-${n}`;
      const final = `${logs}/${name}.json`;
      const tmp = `${logs}/.${name}.tmp`;
      try {
        if (await fs.exists(final)) continue;
        try {
          await fs.writeNew(tmp, text);
        } catch (err) {
          if (/** @type {{ code?: unknown }} */ (err)?.code === "EEXIST")
            continue;
          throw err;
        }
        await fs.rename(tmp, final);
        log.line({ event: "unbooked_kept", code: reason, job_id: jobId });
        return;
      } catch {
        break;
      }
    }
    log.line({
      level: "warn",
      event: "unbooked_kept",
      code: "write_failed",
      job_id: jobId,
    });
  }

  /**
   * Keeps the spend of a job and epoch for a post to /spend (at most 20 entries per post).
   * @param {string} jobId
   * @param {number} epoch
   * @param {readonly SpendEntry[]} spend
   */
  function keep(jobId, epoch, spend) {
    for (let i = 0; i < spend.length; i += SPEND_PER_POST)
      pending.push({
        jobId,
        epoch,
        spend: spend.slice(i, i + SPEND_PER_POST),
        lastStatus: 0,
        lastCode: "other",
      });
  }

  /**
   * After the job's cap ended a job, its entries that the capped post did not carry (those left to the loop, then
   * those of its outcome or abort) go to one unbooked file and are never posted: the app refuses a new entry above
   * 0 USD of such a job (422 invalid_spend, the exit 5). An entry of a ref that the capped post booked is dropped,
   * and of a ref met twice the first is kept.
   * @param {string} jobId
   * @param {number} epoch
   * @param {readonly SpendEntry[]} spend the spend of the outcome or of the abort
   * @param {ReadonlySet<string>} cappedRefs the refs of the entries of the capped post
   */
  async function keepUnposted(jobId, epoch, spend, cappedRefs) {
    const own = (/** @type {Pending} */ p) =>
      p.jobId === jobId && p.epoch === epoch;
    const left = [...pending.filter(own).flatMap((p) => p.spend), ...spend];
    pending = pending.filter((p) => !own(p));
    const seen = new Set(cappedRefs);
    const rest = [];
    for (const e of left) {
      if (seen.has(e.ref)) continue;
      seen.add(e.ref);
      rest.push(e);
    }
    if (rest.length > 0)
      await writeUnbooked("unposted", "spend", 0, "other", jobId, epoch, rest);
  }

  /**
   * Ends the run: the entries still pending go to the unbooked file as unposted, then the exit line.
   * @param {number} code
   * @param {string} [lineCode]
   * @returns {Promise<number>}
   */
  async function finish(code, lineCode) {
    const left = pending;
    pending = [];
    for (const e of left)
      await writeUnbooked(
        "unposted",
        "spend",
        e.lastStatus,
        e.lastCode,
        e.jobId,
        e.epoch,
        e.spend,
      );
    /** @type {LogEntry} */
    const entry = {
      level: code === 0 ? "info" : "error",
      event: "exit",
      exit_code: code,
    };
    if (lineCode !== undefined) entry.code = lineCode;
    log.line(entry);
    return code;
  }

  /** The exit of a stop or an idle exit: a heartbeat refusal before it keeps its code 7. */
  const quietExit = () =>
    drainExit === null ? finish(0) : finish(drainExit, "request_refused");

  /**
   * Posts the first pending entry (step 4).
   * @returns {Promise<{ exit?: number, wait?: number }>}
   */
  async function postPending() {
    const e = pending[0];
    const a = await client.spend(e.jobId, { epoch: e.epoch, spend: e.spend });
    note(a);
    e.lastStatus = a.status;
    e.lastCode = codeOf(a);
    const booked =
      a.status === 200 ? /** @type {any} */ (a).body?.booked : undefined;
    const r = decide(
      "spend",
      a,
      a.status === 200 && !wholeIn(booked, 0, SPEND_PER_POST),
    );
    switch (r.action) {
      case "ok":
        pending.shift();
        log.line({
          event: "spend_posted",
          job_id: e.jobId,
          code:
            /** @type {any} */ (a).body?.budget === true
              ? "budget"
              : booked === e.spend.length
                ? "booked"
                : "spend_replay",
        });
        return {};
      case "unbookable":
        pending.shift();
        await writeUnbooked(
          "lease_lost",
          "spend",
          a.status,
          e.lastCode,
          e.jobId,
          e.epoch,
          e.spend,
        );
        log.line({
          level: "warn",
          event: "lease_lost",
          job_id: e.jobId,
          code: "spend_unbookable",
        });
        return {};
      case "retry_after":
        return { wait: rateLimited(a) };
      case "backoff":
        return { wait: backoff(a) };
      case "exit":
        return { exit: await finish(4, "token_refused") };
      default:
        pending.shift();
        await writeUnbooked(
          "refused",
          "spend",
          a.status,
          e.lastCode,
          e.jobId,
          e.epoch,
          e.spend,
        );
        log.line({
          level: "error",
          event: "refused",
          job_id: e.jobId,
          code: "spend_refused",
          status: a.status,
        });
        return { exit: await finish(5, "spend_refused") };
    }
  }

  /**
   * The answer to one request of the running job's handler (the code design M3BUILD, 4.2): counted for the contact
   * like every answer, then read by the table. A lost lease (409) or a refused token (401) ends the job: `end` sets
   * its reason, once, and aborts its signal.
   * @param {"send" | "spend"} route
   * @param {Answer} a
   * @param {Job} job
   * @param {(why: EndReason) => boolean} end
   * @param {boolean} [malformed]
   * @returns {HandlerAnswer}
   */
  function handlerAnswer(route, a, job, end, malformed = false) {
    note(a);
    const r = decide(route, a, malformed);
    switch (r.action) {
      case "ok":
        return {
          kind: "ok",
          status: a.status,
          body: /** @type {any} */ (a).body,
        };
      case "retry_after":
        return {
          kind: "retry",
          status: a.status,
          code: "rate_limited",
          waitMs: rateLimited(a),
        };
      case "backoff":
        return {
          kind: "retry",
          status: a.status,
          code: codeOf(a),
          waitMs: backoff(a),
        };
      case "exit":
        end("token");
        return { kind: "aborted" };
      case "lease_lost":
      case "unbookable":
        if (end("lease_lost"))
          log.line({
            level: "warn",
            event: "lease_lost",
            job_id: job.id,
            code: "lease_lost",
          });
        return { kind: "aborted" };
      default:
        return { kind: "refused", status: a.status, code: codeOf(a) };
    }
  }

  /**
   * What the loop gives to a handler for one job (the code design M3BUILD, 4.2). The lease token and the epoch of the
   * job are added here; a handler never holds them. A spend post answered `budget: true` booked its entries and ended
   * the job by its cap: their refs are added to the job's capped refs.
   * @param {Job} job
   * @param {{ lease_token: string, epoch: number }} lease
   * @param {AbortSignal} signal
   * @param {(why: EndReason) => boolean} end
   * @param {Set<string>} cappedRefs
   * @returns {HandlerContext}
   */
  function contextOf(job, lease, signal, end, cappedRefs) {
    /** @param {(id: string, body: object) => Promise<Answer>} request */
    const sendBy = (request) => async (/** @type {object} */ body) =>
      handlerAnswer(
        "send",
        await request(job.id, { ...body, ...lease }),
        job,
        end,
      );
    return Object.freeze({
      signal,
      config,
      providerConfig: deps.providerConfig,
      env: deps.env ?? {},
      clock,
      timers: deps.timers,
      log,
      view: () => ({
        stopFile: /** @type {NonNullable<LoopDeps["syncFs"]>} */ (
          deps.syncFs
        ).exists(stopFile),
        stopping,
        failingForMs: failingSince === null ? 0 : clock() - failingSince,
      }),
      verifyGuardSync: /** @type {() => null | "guard_tampered"} */ (
        deps.verifyGuardSync
      ),
      send: Object.freeze({
        events: sendBy(client.events),
        file: sendBy(client.file),
        artifact: sendBy(client.artifact),
      }),
      /** @returns {Promise<HandlerAnswer>} */
      spend: async (/** @type {SpendEntry[]} */ entries) => {
        // Taken before the post: what the handler does with its list while the post is under way changes nothing.
        const refs = entries.map((e) => e.ref);
        const a = await client.spend(job.id, {
          epoch: lease.epoch,
          spend: entries,
        });
        const body = a.status === 200 ? /** @type {any} */ (a).body : undefined;
        const answer = handlerAnswer(
          "spend",
          a,
          job,
          end,
          a.status === 200 && !wholeIn(body?.booked, 0, SPEND_PER_POST),
        );
        if (answer.kind !== "ok") return answer;
        const capped = body.budget === true;
        log.line({
          level: capped ? "warn" : "info",
          event: "spend_posted",
          job_id: job.id,
          code: capped
            ? "capped"
            : body.booked === entries.length
              ? "booked"
              : "spend_replay",
        });
        if (!capped) return answer;
        for (const ref of refs) cappedRefs.add(ref);
        end("capped");
        return { kind: "aborted" };
      },
      keepSpend: (/** @type {SpendEntry[]} */ entries) =>
        keep(job.id, lease.epoch, entries),
    });
  }

  /**
   * Hands a job back by complete or fail, by the table: retried on 5xx and no answer while the contact is fresh,
   * after a 429 as it asks; a 409 keeps the spend for /spend; a refusal writes the spend to the unbooked file and
   * ends the run. After a stop a 5xx, no answer or a 429 is not retried: the spend is kept (the exit writes it to
   * the unbooked file) and the hand-back returns.
   * @param {"complete" | "fail"} route
   * @param {Job} job
   * @param {{ lease_token: string, epoch: number }} lease
   * @param {Record<string, unknown> & { spend: SpendEntry[] }} body
   * @param {string} [reason] the closed code of a failed build, for the log line; never sent to the app
   * @returns {Promise<{ exit?: number }>}
   */
  async function handBack(route, job, lease, body, reason) {
    const payload = { ...lease, ...body };
    for (;;) {
      const a = await client[route](job.id, payload);
      note(a);
      const r = decide(route, a);
      switch (r.action) {
        case "ok":
          // The job's cap ended the job (failed, budget): the spend is booked and the loop goes on.
          if (/** @type {any} */ (a).body?.budget === true)
            log.line({
              level: "warn",
              event: "failed",
              job_id: job.id,
              kind: job.kind,
              code: "budget",
              reason,
            });
          else if (route === "complete")
            log.line({
              event: "completed",
              job_id: job.id,
              kind: job.kind,
              reason,
            });
          else
            log.line({
              event: "failed",
              job_id: job.id,
              kind: job.kind,
              code: /** @type {string} */ (body.category),
              reason,
            });
          return {};
        case "retry_after": {
          const ms = rateLimited(a);
          if (stopping) {
            keep(job.id, lease.epoch, body.spend);
            return {};
          }
          await pause(ms);
          continue;
        }
        case "backoff": {
          const ms = backoff(a);
          if (stopping || failingFor(CONTACT_PAUSE_MS)) {
            keep(job.id, lease.epoch, body.spend);
            return {};
          }
          await pause(ms);
          continue;
        }
        case "lease_lost":
          log.line({
            level: "warn",
            event: "lease_lost",
            job_id: job.id,
            code: "lease_lost",
          });
          keep(job.id, lease.epoch, body.spend);
          return {};
        case "exit":
          keep(job.id, lease.epoch, body.spend);
          return { exit: await finish(4, "token_refused") };
        default: {
          const code = /** @type {string} */ (r.code);
          if (body.spend.length > 0)
            await writeUnbooked(
              "refused",
              route,
              a.status,
              codeOf(a),
              job.id,
              lease.epoch,
              body.spend,
            );
          log.line({
            level: "error",
            event: "refused",
            job_id: job.id,
            code,
            status: a.status,
          });
          return { exit: await finish(/** @type {number} */ (r.exit), code) };
        }
      }
    }
  }

  /**
   * Runs one claimed job with its heartbeat, then hands it back.
   * @param {any} body the 200 answer of the claim
   * @returns {Promise<{ exit?: number }>}
   */
  async function runJob(body) {
    /** @type {Job} */
    const job = body.job;
    const lease = { lease_token: body.lease_token, epoch: body.epoch };
    log.line({
      event: "claimed",
      job_id: job.id,
      kind: served.includes(job.kind) ? job.kind : undefined,
    });
    try {
      // A job that a claim answers after the stop began goes back at once: no provider call, no spend.
      if (stopping)
        return await handBack("fail", job, lease, {
          category: "timeout",
          spend: [],
        });
      // The worker's half of the demo rule (decisions/0127 Ж): no run of a customer's job in mode fake.
      if (
        config.mode === "fake" &&
        job.org_kind !== "owner" &&
        !config.allowFake
      )
        return await handBack("fail", job, lease, {
          category: "mode_forbidden",
          spend: [],
        });
      if (!served.includes(job.kind))
        return await handBack("fail", job, lease, {
          category: "invalid_input",
          spend: [],
        });
      if ((await deps.verifyGuard()) !== null) {
        log.line({ level: "error", event: "guard_tampered" });
        return { exit: await finish(3) };
      }
      const control = new AbortController();
      let reason = /** @type {EndReason | null} */ (null);
      // Ends the job from a request of its handler: the first reason of a job stays.
      const end = (/** @type {EndReason} */ why) => {
        if (reason !== null) return false;
        reason = why;
        control.abort();
        return true;
      };
      /** The refs of the post that ended the job by its cap: booked, so never written as unbooked. */
      const cappedRefs = /** @type {Set<string>} */ (new Set());
      // A kind that a handler serves goes to the handler, never to the provider.
      const handled = Object.hasOwn(handlers, job.kind);
      /** @type {Promise<HandlerOutcome>} */
      const work = handled
        ? handlers[job.kind].run(
            job,
            contextOf(job, lease, control.signal, end, cappedRefs),
          )
        : provider.run(job, {
            signal: control.signal,
            config: deps.providerConfig,
            fetch: deps.fetch,
            clock,
            kinds,
          });
      const run = work.then(
        (outcome) => ({ outcome, error: null }),
        (/** @type {unknown} */ error) => ({ outcome: null, error }),
      );
      let nextBeat = clock() + HEARTBEAT_MS;
      /** @type {{ outcome: any, error: unknown } | null} */
      let settled = null;
      while (settled === null && reason === null) {
        let until =
          failingSince === null
            ? nextBeat
            : Math.min(nextBeat, failingSince + CONTACT_ABORT_MS);
        if (stopAt !== null) until = Math.min(until, stopAt + STOP_GRACE_MS);
        const c = new AbortController();
        sleeping.add(c);
        const timer = deps.timers
          .sleep(Math.max(0, until - clock()), c.signal)
          .then(() => TICK);
        const first = await Promise.race([run, timer]);
        c.abort();
        sleeping.delete(c);
        if (first !== TICK) {
          settled = /** @type {{ outcome: any, error: unknown }} */ (first);
          break;
        }
        // A request of the handler ended the job while the loop waited.
        if (reason !== null) break;
        if (failingFor(CONTACT_ABORT_MS)) {
          reason = "contact";
          break;
        }
        if (stopAt !== null && clock() - stopAt >= STOP_GRACE_MS) {
          reason = "grace";
          break;
        }
        if (clock() < nextBeat) continue;
        // After a stop, no heartbeat that could still be under way when the grace ends (the stop path bound).
        if (
          stopAt !== null &&
          stopAt + STOP_GRACE_MS - clock() < REQUEST_TIMEOUT_MS
        ) {
          nextBeat = stopAt + STOP_GRACE_MS;
          continue;
        }
        const a = await client.heartbeat(job.id, lease);
        note(a);
        if (reason !== null) break;
        const control2 =
          a.status === 200 ? /** @type {any} */ (a).body?.control : undefined;
        const r = decide(
          "heartbeat",
          a,
          a.status === 200 && control2 !== "continue" && control2 !== "halt",
        );
        switch (r.action) {
          case "ok":
            if (control2 === "halt") {
              log.line({ level: "warn", event: "halt", job_id: job.id });
              reason = "halt";
            } else nextBeat = clock() + HEARTBEAT_MS;
            break;
          case "retry_after":
            nextBeat = clock() + rateLimited(a);
            break;
          case "backoff":
            backoff(a);
            nextBeat = clock() + HEARTBEAT_MS;
            break;
          case "lease_lost":
            log.line({
              level: "warn",
              event: "lease_lost",
              job_id: job.id,
              code: "lease_lost",
            });
            reason = "lease_lost";
            break;
          case "exit":
            reason = "token";
            break;
          default:
            log.line({
              level: "error",
              event: "refused",
              job_id: job.id,
              code: "request_refused",
              status: a.status,
            });
            reason = "refused";
        }
      }
      if (reason !== null) {
        control.abort();
        settled = await run;
      }
      const done = /** @type {{ outcome: any, error: unknown }} */ (settled);
      // The loop checks a result by its kind's schema, with its payload, before it completes the job (the code
      // design M3IV, 4.9.1): a result with a finding is never completed but failed as invalid_output after one
      // closed line with the finding's rule; the app checks the content again (a refusal is a closed exit). An
      // outcome without its frame (ok, a spend list) is a program error of the provider.
      if (
        done.outcome !== null &&
        (typeof done.outcome !== "object" ||
          typeof done.outcome.ok !== "boolean" ||
          !Array.isArray(done.outcome.spend))
      )
        throw new TypeError("a provider outcome outside its form");
      /** @type {SpendEntry[]} */
      const spend =
        done.outcome !== null
          ? done.outcome.spend
          : done.error instanceof WorkerError
            ? /** @type {SpendEntry[]} */ ([...done.error.spend])
            : [];
      if (
        done.outcome === null &&
        !(
          reason !== null &&
          done.error instanceof WorkerError &&
          done.error.code === "E_ABORTED"
        )
      )
        throw done.error;
      // A handler that found the workspace guard changed: nothing is handed back, as at the loop's own check.
      if (done.outcome?.guardTampered === true) {
        keep(job.id, lease.epoch, spend);
        log.line({ level: "error", event: "guard_tampered" });
        return { exit: await finish(3) };
      }
      // The job's cap ended the job at a spend post, which booked its entries: nothing is handed back or posted
      // again; the other entries of the job go to the unbooked file.
      if (reason === "capped") {
        await keepUnposted(job.id, lease.epoch, spend, cappedRefs);
        return {};
      }
      if (
        reason === "lease_lost" ||
        reason === "halt" ||
        reason === "contact"
      ) {
        keep(job.id, lease.epoch, spend);
        return {};
      }
      if (reason === "token") {
        keep(job.id, lease.epoch, spend);
        return { exit: await finish(4, "token_refused") };
      }
      if (reason === "refused") {
        keep(job.id, lease.epoch, spend);
        drainExit = EXIT_CODES.request_refused;
        return {};
      }
      if (reason === "grace")
        return await handBack("fail", job, lease, {
          category: "timeout",
          spend,
        });
      const outcome = done.outcome;
      const said = !handled
        ? undefined
        : !outcome.ok
          ? outcome.reason
          : outcome.result.outcome === "failed"
            ? outcome.result.reason
            : undefined;
      // Only a code of the closed list reaches a line.
      const why = BUILD_REASONS.includes(said) ? said : undefined;
      if (outcome.ok) {
        const found = resultFinding(
          job.kind,
          outcome.result,
          job.payload,
          kinds,
        );
        if (found !== null) {
          log.line({
            level: "warn",
            event: "result_invalid",
            job_id: job.id,
            kind: job.kind,
            rule: found.rule,
          });
          return await handBack("fail", job, lease, {
            category: "invalid_output",
            spend,
          });
        }
        return await handBack(
          "complete",
          job,
          lease,
          { result: outcome.result, demo: outcome.demo, spend },
          why,
        );
      }
      /** @type {Record<string, unknown> & { spend: SpendEntry[] }} */
      const failBody = { category: outcome.category, spend };
      if (outcome.retryAfterMs !== undefined)
        failBody.retry_after_s = Math.min(
          Math.ceil(outcome.retryAfterMs / 1000),
          3600,
        );
      const r = await handBack("fail", job, lease, failBody, why);
      // The Messages API refused the key (401 or 403): exit 4 like a refused worker token, with its own code.
      if (r.exit === undefined && outcome.stopWorker === true)
        return { exit: await finish(4, "key_refused") };
      return r;
    } finally {
      idleSince = clock();
    }
  }

  /**
   * Reads the answer of a claim (step 6).
   * @param {Answer} a
   * @returns {Promise<{ exit?: number, wait?: number }>}
   */
  async function onClaim(a) {
    note(a);
    const body = a.status === 200 ? /** @type {any} */ (a).body : null;
    const r = decide("claim", a, a.status === 200 && !claimForm(body));
    switch (r.action) {
      case "ok": {
        if (a.status === 204) {
          pollMs = /** @type {any} */ (a).nextPollMs ?? DEFAULT_POLL_MS;
          return { wait: pollMs };
        }
        const out = await runJob(body);
        if (out.exit !== undefined) return out;
        pollMs = body.next_poll_ms;
        return { wait: pollMs };
      }
      case "retry_after":
        return { wait: rateLimited(a) };
      case "backoff":
        return { wait: backoff(a) };
      case "exit":
        return { exit: await finish(4, "token_refused") };
      default:
        log.line({
          level: "error",
          event: "refused",
          code: "request_refused",
          status: a.status,
        });
        return { exit: await finish(7, "request_refused") };
    }
  }

  /** @returns {Promise<number>} */
  async function turns() {
    log.line({ event: "start" });
    for (;;) {
      // (1) the guard.
      if ((await deps.verifyGuard()) !== null) {
        log.line({ level: "error", event: "guard_tampered" });
        return finish(3);
      }
      if (stopping) {
        // A job the first claim of the start checks holds goes back at once, by the stop branch of runJob, not at
        // the end of its lease (ISS-0155).
        if (nextAnswer !== null) {
          const a = nextAnswer;
          nextAnswer = null;
          const out = await onClaim(a);
          if (out.exit !== undefined) return out.exit;
        }
        return quietExit();
      }
      // (2) the idle exit.
      if (nextAnswer === null && clock() - idleSince >= idleMs) {
        log.line({ event: "idle_exit" });
        return quietExit();
      }
      // (3) the contact rule: no claim and no post; a health probe at the backoff interval.
      if (nextAnswer === null && failingFor(CONTACT_PAUSE_MS)) {
        if (!contactLost) {
          contactLost = true;
          log.line({ level: "warn", event: "contact_lost" });
        }
        const h = await client.health();
        if (h.status === 200) note(h);
        else {
          failures += 1;
          await pause(backoff(h));
        }
        continue;
      }
      // (4) the pending spend, before any claim.
      if (pending.length > 0) {
        const out = await postPending();
        if (out.exit !== undefined) return out.exit;
        // The STOP file of step (5) is logged in this turn too, so a STOP planted while the post goes on is seen
        // at once; no claim is sent either way (ISS-0158).
        if (!stopSeen && nextAnswer === null && (await fs.exists(stopFile))) {
          stopSeen = true;
          log.line({ event: "stop_file" });
        }
        if (out.wait !== undefined) await pause(out.wait);
        continue;
      }
      if (drainExit !== null) return finish(drainExit, "request_refused");
      // (5) the STOP file: no claim while it stands.
      if (nextAnswer === null && (await fs.exists(stopFile))) {
        if (!stopSeen) {
          stopSeen = true;
          log.line({ event: "stop_file" });
        }
        await pause(pollMs);
        continue;
      }
      stopSeen = false;
      // (6) the claim.
      const a = nextAnswer ?? (await client.claim(claimBody));
      nextAnswer = null;
      const out = await onClaim(a);
      if (out.exit !== undefined) return out.exit;
      if (out.wait !== undefined) await pause(out.wait);
    }
  }

  return Object.freeze({
    async run() {
      try {
        return await turns();
      } catch (err) {
        const left = pending;
        pending = [];
        for (const e of left)
          await writeUnbooked(
            "unposted",
            "spend",
            e.lastStatus,
            e.lastCode,
            e.jobId,
            e.epoch,
            e.spend,
          );
        throw err;
      }
    },
    stop() {
      if (!stopping) {
        stopping = true;
        stopAt = clock();
        log.line({ event: "stopping" });
      }
      for (const c of sleeping) c.abort();
    },
  });
}
