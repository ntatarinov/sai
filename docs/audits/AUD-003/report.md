# AUD-003 — health audit of the whole project on `main` ff4a2e9 (2026-12-06)

## Result for the owner

The project is in good health. No Critical and no High finding in the product: the server checks of
sign-in, sessions, one-time codes, the separation of organisations (Q8), CSRF, SQL and the worker API
held on every path the auditors followed. The real defects are small: the signed-in pages show
«Войдите, чтобы продолжить» when the server is only briefly unavailable (Medium), a try counter of the
interview that cannot be read past 99 tries (Low), a development-only advisory of `cross-spawn` through
eslint (High by the WF-05 rule, read as Medium like ISS-0137: development only, Windows only, not
reachable from Sai's own commands), app checks that do not run on a pull request (Medium), and three
documents that describe an older state (Medium).

## How the audit was run

The owner's words of 2026-12-06: «Сделай ревью и аудит целого проекта и исправь ошибки. по проекту
SAI». ORCH's reading is in `decisions/0148`: AUD-002 (subject f72eaa7, 2026-11-22) stops after wave 1,
because 150 commits since then made its subject stale; AUD-003 audits the current `main` ff4a2e9. Five
auditors read a fixed clone of ff4a2e9 at the same time, each one part, and only read it; every
finding was proved by reading the code end to end and, where possible, by a small script of the
auditor's own (no tests and no servers on this PC, `decisions/0110`, `0129`). ORCH re-read every
Medium and higher finding against the files before taking it.

| Report | Part | Dimensions |
|---|---|---|
| `app/security.json` | the product server `app/server`, `app/api`, `app/db` | security |
| `app/architecture.json` | services, stores, migrations, the worker `app/worker` | architecture (correctness) |
| `app/pages.json` | the pages `app/public`, CSP, the public bundle | security, architecture |
| `ci/tools-ci-dependencies.json` | `tools/src/team`, the tools CLIs, `.github/workflows`, packages of `app` and `tools` | security, architecture, dependencies |
| `docs/documentation.json` | STATE, PLAN, README, requirements, defects, decisions, error journal, links | documentation |

## Findings (confirmed by ORCH)

| Id | Severity | What | Defect |
|---|---|---|---|
| FRONT-APP-01 | Medium | 13 signed-in pages read any failure of `GET /api/auth/me` (503, network, 429) as «not signed in» | ISS-0168 |
| TOOLS-CI-01 | High → Medium | `cross-spawn` 7.0.6 through eslint 10.11.0 in `app` and `tools` (GHSA-ghv9-86vm-4v8m and two more, Windows only, development only); the fixed 7.1.1 is from 2026-11-28, so the 14-day pin rule (REQ-108 criterion 1) allows it from 2026-12-12 | ISS-0137 (added) |
| TOOLS-CI-02 | Medium | `app.yml` runs only on push (`decisions/0116` О1), so a pull request that changes only `app/` (Dependabot #2, #3) shows a green required `check` with no app check | ISS-0170 |
| DOCS-01 | Medium | `app/README.md` describes the first skeleton (five pages; no worker, no `SECRET_PEPPER`, `SETUP_TOKEN_HASH`) | ISS-0171 |
| DOCS-02 | Medium | root `README.md` «what already works»: old counts, «no user accounts», no site | ISS-0171 |
| DOCS-03 | Medium | `docs/program/public-v1/PROGRESS.md` «Now» names acc5937 as the local last commit and the app as «never on main» | ISS-0171 |
| DOCS-04 | Medium | the Windows login name of this PC inside a grep pattern of a handoff on the public `main` | ISS-0134 (covers) |
| LOGIC-APP-01 | Low | the interview try key reads at most 99 tries; the 100th «Повторить» makes a key the service cannot read | ISS-0169 |
| LOGIC-APP-02 | Low | a job claimed while the worker stops at its first start stays leased 60 s | ISS-0155 (covers) |
| DOCS-05 | Low | the table heading of `PLAN.md` says «not yet done» while 15 of 20 rows are done | ISS-0171 |
| DOCS-06 | Low | the REQ-103 row of the PROGRESS requirements table says pending, the requirement is in_progress | ISS-0171 |
| DOCS-07 | Low | 32 old defect files (ISS-0001 … 0039, 0074) lack some sections; also seen by AUD-001 | a row only (old records, no reader is misled) |

## Score (`decisions/0009`)

app server 100; app logic 98 (two Low); pages 96 (one Medium); tools, CI and packages 70 by the High
ceiling of TOOLS-CI-01 as written by the rule (88 if it is read as Medium); documents 79 (four Medium,
three Low). The project score is 70, «tools, CI and packages». AUD-002 has another set of parts, so the
project scores are not compared (AP-015).

## What was not checked, and why

- Nothing was run: the tests, the servers and the browser run only on GitHub (`decisions/0110`,
  `0129`); the fixes of this audit are proved there.
- The dimension «Requirements» (the re-check of the 54 `done` requirements) is not in AUD-003: the last
  re-check was AUD-002 on 2026-11-22, the 30-day term ends on 2026-12-22, and it runs as its own step
  before then (`decisions/0148` item 3).
- Pixel Office (frozen, `decisions/0140` item 5), the Claude CLI flags (no CLI on this PC), a live
  database, load and DoS behaviour.

## Fixed in this audit

The owner gave step 8 in advance («исправь ошибки», `decisions/0148` item 2). Fixed, each by a fixer
agent with regression tests, read by an independent reviewer (`review.json`: PASS, three Minor points kept
as ISS-0172) and proved on GitHub on the snapshot `ci/aud003-3` (tree of `m0-records` 0e35f4a; `check.yml`
47652997969 with 2374 tools tests, traces 0, e2e; `app.yml` 47652997999 with check, pg, e2e,
migration-rehearsal and docker): ISS-0168, ISS-0169, ISS-0171 and the open AUD-002 defects ISS-0134
(Windows home paths in the traces check) and ISS-0135 (database layer), and ISS-0164 (the browser start on
GitHub). Two snapshots before it were red and fixed on the way: the import boundary rule IB-1 (a global
object in the migrate CLI) and the variable rule E2K-50 (the fake browser's new variable). The results are
written in the «Закрыто» section of each defect file. Left open with a date or an
owner question: ISS-0137 with the `cross-spawn` part (from 2026-12-12), ISS-0170 (no Dependabot pull
request is merged on GitHub; they are redone with ISS-0137), ISS-0131 (rewrite of the public history:
a force push, the owner's word).
