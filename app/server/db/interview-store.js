import { iso } from "./auth-store.js";

// Every statement of the AI interview (REQ-122; the code design M3IV, 4.7.3): named functions that take the query
// `q` of the caller's transaction and parameters. Every text is a constant with bound parameters (Q9); every time
// is a parameter from the app's clock, never now(); every statement carries the organisation, so a tenant, a
// platform and a worker transaction each read only the rows of the organisation they are given. The rules stand in
// services/interview.js and services/specs.js (DBC-1). The key prefix of a job (`turn:<interview>:`,
// `draft:<project>:<interview>`) is a bound parameter too.

/** @typedef {import("./index.js").Q} Q */

/**
 * An interview row as the services read it.
 * @typedef {{ id: string, org_id: string, project_id: string, status: string, question_count: number, end_reason: string | null, created_at: unknown, finished_at: unknown }} InterviewRow
 */

/**
 * A turn of an interview: question n at seq 2n − 1, its answer at seq 2n.
 * @typedef {{ seq: number, kind: string, body: any, demo: boolean, job_id: string | null, created_at: unknown }} TurnRow
 */

/**
 * A job of an interview as the reads and the retry rules need it.
 * @typedef {{ id: string, status: string, idempotency_key: string, created_at: unknown, finished_at: unknown }} InterviewJob
 */

/**
 * A new active interview of a project.
 * @param {Q} q
 * @param {{ id: string, orgId: string, projectId: string, createdBy: string, now: number }} i
 */
export async function insertInterview(q, i) {
  await q.query(
    "insert into interviews (id, org_id, project_id, status, question_count, created_by, created_at) values ($1, $2, $3, 'active', 0, $4, $5::timestamptz)",
    [i.id, i.orgId, i.projectId, i.createdBy, iso(i.now)],
  );
}

/**
 * The newest interview of a project of an organisation under a row lock (`for update`), or null.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<InterviewRow | null>}
 */
export async function lockInterviewOfProject(q, projectId, orgId) {
  const r = await q.query(
    "select id, org_id, project_id, status, question_count, end_reason, created_at, finished_at from interviews where project_id = $1 and org_id = $2 order by created_at desc, id desc limit 1 for update",
    [projectId, orgId],
  );
  return r.rows[0] ?? null;
}

/**
 * The interview a job key names, under a row lock (`for update`), only when it is an interview of the job's own
 * organisation and project; null otherwise (the code design M3IV, 4.8, C6).
 * @param {Q} q
 * @param {{ id: string, orgId: string, projectId: string }} k
 * @returns {Promise<InterviewRow | null>}
 */
export async function lockInterviewForJob(q, k) {
  const r = await q.query(
    "select id, org_id, project_id, status, question_count, end_reason, created_at, finished_at from interviews where id = $1 and org_id = $2 and project_id = $3 for update",
    [k.id, k.orgId, k.projectId],
  );
  return r.rows[0] ?? null;
}

/**
 * The newest interview of a project of an organisation, or null (a read with no lock).
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<InterviewRow | null>}
 */
export async function readInterviewOfProject(q, projectId, orgId) {
  const r = await q.query(
    "select id, org_id, project_id, status, question_count, end_reason, created_at, finished_at from interviews where project_id = $1 and org_id = $2 order by created_at desc, id desc limit 1",
    [projectId, orgId],
  );
  return r.rows[0] ?? null;
}

/**
 * The number of question turns stored, raised by a stored question (the guard of 0005 refuses a lower one).
 * @param {Q} q
 * @param {{ id: string, orgId: string, count: number }} c
 */
export async function updateInterviewCount(q, c) {
  await q.query(
    "update interviews set question_count = $3 where id = $1 and org_id = $2 and status = 'active'",
    [c.id, c.orgId, c.count],
  );
}

/**
 * An active interview ends with its reason. Whether one row changed.
 * @param {Q} q
 * @param {{ id: string, orgId: string, reason: string, now: number }} e
 * @returns {Promise<boolean>}
 */
export async function endInterviewRow(q, e) {
  const r = await q.query(
    "update interviews set status = 'done', end_reason = $3, finished_at = $4::timestamptz where id = $1 and org_id = $2 and status = 'active' returning id",
    [e.id, e.orgId, e.reason, iso(e.now)],
  );
  return r.rows.length === 1;
}

/**
 * One turn: a question (made by a job, `jobId` and `demo`) or an answer (written by a user, `createdBy`).
 * @param {Q} q
 * @param {{ orgId: string, interviewId: string, seq: number, kind: "question" | "answer", body: Record<string, unknown>, jobId: string | null, demo: boolean, createdBy: string | null, now: number }} t
 */
export async function insertTurn(q, t) {
  await q.query(
    "insert into interview_turns (org_id, interview_id, seq, kind, body, job_id, demo, created_by, created_at) values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9::timestamptz)",
    [
      t.orgId,
      t.interviewId,
      t.seq,
      t.kind,
      JSON.stringify(t.body),
      t.jobId,
      t.demo,
      t.createdBy,
      iso(t.now),
    ],
  );
}

/**
 * The turns of an interview in seq order.
 * @param {Q} q
 * @param {string} interviewId
 * @param {string} orgId
 * @returns {Promise<TurnRow[]>}
 */
export async function readTurns(q, interviewId, orgId) {
  const r = await q.query(
    "select seq, kind, body, demo, job_id, created_at from interview_turns where interview_id = $1 and org_id = $2 order by seq",
    [interviewId, orgId],
  );
  return r.rows;
}

/**
 * The numbers after the prefix of a job key (`<n>:<try>` of a question, `:<k>` of a draft retry, none for the
 * first draft), for the order of two keys made at one clock time.
 * @param {string} key
 * @param {number} from the length of the prefix
 * @returns {number[]}
 */
const keyNumbers = (key, from) =>
  key
    .slice(from)
    .split(":")
    .filter((part) => part !== "")
    .map(Number);

/**
 * Whether the numbers of key `a` come after those of key `b` (compared part by part; more parts come after).
 * @param {number[]} a
 * @param {number[]} b
 * @returns {boolean}
 */
function later(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] === undefined || b[i] === undefined) return a[i] !== undefined;
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/**
 * The newest job of a kind of an organisation whose key starts with `prefix`, or null: the newest creation time,
 * and among the jobs of that one time (two requests may share a clock time) the one whose key numbers are the
 * highest (the next question, the next try, the next draft retry).
 * @param {Q} q
 * @param {string} orgId
 * @param {string} prefix
 * @param {string} kind
 * @returns {Promise<InterviewJob | null>}
 */
export async function newestJobOfInterview(q, orgId, prefix, kind) {
  const r = await q.query(
    "select id, status, idempotency_key, created_at, finished_at from jobs where org_id = $1 and kind = $3 and left(idempotency_key, length($2)) = $2 and created_at = (select max(created_at) from jobs where org_id = $1 and kind = $3 and left(idempotency_key, length($2)) = $2)",
    [orgId, prefix, kind],
  );
  /** @type {InterviewJob | null} */
  let best = null;
  for (const row of r.rows)
    if (
      best === null ||
      later(
        keyNumbers(row.idempotency_key, prefix.length),
        keyNumbers(best.idempotency_key, prefix.length),
      )
    )
      best = row;
  return best;
}

/**
 * The number of jobs of a kind of an organisation whose key starts with `prefix`.
 * @param {Q} q
 * @param {string} orgId
 * @param {string} prefix
 * @param {string} kind
 * @returns {Promise<number>}
 */
export async function countJobsOfInterview(q, orgId, prefix, kind) {
  const r = await q.query(
    "select count(*)::int as n from jobs where org_id = $1 and kind = $3 and left(idempotency_key, length($2)) = $2",
    [orgId, prefix, kind],
  );
  return Number(r.rows[0].n);
}

/**
 * Whether the spend booked for the interview_turn jobs of an organisation whose key starts with `prefix` is at or
 * over `capUsd` (compared in the database as numeric, never as a float).
 * @param {Q} q
 * @param {string} orgId
 * @param {string} prefix
 * @param {number} capUsd
 * @returns {Promise<boolean>}
 */
export async function interviewSpendAtLeast(q, orgId, prefix, capUsd) {
  const r = await q.query(
    "select coalesce(sum(l.usd), 0) >= $3::numeric as reached from spend_ledger l join jobs j on j.org_id = l.org_id and j.id = l.job_id where l.org_id = $1 and j.kind = 'interview_turn' and left(j.idempotency_key, length($2)) = $2",
    [orgId, prefix, String(capUsd)],
  );
  return r.rows[0].reached === true;
}

/**
 * Whether an organisation has ai_allowed (false for an unknown one).
 * @param {Q} q
 * @param {string} orgId
 * @returns {Promise<boolean>}
 */
export async function orgAiAllowed(q, orgId) {
  const r = await q.query("select ai_allowed from orgs where id = $1", [orgId]);
  return r.rows[0]?.ai_allowed === true;
}

/**
 * The newest idea version of a project: its number, text and quick facts, or null.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<{ version: number, text: string, quick_facts: Record<string, string> } | null>}
 */
export async function newestIdeaVersion(q, projectId, orgId) {
  const r = await q.query(
    "select version, text, quick_facts from idea_versions where project_id = $1 and org_id = $2 order by version desc limit 1",
    [projectId, orgId],
  );
  return r.rows[0] ?? null;
}
