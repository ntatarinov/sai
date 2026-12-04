import {
  answerText,
  jsonTextFits,
} from "../../public/shared/interview/answer.js";
import {
  canonicalJson,
  specSha256,
} from "../../public/shared/spec/canonical.js";
import { diffSpecs } from "../../public/shared/spec/diff.js";
import { validateSpec } from "../../public/shared/spec/schema.js";
import { isoOf, msOf } from "../db/auth-store.js";
import {
  countJobsOfInterview,
  lockInterviewOfProject,
  newestIdeaVersion,
  newestJobOfInterview,
  readInterviewOfProject,
  readTurns,
} from "../db/interview-store.js";
import { readDoneJob } from "../db/job-store.js";
import {
  lockProject,
  readProjectRow,
  readVersions,
  touchProject,
} from "../db/project-store.js";
import {
  insertApproval,
  insertVersion,
  newestVersion,
  readApproval,
  readVersion,
  readVersionRows,
  versionsMadeByEdit,
} from "../db/spec-store.js";
import { UUID } from "../db/tx.js";
import { keysOf } from "../http/auth-mw.js";
import { HttpError } from "../http/errors.js";
import { appendAudit } from "./audit.js";
import { enqueue } from "./jobs.js";
import { canWrite, moveStage } from "./projects.js";

// The ТЗ versions and their approval (REQ-123; the code design M3IV, 4.7.2). Services hold the rules and never run a
// statement: every statement is a named function of db/spec-store.js, db/interview-store.js, db/project-store.js or
// db/job-store.js. The plans (`planEdit`, `planApprove`) run on the platform settings of the request transaction
// before the switch to tenant settings (http/plan.js); the `run…` handlers and the reads run after it, under
// row-level security, and every read carries the session's organisation (a project of another organisation reads
// as a missing one, Q8). Version 1 is written by `applyDraft`, the platform transaction T3 that runs after the
// worker's complete of a done `spec_draft` job (4.8): it is idempotent, so the worker's retry of complete runs it
// again with no second version. `draftPayload` is the one builder of a `spec_draft` payload, `draftKey` and
// `draftOfKey` the one builder and reader of a `spec_draft` key, and an interview has at most DRAFT_MAX_JOBS drafts.

/** @typedef {import("../http/auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../http/auth-mw.js").PipelineRequest} PipelineRequest */
/** @typedef {import("../http/plan.js").PlannedAudit} PlannedAudit */
/** @typedef {import("../db/index.js").Q} Q */
/** @typedef {import("../auth/sessions.js").Session} Session */
/** @typedef {import("../db/interview-store.js").InterviewRow} InterviewRow */
/** @typedef {import("../../public/shared/spec/schema.js").SpecContext} SpecContext */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]> }} RouteAnswer */

/**
 * The state of a job the pages wait on: queued or leased while it runs, failed once it can no longer bring its
 * result.
 * @typedef {{ state: "queued" | "leased" | "failed", waiting_since: string }} WaitState
 */

/**
 * A version as the pages list it (4.6.1).
 * @typedef {{ version: number, parent_version: number | null, author_kind: string, author: { ai: true } | { name: string | null }, reason: string | null, sha256: string, status: "proposed" | "approved", demo: boolean, created_at: string }} VersionRow
 */

/**
 * The ТЗ list of a project (4.6.1).
 * @typedef {{ stage: string, approved_version: number | null, draft: WaitState | null, versions: VersionRow[] }} SpecList
 */

/**
 * The payload of a `spec_draft` job (4.5.7).
 * @typedef {{ language: string, idea: { version: number, text: string }, quick_facts: Record<string, string>, transcript: Array<{ turn: number, question: string, options: string[], answer: string }>, build_profile: "static-web" }} SpecDraftPayload
 */

/** A done draft whose version is still missing this long after its job finished reads as failed (C15). */
export const DRAFT_REPAIR_MS = 60000;

/**
 * The most `spec_draft` jobs of one interview: the first draft and two retries (decisions/0146 Addition 7, F1 of the
 * security review); one more retry answers 409 draft_limit.
 */
export const DRAFT_MAX_JOBS = 3;

/** A version number from a path: 1 to 10 000, no leading zero (4.1). */
const VERSION_PARAM = /^[1-9][0-9]{0,4}$/;

/**
 * A version number of a path, or null.
 * @param {string | undefined} text
 * @returns {number | null}
 */
function versionOf(text) {
  if (typeof text !== "string" || !VERSION_PARAM.test(text)) return null;
  const n = Number(text);
  return n <= 10000 ? n : null;
}

/** The text of a uuid inside a job key (the form of UUID of db/tx.js without its anchors). */
export const UUID_TEXT = UUID.source.slice(1, -1);

/** The key prefix of the `spec_draft` jobs of an interview (the first draft's key is the prefix itself, C4). */
export const draftPrefix = (
  /** @type {string} */ projectId,
  /** @type {string} */ interviewId,
) => `draft:${projectId}:${interviewId}`;

/**
 * The key of draft k of an interview (C4): the prefix for the first, then `<prefix>:<k>` from 2 on.
 * @param {string} projectId
 * @param {string} interviewId
 * @param {number} k
 * @returns {string}
 */
export const draftKey = (projectId, interviewId, k) =>
  k === 1
    ? draftPrefix(projectId, interviewId)
    : `${draftPrefix(projectId, interviewId)}:${k}`;

/** The form of a draft key of draftKey. */
const DRAFT_KEY = new RegExp(
  `^draft:(${UUID_TEXT}):(${UUID_TEXT})(:[2-9]|:[1-9][0-9]+)?$`,
);

/**
 * The project and the interview a draft key names, or null for a key of another form.
 * @param {string} key
 * @returns {{ projectId: string, interviewId: string } | null}
 */
export function draftOfKey(key) {
  const m = key.match(DRAFT_KEY);
  return m === null ? null : { projectId: m[1], interviewId: m[2] };
}

/**
 * The draft state of a project's interview (4.6.1): null before the end of the interview and once a version
 * exists; else the newest `spec_draft` job of the interview while it is queued or leased (a done job whose version
 * is still being stored, within DRAFT_REPAIR_MS of its finish, reads as leased), and failed when it failed, was
 * interrupted or cancelled, is done with no version for DRAFT_REPAIR_MS (C15), or when there is no draft job.
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, interview: InterviewRow | null, hasVersion: boolean, now: number }} s
 * @returns {Promise<WaitState | null>}
 */
export async function draftState(
  q,
  { orgId, projectId, interview, hasVersion, now },
) {
  if (interview === null || interview.status !== "done" || hasVersion)
    return null;
  const job = await newestJobOfInterview(
    q,
    orgId,
    draftPrefix(projectId, interview.id),
    "spec_draft",
  );
  if (job === null)
    return { state: "failed", waiting_since: isoOf(interview.finished_at) };
  const since = isoOf(job.created_at);
  if (job.status === "queued" || job.status === "leased")
    return { state: job.status, waiting_since: since };
  const finished = msOf(job.finished_at);
  if (
    job.status === "done" &&
    finished !== null &&
    now - finished < DRAFT_REPAIR_MS
  )
    return { state: "leased", waiting_since: since };
  return { state: "failed", waiting_since: since };
}

/**
 * A version row of the database as the pages get it.
 * @param {import("../db/spec-store.js").VersionRowDb} row
 * @param {number | null} approvedVersion
 * @returns {VersionRow}
 */
const versionRow = (row, approvedVersion) => ({
  version: Number(row.version),
  parent_version:
    row.parent_version === null ? null : Number(row.parent_version),
  author_kind: row.author_kind,
  author: row.author_kind === "ai" ? { ai: true } : { name: row.display_name },
  reason: row.reason,
  sha256: row.sha256,
  status: approvedVersion === Number(row.version) ? "approved" : "proposed",
  demo: row.demo,
  created_at: isoOf(row.created_at),
});

/**
 * The approved version of a project, or null.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<number | null>}
 */
async function approvedVersionOf(q, projectId, orgId) {
  const approval = await readApproval(q, projectId, orgId);
  return approval === null ? null : Number(approval.spec_version);
}

// Reads (T1, T2, T3).

/**
 * The ТЗ list of a project of an organisation (T1): null for a foreign or a missing project, with no difference.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @param {number} now
 * @returns {Promise<SpecList | null>}
 */
export async function listSpecs(q, projectId, orgId, now) {
  if (!UUID.test(projectId)) return null;
  const project = await readProjectRow(q, projectId, orgId);
  if (!project) return null;
  const rows = await readVersionRows(q, project.id, orgId);
  const approved = await approvedVersionOf(q, project.id, orgId);
  return {
    stage: project.stage,
    approved_version: approved,
    draft: await draftState(q, {
      orgId,
      projectId: project.id,
      interview: await readInterviewOfProject(q, project.id, orgId),
      hasVersion: rows.length > 0,
      now,
    }),
    versions: rows.map((row) => versionRow(row, approved)),
  };
}

/**
 * One version of a project of an organisation with its body (T2), or null (a foreign or missing project, a
 * version number outside its form, a missing version).
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @param {string} version the text of the path
 * @returns {Promise<{ version: VersionRow, body: unknown } | null>}
 */
export async function readSpec(q, projectId, orgId, version) {
  const n = versionOf(version);
  if (!UUID.test(projectId) || n === null) return null;
  const project = await readProjectRow(q, projectId, orgId);
  if (!project) return null;
  const row = await readVersion(q, project.id, orgId, n);
  if (!row) return null;
  return {
    version: versionRow(row, await approvedVersionOf(q, project.id, orgId)),
    body: row.body,
  };
}

/**
 * The comparison of two versions of a project of an organisation (T3): the items of diffSpecs from version `from`
 * to version `to`, with the reason of `to`; null as readSpec.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @param {string} to the text of the path
 * @param {string} from the text of the path
 * @returns {Promise<{ from: number, to: number, reason: string | null, items: ReturnType<typeof diffSpecs> } | null>}
 */
export async function diffSpec(q, projectId, orgId, to, from) {
  const t = versionOf(to);
  const f = versionOf(from);
  if (!UUID.test(projectId) || t === null || f === null) return null;
  const project = await readProjectRow(q, projectId, orgId);
  if (!project) return null;
  const toRow = await readVersion(q, project.id, orgId, t);
  const fromRow = await readVersion(q, project.id, orgId, f);
  if (!toRow || !fromRow) return null;
  return {
    from: f,
    to: t,
    reason: toRow.reason,
    items: diffSpecs(fromRow.body, toRow.body),
  };
}

// The refs of a project and the draft payload.

/**
 * The refs a body of a project may cite (4.5.3): the project's language, its idea version numbers, the number n
 * of every stored answer of its interview (`turn:<n>`, the answer at seq 2n), the versions made by an edit, and
 * the version the body will become.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @param {{ version: number, byEdit: boolean }} making
 * @returns {Promise<SpecContext>}
 */
export async function contextOf(q, projectId, orgId, making) {
  const project = await readProjectRow(q, projectId, orgId);
  if (!project) throw new TypeError("contextOf: no such project");
  const ideas = await readVersions(q, projectId, orgId);
  const interview = await readInterviewOfProject(q, projectId, orgId);
  const turns = interview ? await readTurns(q, interview.id, orgId) : [];
  return {
    language: /** @type {"ru" | "en"} */ (project.language),
    ideaVersions: ideas.map((v) => Number(v.version)),
    answerTurns: turns
      .filter((t) => t.kind === "answer")
      .map((t) => Number(t.seq) / 2),
    editVersions: await versionsMadeByEdit(q, projectId, orgId),
    making,
  };
}

/**
 * The payload of a `spec_draft` job of an interview (4.5.7, 4.7.2): the project's language, its newest idea
 * version (number and text) and that version's quick facts, every answered question as `{turn: n, question,
 * options, answer}` (the text of the answer by answerText), and the build profile. The one builder: the end of an
 * interview and the draft retry both call it.
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, interviewId: string }} ids
 * @returns {Promise<SpecDraftPayload>}
 */
export async function draftPayload(q, { orgId, projectId, interviewId }) {
  const project = await readProjectRow(q, projectId, orgId);
  const idea = await newestIdeaVersion(q, projectId, orgId);
  if (!project || !idea)
    throw new TypeError("draftPayload: a project without its idea");
  const language = /** @type {"ru" | "en"} */ (project.language);
  const turns = await readTurns(q, interviewId, orgId);
  const bySeq = new Map(turns.map((t) => [Number(t.seq), t]));
  /** @type {SpecDraftPayload["transcript"]} */
  const transcript = [];
  for (const t of turns) {
    const seq = Number(t.seq);
    const answer = t.kind === "question" ? bySeq.get(seq + 1) : undefined;
    if (answer === undefined) continue;
    transcript.push({
      turn: (seq + 1) / 2,
      question: t.body.text,
      options: t.body.options,
      answer: answerText(answer.body, language),
    });
  }
  return {
    language,
    idea: { version: Number(idea.version), text: idea.text },
    quick_facts: idea.quick_facts,
    transcript,
    build_profile: "static-web",
  };
}

// Edit (T4).

/**
 * The plan of `POST /api/projects/:id/specs`: the project of the session's organisation locked (a foreign or a
 * missing one is a 404, before the role), a write role, the stage `spec`, the base is the newest version, the
 * reason's JSON text at most 8 002 bytes (C9), the body accepted by the validator with the project's context
 * (`edit:v<n+1>` allowed), a body that differs from the base, its sha256; the audit entry `spec.version`.
 * @param {PipelineRequest} req
 * @returns {Promise<{ audit: PlannedAudit, state: { projectId: string, version: number, sha256: string, body: Record<string, unknown>, parent: number } }>}
 */
export async function planEdit(req) {
  const session = /** @type {Session} */ (req.session);
  const id = req.params.id ?? "";
  const project = UUID.test(id)
    ? await lockProject(req.q, id, session.orgId)
    : null;
  if (!project) throw new HttpError("not_found");
  if (!canWrite(session.role)) throw new HttpError("forbidden");
  if (project.stage !== "spec") throw new HttpError("wrong_stage");
  const orgId = project.org_id;
  const newest = await newestVersion(req.q, project.id, orgId);
  const n = newest === null ? 0 : Number(newest.version);
  if (req.body.base_version !== n) throw new HttpError("not_newest");
  if (!jsonTextFits(req.body.reason)) throw new HttpError("bad_body");
  const body = /** @type {Record<string, unknown>} */ (req.body.body);
  const context = await contextOf(req.q, project.id, orgId, {
    version: n + 1,
    byEdit: true,
  });
  if (validateSpec(body, context) !== null) throw new HttpError("spec_invalid");
  const base = await readVersion(req.q, project.id, orgId, n);
  if (base !== null && canonicalJson(body) === canonicalJson(base.body))
    throw new HttpError("spec_unchanged");
  return {
    audit: {
      action: "spec.version",
      targetKind: "project",
      targetId: project.id,
      details: { version: n + 1 },
    },
    state: {
      projectId: project.id,
      version: n + 1,
      sha256: await specSha256(body),
      body,
      parent: n,
    },
  };
}

/**
 * The handler of `POST /api/projects/:id/specs`, under tenant settings: version n + 1 by the user with its parent
 * and reason, and the project's `updated_at`.
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runEdit(req) {
  const session = /** @type {Session} */ (req.session);
  const orgId = /** @type {string} */ (session.orgId);
  const s =
    /** @type {{ projectId: string, version: number, sha256: string, body: Record<string, unknown>, parent: number }} */ (
      req.plan
    );
  await insertVersion(req.q, {
    orgId,
    projectId: s.projectId,
    version: s.version,
    parentVersion: s.parent,
    authorKind: "user",
    body: s.body,
    sha256: s.sha256,
    demo: false,
    reason: req.body.reason,
    interviewId: null,
    jobId: null,
    createdBy: session.userId,
    now: req.now,
  });
  await touchProject(req.q, s.projectId, orgId, req.now);
  return {
    status: 201,
    body: { version: s.version, sha256: s.sha256, status: "proposed" },
  };
}

// Approve (T5).

/**
 * The plan of `POST /api/projects/:id/specs/:v/approve`: the project locked (404), the role org_owner (403), the
 * stage `spec` (409 wrong_stage: a second approval too), `:v` a stored version (404) and the newest (409
 * not_newest), the sha256 of the body equal to the version's (409 sha_mismatch), an open question marked blocking
 * confirmed (409 confirm_needed); then the stage moves to `approved` (its `project.stage` row) and the audit entry
 * `spec.approve`.
 * @param {AuthContext} ctx
 * @param {PipelineRequest} req
 * @returns {Promise<{ audit: PlannedAudit, state: { projectId: string, version: number, sha256: string, confirmed: boolean } }>}
 */
export async function planApprove(ctx, req) {
  const session = /** @type {Session} */ (req.session);
  const id = req.params.id ?? "";
  const project = UUID.test(id)
    ? await lockProject(req.q, id, session.orgId)
    : null;
  if (!project) throw new HttpError("not_found");
  if (session.role !== "org_owner") throw new HttpError("forbidden");
  if (project.stage !== "spec") throw new HttpError("wrong_stage");
  const orgId = project.org_id;
  const n = versionOf(req.params.v);
  const row =
    n === null ? null : await readVersion(req.q, project.id, orgId, n);
  if (n === null || row === null) throw new HttpError("not_found");
  const newest = await newestVersion(req.q, project.id, orgId);
  if (newest === null || Number(newest.version) !== n)
    throw new HttpError("not_newest");
  if (req.body.sha256 !== row.sha256) throw new HttpError("sha_mismatch");
  const blocking = /** @type {Array<{ blocking: boolean }>} */ (
    row.body.open_questions
  ).some((oq) => oq.blocking === true);
  const confirmed = req.body.confirm_blocking === true;
  if (blocking && !confirmed) throw new HttpError("confirm_needed");
  await moveStage(req.q, ctx, {
    projectId: project.id,
    orgId,
    to: "approved",
    actor: { kind: session.isAdmin ? "admin" : "user", id: session.userId },
    now: req.now,
    ip: req.clientIp,
  });
  return {
    audit: {
      action: "spec.approve",
      targetKind: "project",
      targetId: project.id,
      details: { version: n },
    },
    state: {
      projectId: project.id,
      version: n,
      sha256: row.sha256,
      confirmed: blocking && confirmed,
    },
  };
}

/**
 * The handler of `POST /api/projects/:id/specs/:v/approve`, under tenant settings: the one approvals row of the
 * project (the version row is never changed).
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runApprove(req) {
  const session = /** @type {Session} */ (req.session);
  const s =
    /** @type {{ projectId: string, version: number, sha256: string, confirmed: boolean }} */ (
      req.plan
    );
  await insertApproval(req.q, {
    orgId: /** @type {string} */ (session.orgId),
    projectId: s.projectId,
    version: s.version,
    sha256: s.sha256,
    blockingConfirmed: s.confirmed,
    approvedBy: session.userId,
    now: req.now,
  });
  return {
    status: 200,
    body: { version: s.version, sha256: s.sha256, status: "approved" },
  };
}

// Draft retry (T6).

/**
 * The handler of `POST /api/projects/:id/specs/retry`, under tenant settings: the project locked (404), a write
 * role (403), the stage `interview` with its interview done (409 wrong_stage), the draft failed (409
 * nothing_to_retry while a draft job is queued or leased, done within DRAFT_REPAIR_MS, or a version exists), fewer
 * than DRAFT_MAX_JOBS draft jobs of the interview so far (409 draft_limit, nothing written); then a new `spec_draft`
 * job `draft:<project>:<interview>:<k + 1>` (k the number of its draft jobs) with the payload of draftPayload (403
 * ai_not_enabled when the organisation has no ai_allowed). Answers the ТЗ list.
 * @param {PipelineRequest} req
 * @returns {Promise<RouteAnswer>}
 */
export async function runDraftRetry(req) {
  const session = /** @type {Session} */ (req.session);
  const orgId = /** @type {string} */ (session.orgId);
  const id = req.params.id ?? "";
  const project = UUID.test(id) ? await lockProject(req.q, id, orgId) : null;
  if (!project) throw new HttpError("not_found");
  if (!canWrite(session.role)) throw new HttpError("forbidden");
  const interview =
    project.stage === "interview"
      ? await lockInterviewOfProject(req.q, project.id, orgId)
      : null;
  if (interview === null || interview.status !== "done")
    throw new HttpError("wrong_stage");
  const draft = await draftState(req.q, {
    orgId,
    projectId: project.id,
    interview,
    hasVersion: (await newestVersion(req.q, project.id, orgId)) !== null,
    now: req.now,
  });
  if (draft === null || draft.state !== "failed")
    throw new HttpError("nothing_to_retry");
  const k = await countJobsOfInterview(
    req.q,
    orgId,
    draftPrefix(project.id, interview.id),
    "spec_draft",
  );
  if (k >= DRAFT_MAX_JOBS) throw new HttpError("draft_limit");
  const job = await enqueue(req.q, {
    orgId,
    projectId: project.id,
    kind: "spec_draft",
    payload: await draftPayload(req.q, {
      orgId,
      projectId: project.id,
      interviewId: interview.id,
    }),
    idempotencyKey: draftKey(project.id, interview.id, k + 1),
    now: req.now,
  });
  if (job === null) throw new HttpError("ai_not_enabled");
  return {
    status: 200,
    body: await listSpecs(req.q, project.id, orgId, req.now),
  };
}

// Version 1 (T3).

/**
 * The platform transaction T3 of a done `spec_draft` job (4.8 DRAFT_EFFECT, C2), run after the worker transaction
 * of its complete in the same request, and again on the worker's retry: the job read by id; a job that is not a
 * done draft with a result writes nothing (a draft ended at its spend cap is failed, C18); the project locked; a
 * project no longer at the stage `interview`, one that has a version already, or one whose interview is not the one
 * the job's key names writes nothing (idempotent); else version 1 of the AI (the job's result, its sha256, its demo
 * flag, the interview and the job), the audit row `spec.version` with the actor `worker`, and the stage move
 * `interview` → `spec`, all or nothing.
 * @param {Q} q a platform transaction
 * @param {AuthContext} ctx
 * @param {{ jobId: string, workerId: string, now: number }} input
 * @returns {Promise<void>}
 */
export async function applyDraft(q, ctx, { jobId, workerId, now }) {
  const job = UUID.test(jobId) ? await readDoneJob(q, jobId) : null;
  if (
    job === null ||
    job.kind !== "spec_draft" ||
    job.status !== "done" ||
    job.result === null
  )
    return;
  const orgId = job.org_id;
  const project = await lockProject(q, job.project_id, orgId);
  if (!project || project.stage !== "interview") return;
  if ((await newestVersion(q, project.id, orgId)) !== null) return;
  const interview = await readInterviewOfProject(q, project.id, orgId);
  const named = draftOfKey(job.key);
  if (
    interview === null ||
    named === null ||
    named.projectId !== project.id ||
    named.interviewId !== interview.id
  )
    return;
  const body = /** @type {Record<string, unknown>} */ (job.result);
  await insertVersion(q, {
    orgId,
    projectId: project.id,
    version: 1,
    parentVersion: null,
    authorKind: "ai",
    body,
    sha256: await specSha256(body),
    demo: job.demo === true,
    reason: null,
    interviewId: interview.id,
    jobId,
    createdBy: null,
    now,
  });
  await appendAudit(
    q,
    {
      orgId,
      actorKind: "worker",
      actorId: workerId,
      action: "spec.version",
      targetKind: "project",
      targetId: project.id,
      ip: null,
      details: { version: 1 },
    },
    { now, mac: keysOf(ctx).mac },
  );
  await moveStage(q, ctx, {
    projectId: project.id,
    orgId,
    to: "spec",
    actor: { kind: "worker", id: workerId },
    now,
  });
}
