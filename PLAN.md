# Sai plan — the current iteration

ORCH keeps this file (`CLAUDE.md`, the closed list of what ORCH writes): the current iteration, its rules and the requirements that ORCH adds to it after their check (WF-01, step 3). The iterations 1–9 and the queues up to the run M0DOCS-20261117-01 are in `docs/archive/PLAN-until-M0DOCS-20261117-01.md`, a byte copy of the file this one replaced.

Rules:

- One iteration — one result that the owner can see himself. After each iteration — a short report to the owner: what is done, how to check it himself, what is next. The next iteration starts after the report.
- Одновременно работают не больше двух агентов.
- The two lanes of the program and a running worker job share these two slots (`docs/program/public-v1/PLAN.md`, §4.7).

## Current iteration — PUBLIC-V1 milestone M0 «Clean start»

The work goes by the program PUBLIC-V1 (`decisions/0091`, `decisions/0115`): the plan `docs/program/public-v1/PLAN.md` (milestone M0 — its §5: tasks M0.1–M0.14, acceptance AC0.1–AC0.9), the architecture `docs/program/public-v1/ARCHITECTURE.md`, the checkpoint `docs/program/public-v1/PROGRESS.md` («Now» — what runs and the next step). The owner sees the result in report #M0 (task M0.14).

## Program tasks of M3 (the work runs ahead of the M0 heading above)

- M3.3 (REQ-124, the build handler of the worker, R3.3): built and validated 2026-12-16, run `M3BUILD-20261215-01`, `done`; on the work line `m3-build` at this record, reaching `main` at step 11 of the run; not deployed, no real paid run. Before the first paid run: `docs/issues/ISS-0175-*.md`, part A.
- Next: REQ-126 (closed-trial guests) by its own design and WF-02 run; M3.4 (the container guide); M4.1, whose requirement must hold the `org_id` check of `docs/program/public-v1/PROGRESS.md` («Plan amendments», 2026-12-16).

## Requirements of the iteration (ORCH adds each one after its check, WF-01 step 3)

The requirements of the program that were checked for this iteration — the done ones stay as the record of what it built, their status is in the table — and REQ-102 (done in release 1 of M0, kept as the record of the iteration); the statuses are in `docs/requirements.yaml`.

| Requirement | P-code | Run of its WF-01 gate |
| --- | --- | --- |
| REQ-102 | R0.1 | ISS-0093-20261028-01 |
| REQ-103 | R0.3 | M0BACKLOG-20261028-01 |
| REQ-108 | R1.1 | M1SITE-20261117-01 |
| REQ-109 | R1.4 | M1SITE-20261117-01 |
| REQ-110 | R0.2 | ISS-0092-20261117-01 |
| REQ-111 | R1.2 | M1SITE-20261119-01 |
| REQ-112 | R1.3 | M1SITE-20261119-01 |
| REQ-114 | R2.1 | M2ACCT-20261123-01 |
| REQ-115 | R2.3 | M2ACCT-20261123-01 |
| REQ-116 | R2.2 | M2ACCT-20261123-01 |
| REQ-117 | R2.4 | M2ACCT-20261123-01 |
| REQ-118 | R2.5 | M2ACCT-20261123-01 |
| REQ-119 | R2.6 | M2ACCT-20261123-01 |
| REQ-120 | stage 7a (backup) | M2ACCT-20261123-01 |
| REQ-121 | — (the owner's page «что происходит», decisions/0140 item 2; its build starts only after his «да», and its first build step is the REQ-103 micro-amendment with the gate's Low remarks N1-N4) | PAGE-20261129-01 |
| REQ-122 | R3.1 | M3SPEC-20261130-01 |
| REQ-123 | R3.2 | M3SPEC-20261130-01 |
| REQ-124 | R3.3 | M3SPEC-20261130-01 |
| REQ-125 | R1.5 (the team core changes the build needs; built first) | M3SPEC-20261130-01 |
| REQ-126 | — (closed-trial guests, decisions/0145 items 2-3; built after the interview and ТЗ, REQ-122/123; the gate's Low remarks F10 and F11 go to its code design) | G7ACQ-20261203-01 |
