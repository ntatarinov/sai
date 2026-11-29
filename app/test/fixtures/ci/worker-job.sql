-- The seed of the worker steps of the docker job (REQ-119 criterion 10; the code design M2WORK, 4.11.4, block D2), run
-- by psql in the db container after the smoke: an owner-identity user, the owner organisation (ai_allowed true), a
-- project, one queued interview_turn with the key ci:worker:1 and a valid payload (question_count 0), and one fake host
-- worker whose token_hash is the HMAC the job made for the token of this run. The hash is read only as the quoted psql
-- variable token_hash (psql -v token_hash=…); no token is written here. Fixed test values, in the past, so the job is
-- due at once.
insert into users (id, email, email_norm, display_name, password_hash, is_platform_admin, is_owner_identity, language, created_at)
values ('c1000000-0000-4000-8000-000000000001', 'ci-owner@example.test', 'ci-owner@example.test', 'CI owner', 'scrypt$17$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', false, true, 'ru', '2026-11-29T09:00:00Z');

insert into orgs (id, name, kind, ai_allowed, created_by, created_at)
values ('c2000000-0000-4000-8000-000000000001', 'CI owner organisation', 'owner', true, 'c1000000-0000-4000-8000-000000000001', '2026-11-29T09:00:00Z');

insert into org_members (org_id, user_id, role, created_at)
values ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'org_owner', '2026-11-29T09:00:00Z');

insert into projects (id, org_id, title, language, stage, created_by, created_at, updated_at)
values ('c3000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'CI worker project', 'ru', 'interview', 'c1000000-0000-4000-8000-000000000001', '2026-11-29T09:00:00Z', '2026-11-29T09:00:00Z');

insert into jobs (id, org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at)
values ('c4000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001', 'interview_turn', '{"language": "ru", "idea": "CI worker job", "quick_facts": {"what": "site", "whom": "customers", "lang": "ru"}, "transcript": [], "question_count": 0}'::jsonb, 'queued', 100, '2026-11-29T09:00:00Z', 0, 3, 1.5, 'ci:worker:1', '2026-11-29T09:00:00Z');

insert into workers (id, name, mode, isolation, token_hash, created_by, created_at)
values ('c5000000-0000-4000-8000-000000000001', 'CI fake worker', 'fake', 'host', :'token_hash', 'c1000000-0000-4000-8000-000000000001', '2026-11-29T09:00:00Z');
