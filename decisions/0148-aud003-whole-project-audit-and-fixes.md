# 0148 — The owner's request of 2026-12-06: review and audit of the whole project and the fixes; AUD-002 stops after wave 1, AUD-003 audits the current `main`

Status: **accepted** (the owner's words, 2026-12-06, chat; ORCH's reading below).

## Owner's words (verbatim)

> Сделай ревью и аудит целого проекта и исправь ошибки. по проекту SAI

## Decision

1. **AUD-002 stops after wave 1; AUD-003 audits `main` ff4a2e9.** AUD-002 (`decisions/0129`) audits
   commit f72eaa7 of 2026-11-22; about 150 commits since then (the accounts, projects, the worker, the
   interview and the ТЗ) made that subject stale, and its waves 2-4 were never started. Its wave 1 stays
   as recorded (ISS-0130 … ISS-0138). AUD-003 reads a fixed clone of ff4a2e9 with five auditors at the
   same time (the server security; the services, stores and worker; the pages; the team core, CI and
   packages; the documents). The audit scout step is skipped: the owner named the scope, the whole
   project (WF-05, «When it starts»).
2. **«Исправь ошибки» is the owner's step 8 given in advance**, as in `decisions/0129` item 2: every
   confirmed defect that the team can fix without the owner goes to WF-03 at once. A fix is written by a
   fixer agent with a regression test, read by a separate reviewer agent (security and code), and
   proved by the full checks on GitHub on a `ci/*` snapshot of the exact tree (`decisions/0130`); then
   `main` is pushed fast-forward (`decisions/0134` item 2). The open defects of AUD-002 that need no owner
   word (ISS-0134, ISS-0135) and ISS-0164 go into the same round. Deploy, force push (ISS-0131), deleting
   branches and merging pull requests on GitHub stay his.
3. **The dimension «Requirements» is not in AUD-003.** WF-05 puts it into a whole-project audit; here the
   last re-check is AUD-002 of 2026-11-22 and its 30-day term runs to 2026-12-22. It runs as its own
   step before that date, so that this round's tokens go to the code. This is a deviation from WF-05,
   named here and in the report.
4. **The `cross-spawn` advisory** (development only, through eslint, Windows only) is fixed together with
   ISS-0137 on or after 2026-12-12, the first day the fixed version is 14 days old (REQ-108 criterion 1).
   Until then no Dependabot pull request is merged on GitHub (ISS-0170).

## Basis

The owner's chat message of 2026-12-06 quoted above; `decisions/0129`, `0130`, `0134`, `0140` item 3
(«дальше сам делай»); `docs/workflows/WF-05-health-audit.md`; the report `docs/audits/AUD-003/report.md`.
