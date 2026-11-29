-- The rehearsal seed of 0004_jobs.sql (REQ-120 criterion 2; the code design M2WORK, 4.2.5): fixed test values in
-- every table this migration creates, at least one row each. It touches no table of 0002 or 0003, so the counts and
-- the contents of the earlier tables stay as their seeds left them. The token hashes are 64-hex test values: no
-- token, no key shape. The done and the failed job keep the last epoch and its worker, as a finished lease does.
insert into workers (id, name, mode, isolation, token_hash, created_by, created_at, last_seen_at, version, claude_version, revoked_at)
values
  ('13000000-0000-4000-8000-000000000001', 'Seed fake worker', 'fake', 'host', repeat('7', 64), '0a000000-0000-4000-8000-000000000001', '2026-11-25T09:00:00Z', '2026-11-25T09:10:00Z', 'seed-1', null, null),
  ('13000000-0000-4000-8000-000000000002', 'Seed api worker', 'api', 'host', repeat('8', 64), '0a000000-0000-4000-8000-000000000001', '2026-11-25T09:00:00Z', null, null, null, null);

insert into jobs (id, org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, lease_worker_id, lease_epoch, lease_token_hash, lease_expires_at, idempotency_key, result, demo, error_category, created_at, claimed_at, finished_at)
values
  ('14000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'interview_turn', '{"language": "ru", "idea": "Seed idea", "quick_facts": {"what": "site", "whom": "customers", "lang": "ru"}, "transcript": [], "question_count": 0}'::jsonb, 'queued', 100, '2026-11-25T09:00:00Z', 0, 3, 1.5, null, 0, null, null, 'seed:1', null, false, null, '2026-11-25T09:00:00Z', null, null),
  ('14000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'interview_turn', '{"language": "ru", "idea": "Seed idea", "quick_facts": {"what": "site", "whom": "customers", "lang": "ru"}, "transcript": [], "question_count": 0}'::jsonb, 'done', 100, '2026-11-25T09:00:00Z', 1, 3, 1.5, '13000000-0000-4000-8000-000000000001', 1, null, null, 'seed:2', '{"kind": "done"}'::jsonb, true, null, '2026-11-25T09:00:00Z', '2026-11-25T09:05:00Z', '2026-11-25T09:06:00Z'),
  ('14000000-0000-4000-8000-000000000003', '0b000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000002', 'interview_turn', '{"language": "en", "idea": "Seed idea", "quick_facts": {"what": "app", "whom": "team", "lang": "en"}, "transcript": [], "question_count": 0}'::jsonb, 'failed', 100, '2026-11-25T09:00:00Z', 1, 3, 1.5, '13000000-0000-4000-8000-000000000002', 1, null, null, 'seed:3', null, false, 'refused', '2026-11-25T09:00:00Z', '2026-11-25T09:07:00Z', '2026-11-25T09:08:00Z');

insert into spend_ledger (org_id, project_id, job_id, epoch, ref, mode, model, usd, accounted, tokens, created_at)
values
  ('0b000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', '14000000-0000-4000-8000-000000000002', 1, 'seed:1', 'fake', 'scripted', 0, 'reported', '{"input": 0, "output": 0, "cache_read": 0, "cache_write": 0}'::jsonb, '2026-11-25T09:06:00Z'),
  ('0b000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000002', '14000000-0000-4000-8000-000000000003', 1, 'seed:2', 'api', 'claude-sonnet-5-5', 0.01, 'reported', '{"input": 1000, "output": 800, "cache_read": 0, "cache_write": 0}'::jsonb, '2026-11-25T09:08:00Z');
