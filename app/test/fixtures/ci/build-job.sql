-- The seed of the build job of the docker job (REQ-124 criterion 15; the code design M3BUILD, 4.14, step C-5), run
-- by psql in the db container after worker-job.sql, which made the owner user, the owner organisation and the fake
-- worker: one approved project of that organisation and one queued build job with the key ci:build:1. The payload is
-- read only as the quoted psql variable payload (psql -v payload=…), printed by build-payload.js. Fixed test values,
-- in the past, so the job is due at once.
insert into projects (id, org_id, title, language, stage, created_by, created_at, updated_at)
values ('c3000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000001', 'CI build project', 'ru', 'approved', 'c1000000-0000-4000-8000-000000000001', '2026-11-29T09:00:00Z', '2026-11-29T09:00:00Z');

insert into jobs (id, org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at)
values ('c4000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000002', 'build', :'payload'::jsonb, 'queued', 100, '2026-11-29T09:00:00Z', 0, 1, 5, 'ci:build:1', '2026-11-29T09:00:00Z');
