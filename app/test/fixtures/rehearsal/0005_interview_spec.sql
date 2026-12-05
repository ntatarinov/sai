-- The rehearsal seed of 0005_interview_spec.sql (REQ-120 criterion 2; the code design M3IV, 4.4): fixed test values in
-- every table this migration creates, at least one row each. It touches no table of 0002, 0003 or 0004, so the counts
-- and the contents of the earlier tables stay as their seeds left them. The organisation, the project, the users, the
-- idea version and the done demo job are those of the earlier seeds. Version 1 holds a small valid body and the real
-- sha256 of its canonical JSON; the approvals row names it with that sha256. No e-mail, no key shape.
insert into interviews (id, org_id, project_id, status, question_count, end_reason, created_by, created_at, finished_at)
values ('15000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'done', 1, 'user', '0a000000-0000-4000-8000-000000000001', '2026-11-25T09:00:00Z', '2026-11-25T09:20:00Z');

insert into interview_turns (id, org_id, interview_id, seq, kind, body, job_id, demo, created_by, created_at)
values
  ('16000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001', 1, 'question', '{"text": "Seed question", "options": ["Seed option one", "Seed option two"]}'::jsonb, '14000000-0000-4000-8000-000000000002', true, null, '2026-11-25T09:06:00Z'),
  ('16000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001', 2, 'answer', '{"kind": "dont_know"}'::jsonb, null, false, '0a000000-0000-4000-8000-000000000001', '2026-11-25T09:10:00Z');

insert into spec_versions (id, org_id, project_id, version, parent_version, author_kind, body, sha256, demo, reason, interview_id, job_id, created_by, created_at)
values ('17000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 1, null, 'ai', '{"title": "Seed specification", "summary": "Seed summary", "language": "ru", "goals": [{"id": "G1", "text": "Seed goal", "source_refs": ["idea:v1"]}], "users_roles": [{"id": "R1", "name": "Seed role", "needs": "Seed needs", "source_refs": ["idea:v1"]}], "features": [{"id": "F1", "title": "Seed feature", "description": "Seed description", "priority": "must", "acceptance": ["Seed acceptance"], "source_refs": ["idea:v1"]}], "screens": [{"id": "S1", "title": "Seed screen", "purpose": "Seed purpose", "elements": ["Seed element"], "source_refs": ["idea:v1"]}], "data": [], "constraints": [], "out_of_scope": [], "assumptions": [], "open_questions": [], "acceptance_criteria": [], "build_profile": {"kind": "static-web"}}'::jsonb, '674fa529548db5bfbbf9a7ba7ad721ac5a7e60ed7cd5c5f41e20a151f92c482c', true, null, '15000000-0000-4000-8000-000000000001', '14000000-0000-4000-8000-000000000002', null, '2026-11-25T09:21:00Z');

insert into approvals (id, org_id, project_id, spec_version, spec_sha256, blocking_confirmed, approved_by, approved_at)
values ('18000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 1, '674fa529548db5bfbbf9a7ba7ad721ac5a7e60ed7cd5c5f41e20a151f92c482c', false, '0a000000-0000-4000-8000-000000000001', '2026-11-25T09:30:00Z');
