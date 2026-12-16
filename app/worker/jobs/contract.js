// The job handler contract (the code design M3BUILD, 4.2): types only, no code. A job handler serves one kind of job
// that no model provider serves. The loop claims its kind beside the provider's kinds, calls run(job, ctx) for a job
// of that kind and does with the outcome what it does with a provider's: the heartbeat, the contact rules, the halt,
// the lost lease, the stop and the hand-back stay the loop's one code. What a handler needs from the loop it gets
// through its context.

/** @typedef {import("../providers/contract.js").Job} Job */
/** @typedef {import("../providers/contract.js").ProviderConfig} ProviderConfig */
/** @typedef {import("../providers/contract.js").SpendEntry} SpendEntry */

/**
 * The outcome of a provider's kind of run; `reason` is a closed code of a failed build, for the log line.
 * @typedef {{ ok: true, result: Record<string, unknown>, demo: boolean, spend: SpendEntry[] }
 *   | { ok: false, category: string, reason?: string, retryAfterMs?: number, stopWorker?: true,
 *       spend: SpendEntry[] }} ProviderOutcome
 */

/**
 * @typedef {ProviderOutcome | { ok: false, guardTampered: true, spend: SpendEntry[] }} HandlerOutcome
 */

/**
 * The answer to one request of a handler, already read by the loop. `retry`: a 5xx, no answer or a 429 (waitMs from
 * Retry-After or the backoff); `refused`: another 4xx, the handler decides; `aborted`: the lease or the token is
 * gone, or the answered spend post ended the job by its cap (`budget: true`: the entries of that post are booked);
 * the loop has set its reason and aborted the signal.
 * @typedef {{ kind: "ok", status: number, body: any }
 *   | { kind: "retry", status: number, code: string, waitMs: number }
 *   | { kind: "refused", status: number, code: string }
 *   | { kind: "aborted" }} HandlerAnswer
 */

/**
 * What the loop gives to a handler for one job.
 * @typedef {object} HandlerContext
 * @property {AbortSignal} signal aborts when the loop ends the job: no complete and no request of the handler after it
 * @property {import("../config.js").WorkerConfig} config
 * @property {ProviderConfig} providerConfig
 * @property {Record<string, string>} env
 * @property {() => number} clock ms since the epoch
 * @property {{ sleep: (ms: number, signal: AbortSignal) => Promise<void> }} timers
 * @property {{ line: (entry: import("../log.js").LogEntry) => void }} log
 * @property {() => { stopFile: boolean, stopping: boolean, failingForMs: number }} view the loop's state now
 * @property {() => null | "guard_tampered"} verifyGuardSync the guard check, answering at once
 * @property {{
 *   events: (body: object) => Promise<HandlerAnswer>,
 *   file: (body: object) => Promise<HandlerAnswer>,
 *   artifact: (body: object) => Promise<HandlerAnswer>
 * }} send one request each, the lease token and the epoch added by the loop
 * @property {(entries: SpendEntry[]) => Promise<HandlerAnswer>} spend one post of at most 20 entries
 * @property {(entries: SpendEntry[]) => void} keepSpend leaves entries to the loop's own post
 */

/**
 * @typedef {object} JobHandler
 * @property {string} kind the job kind it serves
 * @property {(job: Job, ctx: HandlerContext) => Promise<HandlerOutcome>} run
 */

export {};
