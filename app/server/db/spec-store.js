import { iso } from "./auth-store.js";

// Every statement of the ТЗ versions and their approval (REQ-123; the code design M3IV, 4.7.3): named functions that
// take the query `q` of the caller's transaction and parameters. Every text is a constant with bound parameters
// (Q9); every time is a parameter from the app's clock, never now(); every statement carries the organisation. A
// version row and an approval are only inserted (0005 refuses every change and every delete outside the purge of
// project-store.js); a version is approved when an approvals row names it. The rules stand in services/specs.js
// (DBC-1).

/** @typedef {import("./index.js").Q} Q */

/**
 * A version row without its body, with the display name of its author (null for a version of the AI).
 * @typedef {{ version: number, parent_version: number | null, author_kind: string, reason: string | null, sha256: string, demo: boolean, interview_id: string | null, job_id: string | null, created_by: string | null, created_at: unknown, display_name: string | null }} VersionRowDb
 */

/**
 * One version: version 1 of the AI (its interview and job) or a user's edit (its parent, reason and author).
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, version: number, parentVersion: number | null, authorKind: "ai" | "user", body: Record<string, unknown>, sha256: string, demo: boolean, reason: string | null, interviewId: string | null, jobId: string | null, createdBy: string | null, now: number }} v
 */
export async function insertVersion(q, v) {
  await q.query(
    "insert into spec_versions (org_id, project_id, version, parent_version, author_kind, body, sha256, demo, reason, interview_id, job_id, created_by, created_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13::timestamptz)",
    [
      v.orgId,
      v.projectId,
      v.version,
      v.parentVersion,
      v.authorKind,
      JSON.stringify(v.body),
      v.sha256,
      v.demo,
      v.reason,
      v.interviewId,
      v.jobId,
      v.createdBy,
      iso(v.now),
    ],
  );
}

/**
 * The versions of a project in version order, without their bodies, with the author's display name.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<VersionRowDb[]>}
 */
export async function readVersionRows(q, projectId, orgId) {
  const r = await q.query(
    "select v.version, v.parent_version, v.author_kind, v.reason, v.sha256, v.demo, v.interview_id, v.job_id, v.created_by, v.created_at, u.display_name from spec_versions v left join users u on u.id = v.created_by where v.project_id = $1 and v.org_id = $2 order by v.version",
    [projectId, orgId],
  );
  return r.rows;
}

/**
 * One version of a project with its body, or null.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @param {number} version
 * @returns {Promise<(VersionRowDb & { body: any }) | null>}
 */
export async function readVersion(q, projectId, orgId, version) {
  const r = await q.query(
    "select v.version, v.parent_version, v.author_kind, v.reason, v.sha256, v.demo, v.interview_id, v.job_id, v.created_by, v.created_at, u.display_name, v.body from spec_versions v left join users u on u.id = v.created_by where v.project_id = $1 and v.org_id = $2 and v.version = $3",
    [projectId, orgId, version],
  );
  return r.rows[0] ?? null;
}

/**
 * The newest version of a project (its number and sha256), or null when it has none.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<{ version: number, sha256: string } | null>}
 */
export async function newestVersion(q, projectId, orgId) {
  const r = await q.query(
    "select version, sha256 from spec_versions where project_id = $1 and org_id = $2 order by version desc limit 1",
    [projectId, orgId],
  );
  return r.rows[0] ?? null;
}

/**
 * The approval of a project (one at most).
 * @param {Q} q
 * @param {{ orgId: string, projectId: string, version: number, sha256: string, blockingConfirmed: boolean, approvedBy: string, now: number }} a
 */
export async function insertApproval(q, a) {
  await q.query(
    "insert into approvals (org_id, project_id, spec_version, spec_sha256, blocking_confirmed, approved_by, approved_at) values ($1, $2, $3, $4, $5, $6, $7::timestamptz)",
    [
      a.orgId,
      a.projectId,
      a.version,
      a.sha256,
      a.blockingConfirmed,
      a.approvedBy,
      iso(a.now),
    ],
  );
}

/**
 * The approval of a project, or null.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<{ spec_version: number, spec_sha256: string, approved_at: unknown } | null>}
 */
export async function readApproval(q, projectId, orgId) {
  const r = await q.query(
    "select spec_version, spec_sha256, approved_at from approvals where project_id = $1 and org_id = $2",
    [projectId, orgId],
  );
  return r.rows[0] ?? null;
}

/**
 * The numbers of the versions of a project made by a user's edit, in order.
 * @param {Q} q
 * @param {string} projectId
 * @param {string} orgId
 * @returns {Promise<number[]>}
 */
export async function versionsMadeByEdit(q, projectId, orgId) {
  const r = await q.query(
    "select version from spec_versions where project_id = $1 and org_id = $2 and author_kind = 'user' order by version",
    [projectId, orgId],
  );
  return r.rows.map((row) => Number(row.version));
}
