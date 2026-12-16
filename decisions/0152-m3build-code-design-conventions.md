# 0152 — ORCH's answers to the open questions of the code design of the build handler (REQ-124)

Status: **accepted** (ORCH, 2026-12-15, under `decisions/0134`, `0140` item 3 and `0151`), except O11, which stays the owner's.

## Question

The code design `docs/design/M3BUILD-build-handler.md` (run `M3BUILD-20261215-01`, WF-02 step 01) lists
eleven open questions O1 to O11, each with a recommendation, and six discrepancies D1 to D6 between the
block REQ-124 and the code. WF-02 step 1a: ORCH answers them in a record before the gate 1b.

## Decision

The recommendation of the design is taken for every question:

- **O1:** the build payload carries `org_id` (the claim answer has none and `app/server` is unchanged in M3); the server's claim filter is the control that the id belongs to the claiming worker's organisation.
- **O2:** the engine event `PROJECT_FAILED` has no category of its own: `unrecoverable` maps to the category `invalid_output` and `user_rejected` to `refused`, both with the reason code `engine_failed`.
- **O3:** a synchronous `verifyGuardSync` is added to `app/worker/guard/claude-guard.js` (a file the block does not list; the micro-amendment adds it), with a parity case against the asynchronous check in the build-handler test.
- **O4:** the CLI pin is 2.1.332 (the stable tag published 2026-11-24, older than 14 days). Whether its install step works offline in the image is measured by sub-step B10 on GitHub; if not, the platform package is installed from the lock file with no script.
- **O5:** the log key `reason` and the codes `capped` and `events_refused` are added (`log.js`, WLG-2), so the plain reason of a `fail` is visible without a value.
- **O6:** a failed `POST /events` never fails the build: best effort with a 2 000-row buffer.
- **O7:** check C7 gets a 90 s total bound and a `not_run` code on top of the 10 s per file.
- **O8:** criterion 16's «no other test changes» is read as «no test file outside the named list»; cases added inside the named files and options of `kit.js` are allowed.
- **O9:** `WORKER_VERSION` becomes `"m3.3"`.
- **O10:** task ordinals are cumulative across replans.
- **O11 — stays the owner's** (`decisions/0143` lane B О5, `0145` item 1): whether the owner's API key may sit in the environment of the build process until the credential proxy exists. No criterion of REQ-124 needs it; the build runs on the scripted executor and the `fake` mode only.
- **D1 to D6** (REQ-123 and REQ-125 are called pending but are done; the claim answer has no `org_id`; `claude-guard.js` is missing from the file list; the WSC-3 text names one kind where the test asserts two; criterion 16 versus the new cases; an outdated comment in `app/test/fixtures/jobs.js` line 48; and the C7 command of ARCH §12.1 versus `node --check <path>`): one WF-01 micro-amendment of REQ-124 after the gates, text only, with a dated row of «Plan amendments» for ARCH §12.1.

## Basis

`docs/design/M3BUILD-build-handler.md` (sections of the open questions and of the discrepancies); `handoffs/M3BUILD-20261215-01/step-01-code-designer.json`; `decisions/0143` Additions 4 to 6, `0144` Addition 6, `0145`, `0151`.

## Addition 1 — ORCH's answers after the CODE-DESIGN-VALIDATOR FAIL (step 01b, pass 1 of 3), 2026-12-15

The gate failed on 3 High, 6 Medium and 6 Low findings (`handoffs/M3BUILD-20261215-01/step-01b-code-design-validator.json`).

- **Finding 2 (the multi-stage image) — decided: back to the one-line form.** The image of the worker
  keeps its single `FROM`, its exact `COPY` lines (REQ-119 image criterion) and gains exactly one
  `RUN` line for the CLI (REQ-124 guard row 5, «the one CLI line»); no second stage, no `COPY --from`.
  This breaks the fewest guards and needs no amendment of REQ-119. The CLI is installed at the exact
  pinned version with the scripts of the package off. Without a lock file the integrity of the package
  is not pinned by npm; the design must name that as a residual risk and may add a CI step that
  compares the registry's integrity string of the pinned version with the value pinned in
  `app/worker/config.js` (no new file under `app/worker/cli/`). Real builds stay off in M3 (only the
  scripted executor and the `fake` mode run), so the residual risk meets no customer.
- **Finding 1** disappears with finding 2 (no `app/worker/cli/` lock files, IB-1 stays untouched).
- **Finding 3 (the docker job step for the fake build):** the design must give the whole topology:
  the stub of the app API (a Node process started in the job, recording requests), the existing fake
  worker step of REQ-119 reused as far as it fits, one `SAI_APP_URL`, container names, the volume, the
  seed of the approved ТЗ payload, the hardening flags of `docker run` (the same as the existing step),
  and the assertions with their exact text. If the stub cannot be reached from the container with the
  one URL, the design says what changes and why; no guessing at the build.
- **Findings 4 to 15:** all accepted as written; the designer corrects the test ids (CIW-1 to CIW-3,
  fresh ids that collide with nothing), reorders the sub-steps so that each can be checked alone
  (kit options before B4, the parity test with its code, `app.yml` in one sub-step, B9 split), adds the
  table failure row → test with a mutant for each row (AP-126), resolves row 16 against the loop's
  `timeout` path and the outbox of outcomes after a 60 s outage (both stated as facts, then the rule),
  makes `not_run` one consistent code, decides the scan rules (boundaries of `home_path`, extension
  case, the worker-home comparison, the segment rule for directories), and fixes the base to the tag
  `b51fa39`, the `UNIT_FILES` location, the viewport meta of the scripted site (8 of 8 checks of
  criterion 14), the sync or async `specSha256`, the two residuals and the `check-public` rules of
  the new served files.

## Addition 2 — ORCH's answers to the design of pass 2 (step 01c), 2026-12-15

- **O12:** `.github/workflows/app.yml` is edited in two disjoint sub-steps, B3 (the one compare line) and B14 (the new docker steps), each with its pinned text in `ci-workflow.test.js` in the same step; the compare line changes in the same push as the bridge. Accepted: merging B3 and B14 would make one step too large to check alone.
- **D7:** the CI helpers `app/test/fixtures/ci/build-stub.js`, `build-payload.js` and `build-job.sql` are CI fixtures, not product code; the micro-amendment of REQ-124 adds them to its file list with D1 to D6.
- **Not measurable on this PC:** the path of the linux-x64 binary inside the installed CLI package is measured on GitHub by B12 (step C-2); the fallback changes only the `ln` target and WI-4 together. Accepted.

## Addition 3 — ORCH's answers after the CODE-DESIGN-VALIDATOR FAIL of pass 2 (step 01d), 2026-12-15

The gate failed at pass 2 of 3 on one High, five Medium (blocking) and Low findings
(`handoffs/M3BUILD-20261215-01/step-01d-code-design-validator-r2.json`). All are accepted as written. Two
questions of the validator are answered:

- **Row 26 (stop after the grace abort), the time budget:** the compose `stop_grace_period` of 120 s
  and the loop's 100 s grace are not touched (the guard rows of REQ-119 stay). The handler's own
  times after an abort are budgeted to fit the remaining 20 s: the design gives numbers (pump, group
  kill, drain, one hand-back try with no retry after a stop), the sum is at most 18 s, and a test and a
  mutant pin each bound.
- **ENV-1 and the new worker files:** the new files read no environment name directly; they take
  `env` and every setting through `config.js` and the injected options, so the walk of ENV-1 over
  `worker/**/*.js` stays green; the design says so and names the test.
- **Finding 1:** the hash input is built from `canonicalJson` and UTF-8 encoded; the design states
  the exact bytes and pins a hash constant of a fixed small body in the test.
- **Finding 12 (B7 and B10 too big):** split into sub-steps that each add about ten tests at most.

## Addition 4 — ORCH's answers to the design of pass 3 (step 01e), 2026-12-15

- **O13:** accepted: the new file `app/worker/handler-deps.js` and the fail-closed `handlers` dependency of the loop (a handler without both synchronous seams makes `createWorker` throw `E_CONFIG` `handler_deps`). `main.js` cannot be imported by a test, so the wiring lives in its own file; it joins D3 for the micro-amendment of REQ-124.
- **R14** (after the grace the handler stops waiting for the engine after 2 s, while the core may still be ending the process group): accepted as a named residual; in the container nothing outlives the stop, and a hand-started worker on a developer machine is not a customer path.

## Addition 5 — the design gate is not passed in three attempts (step 01f), 2026-12-15

CODE-DESIGN-VALIDATOR FAIL at pass 3 of 3 (`handoffs/M3BUILD-20261215-01/step-01f-code-design-validator-r3.json`):
all 12 findings of pass 2 are really fixed; six new Medium findings and one Low remain, all small and
local, none contradicts a decision: (1) the new test id WSC-5 collides with an existing test; (2) three
tests are listed green before the code they assert (BH-25, BH-19, BH-5); (3) a mutant of `sameSpec`
without the sha256 comparison survives; (4) the non-budget `PROJECT_WAITING` reasons are tested nowhere
at handler level; (5) the scan root rule (a linked or missing `work/site`) has no case; (6)
`prepareWorkspace` and `runChecks` have signature gaps; (7, Low) BHM-5 and BH-29 are named but never described.

By `CLAUDE.md` («Gate passes for one check — up to three. Then ORCH stops and asks you») and the brief of the
owner's run, ORCH stops this gate and does not lower it. The question to the owner is in the report and in
«Owner gates» of `docs/program/public-v1/PROGRESS.md` (row G23). The design, its three validator results and
this record stay in the repository as they are; REQ-124 stays `in_progress`.

## Addition 6 — the owner allows a fourth design pass, 2026-12-15

The owner answered the question of Addition 5 in the same session: «да, слей, и дай четвёртый проход
дизайна». The gate of the design of REQ-124 gets one more pass (pass 4) by the owner's word; the bar is
not lowered. The designer corrects the seven findings of step 01f (six Medium, one Low) and nothing else;
a validator that has not seen the earlier passes' reasoning checks the whole design again from the
requirement. If pass 4 is not passed, ORCH stops again and asks the owner; no fifth pass is started
without his new word.

Basis: the owner's message of 2026-12-15 (answer to G23); `CLAUDE.md` («Gate passes for one check — up to
three. Then ORCH stops and asks you»); the quality bar, which stays as it is.

## Addition 7 — pass 4 of the design gate is not passed (step 01h), 2026-12-15

CODE-DESIGN-VALIDATOR FAIL at pass 4 (`handoffs/M3BUILD-20261215-01/step-01h-code-design-validator-r4.json`):
all 7 findings of pass 3 are really fixed and no fix broke the surrounding text. Three new Medium findings
and four Low ones remain, again local, none contradicts a decision: (1) the design pins 5 spend entries for
the fixture scenario, but the real engine ends it `done` with 8 runs and 8 `BUDGET_SPENT` (5 is only the
length of the scenario's `runs` array), so BH-25 and docker step C-7 would fail on correct code; (2) a
`turn:` reference to a missing turn is listed as refused, while `validateSpec(body, null)` accepts it (and
criterion 1 says accepted), and the fixture used by AIS-6 in B1 is created only in B9a; (3) no test asserts
a value of a projected row (section 4.7, OPR-1..8). Low: the "no API key in the worker's environment" half of
criterion 14 is not asserted; BH-24b has no stated input and M79 has no catching test; two `requestStop`
rules of the pump have no assigned step; the injectable fs seam of `scanTree` and `readSpecState` is not
listed.

By the owner's word (Addition 6) no fifth pass starts without his new word. ORCH stops the gate; REQ-124
stays `in_progress`; no code is written. The question is in the report and in row G23 of `PROGRESS.md`.

## Addition 8 — the owner allows a fifth design pass, 2026-12-15

The owner answered the question of Addition 7: «да, пятый проход, и запушь записи в main». The design of
REQ-124 gets one more pass (pass 5) by his word; the bar is not lowered. The designer corrects the three
Medium and four Low findings of step 01h (`handoffs/M3BUILD-20261215-01/step-01h-code-design-validator-r4.json`)
and nothing else, deriving the count of spend entries from the real engine, not from a fixture file. The
records of pass 4 were pushed to `main` fast-forward (1daa670, green). If pass 5 is not passed, ORCH stops
again and asks; no sixth pass without his new word.

Basis: the owner's message of 2026-12-15; `CLAUDE.md` (three passes, then ORCH asks the owner); the quality bar.

## Addition 9 — the design gate of REQ-124 is passed at pass 5 (step 01j), 2026-12-15

CODE-DESIGN-VALIDATOR PASS (`handoffs/M3BUILD-20261215-01/step-01j-code-design-validator-r5.json`): all 7
findings of pass 4 are really fixed and no fix broke the surrounding text (spend count 8 measured on the real
engine, a missing `turn:` ref accepted, projector table 7.1.6 with OPR-9, API key absent from the worker
environment, BH-24b, the pump's two `requestStop` rules, the fs seam); 283 mutants with no gap; every
criterion of REQ-124 has a test. Design: `docs/design/M3BUILD-build-handler.md` (1863 lines).

Seven Low findings do not block and go to the developers as notes, not as a new design pass: (1) `srcSeq`
and `ts` of the checks row (4.6 step 8; the 7.1.6 example uses 52 where the last event is 51); (2) the AIS-7
wording «four outcomes with the checks shape» against the table in 4.1 (only `built` carries `checks`);
(3) the fake `claude` binary of the eight api-mode tests has no named file or record format; (4) VD-2 and
NPM-5 are changed tests without a mutant row; (5) the projector for an unknown run or task id; (6) «the
fixture tree» in BS-2 and M144; (7) F43 «cannot be run on this PC» holds only without a patch of the mode
check. TEST-DESIGNER settles 3, 4 and 6 in the test design (WF-02 step 3); the developer of B-step 9 takes 1
and 5; ORCH corrects wording 2 and 7 by an amendment line, not by a new pass. REQ-124 stays `in_progress`;
no code is written yet.

Basis: the validator result above; the owner's word of 2026-12-15 (Additions 6 and 8).

## Addition 10 — a pause that meets a finished build, 2026-12-16

The developer of sub-step B10a found that section 4.6 of the design contradicts itself: the `endOf` table puts
the gate's «no» above the status `done`, the stop-signal paragraph says a finished build may still be handed in.
ORCH settles it by the table, as built: when the owner or the machine says stop (STOP file, lost contact, stop
signal), the job ends `paused` and nothing is uploaded, even if the last task was done. The cost is that a late
pause leaves finished work on the worker and it is not handed in. The owner can reverse this; then both the pause
row and the finish condition get «the status is not done».

Basis: the developer's result `handoffs/M3BUILD-20261215-01/step-02u-backend-dev-b10a.json`; the owner's run
brief of 2026-12-15 (no stop for a question: take the least breaking option and record it).

## Addition 11 — a spend entry that arrives after the handler has stopped waiting, 2026-12-16

The developer of sub-step B11 found: if a run is still going when the handler gives up after an abort (a CLI
that ignores SIGTERM is killed after 3 s, longer than the 2 s bound), its spend entry arrives after the
hand-over; it stays in the project journal and never reaches the app's ledger. ORCH records it as a named
residual next to R14 and does not widen the stop budget (100+1+2+15 s of the 120 s grace). Today no real run
exists (no API key, G2); before the first paid run the residual is looked at again (candidate: the next start of
the worker posts the journal's unposted entries). SECURITY-REVIEWER and REVIEWER judge it at steps 3 and 4.

Basis: the developer's result `handoffs/M3BUILD-20261215-01/step-02x-backend-dev-b11.json`; decisions/0152
Addition 3.

## Addition 12 — the syntax check of module scripts (C7), 2026-12-16

REVIEWER (step 04) showed on Node 22.23.4 that `node --check` alone exits 0 for a `.js` file with `import` or
`export` even when it holds a syntax error, so a broken module script was reported as passed. Rule (5), design
4.11 and CK-12 fixed the arguments to the check flag alone. ORCH amends them: a `.js` file is checked as a
classic script (`--no-experimental-detect-module --check <path>`) and, only if that fails, as a module
(`--experimental-default-type=module --check <path>`); it passes when either exits 0; `.mjs` keeps `--check`.
Still no shell, an empty environment, the same time bounds (the 10 s per process and the 90 s of the whole check),
one absolute path inside the scanned tree. The flags exist on the pinned Node 22; a Node upgrade must re-check them.

Basis: the result of step 04 (`handoffs/M3BUILD-20261215-01/step-04-reviewer.json`), finding 1; quality-bar
(a check must not pass what is broken); decisions/0152 Addition 2.

## Addition 13 — steps 7 and 8 of WF-02 are not run for REQ-124, 2026-12-16

Recorded by DOC-UPDATER at step 10 (release validation finding F7; WF-02 asks the reason of a step that is not
run). Step 7 (DESIGN-QA-VALIDATOR) is only for an interface made by an approved sample: REQ-124 makes no page and
no look. Step 8 (acceptance on the running system) is for a change that has a running system and someone who uses
it: nothing enqueues a job of kind `build` before M4 (the only enqueuer will be `app/server/services/sessions.js`),
no page shows it, and a real run needs a key and the owner's consent (G2, G6). No criterion of REQ-124 is visible to
a user. The build is proved by the tests and the docker job; the owner first sees it at M4's «В разработку».
RELEASE-VALIDATOR agreed at both passes of step 9 (`handoffs/M3BUILD-20261215-01/step-09-release-validator.json`,
`step-09b-release-validator-r2.json`).
