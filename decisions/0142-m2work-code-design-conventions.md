# 0142 — ORCH's answers to the twenty-three open questions of the M2.4 code design (the job queue and the worker container)

Status: **accepted** (ORCH, 2026-11-29, under decisions/0134 and 0140 item 3).

## Question

The design `docs/design/M2WORK-queue-worker.md` (run `M2WORK-20261129-01`, step 01, CODE-DESIGNER) for REQ-118 and REQ-119 ends with twenty-three questions for ORCH (section 13), each with a recommendation, to be answered before the design gate.

## Decision

The recommendation is taken for every question, О1 … О23, as written in section 13 of the design. The ones with a cost or a residual are named here so the gate and the owner read them the same way:

1. **О3 and О5 change requirement text.** REQ-118 criterion 3 («no session (401)» → the uniform 404 of the admin routes) and the REQ-119 description sentence about the files the core walk reaches are micro-amendments (decisions/0079 item 5 form) by REQ-ANALYST with a REQ-VALIDATOR gate, step 01a of this run; they wait until the parallel rework of REQ-121 has finished writing `docs/requirements.yaml`.
2. **О2** (`Sai-Next-Poll-Ms` on the 204) and **О4** (one narrow CI exception for the locally built image `sai-worker:ci`, `--pull=never`, same job) are dated rows of «Plan amendments» in `docs/program/public-v1/PROGRESS.md`, written by DOC-UPDATER at step 10.
3. **О8** (cascade from projects to jobs and spend rows): accepted for the closed test, where every spend is zero. The loss of the spend history of a deleted organisation is a named residual to be revisited before the first paid run (G2), together with M5's spend caps.
4. **О12** (no server-side refusal fallback) and **О20** (an aborted api call with unknown usage books nothing): residuals named until G6 and M5. No real model call is made before the owner's G2 and G6, so neither can cost money now.
5. **The new dependency** `@anthropic-ai/sdk` (exact version, at least 14 days old, Apache-2.0, `npm audit` clean) and its transitive `fast-sha256` under the Unlicense, outside the allowed licence list: allowed by a dated Addition to decisions/0001 written by DOC-UPDATER with the release, naming both packages and the licence. Calling the API by hand-written `fetch` instead is not taken (REQ-119 criterion 12).
6. **О11** (secrets through one read-only bind mount, kept inside WSL on Windows): the host permission check is a step of the owner's worker guide and of the post-deploy record; no secret passes through ORCH or a file of the repository (decisions/0139 item 3).
7. **О16, О19, О22** fail closed: `ALLOW_FAKE` with `NODE_ENV=production` refuses the start; the kill switch is on for any value except `false`; `NODE_ENV=test` is used only by the CI worker container.
8. **Issues of the design.** I1: REQ-118 and REQ-119 move to `in_progress` (WF-02 step 0, ORCH) when the REQ-121 rework has finished writing `docs/requirements.yaml`. I2: read as the design says (no amendment). I3: the gate judges it.

## Basis

`docs/design/M2WORK-queue-worker.md` section 13 and `handoffs/M2WORK-20261129-01/step-01-code-designer.json`; decisions/0001, 0079, 0110, 0134, 0136, 0139, 0140.

## Addition 1 — ORCH's answers after the CODE-DESIGN-VALIDATOR FAIL (step 01b, pass 1), 2026-11-29

- **Finding 6 (the SDK's own logger).** Both guards: the worker passes its own `logger` (the worker log, which never prints a request or answer body) and a fixed `logLevel` in the client options, AND the start check refuses when `ANTHROPIC_LOG` or `ANTHROPIC_CUSTOM_HEADERS` is set, next to `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL` (О13). A test plants each variable and a debug level and finds no customer text in the captured output.
- **Finding 7 (refused worker requests are not counted).** Refused requests count: the per-worker limit of 600 a minute is taken outside the transaction of the request (or in its own short transaction that commits before the request's work), so a worker looping on 409 or 422 is limited. WA-3 gets that case.
- **I3 (residuals not named here).** Added to item 3 and 4: the cap of an `interview_turn` job is checked per spend entry, not per job sum, until M5 (О18); the spend a revoked worker reports after its revocation is refused and so not booked, a named residual until M5. Both cost nothing while no real model call is made (G2, G6).
- **Finding 14 (compose on a worker-only host).** The designer measures `docker compose config` with only the worker profile and an unset `SECRET_PEPPER`, and either fixes the compose file so a worker-only host needs none of the db/web secrets or names it in the guide; not left unmeasured.

## Addition 2 — ORCH's answers to the design pass 2 (step 01c), 2026-11-29

- **О24 (spend without `lease_token`).** The reading is taken without an amendment of REQ-118, on one condition the gate checks: a spend entry names the job and the lease epoch, the server books it only when the calling worker (by its token) is the worker that held that epoch, and a pair (job, epoch) is booked at most once. A worker can never book spend on a job or epoch it did not hold.
- **I1 (every `ANTHROPIC_*` name refused at start).** The stricter form stays: it covers the four names of Addition 1 and also `ANTHROPIC_API_KEY`, which must come only from the secrets file (decisions/0136). Addition 1 is read as the minimum, not the whole list.
- **I3 (the compose `worker` service is not started in CI).** Accepted: CI proves the image and `compose config`; the first `compose up` is the owner's host step, compared by the post-deploy record; the owner's guide (M3.4) uses the placeholder form, so the real db/web secrets never reach a worker host.

## Addition 3 — ORCH's answers after the design gate pass 2 FAIL (step 01d), 2026-11-29

- **Finding 1 — what «at most once» in Addition 2 means.** Each spend entry, identified by (job, ref), is booked at most once; an epoch may book any number of entries (the per-entry cap stays the О18 residual). Rules the server enforces: (a) the caller must be the worker that held the epoch it names, else 409 (as the design has it); (b) the ledger row stores that epoch (a new column, not only the ref); (c) a ref already booked answers 200 with `booked: 0` whatever epoch the repeat names — a replay, never a second row — and the worker log names it with a closed code; (d) the holder of the LAST epoch may still post after the job is `done` or `failed` (the spend of a lost or finished lease, REQ-118), no earlier epoch may. JOB-18 gets a case for each of (a)-(d).
- **Finding 2 — the worker on a refused spend, complete or fail.** Fail closed, because money and results are involved: a 400 or 422 on `/spend`, and a 422 on complete or fail, make the worker stop claiming and exit with one closed code (e.g. `spend_refused`, `result_refused`), keeping the entry in its local state for the owner to read; it never drops the entry silently and never loops. While any spend is pending, the idle exit, the STOP file and the guard checks keep running at their normal times. A WL/WLS case for each answer.
- **Findings 3-5 (Low):** as the validator wrote.

## Addition 4 — ORCH's notes on the design pass 3 (step 01e), 2026-11-29

- **I1:** «local state» of Addition 3 is a file on the kept volume (`logs/unbooked-<stamp>-<job>-<epoch>.json`, written whole or not at all, usage numbers only, never a result or customer text); a 409 on `/spend` writes it too. Taken. The owner's guide (M3.4) says how to read it.
- **I2:** the closed table of the app's answers also covering 429, the refusals of claim and heartbeat and the first claim's other answers: taken.
- The new residual (spend of a lease re-claimed by another worker before the post arrives is never booked) is named until M5, with the others of item 4; it costs nothing while no real model call is made.

## Addition 5 — ORCH's answers to the build of the server part (step 02), 2026-11-29

- **I2:** RT-7 turns red at B5 for the same reason as guard row G1 (the `RATE_LIMITS` literal gains `worker`); it joins the B5 row of design section 10 as a reading, and TEST-DESIGNER fixes it with G1. Not a stop: the cause is named and no code or design change is needed.
- **I3:** the one line of `node-main.js` belongs to B5 (it needs `AppDeps.jobs`); the final tree is what CI proves.
- **I4, I5, I6:** taken as the developer wrote them (the extra columns S4 returns, the kill switch read in S3, `minItems` in the json kind so an empty spend list is a 400, M49 equivalent); TEST-DESIGNER names them.
- **FRONTEND-DEV I7:** the kind registry must be injectable (`deps.jobs.kinds`, design О1) for the server and the worker; the validators of `public/shared/ai/schemas.js` take the registry as an argument or the server passes its own. The worker step fixes this together with its own use.

## Addition 6 — ORCH's answers to the build of the worker part (step 02b), 2026-11-30

- **I2 (how the SDK sends the key):** measured against a local stub, the pinned SDK sent the key as `Authorization: Bearer`. REVIEWER and SECURITY-REVIEWER check that the worker passes the key as the SDK's `apiKey` (not as an auth token) and that the stub reflects the real SDK; the test then checks the header the pinned SDK really sends, whichever it is. No real call is made (G2, G6).
- **I3:** REQ-119 criterion 4 wins over design 4.10.7: `scripted.check` refuses a missing config. Taken.
- **I4, I6:** taken as written (no pre-check before hand-back; the named values).
- **I5:** `services/jobs.js` must pass the injected kind registry to the validators (design О1, Addition 5); it goes to CODE-FIXER with the review findings, behaviour unchanged today.

## Addition 7 — ORCH's answers to the reviews of step 03 (SECURITY-REVIEWER PASS, five Low) and step 04 (REVIEWER FAIL), 2026-11-30

One CODE-FIXER round (step 05a) fixes all of this; both reviewers check it again.

- **REVIEWER 1-4 (Medium):** fixed as the reviewer wrote: the injected kind registry passed at both calls of `services/jobs.js`; the contact loss counted from the first failing request (pause after 60 s of failing, abort after 150 s of failing), not from the last success — this is the meaning of «60 s without contact» in C18, ORCH confirms it, no new design pass; the stop path bounded under the 120 s compose grace (a pause returns at once while stopping, `handBack` keeps the spend in the unbooked file instead of retrying, the whole stop under 120 s); the comment of `contract.js` corrected.
- **REVIEWER 5-7 (Low):** one shared spend-entry rule in `public/shared/ai/` used by the server and the worker; `APP_CODES` and the poll header taken from one place or pinned equal by a test; a separate log and exit reason `key_refused` for a refused API key; the comment of `app.js` corrected. **8-10:** no change (8 is judged at G21; 9: `anyOf` stays and is confirmed at the first real call under G6, an API refusal is `invalid_input` with no spend; 10 is accepted).
- **SECURITY 1-5 (Low), all fixed now:** the unbooked file keeps only the fixed keys of a spend entry; unknown worker tokens are counted under a per-address limit in their own short transaction; `verifyGuard` re-checks `logs/`, `guard.log` and `quarantine/` before every job (not a link, own uid, mode), the quarantine folder name is unique and `mv -n` is used; the worker gets its own compose network with no other service; a secret file readable by group or others (`mode & 0o077`) or lying under `SAI_WORKER_HOME` refuses the start.
- **SECURITY I2 — the cap (changes the О18 residual):** the cap of a job is checked against the job's total booked spend, not per entry: a spend post whose entries would take the job's total above the cap of its kind is refused as a whole (422), so the last epoch cannot book past the cap after `done`. The per-entry form of О18 is withdrawn; nothing else of M5's caps is pulled forward.
- **SECURITY I3:** an API answer without a message id is a provider error (`invalid_output`), never a spend ref `msg:`.
- **SECURITY I1:** the security-invariants rows name tests TEST-DESIGNER writes at step 5; the `TABLES` list of `app/test/fixtures/auth.js` gains the three tables there.

## Addition 8 — ORCH's answers to the fixes of step 05a, 2026-11-30

- The fixer's two choices are taken: unknown or revoked worker tokens are limited to 60 a minute per client address; `verifyGuard` compares the owner of `logs/`, `guard.log` and `quarantine/` with the owner of `bin/`.
- An API answer without a usable id books no usage: a named residual until M5 (no real call before G2 and G6).
- The older design texts the fixes supersede (S8 «a plain read», the per-entry cap of О18, 4.10.3 `0o004`, 4.10.4 step (3), 4.10.5 the quarantine name, WPA-7 `x-api-key`) are read through the section «Changes after the reviews (step 05a)»; DOC-UPDATER marks them as history at step 10, and adds to security-invariants row 23 that the one 401 holds within the per-address limit.
- Both reviewers check the fixes again (steps 03b and 04b) before TEST-DESIGNER.

## Addition 9 — ORCH's answers to the re-checks of steps 03b and 04b (both PASS), 2026-11-30

A job must never be paid for again and again because it reached its cap (REVIEWER 04b Low 4, SECURITY 03b F6). One small CODE-FIXER round (step 05b), then a narrow re-check by both reviewers:

- **Honest spend that crosses the cap.** A post (complete, fail or `/spend`) from the holder of the job's CURRENT active lease whose entries would take the job's total over its cap is booked (the money was really spent and the ledger must show it), and in the same transaction the job becomes `failed` with category `budget`, terminal, never retried; the answer says so and the worker goes on to its next turn normally (no exit 5). The overshoot is bounded by one post.
- **Every other crossing post is refused whole (422), nothing booked:** after `done` or `failed`, from an older epoch, from another worker. This keeps the protection of Addition 7 (no 45 USD after done).
- **The claim never takes a job whose booked total is at or over its cap,** and a retryable fail at or over the cap ends as `failed` with category `budget`.
- **REVIEWER 04b Low 2:** a job that a claim returns after the stop began is handed back at once as interrupted, with no provider call and no spend.
- **REVIEWER 04b Low 1 and 3:** the comments of `loop.js` and `jobs.js` corrected (or the failing time cleared when STOP is first seen).
- **SECURITY 03b I1-I4:** accepted as residuals or as written; the load limit of unknown tokens belongs with M5.

## Addition 10 — ORCH's answers to the second fix round (step 05b), 2026-11-30

- Taken: the cap counts only booked spend above 0 (a cap-0 job with nothing booked is still claimed); the sweep's requeue of an expired lease counts as a retryable fail; posts from an older epoch or another worker keep 409 (Addition 3), the other crossings 422; `SPEND_USD_MAX` 999999.999999 so no value reaches the insert as a 500.
- The overshoot «one post» may in theory hold 20 entries of the largest value. A booking is a record, not a payment: it cannot spend money, and the real API bills by tokens. Named as a residual of M5's caps (a sane bound per entry from the price list), not a per-entry cap now.
- Two gaps, both Low, opened as defects for later, not in this run: a late `/spend` that takes a requeued job exactly to its cap leaves it queued forever (it never runs, nothing is lost); a job claimed by the start check before the first turn is not handed back at a stop that comes before that turn (it waits for the sweep). DOC-UPDATER opens them at step 10.
- Both reviewers check this round narrowly (steps 03c, 04c) before TEST-DESIGNER.

## Addition 11 — ORCH's notes on the narrow re-checks (steps 03c and 04c, both PASS), 2026-11-30

- Accepted as Low residuals, opened as defects by DOC-UPDATER at step 10 together with the two of Addition 10: the stop hand-back is sent as a fail of category timeout and so uses one attempt of the job (REVIEWER 04c Low 1); an honest crossing on an already expired lease ends the old way, one more attempt may follow and the next crossing ends the job as budget (REVIEWER 04c Low 2).
- SECURITY 03c N1: any code that totals spend later (M5 budgets, the admin view) must expect very large totals; this goes into the M5 residual of Addition 10. N2 (0 USD entries after a budget end) costs nothing.
- Next: TEST-DESIGNER in two lanes (step 06): lane «server» writes every guard edit of design section 9 (G1-G29) and the server, page and e2e tests; lane «worker» writes only the new test files of `app/worker`. Then TEST-DESIGN-VALIDATOR, then the GitHub run.

## Addition 12 — ORCH's answers to TEST-DESIGNER lane «worker» (step 06), 2026-11-30

- **I1:** while spend is pending the loop sends no claim and keeps posting (safe), but logs `stop_file` only after the pending entry ends. Accepted as a Low residual (the log line is late, the behaviour is right); opened as a defect at step 10; the test asserts the safe behaviour as built.
- **I2:** `app/test/int/worker-loop.test.js` stays where it is: REQ-119 criteria 2 and 6 name it.
- **I3, I6:** the test follows the 05a row (Bearer, no X-Api-Key) and the stop hand-back as built.

## Addition 13 — ORCH's answers to TEST-DESIGNER lane «server» (step 06), 2026-11-30

- **I1:** the guard DBC-1/2 reads `BEARER.exec(header)` in `app/server/http/worker-mw.js` as a database call. The guard is not widened; the code changes (the regex literal at the call or `header.match(BEARER)`). It touches the worker token check, so it is not the short path (WF-02 «Short path» item 4): CODE-FIXER step 05c, then narrow re-checks by both reviewers (03d, 04d), in parallel with TEST-DESIGN-VALIDATOR.
- **I2:** both lanes wrote `app/test/int/worker-loop.test.js`; the worker lane's version, now in the tree, stays (both are green and both are killed by the loop mutants); the server lane's copy in its scratch folder is read by TEST-DESIGN-VALIDATOR for any case the kept one lacks.
- **I4:** the expected counts of the final check after the fix: unit 243, int 225, pg 39, e2e 18, each with 0 fail, 0 skipped, 0 todo.

## Addition 14 — ORCH's answers to the acceptance run (step 08, all scenarios PASS, twelve wording remarks X-1 … X-12), 2026-11-30

The owner's rule «чтобы проект не был нейрослопом» (decisions/0139, 0140): the remarks are fixed before the release, not left. FRONTEND-DEV (step 08b) changes the texts and the small things below; a fresh reader who knows nothing of the project reads the section afterwards (step 08c); both reviewers check the edit narrowly; then a new GitHub run.

- «токен» → «ключ доступа» everywhere on the page (ru); en «access key».
- The heading says what it is: a program, not a person (e.g. «Программы-исполнители»); the lead sentence stays one plain sentence.
- «Отозвать» / «Отозван» → «Отключить» / «Отключён»; a sentence confirms it after the action («Исполнитель отключён: его ключ больше не работает.»).
- «Версия» → «Версия программы»; «Настоящий ИИ» says it costs money («Настоящий ИИ (платно)»), and «Тестовый ИИ» that it is free.
- The column «Где работает» shows its value with a small letter, or is dropped if it can only ever have one value in V1 — FRONTEND-DEV decides and records it.
- The password for «Отключить» is asked next to that row's action, not in the form «Новый исполнитель».
- The note about switching off is hidden while the list is empty.
- After the key is shown, one honest next-step line: how to start the program comes with the guide of the next stage.
- The audit page names the worker by its name (the page may look the name up in the workers list it already has access to); no «Запись 43296d6f».
- The English lines read naturally (no «TOKEN OF THE NEW WORKER», no «cannot be brought back»).
- (step 08b) «бесплатно» is on word list Б, so the free mode reads «Тестовый ИИ (готовые ответы, без оплаты)»; taken. The column «Где работает» stays (a second value comes with R7.1), with a small letter. The capital letters above the key come from `site.css` and are judged at G21.

## Addition 15 — ORCH's answers to the fresh text reader (step 08c, FAIL on one Medium), 2026-11-30

A second wording round (FRONTEND-DEV step 08d) after the narrow checks 03e, 04e, 06e, then the same kind of fresh reader again:

- **F1 (Medium):** the line under the key: «Как запустить программу с этим ключом, расскажем в одном из следующих обновлений Sai. А пока сохраните ключ в надёжном месте, например в менеджере паролей.» (en as the reader wrote it).
- **F2:** the lead in two plain sentences (ru and en as the reader proposed).
- **F3, F8:** the free mode puts the money word first and says what it gives, within word list Б: «Тестовый ИИ (без оплаты, ответы-заготовки)»; the paid mode says who pays — this page is the owner's own, so «Настоящий ИИ (платно, за ваш счёт)» is true; both fit at 390 px or wrap, never cut.
- **F4, F5:** the switch-off form stands directly under its own row, its password field is named «Пароль, чтобы отключить «{name}»», and the warning that it cannot be undone stands above that field.
- **F6:** «на вашем оборудовании» (en «your own machine»). **F7:** «Действует» → «Включён». **F9:** en «Never».
- **F10** (the dark-red small capitals look like errors) is a style of `site.css`: judged at G21 with the owner, not changed now.
- (SECURITY 03e Low 1 and 2, both taken into step 08d) the audit page draws the journal without waiting for the worker names (the names fill in when they come, with a time limit); after a successful switch-off the form closes before the list is read again.
- (REVIEWER 04e, into step 08d) the two comment headers re-flowed and the comment of `routes/admin-workers.js` naming the old section; the open switch-off form keeps its field focus when the width crosses the phone limit. I1: the kk draft of the free mode avoids «ақысыз» (it means «бесплатно», word list Б); adding it to the kk part of list Б is left to the native-speaker reading of ISS-0127. I2: the cases no test reaches go to TEST-DESIGNER after step 08d.
- (step 08d I1) the mode is chosen with two radio buttons instead of a dropdown, because a dropdown never wraps and the decided text is cut at 390 px; taken, with the one WRK-1 line that selects the mode changed to match (`check("#worker-mode-fake")`); the reviewers confirm it. I2: TEST-DESIGNER pins the new texts and behaviour next (step 06f).
- (step 08e, the second fresh reader: PASS, an owner understands the section without help) its eight Low wishes (how to get a new key after a switch-off; «Включён» before the first contact; a less roundabout line under the key; what the paid mode costs; «ответы-заготовки»; the audit's «Учётная запись d7924e07» and the doubled «Пароль подтверждён» rows; the section's place at the bottom of «Заявки» and the result line under the whole list; four English lines) are opened as one Low defect by DOC-UPDATER at step 10 and shown with the owner's G21 of these screens; no third wording round in this run.
- (REVIEWER 04f: PASS, three Low) focus after Cancel or a switch-off falls to the page body; a width change during a call redraws enabled row buttons, and a failed list read after a DELETE leaves «Включён» until a reload; design 4.9 line 690 still names a select. The first two join the Low defect of the second reader; DOC-UPDATER marks the design line as history at step 10.
- (SECURITY 03f: PASS, two Low) a typed password stays in the hidden switch-off field when the form closes because its worker is no longer active, until the next opening; a browser may restore the paid radio on reload (visible, charges nothing). Both join the same Low defect.

## Addition 16 — ORCH's answers to RELEASE-VALIDATOR step 09 (PASS), 2026-11-30

- **Finding 1 (ORCH's own check field missing).** `context.orch_check` (docs/workflows/handoffs.md, «orch_check at every step») was not written in the 41 handoffs of steps 01-08e of this run, nor in the runs since M2ACCT-20261123-01. ORCH did read every report and ran `handoffs-check` and `traces` before each commit, but did not record it in the field. It is not backfilled (a record written now would not be the check of that moment). From step 09 of this run on ORCH writes `orch_check` at every step again; DOC-UPDATER writes the error-journal entry (AP-188).
- **Findings 2-5:** DOC-UPDATER at step 10: a dated note in the acceptance record (the screens and texts it shows are those of aa22ca1, before the wording rounds 08b and 08d; this run had no BA-ANALYST step); the REQ-118 criterion 2 file reference as a micro-amendment note with before_copy is NOT made now (the criterion's «only» holds, the RELEASE-VALIDATOR called it Low; it is named in the test defect); the two `@ts-ignore` lines join the test defect; the decisions/0001 Addition, the Plan amendments rows О2 and О4, the security-invariants row 23 note.
- **Defect numbers:** ISS-0154 (a) a late `/spend` takes a requeued job exactly to its cap and leaves it queued; ISS-0155 (b) a job claimed by the start check is not handed back at a stop before the first turn; ISS-0156 (c) the stop hand-back uses one attempt; ISS-0157 (d) an honest crossing on an expired lease may cost one more attempt; ISS-0158 (e) the `stop_file` log line comes late while spend is pending; ISS-0159 (f) the wording and small UI wishes of reader 08e, REVIEWER 04f Low 1-2 and SECURITY 03f Low 1-2, shown with G21; ISS-0160 (g) the test Low points of 06g, the `@ts-ignore` lines and the REQ-118 c2 file reference. All Low.
- **G21:** the final screens of the section «Программы-исполнители» go to the owner before any deploy, as for M2.3 (decisions/0138); the push to `main` does not wait for it (decisions/0134).
