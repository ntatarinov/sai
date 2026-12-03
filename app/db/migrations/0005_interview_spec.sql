-- 0005_interview_spec (REQ-122, REQ-123; the code design M3IV, 4.2): the AI interview and the ТЗ versions.
-- Expand-only. Four tenant tables: interviews, interview_turns, spec_versions and approvals, each with row-level
-- security enabled and forced and the policy of projects (0003) and jobs (0004). interview_turns, spec_versions and
-- approvals are insert-only for every role, the owner included: UPDATE and TRUNCATE are always refused, and a DELETE
-- passes only while the transaction-local setting app.purge_org equals the row's organisation (the purge of a
-- deleted organisation, app/server/db/project-store.js purgeOrg). An interview changes only while it is active and
-- only in its state columns, and is deleted only by the purge. Times that a rule reads come from the app's clock as
-- parameters, never from now(): no column of this file has now() as a default. The privileges of the app roles are
-- not set here: they stand in app/db/grants.sql (decisions/0137, O1).

-- The closed audit actions of 0004 and the two of this work: a ТЗ version and its approval.
alter table audit_log drop constraint audit_log_action_check;
alter table audit_log add constraint audit_log_action_check check (action in ('auth.setup', 'auth.login', 'auth.login_failed', 'auth.logout', 'auth.password_change', 'auth.reauth', 'auth.reauth_failed', 'auth.reset_link_issued', 'auth.reset_used', 'auth.reset_failed', 'auth.totp_enrol', 'auth.totp_confirm', 'auth.totp_recovery_used', 'auth.totp_off', 'invite.create', 'invite.accept', 'account.deletion_request', 'account.delete', 'project.create', 'project.idea_version', 'project.stage', 'admin_read', 'worker.create', 'worker.revoke', 'spec.version', 'spec.approve'));

-- Tenant tables.

-- One interview of a project: active, then done with the reason of its end; at most one active interview per
-- project. question_count is the number of question turns stored.
create table interviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id),
  project_id uuid not null,
  status text not null default 'active' check (status in ('active', 'done')),
  question_count integer not null default 0 check (question_count between 0 and 15),
  end_reason text check (end_reason in ('ai_done', 'limit', 'user', 'budget')),
  created_by uuid not null references users (id),
  created_at timestamptz not null,
  finished_at timestamptz,
  unique (org_id, id),
  foreign key (org_id, project_id) references projects (org_id, id),
  check ((status = 'done') = (end_reason is not null)),
  check ((status = 'done') = (finished_at is not null))
);
create unique index interviews_one_active on interviews (project_id) where status = 'active';
create index interviews_org_project on interviews (org_id, project_id);

-- The turns of an interview: question n at seq 2n - 1 (made by a job), its answer at seq 2n (written by a user).
-- A question body is {text, options}; an answer body is {kind: "option", option}, {kind: "dont_know"} or
-- {kind: "text", text}. Only a question can be demo (made by the fake worker).
create table interview_turns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id),
  interview_id uuid not null,
  seq integer not null check (seq between 1 and 30),
  kind text not null check (kind in ('question', 'answer')),
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 16384),
  job_id uuid,
  demo boolean not null default false,
  created_by uuid references users (id),
  created_at timestamptz not null,
  unique (interview_id, seq),
  foreign key (org_id, interview_id) references interviews (org_id, id),
  foreign key (org_id, job_id) references jobs (org_id, id),
  check ((kind = 'question') = (seq % 2 = 1)),
  check ((kind = 'question') = (job_id is not null)),
  check ((kind = 'answer') = (created_by is not null)),
  check (kind = 'question' or not demo)
);
create index interview_turns_org_interview on interview_turns (org_id, interview_id);

-- The versions of a project's ТЗ: version 1 by the AI (its job and interview), every later one by a user's edit
-- with its reason and parent. The sha256 is that of the body's canonical JSON. A version has no status column: it
-- is approved when an approvals row names it.
create table spec_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id),
  project_id uuid not null,
  version integer not null check (version between 1 and 10000),
  parent_version integer,
  author_kind text not null check (author_kind in ('ai', 'user')),
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 65536),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  demo boolean not null default false,
  reason text check (char_length(reason) between 1 and 2000),
  interview_id uuid,
  job_id uuid,
  created_by uuid references users (id),
  created_at timestamptz not null,
  unique (project_id, version),
  unique (org_id, project_id, version, sha256),
  foreign key (org_id, project_id) references projects (org_id, id),
  foreign key (org_id, interview_id) references interviews (org_id, id),
  foreign key (org_id, job_id) references jobs (org_id, id),
  check ((version = 1) = (parent_version is null)),
  check (parent_version is null or parent_version = version - 1),
  check (version <> 1 or author_kind = 'ai'),
  check ((author_kind = 'ai') = (reason is null)),
  check ((author_kind = 'ai') = (job_id is not null)),
  check ((author_kind = 'ai') = (interview_id is not null)),
  check ((author_kind = 'user') = (created_by is not null)),
  check (author_kind = 'ai' or not demo)
);
create index spec_versions_org_project on spec_versions (org_id, project_id);

-- The approval of a project's ТЗ: one per project; the composite key names the version and its sha256 together,
-- so the database itself refuses an approval whose sha256 is not the version's.
create table approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs (id),
  project_id uuid not null,
  spec_version integer not null,
  spec_sha256 text not null check (spec_sha256 ~ '^[0-9a-f]{64}$'),
  blocking_confirmed boolean not null,
  approved_by uuid not null references users (id),
  approved_at timestamptz not null,
  unique (project_id),
  foreign key (org_id, project_id) references projects (org_id, id),
  foreign key (org_id, project_id, spec_version, spec_sha256) references spec_versions (org_id, project_id, version, sha256)
);
create index approvals_org_project on approvals (org_id, project_id);

-- Insert-only for every role, the owner included (the form of idea_versions_insert_only of 0003): UPDATE and
-- TRUNCATE are always refused; a DELETE passes only when app.purge_org equals the row's organisation.
create function interview_spec_insert_only() returns trigger language plpgsql as $f$
begin
  if tg_op = 'DELETE' then
    if current_setting('app.purge_org', true) = old.org_id::text then
      return old;
    end if;
  end if;
  raise exception 'sai: % is insert-only', tg_table_name using errcode = 'P0001';
end
$f$;

create trigger interview_turns_no_change before update or delete on interview_turns for each row execute function interview_spec_insert_only();
create trigger interview_turns_no_truncate before truncate on interview_turns for each statement execute function interview_spec_insert_only();
create trigger spec_versions_no_change before update or delete on spec_versions for each row execute function interview_spec_insert_only();
create trigger spec_versions_no_truncate before truncate on spec_versions for each statement execute function interview_spec_insert_only();
create trigger approvals_no_change before update or delete on approvals for each row execute function interview_spec_insert_only();
create trigger approvals_no_truncate before truncate on approvals for each statement execute function interview_spec_insert_only();

-- An interview: a DELETE passes only under the purge of its organisation; an UPDATE is refused once it is done,
-- when a fixed column changes, or when question_count falls; TRUNCATE is refused.
create function interviews_guard() returns trigger language plpgsql as $f$
begin
  if tg_op = 'DELETE' then
    if current_setting('app.purge_org', true) = old.org_id::text then
      return old;
    end if;
    raise exception 'sai: an interview is deleted only by the purge' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'done' or new.id <> old.id or new.org_id <> old.org_id or new.project_id <> old.project_id
       or new.created_by <> old.created_by or new.created_at <> old.created_at or new.question_count < old.question_count then
      raise exception 'sai: an ended interview or its fixed columns do not change' using errcode = 'P0001';
    end if;
    return new;
  end if;
  raise exception 'sai: interviews are not truncated' using errcode = 'P0001';
end
$f$;
create trigger interviews_guard before update or delete on interviews for each row execute function interviews_guard();
create trigger interviews_no_truncate before truncate on interviews for each statement execute function interviews_guard();

-- Row-level security (the form of projects, 0003): enabled and forced, one policy for sai_app.

alter table interviews enable row level security;
alter table interviews force row level security;
create policy interviews_tenant on interviews for all to sai_app
  using (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'))
  with check (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'));
alter table interview_turns enable row level security;
alter table interview_turns force row level security;
create policy interview_turns_tenant on interview_turns for all to sai_app
  using (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'))
  with check (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'));
alter table spec_versions enable row level security;
alter table spec_versions force row level security;
create policy spec_versions_tenant on spec_versions for all to sai_app
  using (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'))
  with check (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'));
alter table approvals enable row level security;
alter table approvals force row level security;
create policy approvals_tenant on approvals for all to sai_app
  using (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'))
  with check (org_id = nullif(current_setting('app.org_id', true), '')::uuid or current_setting('app.role', true) in ('platform', 'worker'));
