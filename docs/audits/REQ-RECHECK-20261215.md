# Re-check of the `done` requirements against code and tests — 2026-12-15

What this is: a static re-check of all 54 requirements in the status `done`. Six read-only
agents read each acceptance criterion and looked for the file that implements it and the test that
checks it in the current tree (`m0-records` 7e96b72, `main` check and app runs green on it). Nobody
ran the check commands: they run on GitHub only (`decisions/0110`). So this is **not** the WF-05
dimension «Requirements» (RELEASE-VALIDATOR runs each criterion's own command); that formal
re-check stays due before 2026-12-22 (`decisions/0148` item 3). Claims rest on test names and
recorded handoffs unless marked otherwise in the agent files.

## Result

| Batch | Requirements | Criteria | Done | Partly | Not done |
|---|---|---|---|---|---|
| 1 | 002, 003, 004, 005, 006, 009, 010, 011, 013 | 106 | 103 | 3 | 0 |
| 2 | 030, 035, 036, 038, 039, 042, 044–049 | 109 | 108 | 1 | 0 |
| 3 | 050–057, 061 | 80 | 76 | 4 | 0 |
| 4 | 068, 069, 070, 102, 104–107 | 77 | 77 | 0 | 0 |
| 5 | 108–114 | 97 | 88 | 9 | 0 |
| 6 | 115–120, 122, 123, 125 | 110 | 107 | 3 | 0 |
| **All** | **54** | **579** | **559** | **20** | **0** |

No criterion is contradicted by the code. No requirement drops out of `done`. The 20 «partly»
items are of four kinds.

## A. Evidence that was never produced (needs a run or an owner word)

- REQ-004 criterion 4 and REQ-005 criterion 8: the run limits were passed only by the owner's
  exceptions (`decisions/0103`, `0104`); nothing can be recovered. Keep the exceptions in the status.
- REQ-035 criterion 10: real Claude Code scenarios R-1, R-2, 04, 20 (part), 24Б were never run.
- REQ-108 criteria 2 and 11, REQ-111 criterion 11 (ISS-0129 and its kin): the planted-failure
  run, the pruned-clone run, the emptied pg folder, one pg test removed — never run in a fresh clone.
  Run them once on a `ci/*` branch. Criterion 2 is missing from ISS-0129's body: add it.
- REQ-108 criterion 14 and REQ-109 criterion 8: the closed-site page with `SITE_GATE` never
  opened in a real Chrome; Vercel's status for it never measured (ISS-0129 item 3).
- REQ-061 criterion 8, REQ-122 criterion 13, REQ-070 criterion 5: Kazakh texts have only been read
  by agents (ISS-0127, ISS-0082, ISS-0090); a native speaker is needed before kk goes public (G9).
- REQ-113 criterion 12: a live reader pass and the owner's phone look are not recorded.

## B. The criterion text is outdated against code that is right (micro-amendments, WF-01)

- REQ-010 criterion 5, third case: the test asserts WebSearch only, WebFetch only with
  `SAI_TEAM_WEB_DOMAINS` (ISS-0119 fix, `decisions/0122`); the text says the opposite.
- REQ-114 criterion 4: `POST /api/demo/result` without Origin now answers 403 or 415
  (ISS-0136, round 0149); the text says 200. Criterion 8 and REQ-116 criterion 2 still say a
  9-character password; the policy is 12 to 128.
- REQ-119 criterion 11 and REQ-125 criterion 13: the «`git diff` prints nothing» clauses held only
  at their release commits.
- REQ-044 criterion 1 and REQ-048 criterion 2: the exception for roles outside `ROLE_NAMES`
  (`decisions/0058`, `0059`, `0060`) is queued but not written into the criterion.
- REQ-042 criterion 14: the `.state-badge` class is a later place where the state word is printed;
  add it to the list and to test PN-23.
- REQ-051 criterion 6, REQ-052 criterion 9, REQ-056 criterion 5: accepted limits (`decisions/0063`,
  `0140` item 5; 0.1–0.2 px; the favicon 404 of ISS-0081 item 5) should be written into the criterion.
- REQ-108 criterion 13: the secret grep now returns harmless lines (unbraced `$POSTGRES_PASSWORD`,
  planted test URLs, the key-shape regex); exclude `app/test` and `$VAR` references.
- REQ-109 criterion 9: two runbooks still say «verify at spike S1»; measure once and write the fact.

## C. Stale wording that changes no verdict

Counts and names that moved (file and job counts of REQ-108 and REQ-111, thresholds of REQ-115,
the eslint pin of REQ-110, the test ids IVW-3…IVW-6 of REQ-122, the section name «Программы-
исполнители» of REQ-118, the banner of REQ-113), the status comments that still say «not on main»
for REQ-115…125 (the code is on `main`; only the deploy is open), a dead link in REQ-109's status
(`M1CODE-20261117-01-prod.md` should be `M1CODE-20261119-01-prod.md`), and base-tag diff clauses
that cannot be repeated at HEAD (REQ-102, 104, 105 and others). Test time limits of REQ-104 to
REQ-107 were measured once at release; no standing test asserts them.

## D. What goes into the plan of stage 4

1. One WF-01 micro-amendment run for the items of part B (REQ-010, 042, 044, 048, 051, 052, 056,
   108, 109, 114, 116, 119, 125) — text only, no code change; the status comments of part C go with it.
2. One run on GitHub for the never-run checks of ISS-0129 and criterion 2 of REQ-108 (part A).
3. The Kazakh read, the live reader and the phone look stay with the owner and the gates G9, G21.
4. The formal WF-05 «Requirements» dimension before 2026-12-22.

The per-requirement tables (criterion, verdict, evidence) are the working files of this run and
are not kept in the repository; the numbers above are their totals.
