-- 0004_jobs (REQ-118; the code design M2WORK, 4.2): the workers that take jobs, the job queue and the spend
-- ledger. Expand-only. workers is a global table (no org_id, no row-level security); jobs and spend_ledger are
-- tenant tables with row-level security enabled and forced, and the worker role of app.role admitted. Times that
-- a rule reads come from the app's clock as parameters, never from now(): no column of this file has now() as a
-- default. The privileges of the app roles are not set here: they stand in app/db/grants.sql (decisions/0137, O1).

-- The closed audit actions of 0003 and the two of this work.
alter table audit_log drop constraint audit_log_action_check;
alter table audit_log add constraint audit_log_action_check check (action in ('auth.setup', 'auth.login', 'auth.login_failed', 'auth.logout', 'auth.password_change', 'auth.reauth', 'auth.reauth_failed', 'auth.reset_link_issued', 'auth.reset_used', 'auth.reset_failed', 'auth.totp_enrol', 'auth.totp_confirm', 'auth.totp_recovery_used', 'auth.totp_off', 'invite.create', 'invite.accept', 'account.deletion_request', 'account.delete', 'project.create', 'project.idea_version', 'project.stage', 'admin_read', 'worker.create', 'worker.revoke'));

-- Global table.

-- A worker token: only its HMAC is kept. The modes of V1 are exactly api and fake; the isolation is host for every
-- token until the egress and credential proxies of R7.1 widen it (decisions/0136 O3).
create table workers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  mode text not null check (mode in ('api', 'fake')),
  isolation text not null check (isolation in ('host')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references users (id),
  created_at timestamptz not null,
  last_seen_at timestamptz,
  version text check (char_length(version) between 1 and 40),
  claude_version text check (char_length(claude_version) between 1 and 40),
  revoked_at timestamptz
);

-- Tenant tables.

-- A job of a project. The lease columns are set by the claim and fenced by every worker write; on expiry and on
-- fail the job keeps lease_worker_id and lease_epoch (the holder of the last epoch may still post spend). A job
-- goes with its project (on delete cascade), so the purge of a deleted organisation removes it with no DELETE
-- grant. The idempotency key is unique per organisation.
create table jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id),
  project_id uuid not null,
  kind text not null check (kind in ('interview_turn', 'spec_draft', 'spec_revise', 'build')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 262144),
  status text not null default 'queued' check (status in ('queued', 'leased', 'done', 'failed', 'cancelled', 'interrupted')),
  priority integer not null default 100 check (priority between 0 and 1000),
  run_after timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null check (max_attempts between 1 and 10),
  cap_usd numeric(12, 6) not null check (cap_usd >= 0),
  lease_worker_id uuid references workers (id),
  lease_epoch integer not null default 0 check (lease_epoch >= 0),
  lease_token_hash text check (lease_token_hash ~ '^[0-9a-f]{64}$'),
  lease_expires_at timestamptz,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 200),
  result jsonb check (jsonb_typeof(result) = 'object'),
  demo boolean not null default false,
  error_category text check (error_category in ('network', 'timeout', 'invalid_output', 'rate_limited', 'refused', 'budget', 'mode_forbidden', 'invalid_input', 'version_mismatch', 'spec_tampered')),
  created_at timestamptz not null,
  claimed_at timestamptz,
  finished_at timestamptz,
  unique (org_id, id),
  unique (org_id, idempotency_key),
  foreign key (org_id, project_id) references projects (org_id, id) on delete cascade,
  check (status <> 'leased' or (lease_worker_id is not null and lease_token_hash is not null and lease_expires_at is not null)),
  check ((status = 'done') = (result is not null))
);

create index jobs_queued on jobs (priority, run_after, created_at) where status = 'queued';
create index jobs_leased on jobs (lease_expires_at) where status = 'leased';
create index jobs_org_project on jobs (org_id, project_id);

-- One row per booked spend entry. A ref is booked once per job, whatever epoch a later post names (the key holds
-- no epoch); each row keeps the epoch it was booked for. Rows go with their job and project (on delete cascade).
create table spend_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references orgs (id),
  project_id uuid not null,
  job_id uuid not null,
  epoch integer not null check (epoch >= 1),
  ref text not null check (ref ~ '^[A-Za-z0-9._:-]{1,80}$'),
  mode text not null check (mode in ('api', 'fake')),
  model text not null check (char_length(model) between 1 and 80),
  usd numeric(12, 6) not null check (usd >= 0),
  accounted text not null check (accounted in ('reported', 'assumed')),
  tokens jsonb not null check (jsonb_typeof(tokens) = 'object'),
  created_at timestamptz not null,
  unique (job_id, ref),
  foreign key (org_id, project_id) references projects (org_id, id) on delete cascade,
  foreign key (org_id, job_id) references jobs (org_id, id) on delete cascade
);

create index spend_ledger_org_created on spend_ledger (org_id, created_at);

-- Row-level security (the form of projects, 0003): enabled and forced, one policy for sai_app.

alter table jobs enable row level security;
alter table jobs force row level security;
create policy jobs_tenant on jobs for all to sai_app
  using (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'))
  with check (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'));

alter table spend_ledger enable row level security;
alter table spend_ledger force row level security;
create policy spend_ledger_tenant on spend_ledger for all to sai_app
  using (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'))
  with check (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'));
