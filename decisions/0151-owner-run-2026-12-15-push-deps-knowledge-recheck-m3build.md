# 0151 — The owner's run of 2026-12-15: push of the work line, the dev-tree bump, the principles file, the static re-check of the `done` requirements, the build handler run

Status: **accepted** (ORCH, 2026-12-15, on the owner's message of this date, the pasted brief «ПРОГОН», run 1: stages 1 to 3 and the start of stage 4).

## Question

The owner gave a written brief for a run (run 1 of three): push and baseline, update the expired
library, take knowledge from the reference practice, re-check the `done` requirements, then close M3.
It names files that do not exist under those names in Sai and several standing decisions. What does
ORCH do where the brief and the repository disagree?

## Decision

The sources of truth win over the brief (the brief says so itself); each disagreement is recorded here.

1. **Names.** The brief's `PROGRESS.md`, `KNOWLEDGE.md` and `DECISIONS.md` are in Sai
   `docs/program/public-v1/PROGRESS.md`, the new `docs/KNOWLEDGE.md`, and the records of `decisions/`
   (this file). The plan of the program is `docs/program/public-v1/PLAN.md` (milestones M0 to M9).
2. **Baseline.** The brief says «run the build and the tests». By `decisions/0110` and `0129` the
   check commands run on GitHub only, never on the owner's Windows PC. The baseline is therefore the
   GitHub runs `check` and `app` on the pushed tree: green on `main` 7e96b72 (runs 49367701725 and
   49367701665). No local test run was made.
3. **Push (the brief's decision 1).** `m0-records` 7e96b72 reached `main` fast-forward, no force; its
   tree is the tree of the green snapshot `ci/r149-release`; a scan of the added lines of the 70
   commits found no secret (only two test URLs on the reserved domain `example.test`).
   `origin/m0-records` was moved to the same commit, fast-forward.
4. **Libraries (the brief's decision 4).** `cross-spawn` 7.0.6 → 7.1.2 (minor) and `eslint` 10.11.0 →
   10.16.0 (minor), in `app/` and `tools/`; the dev-only `minimatch` 10.2.6 → 11.0.10 comes with it
   because eslint 10.16.0 requires `^11`. That is a major version of a package nobody in Sai imports,
   used by eslint only to match file patterns; it is the first line that clears advisory
   GHSA-g3hv-75wg-m249, and `npm audit` reports 0 vulnerabilities in both folders afterwards. ORCH reads
   the brief's «major is not merged» as a rule for Sai's own dependencies and judges this transitive
   major acceptable because the direct update is minor, eslint maintainers pair the two, and lint plus
   the full check are green. If the owner reads the rule more strictly: **rollback** is
   `git revert` of the two commits «Dev tree: eslint …» (and the test commit after it); the
   cross-spawn commit is independent. Every version was resolved with `npm --before=2026-12-01`, so
   each is at least 14 days old (REQ-108 criterion 1). Two tests pin the eslint pin of `tools/`
   (E2K-03, PK-7b) and were changed with it, the pin value only. Dependabot pull requests #1 to #3 are
   closed by the merge (ISS-0137, ISS-0170 item 1). Check results: `ci/deps-2` `check` green, `ci/deps-1`
   `app` green (the `app/` tree is the same in both).
5. **Knowledge.** `docs/KNOWLEDGE.md` holds 39 principles, the error classes and what is not taken,
   in Sai's own words, with no name or path of another project in it. The provenance (what was taken,
   from which file or commit of the reference) is in a private log outside the repository. The
   reference was only read (`git pull --ff-only` of the local read-only clone, 684 commits).
6. **Re-check of requirements.** 54 `done` requirements, 579 criteria, read by six read-only agents
   against the current code and tests: 559 done, 20 partly, 0 not done. The result and the plan to
   close the 20 are in `docs/audits/REQ-RECHECK-20261215.md`. It is static; the formal WF-05
   «Requirements» dimension stays due before 2026-12-22 (`decisions/0148` item 3).
7. **M3 closure.** M3 stays open only by lane B, R3.3, REQ-124 (the build handler). Its run
   `M3BUILD-20261215-01` (WF-02, FULL) was started: base tag `base/M3BUILD-20261215-01`, REQ-124
   `in_progress`, step 01 CODE-DESIGNER. The run goes on by the gates of WF-02; no real AI call, no
   spending, no deploy (the brief's decision 5; `decisions/0143` lane B О5 stays the owner's).
8. **Stage 5 and M4** are the next runs, not this one.

## Basis

The owner's message of 2026-12-15 (the brief «ПРОГОН», quoted in part above); `decisions/0110`, `0129`,
`0134`, `0140` item 3, `0143`, `0144`, `0148` item 4, `0149`; `docs/workflows/WF-02-development.md`;
the GitHub runs named above.
