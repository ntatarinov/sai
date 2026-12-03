# 0144 — ORCH's answers to the open questions of the code design of the team core changes (REQ-125)

Status: **accepted** (ORCH, 2026-11-30, under decisions/0134 and 0140 item 3).

## Question

The design `docs/design/M3CORE-team-core.md` (run `M3CORE-20261130-01`, step 01) ends with fourteen questions О1 … О14, each with a recommendation, and names four residuals R-1 … R-4.

## Decision

The recommendation is taken for every question, as written in the design:

- **О1, О2:** a new engine error code `E_HOST` for a non-TeamError thrown by onEvent; after onEvent throws once it is not called again.
- **О3, О4:** `isAuthorized` passes only `true` (fail closed); once it says no the engine stays held for its life and refuses `resume`; the gate is also asked before `TASK_RETRY`.
- **О5, О6:** the «`REPORT-<task>.md` only» rule applies to claude-cli named files; zero or one named file, anything else fails the task with `result_file` and no retry; scripted outputs stay as today.
- **О7:** version call bounds 5 000 ms and 4 096 bytes; `run-task` checks the claude-cli conditions before the call, so no binary starts without `SAI_TEAM_REAL_RUNS=1`.
- **О8:** the files beyond the requirement's list (`cli.js`, `runner.js`, `errors.js`, `engine/review.js`, `engine/schedule.js`) are inside `tools/src/team/**`, the scope REQ-125 and decisions/0143 Addition 2 allow; taken, the design's file list is the run's write set.
- **О9 … О11:** the site writer lives in `files.js`; site path limits 50 files, 7 parts, 1 MiB each, no case-insensitive duplicates; a link under `work/site/` is refused with `E_WORK_DIR`.
- **О12 … О14:** software-profile prompts in Russian with the proposed `SPEC_DATA_RULE` and `SITE_RULE` sentences; a lock `instance` of any other shape counts as absent; the API key is 1 … 1 024 printable ASCII characters.
- **Residuals R-1 … R-3** are named as the design states them. **R-4** (the owner's key in the CLI child in the api-key mode) stays the owner's question at G6 (decisions/0143, lane B О5).

## Basis

`docs/design/M3CORE-team-core.md` section of questions and `handoffs/M3CORE-20261130-01/step-01-code-designer.json`; decisions/0095, 0134, 0136, 0143.

## Addition 1 — ORCH's answers after the CODE-DESIGN-VALIDATOR FAIL (step 01b, pass 1), 2026-12-01

- **Finding 1 (Medium): no RUN_STARTED after a stop.** Once the run's signal is aborted (onEvent threw or `requestStop` was called at any event, TASK_STARTED included), the engine writes no RUN_STARTED: the check of the signal comes before the RUN_STARTED write, not only inside the executor. A test throws at TASK_STARTED and at RUN_STARTED and finds no RUN_STARTED after the throw and no process; a mutant that writes it anyway is red.
- **Finding 2 (Medium): the version output.** The fake's contract and the design say the version output begins with the exact pin; the oversize cases put the pin first and add 5 000 bytes after it, on stdout and on stderr, and each is refused by the output limit, not by the word compare; M20 is caught.
- **Findings 3-9 (Low), all fixed in the design:** a site path may not start with a dash and the named check refuses it; the config field count corrected; the lock owner is compared by pid AND instance in `assertLockHeld`, `releaseLock` and the rename check (not left as a residual); «never asked again after a no» gets its test and mutant; `writeSiteFiles` checks every path itself before its first write; the software-profile README table placed and worded so EX-37 stays green; a host write from inside onEvent (e.g. `command()`) is refused with `E_HOST`, with a test.
- (pass-2 rework 01c) О15: the one E_HOST message is reworded once so it is true both for a stopped project and for a refused `command()`; О16: E_WORK_FILE for a bad site list, taken. The finding-1 check stays in the engine callers, `engine/single-run.js` unchanged (the О8 list holds). One base trial with the fake did not finish in 15 minutes and was stopped by the designer; no process of it is left (ORCH checked).

## Addition 2 — ORCH's answers after the CODE-DESIGN-VALIDATOR FAIL of pass 2 (step 01d), 2026-12-03

The next gate pass is the third and last (decisions/0079 item 4), so the answers are exact:

- **Finding 1 (Medium): a stop during the opening.** A `requestStop` from onEvent at any event of the opening (a recovery event, PROJECT_STARTED, PROJECT_RESUMED) is recorded and the opening writes no further opening event after it; the stop is taken only once `run()` has set up its resolver, so it ends with the normal stop events, `run()` settles, and nothing is thrown outside the engine. A test stops at every opening event, on a start and on a resume with recovery, and finds: no uncaught error, `run()` settled, no PROJECT_RESUMED after a stop at a recovery event, no RUN_STARTED.
- **Finding 2 (Medium): the first «no» inside a tick with parallel > 1.** Once the gate says no (from any place: the tick, `mayStart`, a `runSingle` caller), the tick's loop begins no further action; the engine pauses and waits as with parallel 1, the runs in flight are let finish or aborted as the design says, and `run()` never rejects for it. A test with the business profile, parallel 3 and a gate that says no inside an action (not by a timer) shows the engine waiting, one PROJECT_PAUSED, and no E_PROJECT_STATE.
- **Finding 3:** a test and a mutant for О2 (onEvent not called again after it threw).
- **Finding 4:** WA-6 gets a scenario with a failing transient attempt and its retry, so a signal check on attempt 1 only is red.
- **Finding 5:** after a stop at RUN_FINISHED or BUDGET_SPENT of a failed transient attempt no TASK_RETRY is written, only TASK_INTERRUPTED, as the closed list of events after a stop says (О4).
- **Finding 6:** the version process is stopped at once when its output crosses the bound; a test sends an oversize answer followed by a hang and finds the refusal well before the 5 s timeout.
- **Finding 7:** section 4.8 names the one reworded E_HOST message (О15).
- **Finding 8:** the rule «no path is a folder prefix of another» ignores letter case, like the duplicate rule.
- (pass-3 rework 01e) I1: «no further opening event» means PROJECT_STARTED and PROJECT_RESUMED; the store's recovery batch, already one write on disk, is completed — taken. I2: only stops made from inside onEvent are marked; a stop from outside during `open()` behaves as today — taken.

## Addition 3 — the design gate passed at pass 3 (step 01f), 2026-12-03

Four Low findings go to the build and the tests, not to another design pass: (1) a `requestStop` from outside right after `run()` crashes on today's main («finish is not a function», `run()` never settles) — the moved resolver fixes it; the base value is recorded, WA-8 gets that case and a mutant, and DOC-UPDATER records it as a defect closed by this release; (2) WA-8 asserts no PROJECT_STARTED or PROJECT_RESUMED after a throw at a recovery event; (3) a resume while held is refused, with a test and a mutant; (4) the closed list of events after a stop includes the CHAT written together with a PROJECT_WAITING that is the mark.

## Addition 4 — ORCH's answers to the build (step 02), 2026-12-03

- **B10 (the test fixtures)** goes to TEST-DESIGNER at step 05, as the design allows: `fake-claude.js` `--version` and `record_env`, the scenario-site files, the fixtures README rows. A direct `checkVersion` call in BA-3 passes a project.
- **The developer's small choices** (the role check only under the software profile and with a role; nothing runs when the version pin is unset; `checkVersion` builds the child environment from `io.env ?? process.env`; the site file's mode read back by `lstat` of the temporary name; only `undefined` is an absent option, `null` refused; a rejection handler on a host function's promise; `profileRoles` exported by `review.js`; the README child-environment line corrected) go to both reviewers as the design's reading; none changes a criterion.

## Addition 5 — ORCH's answers to the code review (step 04, FAIL on one Medium), 2026-12-03

One CODE-FIXER round after the security review fixes, together with its findings:
- **Finding 1 (Medium):** `writeSiteFiles` removes its temporary file on every failure after the «wx» open (a failed write or fsync), not only when `created` is set; `writeFileSync` stays so the counting rows hold; TEST-DESIGNER adds an SP-13 case with a failing fsync and a failing write.
- **Finding 2 / I2:** the «REPORT-<id>.md only» line goes into the prompt only for purpose «work», not review or reassign; design 4.4.3 is read that way.
- **Finding 3:** one `profileRoles` (in `plan.js`) used everywhere; one `isSoftware`.
- **Finding 4:** the README says onEvent must be synchronous for the «no process starts» promise.
- **I1:** the same flaw in the existing `publishResultFile` (a `.partial-<name>` left in `files/` when fsync fails) is outside this run: DOC-UPDATER opens it as a Low defect.

## Addition 6 — ORCH's answers to the security review (step 03, PASS with three Low), 2026-12-03

Into the same CODE-FIXER round (step 05a):
- **Low 1:** `writeSiteFiles` copies the list once into plain `{ path, content }` values, checks that copy and uses only the copy (no getter or Proxy can change a path between the check and the write).
- **Low 2, Low 3:** the code that reads and calls a `then` of an `isAuthorized` answer or of an onEvent result is inside the try: a throwing `then` holds the engine (isAuthorized) or marks the host broken (onEvent).
- **I4 (and REVIEWER finding 4):** the README says both host functions must be synchronous.
- **I1, I3 go to the build handler (REQ-124), not this run:** its host passes `env` (never a ready `opts.config`) and runs software builds with bare; the worker guard of REQ-119 already moves planted `.claude/`, `.mcp.json` and `CLAUDE.md` into quarantine before a run. **I2, I5** rest on the GitHub run and the first real run (G2, G6).
- (fixer 05a) I1: the four inline `roleProfile === "software"` tests outside the write set (schedule.js, claude-cli.js, scripted.js, runner.js) stay as they are this run; using `isSoftware` there joins the Low test defect. I3: the deliberate changes (a getter refused, no REPORT line in review/reassign, a throwing `then` gives E_HOST or a hold, `profileRoles` exported by plan.js) are as decided.
- (tests 06) I2: a failed journal write makes `run()` reject with E_DISK or E_WRITER_BROKEN depending on which write meets the failure; both codes are refusals that stop the engine with nothing started after them, so the test accepting either is taken; one code is not required. I1, I3, I4 taken as written. Expected tools check: 2364 tests, 0 fail, 0 skipped, 0 todo.

## Addition 7 — the first GitHub run of the core changes (ci/m3core-1), 2026-12-03

The tools check ran 2364 tests: 2360 pass, 4 fail, none in the new code. CD-4 and CD-10: the plan row of REQ-125 named a run whose only REQ-125 PASS sat inside a handoff whose overall verdict was FAIL (REQ-124's pass 2) — closed by a confirmation record of REQ-125 alone (M3SPEC step 02d, PASS). RB-17: the micro-amendment note of M3SPEC step 03 displaced the older note directly above REQ-009 and REQ-013 — the two lines swapped back (step 03c). PLT-15: the new README repeated the rights phrase — reworded by ORCH on the short path (one document line, no behaviour); the release check judges it. The app run's check job hit its 15-minute limit (earlier runs took 11-15 minutes) and was rerun. Lesson for the error journal (AP-189): a requirements run that edits documents is pushed to a GitHub check before the next run starts, so a red document guard is found where it is made.

## Addition 8 — ORCH's answers to the test gate (step 06b, FAIL), 2026-12-03

- **Finding 1 and I2 are already closed:** the README phrase was reworded (Addition 7) and ci/m3core-2 is green: tools 2364/2364, app all five jobs (the app check took 14 min 43 s of its 15 — a separate Low defect to raise that limit, opened by DOC-UPDATER). The sweep of tests that pin README text joins the TEST-DESIGNER's checklist from now on.
- **Findings 2-8 go to TEST-DESIGNER (step 06c):** WA-1 «turned false while waiting for the user» asserts the pause and a gate call before any signal (kills V-E2); SP-11 and SP-13 check the inside of `work/site/` after a refused link (V-F3); the software plan note text pinned (V-P2, V-P3); a stopped software scripted run writes no site file (V-S2); onEvent mutating its event and reading `state()` inside onEvent (V-E7, V-ST2); a `version.stderr` key in the fake and a test that stderr text never enters the version answer (V-V2); LI-2 «upper case» with a fixed instance holding letters.
- (test gate pass 2, step 06d: FAIL on one flaky test) ci/m3core-3 is green: tools 2369/2369, app all jobs. The four generated WA-1 «parallel 3, a no first at its k-th call» tests decide by a fixed 1 500 ms and fail about 3 in 100 runs when twelve engines are still running at the bound; it is a test timing flake, not a code defect. TEST-DESIGNER (step 06e) changes only that: when the gate has not said no and no PROJECT_PAUSED is in the journal, the test waits for the run to settle (a 20 s bound) instead of sending the signal; every other assertion stays; 60 runs of each of the four tests alone and one series under CPU load with 0 red. The next test gate pass is the third and last.
- (step 06e) the deviation is taken: waiting on «no mark yet» alone went red under load because the gate's no can come after 1 500 ms and a held run never settles without the signal; the four tests poll up to 20 s until the run settles or a PROJECT_PAUSED appears, and send the signal only if the run still waits. Proved: 60 runs of each alone with 0 red, one full series under three CPU burners 37/37, M64 and V-E8 still killed. The next test gate pass is the third and last.

## Addition 9 — ORCH's answers to RELEASE-VALIDATOR step 09 (FAIL on two Medium), 2026-12-03

- **F1 (criterion 14):** `tools/README.md` now says that the `oauth-token` mode and `runStructured` are not in V1 (in «Sai Team — executors» and «A host process»), and **F3:** the line on `work/` names the site files the scripted executor writes. ORCH made these three sentence edits on the short path (one document file, no behaviour); a new GitHub snapshot proves the README guards; step 09b re-checks.
- **F2 — AP-188 happened again.** ORCH did not write `context.orch_check` in the 19 handoffs of M3SPEC-20261130-01 nor in steps 01-06f of this run, although decisions/0142 Addition 16 promised it from M2WORK step 09 on. It is not backfilled. The cause: closing was a separate command that did not ask for it. From now on ORCH closes every handoff with one helper that refuses to close without a written check (time, verdict, what was checked) and writes it before the project's own close command. The proposal to make the field a rule of `handoffs-check` (I1) is a raise of the bar for the owner's word later, not decided here.
- **F4, F5, F6 and the list for DOC-UPDATER:** taken as written; M3SPEC step 03c (a pure two-line reorder) was checked by RELEASE-VALIDATOR itself (sorted diff empty, RB-17 green); the browser-start flake and the other defects are opened at step 10.
