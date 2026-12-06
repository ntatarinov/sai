import crypto from "node:crypto";
import { INTERVIEW } from "../../public/shared/ai/limits.js";
import {
  answerFinding,
  answerText,
} from "../../public/shared/interview/answer.js";
import { isoOf } from "../db/auth-store.js";
import {
  endInterviewRow,
  insertInterview,
  insertTurn,
  interviewSpendAtLeast,
  lockInterviewOfProject,
  newestIdeaVersion,
  newestJobOfInterview,
  orgAiAllowed,
  readInterviewOfProject,
  readTurns,
} from "../db/interview-store.js";
import { cancelJob } from "../db/job-store.js";
import { lockProject, readProjectRow } from "../db/project-store.js";
import { newestVersion } from "../db/spec-store.js";
import { UUID } from "../db/tx.js";
import { keysOf } from "../http/auth-mw.js";
import { HttpError } from "../http/errors.js";
import { countRequest } from "../http/rate-limit.js";
import { enqueue } from "./jobs.js";
import { canWrite, moveStage } from "./projects.js";
import { draftKey, draftPayload, draftState, UUID_TEXT } from "./specs.js";

// The AI interview (REQ-122; the code design M3IV, 4.7.1). Services hold the rules and never run a statement: every
// statement is a named function of db/interview-store.js, db/project-store.js, db/spec-store.js or db/job-store.js.
// One question is one `interview_turn` job made only by `enqueue` with the key `turn:<interview>:<n>:<try>` (built
// by turnKey and read by turnOfKey, both only here); the question n is stored by the worker's complete
// (services/job-effects.js) at seq 2n − 1, its answer by runAnswer at seq 2n. The interview ends on the AI's done, after the 15th answer, on «Хватит — составьте ТЗ», or
// when the booked spend of its question jobs reaches INTERVIEW.capUsd; the end enqueues exactly one `spec_draft`
// job. Every path that takes more than one of a project, an interview and a job row takes them in this order
// (4.8.1): the project, the interview, the job. Every refusal is thrown, so the whole request rolls back.

/** @typedef {import("../http/auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../http/auth-mw.js").PipelineRequest} PipelineRequest */
/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("../auth/sessions.js").Session} Session */
/** @typedef {import("../db/interview-store.js").InterviewRow} InterviewRow */
/** @typedef {import("../db/interview-store.js").TurnRow} TurnRow */
/** @typedef {import("./specs.js").WaitState} WaitState */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]> }} RouteAnswer */

/**
 * A question of the interview as the page shows it: its number, text and options, whether the fake worker made it,
 * and its answer (null while it is open).
 * @typedef {{ n: number, text: string, options: string[], demo: boolean, answer: null | { kind: "option", option: string } | { kind: "dont_know" } | { kind: "text", text: string } }} QuestionView
 */

/**
 * The interview of a project as the page reads it (4.6.1).
 * @typedef {{ id: string, status: string, end_reason: string | null, question_count: number, max_questions: number, questions: QuestionView[], open: number | null, job: WaitState | null, draft: WaitState | null, spec_version: 1 | null }} InterviewRead
 */

/** The most questions of an interview. */
export const MAX_QUESTIONS = INTERVIEW.maxQuestions;

/** The key prefix of the question jobs of an interview. */
const turnPrefix = (/** @type {string} */ interviewId) =>
  `turn:${interviewId}:`;

/** The idempotency key of try `attempt` of question n (C4). */
const turnKey = (
  /** @type {string} */ interviewId,
  /** @type {number} */ n,
  /** @type {number} */ attempt,
) => `${turnPrefix(interviewId)}${n}:${attempt}`;

/**
 * The form of a key of turnKey. runRetry raises the try by one and sets no top, so the try takes up to 15 digits
 * (LOGIC-APP-01: with a top of 99, try 100 got a key that no reader knew); up to 15 digits Number reads it exactly,
 * and every try needs a request of its own, so a longer one is never made.
 */
const TURN_KEY = new RegExp(
  `^turn:(${UUID_TEXT}):([1-9][0-9]?):([1-9][0-9]{0,14})$`,
);

/**
 * The interview, the question n and the try a question job's key names, or null for a key of another form.
 * @param {string} key
 * @returns {{ interviewId: string, n: number, attempt: number } | null}
 */
export function turnOfKey(key) {
  const m = key.match(TURN_KEY);
  return m === null
    ? null
    : { interviewId: m[1], n: Number(m[2]), attempt: Number(m[3]) };
}

/**
 * The questions of an interview from its turns, in order: question n at seq 2n − 1 with its answer at seq 2n.
 * @param {TurnRow[]} turns
 * @returns {QuestionView[]}
 */
function questionsOf(turns) {
  const answers = new Map(
    turns
      .filter((t) => t.kind === "answer")
      .map((t) => [Number(t.seq), t.body]),
  );
  return turns
    .filter((t) => t.kind === "question")
    .map((t) => ({
      n: (Number(t.seq) + 1) / 2,
      text: t.body.text,
      options: t.body.options,
      demo: t.demo === true,
      answer: answers.get(Number(t.seq) + 1) ?? null,
    }));
}

/**
 * The question shown and not answered, or null (none while the interview is done).
 * @param {InterviewRow} interview
 * @param {QuestionView[]} questions
 * @returns {QuestionView | null}
 */
function openQuestion(interview, questions) {
  const last = questions[questions.length - 1];
  return interview.status === "active" &&
    last !== undefined &&
    last.answer === null
    ? last
    : null;
}

/**
 * The payload of the next question job (REQ-118's interview_turn shapes, kept unchanged): the project's language,
 * its newest idea text and quick facts, the answered questions as {question, options, answer} and their count.
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, interviewId: string }} ids
 */
async function turnPayload(q, { orgId, projectId, interviewId }) {
  const project = await readProjectRow(q, projectId, orgId);
  const idea = await newestIdeaVersion(q, projectId, orgId);
  if (!project || !idea)
    throw new TypeError("turnPayload: a project without its idea");
  const language = /** @type {"ru" | "en"} */ (project.language);
  const answered = questionsOf(await readTurns(q, interviewId, orgId)).filter(
    (x) => x.answer !== null,
  );
  return {
    language,
    idea: idea.text,
    quick_facts: idea.quick_facts,
    transcript: answered.map((x) => ({
      question: x.text,
      options: x.options,
      answer: answerText(x.answer, language),
    })),
    question_count: answered.length,
  };
}

/**
 * Enqueues try `attempt` of question n of an interview; an organisation without ai_allowed is 403 ai_not_enabled
 * (the whole request rolls back).
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, interviewId: string, n: number, attempt: number, now: number }} j
 */
async function askQuestion(
  q,
  { orgId, projectId, interviewId, n, attempt, now },
) {
  const job = await enqueue(q, {
    orgId,
    projectId,
    kind: "interview_turn",
    payload: await turnPayload(q, { orgId, projectId, interviewId }),
    idempotencyKey: turnKey(interviewId, n, attempt),
    now,
  });
  if (job === null) throw new HttpError("ai_not_enabled");
}

/**
 * The state of the newest question job while no question is open: queued or leased while it runs, failed when it
 * failed or was interrupted; null otherwise.
 * @param {import("../db/interview-store.js").InterviewJob | null} job
 * @returns {WaitState | null}
 */
function turnJobState(job) {
  if (job === null) return null;
  const since = isoOf(job.created_at);
  if (job.status === "queued" || job.status === "leased")
    return { state: job.status, waiting_since: since };
  if (job.status === "failed" || job.status === "interrupted")
    return { state: "failed", waiting_since: since };
  return null;
}

/**
 * The interview of a project of an organisation as the page reads it (I1): undefined for a foreign or a missing
 * project (with no difference), null when the project has no interview. `spec_version` is 1 once a version of the
 * project's ТЗ exists (newestVersion of db/spec-store.js).
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @param {number} now
 * @returns {Promise<InterviewRead | null | undefined>}
 */
export async function readInterview(q, projectId, orgId, now) {
  if (!UUID.test(projectId)) return undefined;
  const project = await readProjectRow(q, projectId, orgId);
  if (!project) return undefined;
  const interview = await readInterviewOfProject(q, project.id, orgId);
  if (!interview) return null;
  const questions = questionsOf(await readTurns(q, interview.id, orgId));
  const open = openQuestion(interview, questions);
  const job =
    interview.status === "active" && open === null
      ? turnJobState(
          await newestJobOfInterview(
            q,
            orgId,
            turnPrefix(interview.id),
            "interview_turn",
          ),
        )
      : null;
  const hasVersion = (await newestVersion(q, project.id, orgId)) !== null;
  return {
    id: interview.id,
    status: interview.status,
    end_reason: interview.end_reason,
    question_count: Number(interview.question_count),
    max_questions: MAX_QUESTIONS,
    questions,
    open: open === null ? null : open.n,
    job,
    draft: await draftState(q, {
      orgId,
      projectId: project.id,
      interview,
      hasVersion,
      now,
    }),
    spec_version: hasVersion ? 1 : null,
  };
}

/**
 * Ends an active interview with its reason (the caller holds the project and the interview locks, 4.8.1): the
 * interview row, then the cancel of its question job that is still queued or leased (the last lock taken), then
 * the one `spec_draft` job `draft:<project>:<interview>` with the payload of draftPayload. An organisation without
 * ai_allowed gets no draft job (the page reads a failed draft). Also called by services/job-effects.js on the AI's
 * done.
 * @param {Q} q
 * @param {InterviewRow} interview
 * @param {"ai_done" | "limit" | "user" | "budget"} reason
 * @param {number} now
 * @returns {Promise<void>}
 */
export async function endInterview(q, interview, reason, now) {
  const orgId = interview.org_id;
  if (!(await endInterviewRow(q, { id: interview.id, orgId, reason, now })))
    return;
  const pending = await newestJobOfInterview(
    q,
    orgId,
    turnPrefix(interview.id),
    "interview_turn",
  );
  if (
    pending !== null &&
    (pending.status === "queued" || pending.status === "leased")
  )
    await cancelJob(q, { id: pending.id, orgId, now });
  await enqueue(q, {
    orgId,
    projectId: interview.project_id,
    kind: "spec_draft",
    payload: await draftPayload(q, {
      orgId,
      projectId: interview.project_id,
      interviewId: interview.id,
    }),
    idempotencyKey: draftKey(interview.project_id, interview.id, 1),
    now,
  });
}

/**
 * The project of a tenant request locked by the id of its path (a foreign or a missing one is a 404, before the
 * role) and a write role (403).
 * @param {PipelineRequest} req
 */
async function writableProject(req) {
  const session = /** @type {Session} */ (req.session);
  const id = req.params.id ?? "";
  const project = UUID.test(id)
    ? await lockProject(req.q, id, session.orgId)
    : null;
  if (!project) throw new HttpError("not_found");
  if (!canWrite(session.role)) throw new HttpError("forbidden");
  return project;
}

/**
 * The read of the interview after a write of the request, for its answer.
 * @param {PipelineRequest} req
 * @param {string} projectId
 */
const readAfter = async (req, projectId) =>
  /** @type {InterviewRead} */ (
    await readInterview(
      req.q,
      projectId,
      /** @type {string} */ (/** @type {Session} */ (req.session).orgId),
      req.now,
    )
  );

// Start (I2).

/**
 * The plan of `POST /api/projects/:id/interview/start`, on the platform settings: the project locked (404), a
 * write role (403); its active interview is answered again (no new row, job or audit); a done one is 409
 * interview_closed; with none the stage must be `draft` (409 wrong_stage) and the organisation must have
 * ai_allowed (403 ai_not_enabled), then the stage moves to `interview` (moveStage writes its one `project.stage`
 * row) and the new interview's id is chosen. The plan's own audit entry is null.
 * @param {AuthContext} ctx
 * @param {PipelineRequest} req
 * @returns {Promise<{ audit: null, state: { projectId: string, interviewId: string, create: boolean } }>}
 */
export async function planStart(ctx, req) {
  const session = /** @type {Session} */ (req.session);
  const project = await writableProject(req);
  const orgId = project.org_id;
  const interview = await readInterviewOfProject(req.q, project.id, orgId);
  if (interview !== null && interview.status === "active")
    return {
      audit: null,
      state: {
        projectId: project.id,
        interviewId: interview.id,
        create: false,
      },
    };
  if (interview !== null) throw new HttpError("interview_closed");
  if (project.stage !== "draft") throw new HttpError("wrong_stage");
  if (!(await orgAiAllowed(req.q, orgId)))
    throw new HttpError("ai_not_enabled");
  await moveStage(req.q, ctx, {
    projectId: project.id,
    orgId,
    to: "interview",
    actor: { kind: session.isAdmin ? "admin" : "user", id: session.userId },
    now: req.now,
    ip: req.clientIp,
  });
  return {
    audit: null,
    state: {
      projectId: project.id,
      interviewId: crypto.randomUUID(),
      create: true,
    },
  };
}

/**
 * The handler of `POST /api/projects/:id/interview/start`, under tenant settings: a new interview and the job of
 * question 1 (201), or the active interview (200).
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runStart(req) {
  const session = /** @type {Session} */ (req.session);
  const orgId = /** @type {string} */ (session.orgId);
  const s =
    /** @type {{ projectId: string, interviewId: string, create: boolean }} */ (
      req.plan
    );
  if (!s.create)
    return { status: 200, body: await readAfter(req, s.projectId) };
  await insertInterview(req.q, {
    id: s.interviewId,
    orgId,
    projectId: s.projectId,
    createdBy: session.userId,
    now: req.now,
  });
  await askQuestion(req.q, {
    orgId,
    projectId: s.projectId,
    interviewId: s.interviewId,
    n: 1,
    attempt: 1,
    now: req.now,
  });
  return { status: 201, body: await readAfter(req, s.projectId) };
}

// Answer (I3).

/**
 * The handler of `POST /api/projects/:id/interview/answer`, under tenant settings: the project locked (404), a
 * write role (403), the interview locked (none: 409 question_closed; done: 409 interview_closed), the body's
 * question is the open one (409 question_closed), the answer by answerFinding (422 bad_answer), the answer limit of
 * the user (429, counted after every content check); then the answer turn at seq 2n, and the end of the interview
 * after the 15th answer (`limit`) or at the spend cap of its question jobs (`budget`), else the job of question
 * n + 1.
 * @param {AuthContext} ctx
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runAnswer(ctx, req) {
  const session = /** @type {Session} */ (req.session);
  const orgId = /** @type {string} */ (session.orgId);
  const project = await writableProject(req);
  const interview = await lockInterviewOfProject(req.q, project.id, orgId);
  if (interview === null) throw new HttpError("question_closed");
  if (interview.status !== "active") throw new HttpError("interview_closed");
  const open = openQuestion(
    interview,
    questionsOf(await readTurns(req.q, interview.id, orgId)),
  );
  if (open === null || open.n !== req.body.question)
    throw new HttpError("question_closed");
  if (answerFinding(req.body.answer, { options: open.options }) !== null)
    throw new HttpError("bad_answer");
  await countRequest(req.q, keysOf(ctx).mac, "answer", session.userId, req.now);
  await insertTurn(req.q, {
    orgId,
    interviewId: interview.id,
    seq: 2 * open.n,
    kind: "answer",
    body: req.body.answer,
    jobId: null,
    demo: false,
    createdBy: session.userId,
    now: req.now,
  });
  if (open.n >= MAX_QUESTIONS)
    await endInterview(req.q, interview, "limit", req.now);
  else if (
    await interviewSpendAtLeast(
      req.q,
      orgId,
      turnPrefix(interview.id),
      INTERVIEW.capUsd,
    )
  )
    await endInterview(req.q, interview, "budget", req.now);
  else
    await askQuestion(req.q, {
      orgId,
      projectId: project.id,
      interviewId: interview.id,
      n: open.n + 1,
      attempt: 1,
      now: req.now,
    });
  return { status: 200, body: await readAfter(req, project.id) };
}

// Finish (I4).

/**
 * The handler of `POST /api/projects/:id/interview/finish` («Хватит — составьте ТЗ»), under tenant settings: the
 * project locked (404), a write role (403), the interview locked (none: 409 wrong_stage); a done interview is
 * answered unchanged; an active one ends `user` (its pending question job cancelled, the draft job enqueued).
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runFinish(req) {
  const orgId = /** @type {string} */ (
    /** @type {Session} */ (req.session).orgId
  );
  const project = await writableProject(req);
  const interview = await lockInterviewOfProject(req.q, project.id, orgId);
  if (interview === null) throw new HttpError("wrong_stage");
  if (interview.status === "active")
    await endInterview(req.q, interview, "user", req.now);
  return { status: 200, body: await readAfter(req, project.id) };
}

// Retry (I5).

/**
 * The handler of `POST /api/projects/:id/interview/retry`, under tenant settings: the project locked (404), a
 * write role (403), the interview locked (none: 409 wrong_stage; done: 409 interview_closed); a question open, or
 * the newest question job queued, leased or done, is 409 nothing_to_retry; at the spend cap the interview ends
 * `budget`; else the next try of the same question (its payload rebuilt from the turns).
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runRetry(req) {
  const orgId = /** @type {string} */ (
    /** @type {Session} */ (req.session).orgId
  );
  const project = await writableProject(req);
  const interview = await lockInterviewOfProject(req.q, project.id, orgId);
  if (interview === null) throw new HttpError("wrong_stage");
  if (interview.status !== "active") throw new HttpError("interview_closed");
  const questions = questionsOf(await readTurns(req.q, interview.id, orgId));
  if (openQuestion(interview, questions) !== null)
    throw new HttpError("nothing_to_retry");
  const job = await newestJobOfInterview(
    req.q,
    orgId,
    turnPrefix(interview.id),
    "interview_turn",
  );
  if (
    job !== null &&
    (job.status === "queued" ||
      job.status === "leased" ||
      job.status === "done")
  )
    throw new HttpError("nothing_to_retry");
  if (
    await interviewSpendAtLeast(
      req.q,
      orgId,
      turnPrefix(interview.id),
      INTERVIEW.capUsd,
    )
  )
    await endInterview(req.q, interview, "budget", req.now);
  else {
    const n = questions.length + 1;
    const last = job === null ? null : turnOfKey(job.idempotency_key);
    await askQuestion(req.q, {
      orgId,
      projectId: project.id,
      interviewId: interview.id,
      n,
      attempt: last !== null && last.n === n ? last.attempt + 1 : 1,
      now: req.now,
    });
  }
  return { status: 200, body: await readAfter(req, project.id) };
}
