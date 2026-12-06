# 0146 — ORCH's answers to the open questions of the code design of the AI interview and the ТЗ versions (REQ-122, REQ-123)

Status: **accepted** (ORCH, 2026-12-03, under decisions/0134 and 0140 item 3).

## Question

The design `docs/design/M3IV-interview-spec.md` (run `M3IV-20261203-01`, step 01) ends with twenty questions О1 … О20, each with a recommendation; О1 blocks the gate.

## Decision

The recommendation is taken for every question, as written in the design:

- **О1 — version 1, its audit row and the stage move.** The audit writer stays under platform settings (decisions/0137 Addition 4 SEC F1 holds; REQ-115 is not widened). A second, platform transaction inside the same worker `complete` request writes version 1, its audit row and the stage move together, safe to repeat when the worker retries `complete`; with the repair rule of О15: a draft still without its version 60 s after its job finished reads as failed and «Повторить» starts a new job.
- **О2:** `turn:<n>` is read as the answer to question n (questions at odd seq, answers at even seq); no amendment of REQ-123.
- **О3:** the reason's JSON text is at most 8 002 bytes (else 400 `bad_body`), so an edit request with the largest ТЗ stays under 65 536 bytes (decisions/0143 H1); the 56 000-byte ТЗ limit stays.
- **О5:** GUI-DESIGN-ANALYST writes the description of the look of the three new pages from the approved sample (`docs/design/samples/picker-v3-approved-2026-10-26/`) beside the design gate (step 01g); FRONTEND-DEV's sub-step B9 waits for it.
- **О4, О6 … О20:** taken as the design recommends (error codes, audit rows, minimum item counts, the status-label picks, the loop checks every result before `complete`, the job effects, `shape.js`, Web Crypto for sha256, the interview statuses, the `spec_versions` columns, the answer body, who writes the seed and the security-invariants rows, the three pages, the `spec_draft` lease of 60 s, the `MAX_TOKENS` residual named).
- **The Plan amendments rows** of design section 12 are written by DOC-UPDATER at step 10.

## Basis

`docs/design/M3IV-interview-spec.md` section of questions and `handoffs/M3IV-20261203-01/step-01-code-designer.json`; decisions/0137, 0142, 0143, 0145.

## Addition 1 — ORCH's answers to the look description (step 01g, docs/design/M3IV-ui.md), 2026-12-03

- **I1:** the texts the look needs and the code design lacks (`iv_answers`, «Продолжить опрос», «Открыть ТЗ», the field labels of the edit form and the change card, the «one entry per line» hint, the author name of an AI-written version) are added by FRONTEND-DEV with the pages, plain ru, en natural, kk drafts; the text rules and the fresh reader apply to them.
- **I2:** with no interview the interview page sends the person to the project page; with no version yet the ТЗ page sends to the interview page — taken.
- **I3:** REQ-122's «the first desk» is read as «the analyst's desk»: the existing analyst figure of the office (desk 2) is used; no office file changes (decisions/0143 О9).
- **I4:** the file name of the write set (`docs/design/M3IV-ui.md`) stands; the code design's mention is corrected by DOC-UPDATER.
- **I5:** the waiting line is announced once, not every second; the edit form has no «Отмена» — taken.
- **I6:** the known differences from the sample (no office scene, no «Назад», no progress pips, no digit keys, no pictures on cards, a reduced bar) are shown to the owner on the side-by-side page before the release (G21).

## Addition 2 — ORCH's answers to the rework of the design (step 01c), 2026-12-03

- **О21 — the answer byte rule:** taken. A free-text answer's JSON text is at most 8 002 bytes (else 422 `bad_answer`, rule `bytes`), so the largest `interview_turn` and `spec_draft` payloads stay under the jobs limit of 262 144 bytes by construction (measured 213 073 and 225 062 in the design's trial).
- **О22 — the lock order:** taken. Every path takes the project, then the interview, then the job: the released worker routes `complete`, `fail` and the spend post first take the job's project FOR KEY SHARE (statement S0), and `purgeOrg` first locks the organisation's projects. Their answers do not change. The parallel test runs on Postgres in CI.
- **I3 — a lesson for the error journal:** a lock order was first checked only on PGlite, which runs transactions one after another and so cannot show a deadlock. DOC-UPDATER records it as an anti-pattern at step 10: a lock order or a race is shown on a real Postgres, never only on PGlite.
- **I4 — REQ-123's description:** its envelope figures (8 035 and 8 008 bytes) are measured as 8 042 and 5 593; both requests still fit 65 536 bytes and no criterion changes. The figures are corrected by a micro-amendment of the description with the next requirements step; the build is not held for it.
- **I5 — the trial-only Postgres:** the designer installed an embedded Postgres 17 package only inside its own scratch folder to measure the lock order; it is not a Sai dependency and nothing of it was left running (ORCH checked the process list). A trial on a real Postgres outside the project is allowed in the same way for the next steps.

### Basis

`handoffs/M3IV-20261203-01/step-01b-code-design-validator.json` (findings 1-11) and `step-01c-code-designer.json` (issues I1-I5); decisions/0110, 0142, 0143.

## Addition 3 — ORCH's answer to the gate pass 2 (step 01d), 2026-12-03

- **A spend post that races «Хватит»:** money a model call really spent is always booked, also on a job that «Хватит» has just cancelled — the books must tell the truth about what was spent. So the released answer of the spend post (200, the entry booked) stays, as design 4.8 already says; the test row of IVP-5 expects that, not «409, nothing booked». `fail` on a cancelled job keeps its released 409. The row says how each of these two cases is ordered (which lock each path takes and waits on), since `fail` and the spend post take no interview lock.
- **The other findings of 01d** (the job-store functions used in B5/B6 but built in B7; M89 hidden by `applyDraft`'s guard; the 8 002-byte answer limit not pinned by a refused case) are fixed by the designer as the validator describes; nothing else in the design changes.

### Basis

`handoffs/M3IV-20261203-01/step-01d-code-design-validator.json` (findings 1-4); decisions/0142 (the spend rules), this decision's Addition 2.

## Addition 4 — ORCH's answers to the build of B1-B4 (step 02a), 2026-12-03

- **The eight divergences of 02a** (result.issues of `handoffs/M3IV-20261203-01/step-02a-backend-dev-b1-b4.json`) are taken: canonicalJson refuses a symbol and a big integer and validateSpec answers `{$, type}` for a body without a canonical form; answerFinding names `length`, `empty` and `type`; an assumption's source label uses its id («допущение A1»); resultFinding returns the payload's own finding for an invalid spec_draft payload; checkOutcome takes an optional fifth `payload` parameter; the loop passes the demo flag on as today; the imports that eslint would refuse as unused are dropped (table 10.1's «keeps its tag imports» yields to the lint rule); scripted.js checks only spec_draft results with resultFinding. TEST-DESIGNER pins each of them.
- **The tests the design listed as red that stay green** (RL-4, JOB-17, WPC-5, WLS-15 after B4) are read again after B6/B7 by the builder of those sub-steps; a red list that differs from the design is reported, not silently changed.
- **The wording the builder wrote itself** (6 of the 11 error texts ru/en) goes through the text rules and the fresh reader like every other text; the kk drafts (25 render keys, 11 error keys) go to the native-speaker list.

### Basis

`handoffs/M3IV-20261203-01/step-02a-backend-dev-b1-b4.json`; this decision's Additions 1-3.

## Addition 5 — ORCH's answers to the build of B9 (step 02c), 2026-12-03

- **The page script name:** the released convention the page guards enforce (a page `x.html` has its own script `js/pages/x.js`) wins over the design's name: the comparison page's script is `js/pages/spec-diff.js`, not `js/pages/diff.js`.
- **The eleven divergences D1-D11 of 02c** (released imports beyond table 10.1, separate title keys, a separate «not found» block, the change-card heading for title/summary and list sections, the approval stamp shown to every reader, helper selectors, a new item with no tap value until picked, every job state except failed read as waiting, an unreadable time read as 0 s, the announce-once method, the trimmed comparison of list lines) are taken; DESIGN-QA and UAT see them on the running pages, and the differences from the sample go to the owner's side-by-side page.
- **The 26 texts the builder wrote itself** go to the fresh reader; the 60 kk drafts go to the native-speaker list.
- **I6 (a process slip):** the builder ran a formatter once from the project folder with the system Node before its clone was ready; the files were formatted again with the pinned version and are byte-equal. Nothing else outside its folder changed. The launch rules already forbid it; it is noted for the error journal at the end of the run.

### Basis

`handoffs/M3IV-20261203-01/step-02c-frontend-dev-b9.json`; this decision's Additions 1-4.

## Addition 6 — ORCH's answers to the build of B5-B7 (step 02b), 2026-12-03

- **Taken as built** (result.issues of `handoffs/M3IV-20261203-01/step-02b-backend-dev-b5-b8.json`): the import differences from table 10.1 (all from the tag or an earlier sub-step; `newestVersion` answers finding 1 of 01f); `draftState` and `DRAFT_REPAIR_MS` exported from specs.js so the 60-second rule lives in one place; a done draft without its version reads `leased` before 60 s; the newest job of an interview breaks a `created_at` tie by the key's numbers; `blocking_confirmed` is true only when a blocking question existed and was confirmed; the stage-move audit actor is `admin` for the platform admin's session, otherwise `user`; with ai_allowed switched off after the start, answer and retry refuse 403 `ai_not_enabled` and roll back; `applyDraft` also checks the job's kind and that its key names the project's interview; `after` travels as a field of the worker route's answer and is removed before the answer is written. TEST-DESIGNER pins each.
- **The red lists:** IS-2 stays green and PM-1 turns red with PM-2 (one golden file); RL-4, JOB-17, WPC-5 and WLS-15 stay green. The CI snapshot of the whole build is read against these lists.
- **Finding 2 of 01f** stays a design-text point: the build keeps the released spend rules (an over-cap spend post on a job no longer leased is 422 `invalid_spend`).

### Basis

`handoffs/M3IV-20261203-01/step-02b-backend-dev-b5-b8.json`; this decision's Additions 1-5.

## Addition 7 — ORCH's answers to the code review (step 04), 2026-12-03

- **I3 — removing an assumption that other items cite:** the removal also drops `assumption:<id>` from every item that cites it; each such item counts as edited and gets `edit:v<n>` like any changed item (so it never ends without a source). The removal never makes the save impossible. The error mark and focus go only to field controls, never to «Убрать» or «Добавить».
- **I2 — D11 of Addition 5 is corrected:** an item counts as changed only when one of its controls differs from what it was filled with; an untouched control keeps the stored value byte for byte (no trimming, no line-break change). This replaces D11's «list lines compared trimmed».
- **I4 — the waiting page reads the interview every 2 s for the first 60 s, then every 5 s, and not at all while the tab is hidden** (it reads once at once when the tab is shown again). The seconds counter and the late line at 120 s do not change. Two waiting tabs stay well under the session's request limit.
- **One rule in one place** (findings 3-7): the 8 002-byte JSON rule, the source-ref words, the field and option labels, the limits (`TEXT.answer`, the reason limit, `SPEC_LIMITS.counts`, `INTERVIEW.maxQuestions`), the job key forms and `isoOf` each live in one shared export that every user imports; `readDoneJob` is renamed to what it does (`readJob`) or checks the status itself.
- **The language list** (CI red of PB-5 on the build snapshot, not in the design's red list): `shared/ai/schemas.js` and `shared/spec/schema.js` import `PUBLIC_LANGS`-style language lists from their one place instead of writing `["ru","en"]` again.

### Basis

`handoffs/M3IV-20261203-01/step-04-reviewer.json` (findings 1-8, issues I1-I4); CI run 47222846286 (unit PB-5).
- **F1 of the security review (step 03) — a limit on draft retries:** the real model is paid from a small balance (decisions/0145: 5 USD in all), so a ТЗ draft cannot be retried without end. An interview has at most 3 `spec_draft` jobs in all; a fourth «Повторить» answers 409 with a new code `draft_limit` and writes nothing; the page shows a plain sentence (ru, en natural, kk draft) that the ТЗ could not be written and the owner should be asked. The test pins the 3rd allowed and the 4th refused.

## Addition 8 — the fix round (step 05a), 2026-12-04

- **The draft retry limit reads exactly:** an interview has at most 3 `spec_draft` jobs in all — the first draft and two retries; the press of «Повторить» that would make a fourth job answers 409 `draft_limit` and writes nothing (this states Addition 7's last bullet precisely).
- **The design text yields to the fixed code** where the fix round changed names or rules: the 8 002-byte rule is `JSON_TEXT_BYTES` with `jsonTextFits` (was `ANSWER_JSON_BYTES`); the waiting page's pause is `pollDelay` (2 s for 60 s, then 5 s, none while hidden) besides `POLL_MS`; `readDoneJob` reads only a done job; the form read rules live in the new shared module `shared/spec/edit.js`, and `render.js` exports the source words and the label maps; the language list of the shared schemas is `OPTIONS.lang` of `shared/project/quick-facts.js` (PB-5 lets only the build script and the server name `PUBLIC_LANGS`). D11 of Addition 5 is replaced by Addition 7 I2. In the second round: `isoOf` has one home in `server/db/auth-store.js`; `render.js` exports `MAIN_FIELDS`; `routes/specs.js` takes `REASON_MAX` from `shared/spec/edit.js`. DOC-UPDATER records these in the design's file table at step 10.

### Basis

`handoffs/M3IV-20261203-01/step-05a-code-fixer.json` (issues I1-I5).

## Addition 9 — the re-reviews (steps 03b, 04b), 2026-12-04

Both PASS. A short fix (step 05b) takes the small points before the tests: the edit's own ref `edit:v<n>` is computed in one place (reviewer L1); a title that holds a line break keeps it when the person edits it — the title control is a textarea of one row that keeps LF, CR and tab, like the stored title allows (decisions/0143 H2; reviewer I3); `applyDraft` checks the key with `draftOfKey` like its neighbours (security F1 Info). The exports no other module imports (reviewer L2) stay when TEST-DESIGNER pins them, else they lose the export keyword. The money fence per interview (about 1.5 USD of questions plus 3 × 1 USD of drafts) stands; the project and day caps come with ARCHITECTURE §15 (security I1).
- **Step 05b, taken:** the fix covers every short field that may hold a line break (the ТЗ title, role name, feature title, screen title, data entity), since one place builds them all; in these one-row fields Enter makes a line break and only «Сохранить новую версию» sends the form — UAT sees it, and the look of the one-row field is checked in a real Chrome at acceptance.
- **Steps 03c, 04c:** both PASS. Their one note (a short field whose stored text holds a line break shows only its first line in the edit form; the text is kept) is a look question for the real-Chrome check at acceptance: titles and names with a line break are rare, and the stored text is never lost. If acceptance finds it confusing, the field grows to the number of its lines.

## Addition 10 — the acceptance walk (step 08), 2026-12-04

UAT-RUNNER walked every scenario in a real Chrome (all PASS) and listed one field finding, the words a non-programmer owner stumbles on and look remarks (`docs/uat/M3IV-20261203-01.md`). The project's rule is plain human texts and real quality (decisions/0139, 0140), so ORCH takes these into a FRONTEND-DEV round (step 08b) before the owner's side-by-side review:

- **The short field (Addition 9, its last bullet):** a one-row short field grows to the number of its lines, so a stored line break is never cut; Enter in a short field adds no line (only «Сохранить новую версию» sends the form); a pasted line break is kept and the field grows. The ТЗ page and the comparison show a title's line break the same way.
- **Interview words:** «Готовим документацию» is replaced by a plain line about what happens now; «ТЗ» is spelled out once as «техническое задание (ТЗ)» before its first short use; the late line says «Ваши ответы сохранены» only when there is at least one answer; a wait over 60 s reads in minutes and seconds («2 мин 6 с»); en «Survey on your idea» becomes natural English for an interview about the idea.
- **ТЗ words:** the test mark speaks plainly (no «вопросы-заготовки») and stays on every version that still holds text of the test AI; the status «Предложено» and the headings «Критерии приёмки» and «Допущения» get plain words; the item codes (G1, F1.1 …) stay — they are the numbers the sources and the comparison cite — and are not changed.
- **Edit form:** an empty reason shows its own message under the reason field; every «Добавить» and «Убрать» names what it adds or removes (visible or by its accessible name); «хранится в браузере» is said plainly or dropped.
- **Comparison:** the change of the sources that an edit makes by itself is shown inside that item's change, not as a first separate change.
- **Project page:** while the interview can start, the status line says what to do now (no «Сейчас заявка у команды Sai» above «Начать опрос»).
- **Look:** at 390 the own answer's send button is never under the sticky bar; the focus ring of «Хватит» has at least 3:1 contrast with the bar; «Хватит» shows only once a question was on screen, and on the error screen it is a quieter control than «Повторить»; the versions card has its heading.
- **Kept as they are:** approval in one tap (the design); `?lang=` not kept between pages (only the language buttons store it, as on every page); the owner's own answer in «Ваши ответы» shows the test option's text with its label in test mode only; the author «Команда Sai» on an idea version the platform owner wrote (the M2 rule); «Изменить идею» after approval (the M2 rule, the idea stays editable, the ТЗ keeps its versions). The kk texts go to a native-speaker list.

### Basis

`handoffs/M3IV-20261203-01/step-08-uat-runner.json`, `docs/uat/M3IV-20261203-01.md`; decisions/0139, 0140; ORCH's autonomy (decisions/0140, «А дальше сам делай»).

## Addition 11 — the words round (step 08b) and its re-reads (steps 03d, 04d), 2026-12-04

- **Correction of Addition 10, the «Look» bullet:** «Хватит» stays available at any time while the interview runs, before the first question too, as REQ-122 says; FRONTEND-DEV's first version hid it until a question was on screen and ORCH had it undone (08b, I2). The quieter style beside the AI error and the new focus ring stay.
- **The disclosure stays word for word** (REQ-122 fixes it, TX-4 and IVS-1 pin it); «техническое задание (ТЗ)» is spelled out in the analyst line under it and on the project page (08b, I1).
- **The wait in minutes and seconds** («Аналитик думает… 2 мин 6 с») is taken; REQ-122 still writes «… N с», so REQ-ANALYST makes a wording micro-amendment before the release, together with the REQ-123 description figures of Addition 2 (I4).
- **Reviewer's Low remarks (04d):** 2 — Enter is blocked on keydown only; a phone keyboard that inserts a break through `beforeinput` still adds a line, the field grows and nothing is hidden: kept, listed for the next page round. 3 — the en buttons say «Start/Continue the interview» with the page title, beyond the letter of Addition 10: taken (one en term for the interview pages; the landing's demo survey is a different thing and keeps its word). 4 — the values map of «Убрать» names: harmless, kept.
- **CI:** the app check job of snapshot 5c26f4e hit its 15-minute limit in the int suite with no failing test (unit 263/263); the job is re-run before the next gate.

### Basis

`handoffs/M3IV-20261203-01/step-08b-frontend-dev-words.json` (I1, I2), `step-03d-security-reviewer.json` (PASS), `step-04d-reviewer.json` (finding 1 High, 2-4 Low, the CI note).

## Addition 12 — the app check job's limit, 2026-12-04

The check job of `.github/workflows/app.yml` gets `timeout-minutes: 25` (was 15). Attempt 1 of run 47393654736 was cut at 15 minutes while still passing tests (221 of 261 int tests passed, none failed, the last pass 8.9 s before the cancel); the same tests ran 1.32 times slower than in attempt 2, only the computing-heavy ones slowed (PM-1, CS-1, IS-5), the timer-bound ones kept their time — a slow runner, not a hang. A normal run takes about 13 minutes (52% of 25), a slow one about 17 (68%); 25 still stops a real hang far below GitHub's default. The same reason raised `check.yml` in decisions/0106. The pg job stays at 15. This answers ISS-0162's request for a recorded decision; DOC-UPDATER updates ISS-0162 and the «check 15» line of `docs/design/REQ-108-109-app-skeleton.md` at step 10. The three slowest int tests are the first to look at if the suite nears the limit again.

### Basis

`handoffs/M3IV-20261203-01/step-07b-test-fixer.json` (the per-attempt timing analysis), `step-04e-reviewer.json` (the CI issue); decisions/0106.

## Addition 13 — the gate of the words-round tests (step 06j), 2026-12-04

PASS (CI run 47448683209 all green: unit 274, int 261, pg 45, e2e 22; the check job 12 min 46 s of its 25). Its three Low notes:
- **I1 — a text that starts with a space before the test AI's label:** the ТЗ page's test mark keeps the rule as built: it shows when a text starts with the label exactly; a text the person changed to start with a space is the person's text. One SP-7 row pinning this goes to the next test round (with the step-09 notes).
- **2 — minutes rounded down inside IVW-6 alone** (a row «1 мин 59 с» at 119 s) and **3 — `__miniLang` cleared when a later page world has no language:** optional test hygiene for the same next round; the suite already kills the mutant of 2 by IVW-4.

### Basis

`handoffs/M3IV-20261203-01/step-06j-test-design-validator-words.json`.

## Addition 14 — the fresh reader (step 08d) and the re-walk notes (step 08c), 2026-12-05

The fresh reader (no background, the r- screens only) gave FAIL: the main path is clear, six points need help. With the re-walk's new notes N-1…N-5, ORCH takes these into one FRONTEND-DEV round (step 08e), followed by the re-reads, the tests and a second fresh reader:

- **Approval:** under «Утвердить эту версию» one line says that an approved version can no longer be changed and that work goes on from it. After approval the page says what comes next, honestly for today: the Sai team looks at the ТЗ and tells when the build can start.
- **Version words:** the newest version is marked as the latest; a version that is not approved and not the latest is not called «Черновик» (it is an earlier version); «Черновик» carries a plain hint that the ТЗ is not approved yet and can still be changed.
- **Waiting:** the wait lines add what to expect in plain words (usually up to a minute for a question, a few minutes for the ТЗ; the page can be closed, nothing is lost). The counter «Вопрос N из 15 — не больше» shows only while a question is on screen (N-3).
  *History note (DOC-UPDATER, step 10 of run `M3IV-20261203-01`, 2026-12-06): the counter words of this bullet are superseded by Addition 21 («Вопрос N. Всего будет не больше 15»); the bullet keeps the words of its date.*
- **Item codes:** this replaces the «item codes stay» bullet of Addition 10. The codes (G1, F1.1 …) stay in the data and in the sources' references but are not shown as bare labels to the person: «Убрать функцию F1» becomes «Убрать эту функцию» (the accessible name may keep the item's own title), and the comparison card names the item by its section and title («Функция «Главная страница»»).
- **Sources word:** «Источники» becomes «Откуда взято» on the ТЗ page and in the comparison.
- **Words:** the stage strip says «Опрос» like the button and the page (N-1, ru; en and kk follow their own interview word); «Как проверить, что всё готово» is not printed twice (N-4).
- **Look:** a gap between the reason field's focus ring and its message (N-5).
- **The scripted «Тестовый ИИ» texts** (`app/worker/fixtures/ai/scripted-*.json`) are made coherent: a contact request reaches the owner (no promise that contradicts «без своего сервера»), and the two questions the reader named read plainly. They stay a labelled sample.
- **Kept, with the reason:** the «Тестовый ИИ:» label on every test text and inside the edit fields (REQ-122 labels every fake text; a real AI's text has none); the disclosure word for word (REQ-122); «Хватит — составьте ТЗ» with one label at any time (REQ-122); two late lines (with and without an answer, Addition 10); the author «Команда Sai» on an idea version the platform owner wrote (M2 rule); R-3 and R-8 (the first window at 320 and the empty half of the bar before an answer) as look notes for the owner's side-by-side review.

### Basis

`handoffs/M3IV-20261203-01/step-08d-uat-runner-reader.json` (FAIL, 6 blockers and the minor list), `step-08c-uat-runner.json` (N-1…N-5); decisions/0139, 0140.

## Addition 15 — the second words round (step 08e), 2026-12-05

Taken as built: the waiting hints say what to expect without minute figures («Обычно вопрос готов быстро…», «ТЗ обычно пишется дольше, чем вопрос…»), because the public-text guard of REQ-111 criterion 3 refuses minute words and a figure the system cannot promise would not be honest either (08e I1); the late line at 120 s stays for both waits. en keeps «Sources» (08e I2). The ru Markdown render grew by 189 characters; DOC-UPDATER updates the design's figures (08e I3). The sample «Тестовый ИИ» ТЗ is now one coherent WhatsApp site; its data entity is marked «не хранится».

### Basis

`handoffs/M3IV-20261203-01/step-08e-frontend-dev-words2.json` (issues I1-I9).

## Addition 16 — the re-reads of the second words round (steps 03e, 04f), 2026-12-05

Security PASS. Code FAIL on one Medium: the ТЗ wait's hint says the answers are saved, while «Хватит» can queue a draft with no answer. A short fix (CODE-FIXER, step 05c) picks the ТЗ wait's hint by the number of answers, like the late line (a second key without the saved-answers clause), and shows the draft hint's «можно изменить» only to a person who can edit (a viewer sees only that the ТЗ is not approved yet). Kept: the 4-px mark on the row a source link jumps to (`.rl li.si:target`, 08e I4) — it shows the person where the link took him. The render limit of 40 000 is checked only when a body is made, so a stored version never fails on read, list, approval or comparison; an edit of a ru body stored within 189 code points of the limit is refused with the general message — test stands only, M3IV is not on the site; a message naming the excess and deploying the worker with the server go to the build-handler work.

### Basis

`handoffs/M3IV-20261203-01/step-03e-security-reviewer.json` (PASS, the render note), `step-04f-reviewer.json` (finding 1 Medium, 2-4 Low).

## Addition 17 — the test mark with leading white space (step 06j finding 1), 2026-12-05

A version text that starts with the «Тестовый ИИ:» label after leading white space (« Тестовый ИИ: …», reachable because the edit form keeps edge spaces) still holds text of the test AI, so the test mark shows on that version. `holdsDemoText` compares after `trimStart()`. TEST-DESIGNER (step 06k) makes this one-line change together with the SP-7 row that pins it; the gate 06l checks that nothing else in the product changed.

### Basis

`handoffs/M3IV-20261203-01/step-06j-test-design-validator-words.json` (finding 1, own mutant V23); Addition 10 («every version that still holds text of the test AI»).

## Addition 18 — the gate on the words-round tests (step 06l), 2026-12-05

PASS. Two non-blocking notes go to the release report: SD-3 has no inner run of white space in its title (a mutant that replaces instead of collapsing survives; the same rule is pinned in the edit form by SP-13), and the counter text «из 15» is fixed while the number is capped at `max_questions` (the server always sends 15 today, so no person can see a difference). Both may be closed in a later round.

### Basis

`handoffs/M3IV-20261203-01/step-06l-test-design-validator-words3.json`; CI runs 47465801794 and 47465801987 on the snapshot of b649fe7.

## Addition 19 — the third small words round after the re-walk (step 08f), 2026-12-05

The re-walk closed the six blockers of the first fresh reader. Before the second fresh reader, one small round (FRONTEND-DEV, step 08g) fixes what a person would still stumble on:

- **The wait hint and the late line are not shown together.** Once the late line shows (from 120 s), the usual-time hint («Обычно вопрос готов быстро…», «ТЗ обычно пишется дольше…») is hidden, so the page never says «быстро» next to «задерживается» and never repeats «ничего не потеряется» (08f M-1).
- **«Черновик» is not said twice.** The draft hints drop their leading «Черновик:»; the badge already says it (ru «ТЗ ещё не утверждено, его можно изменить.» / viewer «ТЗ ещё не утверждено.», kk and en alike) (08f M-2).
- **A source that cites an assumption names it by its own text**, cut to a short length, not by its code («предположение A1»); it stays a link to the row (Addition 14: no bare item codes) (08f, blocker 5 remainder). The Markdown export is not changed in this round.
- **The sample ТЗ's data** match the site: messages reach the owner in WhatsApp and the site keeps nothing (08f M-3).
- **The reason field's label** gets the same gap from the field above as the other labels (08f, N-5 remainder).

Kept: the kk badge «Тест ЖИ» beside sample texts that read «Тестовый ИИ» — the badge follows the interface language, the sample texts are the test AI's own ru words with the REQ-122 label; the phone line break inside «Тестовый ИИ:» (a label on narrow screens may wrap).

### Basis

`handoffs/M3IV-20261203-01/step-08f-uat-runner.json` (M-1…M-3, the still-open items); screenshots r2-08 and r2-15 viewed by ORCH.

## Addition 20 — the third words round as built (step 08g), 2026-12-05

Taken as built: the five changes of Addition 19. A new text key names an assumption by its own text cut to 60 characters; the old key stays for the Markdown export. The assumption link in a source line stays inline and may wrap: it is a link inside a line of text, which the target-size rule (WCAG 2.2, 2.5.8) exempts, so the layout check's 44-px and «covered» notes on it (08g I1) are accepted.

### Basis

`handoffs/M3IV-20261203-01/step-08g-frontend-dev-words3.json`; after-shots viewed by ORCH.

## Addition 21 — the second fresh reader (step 08i), 2026-12-05

PASS: an owner understands every screen without help (REQ-122 criterion 13). Of the 14 minors, five cheap word changes go to one last small round (FRONTEND-DEV, step 08j), in ru, kk and en:

- the approval line says who works from the approved version: «После утверждения эту версию нельзя будет изменить. По ней команда Sai будет делать ваш продукт.» (08i m3);
- the late line of the question wait names the question, not «Ответ» (which elsewhere means the person's own answers): «Следующий вопрос задерживается…», and «Первый вопрос задерживается…» before any answer (08i m7);
- the counter reads «Вопрос N. Всего будет не больше 15» (08i m8);
- the comparison page's back link reads «Назад к ТЗ» (08i m12);
- the sample data line says the place once: «Сообщения в WhatsApp — приходят вам» (the badge «не хранится» says the rest) (08h P-1).

Kept, with the reason: the sample items that the idea does not hold and their «из вашей идеи» sources (the sample ignores the idea and is labelled, Addition 14); the «Тестовый ИИ:» label inside answers and edit fields (REQ-122); no time figures (Addition 15); «Обычно вопрос готов быстро» until 120 s (Addition 19); no promise of when the team answers after approval, and no word on who approves for a viewer (nothing the system does today would back it); «предположение» in a source (plain enough with its own text); «Прежняя версия» (it opens and is not offered for approval on screen); the project stage names and the light bottom bar on phones (outside this run's screens; notes for the owner's side-by-side review).

### Basis

`handoffs/M3IV-20261203-01/step-08i-uat-runner-reader2.json`, `step-08h-uat-runner.json` (P-1).

Amendment of Addition 21 (step 08j I1, same day): the page had one late line for both waits, so «Следующий вопрос задерживается» would have shown while the ТЗ is written. The ТЗ wait gets its own late line, the same with or without answers and never claiming saved answers: «ТЗ пишется дольше обычного. Можно подождать или зайти позже — ТЗ появится в проекте.»; the question wait keeps its two lines with the new words.
