import { validateSpec } from "../../public/shared/spec/schema.js";
import {
  insertTurn,
  lockInterviewForJob,
  readTurns,
  updateInterviewCount,
} from "../db/interview-store.js";
import { UUID } from "../db/tx.js";
import { HttpError } from "../http/errors.js";
import { endInterview } from "./interview.js";
import { applyDraft, contextOf } from "./specs.js";

// The server side of a completed job (the code design M3IV, 4.8, C6): one effect per kind, given to the worker
// routes in their JobsContext (routes/index.js). An effect acts only on a job whose key names an interview of the
// job's own organisation and project; any other job (a key such as `wl7a`, or one that names another organisation's
// or project's interview) completes exactly as before. complete of services/jobs.js calls, in this order: `lock`
// (after the job's project is taken for key share, before the job row: the lock order project → interview → job of
// 4.8.1), `check` (before the first write; a refusal is 422 invalid_output), `store` (only after the job is done,
// never on a budget end), and `after` (the body of the platform transaction T3 that the worker pipeline runs after
// the worker transaction commits; only for a done job).

/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("./jobs.js").JobEffect} JobEffect */
/** @typedef {import("../db/interview-store.js").InterviewRow} InterviewRow */

/** The text of a uuid inside a key (the form of UUID of db/tx.js without its anchors). */
const UUID_TEXT = UUID.source.slice(1, -1);

/** The key of try t of question n of an interview (C4). */
const TURN_KEY = new RegExp(
  `^turn:(${UUID_TEXT}):([1-9][0-9]?):([1-9][0-9]?)$`,
);

/** The key of a draft of an interview of a project: the first one, then `:<k>` from 2 on (C4). */
const DRAFT_KEY = new RegExp(
  `^draft:(${UUID_TEXT}):(${UUID_TEXT})(:[2-9]|:[1-9][0-9]+)?$`,
);

/**
 * Whether a job is a draft of its own project by its key.
 * @param {{ idempotency_key: string, project_id: string }} job
 * @returns {boolean}
 */
function isOwnDraft(job) {
  const m = job.idempotency_key.match(DRAFT_KEY);
  return m !== null && m[1] === job.project_id;
}

/**
 * The effect of an `interview_turn` job: its interview locked before the job; once the job is done, a `question`
 * result is stored as question n (seq 2n − 1, demo when the worker is fake) and the question count is raised, a
 * `done` result ends the interview `ai_done`. An interview already done, or a question n already stored, gets
 * nothing.
 * @type {JobEffect}
 */
const INTERVIEW_EFFECT = Object.freeze({
  async lock(q, head) {
    const m = head.idempotency_key.match(TURN_KEY);
    if (m === null) return null;
    const interview = await lockInterviewForJob(q, {
      id: m[1],
      orgId: head.org_id,
      projectId: head.project_id,
    });
    return interview === null ? null : { interview, n: Number(m[2]) };
  },
  async check() {},
  async store(q, job, locked, result, ctx) {
    if (locked === null) return;
    const interview = /** @type {InterviewRow} */ (locked.interview);
    const n = /** @type {number} */ (locked.n);
    if (interview.status !== "active") return;
    const orgId = interview.org_id;
    const turns = await readTurns(q, interview.id, orgId);
    if (turns.some((t) => Number(t.seq) === 2 * n - 1)) return;
    if (result.kind === "question") {
      await insertTurn(q, {
        orgId,
        interviewId: interview.id,
        seq: 2 * n - 1,
        kind: "question",
        body: { text: result.text, options: result.options },
        jobId: job.id,
        demo: ctx.worker.mode === "fake",
        createdBy: null,
        now: ctx.now,
      });
      await updateInterviewCount(q, { id: interview.id, orgId, count: n });
    } else await endInterview(q, interview, "ai_done", ctx.now);
  },
});

/**
 * The effect of a `spec_draft` job of its own project: before the first write the result is checked against the
 * project's refs (version 1 of the AI; a finding is 422 invalid_output); once the job is done, T3 applies it
 * (applyDraft of services/specs.js: version 1, its audit row and the stage move, idempotent).
 * @type {JobEffect}
 */
const DRAFT_EFFECT = Object.freeze({
  async check(q, job, _locked, result) {
    if (!isOwnDraft(job)) return;
    const context = await contextOf(q, job.project_id, job.org_id, {
      version: 1,
      byEdit: false,
    });
    if (validateSpec(result, context) !== null)
      throw new HttpError("invalid_output");
  },
  async store() {},
  after(job, ctx) {
    if (!isOwnDraft(job)) return undefined;
    return (q) => {
      if (ctx.auth === null)
        throw new TypeError("job effects: T3 needs the accounts context");
      return applyDraft(q, ctx.auth, {
        jobId: job.id,
        workerId: ctx.worker.id,
        now: ctx.now,
      });
    };
  },
});

/** The effects of the kinds, given to the worker routes (routes/index.js). */
export const JOB_EFFECTS = Object.freeze({
  interview_turn: INTERVIEW_EFFECT,
  spec_draft: DRAFT_EFFECT,
});
