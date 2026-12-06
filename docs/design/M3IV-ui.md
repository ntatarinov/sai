# M3IV look — the AI interview, the ТЗ page and the comparison of two versions in the approved v3 look

- **What this is.** The interface description of the three new pages of run `M3IV-20261203-01` (WF-02 step 1, the
  WF-04 lane, step `01g`), written by GUI-DESIGN-ANALYST on 2026-12-03: `interview.html` (REQ-122), `spec.html`
  (REQ-123, with its edit form) and `spec-diff.html` (REQ-123), and the three entry controls they need on
  `project.html`. It is the yardstick of DESIGN-QA-VALIDATOR (WF-04 step 4) and of UAT-RUNNER; the sample is the map.
  No code is written here: class names are the names the pages will carry, values are named, rules are told in words.
- **Requirements.** REQ-122 (the AI interview, its criteria 7, 8 and 12 are about the page) and REQ-123 (the ТЗ, its
  criterion 12 is about the pages). Where a requirement or the code design decides behaviour (what is stored, when a
  request is sent, which element ids exist), this file follows it and cites it as [R REQ-122], [R REQ-123] or
  [R design 4.10] (`docs/design/M3IV-interview-spec.md`, the element contract of section 4.10 and the texts of 4.11).
- **Sample.** `docs/design/samples/picker-v3-approved-2026-10-26/` (README.md, index.html, styles.css, app.js,
  office.js, data.js and eight shots in `shots/`), approved by the owner's «да» on 2026-10-26 (decisions/0083). It has no
  interview, no ТЗ and no comparison; the nearest parts are its question screen (`#/ask/N`), its own-number form of a
  number question, its live ticket, its result screen, its «Мой запрос» steps and its operator board. Section 15 names
  for every screen of this file the sample shot it follows, so the owner can put them side by side.
- **Also the yardstick of the look:** the released public look `docs/design/V1-public-look.md` (sections 6, 7.9 – 7.14,
  7.18 – 7.21, 12) and the M2 pages the owner judged «похоже» (decisions/0140; the screens in
  `docs/uat/M2PROJ-20261124-01-g21/`): the three new pages are pages of the same family and reuse their classes.
- **Precedence.** A recorded decision, the requirement and the code design win over this file; this file wins over
  the sample. Every place where the sample is changed says why.

## 0. How values are marked

| Mark | Meaning |
|---|---|
| [M file:line] | read in the sample file at that line |
| [M shot] | read in a sample shot (`shots/<name>.png`) |
| [S site.css] | an existing rule of `app/public/css/site.css` or `tokens.css` at base `base/M3IV-20261203-01`, used as it is |
| [T] | measured on a trial page `<outside the project>`: the base `tokens.css` and `site.css` byte copies plus only the new rules of section 9.2, static markup of each state with the longest texts of section 13.3, headless Chrome 158 on Windows through playwright-core 1.64.1 (the version `app/package.json` pins), viewports 1470×784, 390×844 and 320×568, light and dark, reduced motion (section 18). A width measured here is a fact of that font, not of every system (AP-158, AP-164): no rule of this file depends on a measured width |
| [C] | computed (contrast: WCAG 2.x relative luminance) |
| [R source] | required by a record: a decision, the requirement, the code design |
| [P] | proposed by this description, with the reason; DESIGN-QA compares it like any other value, the gate may reject it |
| [Q n] | an open question (section 17); the value written is the default used until ORCH answers |

- Sizes are CSS px. `--px` is the pixel unit of the tokens: 2 px below 1000 px wide, 3 px from 1000×640, 4 px from
  1300×700 [S tokens.css].
- Every visible text is a key of `app/public/shared/i18n/texts.js` [R design 4.11]; a Russian word quoted here is the
  ru value of that key. A slot written «‹…›» is a text the pages need and the design's key list does not hold: its
  wording is not decided here (section 13.2, [Q 1]).

## 1. Frame of the three pages

The frame of every M2 page, as `project.html` [R design 4.10 «Common»; S site.css]:

1. `a.skip` to `#main`.
2. `header.bar`: the brand link (tile «S», «Sai»), the language buttons (RU, ҚАЗ only in the local build, EN), the
   theme button with its label (the label hidden below 760).
3. `p.testmode#test-mode` with its orange square and the key `test_mode`.
4. `main#main.panel` (background `--paper`), holding `div.wrap` (max 1240, gutter 20; 14 below 760; 12 at 360 and
   below).
5. `footer`: `p.disclosure` with `#ai-disclosure` (`ai_disclosure`), `p.disclosure#m2-footer` (`m2_footer`), `nav` with
   «Главная» (`nav_landing`).

**No stage scene on these pages** [P, R decisions/0143 О9]: the stage of the landing serves only the pages
«landing», «how» and «demo» (the closed list `PAGES` of `app/public/office/stage-scene.js`), and no file under
`app/public/office` may change in this run. The M2 pages the owner judged «похоже» have no stage either. The analyst
is shown by its avatar in the speaker of the question (4.3), drawn by the existing `drawAvatars` of `js/dom.js` from
the unchanged office drawing code — the case decisions/0143 О9 allows («the analyst figure drawn without changing any
file under app/public/office»).

**Signed out** [R design 4.10]: the panel shows the sign-in gate exactly as `project.html`: `div.wrap.ask-wrap >
div.ask > div.msg#gate` with `auth_err_auth_required` («Войдите, чтобы продолжить.») and the link `auth_to_login`;
nothing else of the page is shown.

**Page titles** (`<title>`) [P]: `iv_title` + « — Sai» on `interview.html`; `spec_title` + « — Sai» on `spec.html` and
`spec-diff.html` («Техническое задание (ТЗ) — Sai»).

## 2. Where each visible part takes its data

| Part | Source | Notes |
|---|---|---|
| every interface text | `texts.js` key → `{ru, kk, en}` [R design 4.11] | 13 lists the keys |
| the question, its 2 – 4 options, the answers, the counts, the waiting state | `GET /api/projects/:id/interview` (I1) `InterviewRead`: `questions[]`, `open`, `question_count`, `max_questions`, `job`, `draft`, `status`, `end_reason`, `spec_version` [R design 4.6.1] | polled every 2 s while `job` or `draft` is queued or leased [R design 4.10] |
| the seconds of «Аналитик думает…» and «Аналитик пишет ТЗ…» | `job.waiting_since` / `draft.waiting_since` and the browser clock, `waitingState` [R design 4.5.6] | the count does not restart on a reload [R REQ-122 c7] |
| the test-AI mark | `questions[].demo` (interview), `VersionRow.demo` (ТЗ) [R design 4.6.1] | the label «Тестовый ИИ: » inside a question or a ТЗ text is part of the text itself [R REQ-122] |
| the ТЗ: title, summary, eleven sections, ids, sources | `GET /api/projects/:id/specs/:v` (T2) `body` [R design 4.6.1, 4.5.3] | the source labels are built from `source_refs` by the keys `spec_src_*` [R design 4.5.4] |
| the versions, their status, author, reason, time | `GET /api/projects/:id/specs` (T1) `SpecList.versions[]`, `approved_version`, `stage` [R design 4.6.1] | times in the KZ format of `shared/format/kz.js` (as M2) |
| the comparison | `GET /api/projects/:id/specs/:v/diff/:from` (T3) `{from, to, reason, items}` [R design 4.6.1, 4.5.5] | |
| who may press what | the member role of `me()` and the stage [R design 4.10] | a viewer never sees a write control |
| the analyst figure | the person of desk 2 («Аналитик», `role_2`) of the stage, 24×26 logical, drawn by `drawAvatars` [S js/dom.js] | no personal name (as V1 7.9) |

Nothing on these pages is invented: every line comes from an answer of the server, a key, or the reader's own input.

## 3. Inventory of the sample for these pages

Marks: **C** «переносится», **CC** «переносится с изменением» (the change named), **N** «не переносится» (the reason
named). `S<n>` are the numbers of `docs/design/V1-public-look.md` section 3 where the part was already inventoried;
`I<n>` are new here.

| # | Sample part | Where | Mark | In these pages |
|---|---|---|---|---|
| S1, S2, S4, S9 | skip link, header bar, main panel, live region | index.html; styles.css:20-48, 77-78 | C (as released) | 1 |
| S3 | the stage band with the office | index.html:21-23; office.js | N | 1: no file of `app/public/office` may change (decisions/0143 О9); the analyst figure is the speaker's avatar instead |
| S5 | footer «Работает на платформе Sai» | app.js:98 | CC (as released) | 1: the AI disclosure and the M2 footer line |
| S19 | the question panel with the pixel tail | styles.css:115-118 | CC | 4.2: the tail stays at its default place (`--tx` 120 px), as on the M2 pages: there is no desk on the screen to point at |
| S20 | speaker: avatar, name, role | app.js:202; styles.css:120-124 | CC | 4.3: the analyst's avatar, the title «Аналитик» and the stage word of desk 2, no name |
| S21 | the question title h2 | app.js:203 | C | 4.3: the AI's question text |
| S22 | progress pips and «Вопрос {i} из {n}» | app.js:204; styles.css:125-130 | CC | 4.3: the words «Вопрос {n} из 15 — не больше» stay; the pips go: the number of questions is not known before the end (the AI stops when it has enough, at most 15), so a row of n squares would promise questions that may never come; and 15 squares (236 px) do not fit beside the question at 760 – 1000 px nor at 320 px |
| S23 | «‹ Назад» | app.js:205 | N | an answer is final: the server stores it in an insert-only table and asks the next question from it [R REQ-122, design 4.2] |
| S24 | one-tap answer cards with key hint, icon, label, pressed mark | app.js:194-198; styles.css:132-141 | CC | 4.4: label and pressed mark stay; no icon (the AI gives no object, as V1 S56); no key hint «1»…«4» (no digit keys, 11) |
| S25 | the own-number form of a number question («Своё число», field, «ОК») | app.js:199, 212; styles.css:140-143 | CC | 4.5: «Свой ответ» opens the same in-grid form, with a text area of up to 2 000 signs and «Отправить ответ» |
| S26 | «Не знаю» card with the sub-line | app.js:200 | CC | 4.4: the card stays, no sub-line (V1 section 4 item 7) |
| S27 | the live ticket: price, effort, fit, precision, lines, «Хватит, покажите результат»; on a phone a bottom bar with a sheet | app.js:216-228; styles.css:150-175, 311-323 | CC | 4.6: the bar keeps its place, its cream look and its orange button «Хватит — составьте ТЗ»; its left side holds «‹answers› · k» as a link to the list of answers; no price, effort, fit, pips, chips, toggle or sheet |
| S28 | the answer reaction (busy pose, bubble, courier, next question after 480 ms) | app.js:229-246 | CC | 4.7: the speech bubble of the sample is the shape of the honest waiting line; the next question comes when the server has it, never after a fixed time |
| S29 | result h2 and sub-line | app.js:261 | CC | 5.2: the eyebrow «Техническое задание (ТЗ)», the ТЗ title, the status line |
| S30 | the result receipt | app.js:262; styles.css:181-184 | CC | 5.2: the receipt holds the «Кратко» part (the summary) with the version date; no price, effort, fit |
| S31 | the request form in the right column | app.js:263-269; styles.css:194-198 | CC | 5.3: the right column holds the approval and the edit button in the same card look, and the list of versions |
| S33 | «Что входит» list rows | styles.css:185-191 | CC | 5.4: every ТЗ section is such a list; the right column of days is not used |
| S35 | «Мой запрос»: big stage title, four steps done/now/wait, private link | app.js:323-341; shot stock-1470-light-10-my-3 | N | the project page already shows the stage (M2); no private link exists |
| S37 | the operator board: request cards with a mono code, a time, a title, lines | app.js:343-374; shots agency-*-12-board | CC | 7.3: only the card shape — a mono code line, a mark on the right, the lines — for one change of the comparison; no counters, tabs, leads or phone numbers |
| S54 | the stamp «ГОТОВО» | office.js:415; styles.css:73-74; shot stock-1470-light-06-result | CC | 5.3: a still stamp «Утверждено» beside the approval sentence, in `--err` on the card (contrast in 9.3), no slam; it is a real state here (an approval row exists), not a decoration of the scene |
| S64 | keyboard: digits, 0, Backspace, arrows, Shift+Enter | app.js:391-403 | N | 11: Tab, Shift+Tab, Enter and Space only [R REQ-122 c12]; a digit key would send a final answer by accident, and the own-answer field takes typing |
| I1 | the sample's question shows its options with fixed short labels | data.js | CC | 4.4: AI options are up to 80 signs; the label wraps at spaces and inside a long word, never cut |
| I2 | — (no disclosure in the sample) | — | new | 4.1: the AI disclosure above the questions [R REQ-122] |
| I3 | — (no test mark in the sample) | — | new | 4.1, 5.2: the test-AI mark [R REQ-122 c8, design 4.10] |
| I4 | — (no error state of a question) | — | new | 4.8: the message block of V1 7.18 |
| I5 | — (no edit of a result) | — | new | 6: the edit form in the M2 form look (the idea edit of `project.html`) |

The two invented tenants, their staff names, prices, leads, phone numbers and the snapshot with a local path (V1
section 4) stay out, as on every Sai page.

## 4. `interview.html` — the interview

### 4.1 Areas and their order

The page is one column inside `div.wrap.ask-wrap`; the panel `main#main.panel` carries the class `v-ask`, so the bar of
4.6 behaves as the demo's bar below 760 (sticky to the bottom, [S site.css «.panel.v-ask»]).

| # | Area | Element (contract id) | Shown when |
|---|---|---|---|
| A | the question panel `div.ask` (paper, pixel frame, tail) | — | the interview read answered and the reader is signed in |
| A1 | AI disclosure | `p.disclosure#iv-disclosure` (`iv_disclosure`) | always, first line of the panel, in every state [R REQ-122 c8] |
| A2 | test-AI mark | `p.tag#iv-test-ai` (`iv_test_ai`) | a stored question is demo [R design 4.10] |
| A3 | head of the question | `div.ask-h.iv-h`: the speaker, `h2#iv-question` or the bubble `#iv-wait` / `#iv-draft-wait`, `#iv-progress` | always (4.3) |
| A4 | late line | `p.msg-text#iv-late` (`iv_late`) | a waiting count is 120 s or more |
| A5 | page error | `div.msg` with `span.lbl` (`auth_label_error`) and `p.msg-text#err` (role alert) | a request of the page failed (10) |
| A6 | question error | `div.msg#iv-error` with `#iv-retry` | the newest question job failed |
| A7 | answer cards | `div.cards#iv-options` (role group, its name the question text): `button.card.iv-option` × 2 – 4, `button.card.dk#iv-own` or `form.card-own#iv-own-form`, `button.card.dk#iv-dont-know` | a question is open |
| A8 | draft error | `div.msg#iv-draft-error` with `#iv-draft-retry` | the draft failed |
| B | the bar `div.ticket.iv-bar#ticket` | the link to the answers, `button.btn.enough#iv-finish` | the interview is active |
| C | the answers | `section.r-lines.iv-hist#iv-history` | at least one answer is stored |

Why this order [P]: the person's main act on this screen is to answer the open question with one tap (REQ-122), so the
question and its cards are the first thing under the disclosure; the way out («Хватит — составьте ТЗ») stands where the
sample has its «Хватит, покажите результат»; the answers given are below, for reading back.

**A1 — AI disclosure** [P; R its text and its place, REQ-122]: the class `disclosure` of the footer with its two-colour
square `span.sq2`, inside the panel: a flex row, items at the top, gap 8, no minimum height, 14 px / 1.35, weight 700,
colour `--ink`; the square's top offset centres it on the first line; under the row a 2 px dashed rule in `--ink2` at
35 % (the rule of the result lists, V1 7.14), padding-bottom 10, margin-bottom 12. One line at 1470 [T]; three lines at
390 and four at 320 [T].

**A2 — test-AI mark** (new element, 9.2 N2) [P]: a block that fits its text (max 100 % of the panel), padding 4 × 10,
13 px / 1.35, weight 800, colour `--ink`, a 2 px inset edge in `--ink2`, an orange 12 px square (`--btn`, 2 px ring
`--ink`) before the text as in the test-mode strip; margin-bottom 12; it wraps at spaces (two lines at 390 and 320 [T]).

### 4.2 The question panel

The panel of V1 7.9 as released [S site.css «.ask»]: background `--paper`, the pixel frame (four `--px` edges in `--ink`
and the drop in `--shadow`), padding 12 × 20 × 16 (12 × 12 × 14 below 760), margin-top `5·--px`, the stepped tail of
`10·--px` × `5·--px` on the top edge at `--tx` = 120 px (its default; the page never sets `--tx`).

### 4.3 The head (`div.ask-h.iv-h`)

| Window | Placement [P; 9.2 N3] |
|---|---|
| 760 px and wider | one row of three columns «auto · the rest · auto», gap 4 × 20, centred: the speaker; the question `h2#iv-question` (or the bubble); the progress `#iv-progress` |
| below 760 | three rows over the full width: 1 the speaker; 2 the question (or the bubble); 3 the progress, at the left |

- **Speaker** `div.spk` [S site.css; V1 7.9]: `canvas[data-avatar="2"]` 24×26 drawn at 2 CSS px (48×52), gap 12, then
  `div.who`: `b` = `role_2` «Аналитик» (17 / 900), `span` = `stage_2` «Готовим документацию» (13, `--ink2`) [P: the
  demo's rule «title = the role of the asking desk, sub = its stage word»; the analyst asks every question]. There is
  no «‹ Назад», so the speaker never needs its own row and the measuring of the demo (`fitSpeaker`) is not used.
- **Question** `h2#iv-question` [S site.css «.ask h2»]: clamp(22, 2.2vw, 30) px, weight 900, line-height 1.15,
  balanced; 20 px below 760; it breaks inside a long word when nothing else fits; `tabindex="-1"` and no focus ring
  (the focus target after a new question, 11). The text is the AI's text as stored, the «Тестовый ИИ: » prefix included.
- **Progress** `#iv-progress` [S site.css «.pt»]: one text `span.pt`, `iv_progress` «Вопрос {n} из 15 — не больше»,
  13 px / weight 800, `--ink2`, no wrap; n = the number of the question shown or awaited (`open`, or `question_count +
  1` while a question is awaited). 193.8 px wide at n = 15 in ru [T]. No pips (S22).
  *History note (DOC-UPDATER, step 10 of run `M3IV-20261203-01`, 2026-12-06): superseded, the line above keeps the words of its date. The built counter reads «Вопрос {n}. Всего будет не больше 15» (decisions/0146 Addition 21) and shows only while a question is on screen (Addition 14, N-3; test IVW-11); the width figure was measured on the old words.*
- **The bubble** (the waiting line, 4.7) takes the question's place: column 2 at 760 and wider, row 2 below.

### 4.4 Answer cards (`div.cards#iv-options`)

The grid of V1 7.10 [S site.css «.cards», «.card»]: `repeat(auto-fit, minmax(150px, 1fr))`, gap 16; below 760 two
columns, gap 12. Order in the DOM and on the screen: the option cards in the AI's order, then «Свой ответ», then
«Не знаю» [M app.js:194-200: the own form stands before «Не знаю»].

- **Option card** `button.card.iv-option`: `--card` with the pixel frame, min-height 104 (94 below 760; 88 below 760
  when the window is also at most 640 px high [S site.css «@media (max-height: 640px) and (max-width: 759px)»]), padding
  8 × 10 × 10 (4 × 6 × 8 below 760), a column centred both ways; one `span.cl` with the option text, 17 / 900 (15 below
  760, 14 at 360 and below), balanced, wrapped at spaces and, for a word longer than the card, inside the word (9.2
  N5); never cut. An option of 85 signs takes 7 lines at 1470 and 6 at 390 [T]; the cards of a row take the
  height of the tallest. No key hint, no icon.
- **«Свой ответ»** `button.card.dk#iv-own` (`iv_own`) and **«Не знаю»** `button.card.dk#iv-dont-know`
  (`iv_dont_know`): the «Не знаю» look of V1 7.10 — transparent fill, `--ink2` edge, label 16 / 900; below 760 each
  spans both columns as a row 48 high [S site.css «.card.dk»].
- **States of a card**: default; hover (edge `--acct`, up by `--px`); focus ring (11); **sending** — the card tapped
  shows `aria-pressed="true"` (fill `--btn` at 16 % over `--card`, edge `--acct`, the orange 14 px square at the top
  right [S site.css]) and every answer control of the panel is `disabled` until the answer of `POST …/answer` (I3); a
  second tap does nothing [R design 4.10: one tap sends I3 at once, no «Далее»]. After a success the page reads I1 and
  shows the waiting state; after a refusal the cards are enabled again with no card pressed (10).
- At 1470 a question with 4 options shows six cards in one row, about 175 px each [T]; with 2 options four cards.

### 4.5 The own answer (`form.card-own#iv-own-form`)

The sample's own-number form [M styles.css:140-143; app.js:199] made a text form (9.2 N6) [P]:

- A tap on «Свой ответ» hides `#iv-own` and shows the form in its place; the form spans the whole row of the grid at
  every width; the focus goes to the text area. The option cards and «Не знаю» stay usable: tapping one sends that
  answer and drops the form.
- Look: `--card` with the pixel frame, padding 10 × 12 × 12, a column with gap 6:
  1. `label[for=iv-own-text]` = `iv_own` «Свой ответ», 13 / 800, `--ink2`;
  2. `textarea.fld#iv-own-text`: the M2 field [S site.css «.fld»: full width, `--px` edge in `--ink`, square corners,
     `--card`, padding 10 × 12], 3 rows, min-height 96, resizable vertically, required, empty on opening;
  3. `p.fld-err#iv-own-err` (hidden unless an error): 14 / 800, `--err`, referenced by `aria-describedby` of the field;
  4. `div.ownrow`: at the left `span.fine.num#iv-own-count` «{used} / 2000» (14, `--ink2`, tabular figures; used =
     code points of the text) — the limit shown [R design 4.10]; at the right `button.btn.small#iv-own-send`
     (`iv_own_send` «Отправить ответ»); the row wraps the button under the count where it does not fit.
- **Input error** [R design 4.10, 5]: the page checks the text with `answerFinding` before sending; a refusal (empty,
  only spaces, over 2 000, a forbidden sign, or a text whose JSON form passes 8 002 bytes — the rule `bytes` of
  design 4.5.6, C17) and a 422 `bad_answer` of the server show the same: the field gets
  `aria-invalid="true"` and its edge turns `--err`, `#iv-own-err` shows `auth_err_bad_answer` («Ответ не подходит:
  выберите вариант или напишите свой текст.»), the count turns `--err` when over 2 000, the focus stays in the field;
  nothing is sent on a local refusal.
- Measured with the error shown: 1144 × 231 at 1470, 330 × 247 at 390, 264 × 268 at 320 [T].

### 4.6 The bar (`div.ticket.iv-bar#ticket`)

The live ticket of V1 7.11 [S site.css «.ticket», «.enough»], kept with only two parts (9.2 N7):

- **Wide (760 and wider)**: under the panel, margin-top 18, `--rc` fill, `--rcink` text, the pixel frame, the two side
  notches; grid «the rest · auto», one row, gap 8 × 26, padding 10 × 22 × 12. Left: `a.lnk` to `#iv-history` with
  «‹answers› · k» (k = the number of stored answers; colour `--rclink`, hover `--rcink`), shown from the first answer
  [Q 1 for the word]. Right: `button.btn.enough#iv-finish` = `iv_finish` «Хватит — составьте ТЗ», min-height 56, on
  row 1 (227 × 56 at 1470 [T]). From 760 to 1000 the button takes its own second row over the full width [S site.css].
- **Below 760**: sticky to the bottom of the window inside the question wrap, full width, padding 8 × 12 plus the safe
  area, a `--px` top edge in `--ink`, no notches [S site.css]; the link at the left, the button at the right (max-width
  150, min-height 56, 14 px, margin 4): 80 px high at 390 and 320 [T]. The page keeps the scroll padding of 90 px
  under a focused control [S site.css «html:has(#ticket)»], so a focused card is never under the bar.
- «Хватит — составьте ТЗ» is shown in every state while the interview is `active` (question, sending, waiting, late,
  error) [R design 4.10]; a press sends I4 at once (no confirmation) and disables the button until the answer.
- The bar is hidden when the interview is done and for a viewer.

### 4.7 Waiting honestly (`#iv-wait`, `#iv-draft-wait`, `#iv-late`)

The sample's speech bubble («Считаю позиции…», shots *-05-ask5) as the shape of a real state (9.2 N4) [P; R REQ-122
c7]:

- `p.bubble#iv-wait` = `iv_wait` «Аналитик думает… {n} с» while no question is open and `job.state` is `queued` or
  `leased`; `p.bubble#iv-draft-wait` = `iv_draft_wait` «Аналитик пишет ТЗ… {n} с» while `draft.state` is `queued` or
  `leased`. n = the whole seconds since `waiting_since` (`waitingState`), redrawn every second.
- Look: a block that fits its text, `--card` fill, `--ink` text, the pixel frame with its drop, padding 8 × 14, 18 / 800,
  line-height 1.25, tabular figures; 246 × 38.5 at 1470 and at 390 [T]. It stands in the place of the question (4.3);
  the cards, «Свой ответ» and «Не знаю» are hidden while it shows.
- `role="status"` on the bubble [R design 4.10]; the page announces only its first appearance, not each second (the
  number lives in a child the live region ignores) [P, a question of 17 Q 6].
- **Late**: at 120 s and later `p.msg-text#iv-late` = `iv_late` («Ответ задерживается. Ваши ответы сохранены — можно
  подождать или зайти позже.», 16, `--ink2`) under the head; the bubble keeps counting [R REQ-122 c7].
  *History note (DOC-UPDATER, step 10 of run `M3IV-20261203-01`, 2026-12-06): superseded words. The question wait shows `iv_late` «Следующий вопрос задерживается. Можно подождать или зайти позже — ничего не потеряется.» and, before the first question, `iv_late_first` «Первый вопрос задерживается. …»; the ТЗ wait has its own late line `iv_draft_late` «ТЗ пишется дольше обычного. Можно подождать или зайти позже — ТЗ появится в проекте.» (decisions/0146 Addition 21 and its amendment); once a late line shows, the usual-time hint is hidden (Addition 19).*
- The progress shows the awaited question «Вопрос {n} из 15 — не больше» while `#iv-wait` shows; it is hidden while
  `#iv-draft-wait` shows (the interview is over).
  *History note (DOC-UPDATER, step 10 of run `M3IV-20261203-01`, 2026-12-06): superseded. The counter is hidden while a question is awaited too: it shows only while a question is on screen (decisions/0146 Addition 14, N-3; test IVW-11), with the words of Addition 21.*

### 4.8 Errors of the AI (`#iv-error`, `#iv-draft-error`)

The message block of V1 7.18 on `--paper` [S site.css «.msg»]: `span.lbl` = `auth_label_error` «Не получилось» in
`--err` (12 / 800, upper case), `p.msg-text` (16, `--ink2`), `div.msg-acts` with `button.btn` «Повторить».

- `#iv-error`: `iv_failed` «Аналитик не смог подготовить вопрос. Ничего не потеряно.» and `#iv-retry` (`iv_retry`)
  when the newest question job is `failed` [R design 4.6.1]. It stands under the head, where the cards stand; the
  speaker and the progress stay; the bar stays (the reader may end the interview instead).
- `#iv-draft-error`: `iv_draft_failed` «Аналитик не смог написать ТЗ. Ваши ответы сохранены.» and `#iv-draft-retry`
  (`iv_retry`) when the draft failed.
- A press disables the button until the answer; on success the bubble shows again.

### 4.9 The answers (`section.r-lines.iv-hist#iv-history`)

The list look of V1 7.14 [S site.css «.r-lines», «.rl»] (9.2 N8): margin-top 22 under the bar (in the flow, so below
760 it comes after the sticky bar); `h3` «‹answers›» (18 / 900, margin 6 × 0 × 8) [Q 1]; `ol.rl`, one `li` per stored
answer in question order: `span.rn` with `small` «{n}. ‹question text›» (14 / 1.3, `--ink2`) over `span.pre` = the
answer as stored (the option text, `DONT_KNOW` «Не знаю», or the own text with its line breaks kept), 16 / 700,
`--ink`, wrapped at spaces and inside long words; a 2 px dashed rule under each row, padding 12 × 0. No control.
Hidden while no answer exists.

### 4.10 Sizes in the three windows [T: no element wider than the window in all 42 interview states of section 18]

| Window | What is seen first (first screen, light) |
|---|---|
| 1470×784 | the disclosure line, the mark, the head in one row, the six cards in one row, the bar with the button; the answers start at the bottom edge (shot `interview-q`) |
| 390×844 | the disclosure (3 lines), the mark (2 lines), the speaker, the question, the progress, the first two rows of cards; the bar fixed at the bottom (80 px); «Свой ответ» and «Не знаю» one scroll below |
| 320×568 | the disclosure (4 lines), the mark, the speaker and the start of the question; the bar at the bottom; the cards one scroll below. The header hides the brand tile and the theme label at 360 and below [S site.css] |

Dark theme: the same layout; only the tokens change (the bar stays cream `--rc` as in the sample's dark shot).

## 5. `spec.html` — the ТЗ

### 5.1 Layout (9.2 N9)

The result screen of the sample [M shot stock-1470-light-06-result; S site.css «.res»] made a grid
`div.wrap.spec-res` with two areas:

| Window | Placement |
|---|---|
| wider than 1000 | two columns «the rest · 430 px», gap 22 × 40, items at the top: left the summary area (5.2) and under it the sections (5.4); right the side column (5.3) over both rows |
| 1000 and narrower | one column: the summary area, the side column, the sections |

Why the side column comes before the sections on a phone [P]: what the owner does on this page is to read the newest
version and approve it or correct it; the actions and the versions stay near the top, the long sections follow.

### 5.2 Summary area (`div.r-sum`)

In order:

1. `p.eyebrow` = `spec_title` «Техническое задание (ТЗ)» (13 / 800, upper case, letter-spacing .08em, `--acct`) [S].
2. `h1#spec-h` = `body.title`, in the size of the sample's result h2: clamp(22, 2.6vw, 32) px, weight 900,
   line-height 1.15, balanced, wrapped inside long words (9.2 N9).
3. `p.sub#spec-status` [R design 4.10]: the status mark `span.stat` — `spec_status_proposed` «Предложено» (outline in
   `--ink2`) or `spec_status_approved` «Утверждено» (`.stat.on`: fill `--btn`, text `--onbtn`) [S site.css «.stat»];
   then « · » `prj_version` «Версия {n}» « · » the author («Аналитик» = `role_2` for an AI version [Q 1], the person's
   name for an edit) and the time; 16, `--ink2`.
4. `p.tag#spec-test-ai` (A2's look; `iv_test_ai`) when the version is demo.
5. `div.msg` with `span.lbl` and `p.msg-text#err` (role alert), hidden until an error (10).
6. `article.receipt#spec-sec-summary`: the receipt of V1 7.12 [S site.css]: `--rc` fill, `--rcink` text, pixel frame,
   padding 16 × 20 × 20 (14 below 760), margin-top 22; `header.rc-h`: left `spec_sec_summary` «Кратко», right the date
   of the version (`dd.mm.yyyy`), 12 mono, upper case, `--rc2`, dashed `--rcline` rule; body `p.rc-text.pre` = `body.summary`
   (16 / 1.45, line breaks kept). It is the one section that stands out, as the sample's receipt does.

### 5.3 Side column (`div.r-side`, gap 22)

**The action card** `section.idea#spec-actions` [S site.css «.idea»: `--card`, pixel frame, padding 20 × 22 (16 × 14
below 760), a column with gap 6]. Shown when one of its parts is shown; its parts in order:

- `div.check` with `input#spec-confirm-blocking` (24 × 24) and its label `spec_confirm_blocking` «Я понимаю, что
  открытые вопросы ещё не решены» (800) [S site.css «.check»] — only when the viewed version is the newest, the stage is
  `spec`, the reader is the org owner, and an open question has `blocking: true` [R design 4.10]. Unticked on opening.
- `button.btn.big#spec-approve` = `spec_approve` «Утвердить эту версию» (min-height 64, 20 px; 60 high and the full
  width below 760; 370 × 64 at 1470 [T]) — org owner, newest, stage `spec` [R design 4.10].
- `button.btn.ghost#spec-edit` = `spec_edit` «Редактировать», full width of the card — a write role, newest, stage
  `spec` [R design 4.10].
- After the approval [R REQ-123 c7]: `span.stamp` (`spec_status_approved`, aria-hidden, 9.2 N11: 20 / 900, upper case,
  letter-spacing .06em, `--err` text, a 3 px inset edge in `--err`, padding 4 × 12, turned −3°, the sample's stamp
  still) then `p.msg-title#spec-approved` = `spec_approved` «ТЗ утверждено. Эту версию больше нельзя изменить.»
  (18 / 800); no edit and no approve control anywhere.
- A viewer, a member on a version that is not the newest, and every reader at another stage see no write control
  (ISS-0166).

**The versions** `section.info` [S site.css «.info»: `--card`, pixel frame, padding 20 × 22] holding `ul.rows#spec-versions`
[S site.css «.rows»: rows with a 2 px `--ink2` top rule, padding 10 × 0, wrapping, gap 2 × 12]. One `li` per version,
oldest first, each: `b` «Версия {n}» (`prj_version`) — a link `a.lnk` to `spec.html?id=…&v=n` for every version but
the one viewed; the viewed one is plain bold with `aria-current="true"` and an underline 3 px in `--acc2` (the current
step of the M2 stage strip, 9.2 N12); `span.stat` with its status; `span.fine.num` author and time; for an edit a
`div.fact.grow` with `span.lbl` `spec_reason` «Почему изменено» and the reason; for every version from 2 on `a.lnk`
`spec_compare` «Сравнить с предыдущей версией» to `spec-diff.html?id=…&from={n−1}&to={n}` [R design 4.10]. The list
has no heading of its own [Q 1]. It grows with no inner scroll.

### 5.4 The sections (`div.r-lines#spec-body`)

The ten sections after the summary, in body order, each `section#spec-sec-<name>` (`goals`, `users_roles`,
`features`, `screens`, `data`, `constraints`, `out_of_scope`, `assumptions`, `open_questions`, `acceptance_criteria`)
[R design 4.10]: `h3` = `spec_sec_*` (18 / 900, margin 6 × 0 × 8; 22 between sections) [S «.r-lines»], then `ul.rl`
with one `li.si#spec-<id>` per item (9.2 N10): a column, gap 6, the dashed rule and padding of the list look, wrapped
inside long words.

Inside an item, in order:

1. `span.rn > b`: `span.sid` with the id («G1», «F3», 14 / 900 mono, `--acct`, margin-right 8) and the main text
   (16 / 900): goal text; role name; feature title; screen title; data entity; constraint text; the «Не входит» text;
   assumption text; open question; acceptance criterion. After it, where the section has one, a mark `span.stat` —
   the priority (`spec_prio_*`: «обязательно», «желательно», «можно отложить»), the storage (`spec_store_*`), or for a
   blocking open question `span.stat.warn` `spec_blocking` «мешает утверждению» (text and 2 px edge in `--err`, 9.2 N10).
2. `small` (15, `--ink2`) for the second text: role needs, feature description, screen purpose.
3. `ol.si-sub` (padding-left 16, plain lines with no rule, 15 px) for the sub-entries with their ids: feature
   acceptance «F1.1…», screen elements «S1.1…», data fields «D1.1…», question options «Q1.1…» (ids 13 px mono).
4. `p.fact` with `span.lbl` (12 / 800 upper case, `--acct`) and its text for: assumptions `spec_md_why` «Почему:»;
   open questions `spec_md_matters` «Почему важно:».
5. `p.fact.spec-src` [R design 4.10 `.spec-src`; R REQ-123 «a plain source next to each goal, role, feature, screen
   and limit»]: `span.lbl` `spec_md_sources` «Источники:» then the labels joined by «; », 14 px, `--ink`:
   `spec_src_idea` «из вашей идеи, версия {n}», `spec_src_turn` «из ответа на вопрос {n}», `spec_src_edit` «из вашей
   правки, версия {n}», `spec_src_assumption` «допущение {n}» — the last one an inline link `a.lnk` to `#spec-A{n}`
   (inline: no minimum height, no padding, so the line keeps its height) [R design 4.10 «assumptions linked by id»].
   Goals, roles, features, screens and constraints always have it (the validator demands a source); the other
   sections have none.
   *History note (DOC-UPDATER, step 10 of run `M3IV-20261203-01`, 2026-12-06): superseded words. The label reads «Откуда взято:» (decisions/0146 Addition 14), and the inline assumption link names the assumption by its own text cut to 60 characters, key `spec_src_assumption_text` «предположение «{n}»» (Additions 19 and 20); `spec_src_assumption` («предположение {n}» at the release) stays for the Markdown export (step 04i finding 2).*

Why this reads for a person who is not a programmer [P]: every item says in words where it came from, next to it,
with the same words the render uses; the ids are small and coloured, so the eye reads the text first.

An empty section (a count of 0 is allowed for data, limits, «Не входит», assumptions, open questions, criteria) keeps
its heading and shows one row «—» in `--ink2` [P; Q 1].

### 5.5 Sizes [T: no element wider than the window in all 12 states of section 18]

| Window | What is seen first |
|---|---|
| 1470×784 | eyebrow, title, status, mark, the «Кратко» receipt and the first section at the left; the action card and the versions at the right |
| 390×844 | eyebrow, title (3 lines), status, mark, the receipt; the action card under it |
| 320×568 | eyebrow, title (3 lines), status (2 lines), mark (2 lines), the receipt; the action card one scroll below |

## 6. The edit form of `spec.html` (`form#spec-form`)

[R design 4.10] «Редактировать» hides the action card and `#spec-body` and shows `form#spec-form` in the place of the
sections (the summary area and the versions stay). The look is the M2 idea edit of `project.html`, which the owner
judged «похоже» (screen 2 of `docs/uat/M2PROJ-20261124-01-g21/`), with fieldsets (9.2 N13):

- **One `fieldset.spec-fs` per section**, in body order, the first for «Кратко» (title and summary): no border, its
  `legend` the section heading (18 / 900, margin 6 × 0 × 8).
- **One `fieldset.spec-item` per item** [R design 4.10]: 2 px solid `--ink2` edge, `--card` fill, padding 10 × 12 × 12,
  margin-bottom 12; `legend` the item id (14 / 900 mono, `--acct`, padding 0 × 6); at the right of the first row
  `button.lnk` `spec_remove` «Убрать» (48 high, `--acct`).
- **Fields**: each text of the item has `label` (14 / 800, margin 0 × 0 × 4; «‹field label›» [Q 1]) and a field of the
  M2 look [S «.fld»]: `input.fld` for texts of up to 120 signs (titles, names, entity, field, option, element),
  `textarea.fld` (min-height 96, 3 rows) for longer texts; a list (acceptance, elements, fields, options, «Не входит»,
  criteria) is one `textarea.fld` with one entry per line [R design 4.10] and the hint «‹one entry per line›» under its
  label [Q 1]. Each field is prefilled with the version's value. The enum values (priority, storage, blocking) are the
  M2 tap groups `div.opts[role=radiogroup] > button.opt[aria-checked]` [S site.css «.opts»] with the render labels as
  their texts. 8 between fields.
- **Sources** of an item are shown read-only under its fields as in 5.4 (the page adds «из вашей правки» itself on
  save [R design 4.10]).
- **«Добавить»** at the end of each section that can grow: `button.btn.small.ghost` `spec_add` «Добавить»; a new item
  takes the next free id and its fields are empty; the focus goes to its first field.
- **The reason** after the last section: `label` `spec_reason` «Почему изменено» (800), `textarea.fld#spec-reason`
  (rows 3, required, empty), `span.fine.num` «{used} / 2000» under it [R design 4.10 «the limits shown»].
- **Save** `button.btn#spec-save` = `spec_save` «Сохранить новую версию», then `div.msg-acts`. Disabled while the
  request runs.
- **Errors**: a local refusal (`validateSpec`, an empty reason) or a refusal of the server (`spec_invalid`,
  `bad_body`, `spec_unchanged`, `not_newest`) marks the named field `aria-invalid="true"` with its edge in `--err`, puts
  the focus on it, and `#err` (5.2) shows `auth_err_<code>`; for a refusal with no field (`not_newest`,
  `spec_unchanged`) the focus goes to `#err`, which is scrolled into view.
- The form at 320: every fieldset is the full width less the gutter; the tap groups wrap [T for one item; S].

## 7. `spec-diff.html` — the comparison

### 7.1 Layout

`div.wrap.dpage` on `--paper`, one column at every width [P]:

1. `p.eyebrow` `spec_title`.
2. `h1` «Версия {from} → Версия {to}» (`prj_version` twice with « → » between; the size of 5.2 item 2).
3. `p.fact#diff-reason` [R design 4.10]: `span.lbl` `spec_reason` «Почему изменено» (12 / 800, upper case, `--acct`)
   and the reason of version `to` (16, `--ink`).
4. `div.msg` with `#err` (hidden unless an error).
5. `ol.dlist#diff-list` (gap 18, margin-top 18) with one change card per item, or `p.msg-title#diff-empty` =
   `diff_empty` «Отличий нет» when the list is empty [R design 4.10].
6. `div.msg-acts`: `a.lnk` with `spec_title` to `spec.html?id=…&v={to}` and `a.lnk` `prj_to_list` «К списку проектов».

### 7.2 The change card (`li.dcard`, 9.2 N14)

The request card of the sample's board [M shots agency-1470-dark-12-board, agency-320-dark-12-board; styles.css:224-244]:
`--card` fill, the pixel frame with its drop, padding 12 × 16 × 14, wrapped inside long words.

- Head row `div.dcard-h` (wrapping, space between, centred, gap 6 × 12, margin-bottom 8): left `span.dname`, the item
  named by its section and title (`decisions/0146` Addition 14: no bare item codes) — `spec_item_{section}` with the
  item's main text («Функция «…»», «Вопрос «…»»), or the section heading alone for the summary and for an item that is
  a whole section; in the text font, 800, `--ink`, with no line under the head; right the change mark `span.stat`:
  `diff_added` «Добавлено» `.stat.on`, `diff_removed` «Удалено» `.stat.warn` (`--err`), `diff_modified` «Изменено»
  plain outline (ISS-0166).
- Added and removed: the head alone; the name already holds the item's main text, so nothing stands under it.
- Modified: one block `div.dba` per changed field [R design 4.5.5, 4.10]: a 2 px dashed rule on top, padding-top 8;
  the field name «‹field label›» (800) [Q 1]; then two cells: `span.lbl` `diff_before` «было» with the old value
  (`p.pre`, `--ink2`) and `span.lbl` `diff_after` «стало» with the new value (`p.pre`, `--ink`) — side by side
  (two equal columns, gap 8 × 22) at 760 and wider, one under the other below 760. A list value shows one entry per
  line; an enum shows its render label; `source_refs` shows its source labels.
- The order is the order of `items` (section, then id) [R design 4.5.5].

## 8. Entry controls on `project.html` [R design 4.10]

In the existing `#app.msg` of `project.html`, right after `#next` and before «О проекте», one `div.msg-acts` [S]:

- stage `draft`, a write role: `button.btn#start-interview` = `prj_start_interview` «Начать опрос»; disabled while
  the request runs; a refusal shows in the page's `#err` (for example `auth_err_ai_not_enabled`);
- stage `interview`: `a.btn#open-interview` «‹continue the interview›» to `interview.html?id=` [Q 1];
- stage `spec` or `approved`: `a.btn#open-spec` «‹open the ТЗ›» to `spec.html?id=` [Q 1];
- a viewer sees the two links, not the button.

## 9. Values

### 9.1 Tokens and fonts

No new token and no colour literal [R design 3 «no new token, TC-2»]. Every colour above is one of `tokens.css`:
`--bg`, `--paper`, `--card`, `--ink`, `--ink2`, `--btn`, `--onbtn`, `--acct`, `--acc2`, `--shadow`, `--rc`, `--rcink`,
`--rc2`, `--rcline`, `--rclink`, `--err`, `--ring-rc`. Fonts: `--font` for text, `--mono` for ids, counts and the
receipt head [S tokens.css]. Spacing named in each section above; the gutter and the panel paddings are those of
`site.css`.

### 9.2 What is new in `site.css` (FRONTEND-DEV appends; nothing existing changes)

| # | Element | Rule in words |
|---|---|---|
| N1 | the disclosure inside the panel (`.ask > .disclosure`) | flex row, items at the top, no minimum height; 14 / 1.35 / 700, `--ink`; padding-bottom 10, margin-bottom 12, a 2 px dashed bottom rule in `--ink2` at 35 %; its square centred on the first line |
| N2 | the test-AI mark `.tag` with `.tag .sq` | inline flex, gap 8, max-width 100 %, margin 0 × 0 × 12, padding 4 × 10, 13 / 1.35 / 800, `--ink`, inset 2 px `--ink2`, wraps inside long words; the square 12 × 12, `--btn`, ring 2 px `--ink`, centred on the first line |
| N3 | the head without «Назад» `.ask-h.iv-h` | columns «auto · rest · auto»; the question wraps inside long words; the bubble in column 2 and the progress in column 3 of row 1; below 760 the bubble on row 2 and the progress on row 3 over the full width |
| N4 | the waiting bubble `.bubble` | fits its text (start of its cell), max-width 100 %, margin `--px`, padding 8 × 14, `--card`, `--ink`, 18 / 1.25 / 800, tabular figures, the pixel frame and drop of the cards |
| N5 | long option texts `.iv-option .cl` | wraps inside a word when the word is wider than the card |
| N6 | the own answer `.card-own`, `.ownrow`, `.fld-err`, `.fld[aria-invalid="true"]` | form: full row of the grid, column gap 6, padding 10 × 12 × 12, `--card`, pixel frame; label 13 / 800 `--ink2`; its text area min-height 96; row: wrap, space between, centred, gap 6 × 12; error text 14 / 800 `--err`; an invalid field's edge `--err` |
| N7 | the bar `.iv-bar` | the button on row 1 (not over two rows); the link in `--rclink` |
| N8 | the answers `.iv-hist` | the answer text of a row 700 |
| N9 | the ТЗ grid `.spec-res` and the heading size | areas «sum · side» / «lines · side», columns «rest · 430», gap 22 × 40, items at the top; 1000 and below one column «sum, side, lines»; `h1` of `.spec-res` and `.dpage` clamp(22, 2.6vw, 32), line-height 1.15, wraps inside long words |
| N10 | a ТЗ item `.rl li.si`, `.sid`, `.si-sub`, `.spec-src`, `.stat.warn` | the item a column with gap 6, wraps inside words; the id 14 / 900 mono `--acct`, margin-right 8 (13 in a sub-list); sub-list padding-left 16, its lines plain (no rule, padding 2 × 0, 15 px); the second text 15 px; labels of `.fact` on these two pages `--acct`; the sources line 14 px `--ink`, its link inline with no minimum height and no padding; the warn mark `--err` text with an inset 2 px `--err` edge; a mark in the bold line margin-left 8 |
| N11 | the stamp `.stamp` | inline block, max-width 100 %, padding 4 × 12, 20 / 900, upper case, letter-spacing .06em, `--err`, inset 3 px `--err`, turned −3°, margin 6 × 4 |
| N12 | the viewed version `.rows > li[aria-current="true"] > b` | underline 3 px `--acc2`, offset 4 |
| N13 | the edit form `.spec-fs`, `.spec-item` | section fieldset: no border, no padding, min-width 0, legend 18 / 900 with margin 6 × 0 × 8; item fieldset: 2 px `--ink2` edge, `--card`, padding 10 × 12 × 12, margin-bottom 12, legend 14 / 900 mono `--acct`; labels block 14 / 800 with margin-bottom 4; text areas min-height 96 |
| N14 | the change card `.dlist`, `.dcard`, `.dcard-h`, `.dba` | list: column, gap 18, margin-top 18; card: `--card`, pixel frame and drop, padding 12 × 16 × 14, wraps inside words; head: wrap, space between, centred, gap 6 × 12, margin-bottom 8, the item name (section and title, no code) 800 in the text font, `--ink`, no line under it, the mark «Удалено» in `--err`; field block: two equal columns, gap 8 × 22, dashed top rule, padding-top 8, its name over both columns 800, the old value `--ink2`; below 760 one column |

No size depends on the window except through a media query, as the header of `site.css` asks [S site.css].

### 9.3 Contrast of the new pairs [C, the token values of `tokens.css`]

| Pair | Light | Dark |
|---|---|---|
| `--ink` on `--card` (bubble, mark, cards) | 12.77 | 10.41 |
| `--ink2` on `--card` / on `--paper` | 6.71 / 6.39 | 6.31 / 7.77 |
| `--err` on `--paper` / on `--card` (field error, warn mark, stamp, removed mark) | 6.78 / 7.11 | 7.56 / 6.14 |
| `--acct` on `--paper` / on `--card` (ids, labels) | 6.08 / 6.38 | 8.54 / 6.93 |
| `--onbtn` on `--btn` (buttons, «on» marks) | 5.02 | 5.84 |

Every pair is above 4.5:1.

## 10. States of the system

| Page | State | What is seen |
|---|---|---|
| all three | loading the first read | the frame only, the panel empty (as `project.html`); no spinner [S M2 pages] |
| all three | signed out | the sign-in gate of section 1 |
| all three | no `?id`, a bad id, a project of another organisation, a missing version or bad `from`/`to` (404) | the message block with `auth_label_error` and `auth_err_not_found` «Страница не найдена.» and the link `prj_to_list` |
| all three | no connection or 503 | `#err` with `auth_err_db_unavailable` «Сервис сейчас недоступен. Попробуйте позже.»; what was shown stays; the interview page keeps polling every 2 s and the seconds keep counting from `waiting_since` |
| all three | 429 | `#err` with `auth_err_rate_limited` |
| all three | dark theme; ru, en (kk in the local build) | the same layout; only tokens and texts change; no page mixes two languages |
| interview | no interview (`interview: null`) | [Q 2] default: the page goes to `project.html?id=` (where the start control is) |
| interview | question open | 4.1 – 4.6, the answers below when there are any |
| interview | sending an answer | 4.4 «sending» |
| interview | 409 `question_closed` / `interview_closed` | `#err` with its text, then the page reads I1 again and shows what it answers [R design 5] |
| interview | 422 `bad_answer` | 4.5 «Input error» (for an option tap the text shows in `#err`) |
| interview | waiting | 4.7; the cards hidden |
| interview | waiting 120 s or more | 4.7 «Late» |
| interview | the question failed | 4.8 `#iv-error` |
| interview | ended, the draft is written | the speaker, `#iv-draft-wait` (late line after 120 s), the answers; no cards, no progress, no bar |
| interview | the draft failed (also ended at its spend cap, design C18) | `#iv-draft-error`, the answers |
| interview | version 1 exists | the page goes to `spec.html?id=` [R design 4.10] |
| interview | a viewer | the disclosure, the mark, the head, the waiting and error lines without their buttons, the answers; no cards, no own form, no bar [P: the M2 rule «a viewer sees no write control»] |
| interview | a lot of data | 15 answers of up to 2 000 signs: the list grows in the page, no inner scroll; an option of 80 signs: 4.4 |
| ТЗ | no version yet | [Q 2] default: the page goes to `interview.html?id=` (which shows the draft state) |
| ТЗ | the newest version, proposed | 5.2 – 5.4 with the action card by role |
| ТЗ | an older version | the same without the action card; the versions list marks the viewed one |
| ТЗ | approved | the stamp and `#spec-approved`, «Утверждено» in the status and in the versions; no edit, no approve |
| ТЗ | a blocking open question | `#spec-confirm-blocking` above «Утвердить эту версию»; pressing it unticked: the focus goes to the box and `#err` shows `auth_err_confirm_needed` (the page does not send) |
| ТЗ | approve refused (`sha_mismatch`, `not_newest`, `wrong_stage`, `forbidden`) | `#err` with its text; the page reads T1 and T2 again |
| ТЗ | editing | section 6; errors there |
| ТЗ | a lot of data | 25 features, 12 screens, 8 data items with 12 fields, many versions: the sections and the versions list grow, no inner scroll; the right column is not sticky |
| ТЗ | demo | `#spec-test-ai` |
| diff | no change | `#diff-empty` |
| diff | many changes | the cards follow each other, no inner scroll |

## 11. Keyboard, focus, touch

- Tab order: skip link → brand → language buttons → theme → `<main>` in DOM order → footer link [S M2 pages].
- `interview.html`, `<main>`: the option cards in order → «Свой ответ» (or, when open, the text area → «Отправить
  ответ») → «Не знаю» → «Повторить» (when shown) → the link to the answers → «Хватит — составьте ТЗ». Enter and Space
  press the focused button [R REQ-122 c12: Tab, Shift+Tab, Enter, Space]. No digit or arrow shortcuts (section 3,
  S64).
- Focus [R design 4.10 «focus moves to the new question»]: when a new question appears, on `h2#iv-question`
  (`tabindex="-1"`, no ring), so the next Tab reaches the first card; when the waiting starts after an answer, on the
  bubble (`tabindex="-1"`, no ring), so it is not lost with the hidden card; after «Свой ответ», on the text area;
  after an error, on `#err` or the invalid field.
- `spec.html`: the version links, «Сравнить с предыдущей версией», then the action card (box, «Утвердить эту версию»,
  «Редактировать»), then the source links in the sections (where the column order puts them: on a phone the side column
  comes first). In the form: the fields of each item in order, «Убрать», «Добавить», the reason, «Сохранить новую
  версию».
- Focus ring [S site.css]: 3 px `--acct`, offset 4, on `:focus-visible`; on the cream bar `--ring-rc`.
- Touch: every button and link (except the inline source link inside a sentence) is at least 48 × 48 [S]; the sticky bar
  never covers a focused control (scroll padding 90 px) [S].
- No horizontal scroll at 1470, 390 and 320 [T: `scrollWidth` = `clientWidth` in 66 of 66 states].

## 12. Motion

As released [S site.css «motion»]: the press of a card or button, the rise of the panel on load only while the system
allows motion; the bubble does not move or blink (a moving cue would claim activity the page cannot see; the seconds
are the only change). The stamp is still.

## 13. Languages and texts

### 13.1 Keys used (all in `texts.js` or in the design's list 4.11)

`iv_disclosure`, `iv_title`, `iv_progress`, `iv_dont_know`, `iv_own`, `iv_own_send`, `iv_wait`, `iv_late`, `iv_failed`,
`iv_retry`, `iv_finish`, `iv_test_ai`, `iv_draft_wait`, `iv_draft_failed`, `spec_title`, `spec_sec_*`, `spec_md_sources`,
`spec_md_why`, `spec_md_matters`, `spec_prio_*`, `spec_store_*`, `spec_blocking`, `spec_src_*`, `spec_edit`,
`spec_reason`, `spec_save`, `spec_add`, `spec_remove`, `spec_compare`, `spec_approve`, `spec_confirm_blocking`,
`spec_approved`, `spec_status_*`, `diff_*`, `prj_start_interview`, `auth_err_<code>` [R design 4.11]; existing:
`role_2`, `stage_2`, `prj_version`, `prj_to_list`, `auth_label_error`, `auth_err_auth_required`, `auth_to_login`,
`auth_err_not_found`, `auth_err_db_unavailable`, `auth_err_rate_limited`, and the frame keys [S texts.js].

### 13.2 Texts the look needs that the design's list does not hold [Q 1]

| Slot | Where | Proposal for the key and its ru value (the wording is the text step's) |
|---|---|---|
| ‹answers› | the bar link (4.6) and the heading of the answers (4.9) | `iv_answers`, the same words as the released `demo_your_answers` «Ваши ответы»; a new key rather than the demo's, so a later change of the demo text cannot change this page (AP-182) |
| ‹continue the interview› | `#open-interview` (8) | a key with «Продолжить опрос» [R design 4.10 names the words] |
| ‹open the ТЗ› | `#open-spec` (8) | a key with «Открыть ТЗ» [R design 4.10 names the words] |
| ‹field label› | each field of the edit form (6) and each field name of a change card (7.2) | one key per body field: title, summary, text, name, needs, description, priority, acceptance, purpose, elements, entity, fields, storage, why, question, why it matters, blocking, options — the render labels where they exist (`spec_md_why`, `spec_md_matters`) |
| ‹one entry per line› | the hint under a list field (6) | one key |
| «—» for an empty section | 5.4 | a sign, no key, unless the owner wants words |

### 13.3 Length budgets [T, the longest values used in the trial]

The disclosure (ru, about 100 signs) takes 1 / 3 / 4 lines at 1470 / 390 / 320; «Вопрос 15 из 15 — не больше» 193.8 px at
13 / 800; «Хватит — составьте ТЗ» two lines in the 150-px phone button; an option of 85 signs 7 lines at 1470; a
long answer and a word of over 70 signs with no space wrap inside the list. A longer en or kk value wraps the same way;
nothing has a fixed width that a text could pass.

## 14. Criteria → description

| Criterion | Where this file meets it |
|---|---|
| REQ-122 c7 (honest waiting, late line, no restart on reload) | 4.7; 10 «waiting», «no connection» |
| REQ-122 c8 (disclosure before the first question in ru and en at three windows; «Тестовый ИИ» on every fake question) | 4.1 A1, A2; 4.3 (the prefix stays in the question text); 4.10 |
| REQ-122 c12 (one tap, «Не знаю», own text, «Хватит», three windows with no overflow, keyboard path) | 4.4 – 4.6; 4.10; 11 |
| REQ-122 c13 (plain words) | 13; every text is a key; 13.2 lists the missing ones |
| REQ-122 c6 (honest error and «Повторить») | 4.8 |
| REQ-123 c12 (draft wait → v1 headings, mark, sources; edit → v2; compare; approve → «Утверждено», no edit; three windows) | 4.7 `#iv-draft-wait`; 5.2 – 5.4; 6; 7; 5.3 «After the approval»; 5.5 |
| REQ-123 c5 (edit with a required reason) | 6 |
| REQ-123 c6 (diff by item with the reason) | 7 |
| REQ-123 c7, c8 (approval by the owner, then immutable) | 5.3; 10 «approved» |
| the other criteria of both blocks | server, worker, data and tests: not about the look |

## 15. Nearest sample shot of each screen (for the owner's side-by-side look)

| Screen of Sai | Window, theme | Sample shot to put beside it | What to compare |
|---|---|---|---|
| interview: a question | 1470, light | `shots/stock-1470-light-05-ask5.png` | the panel with the tail, speaker at the left, the question, «Вопрос … из …» at the right, one row of cards ending with «Не знаю», the cream bar with the orange button |
| interview: a question | 1470, dark | `shots/agency-1470-dark-05-ask5.png` | the same in the dark theme |
| interview: a question | 390, light | `shots/stock-390-light-05-ask5.png` | speaker, question, progress, two columns of cards, «Не знаю» over the width, the sticky bar with the button at the right |
| interview: a question | 320, dark | `shots/agency-320-dark-12-board.png` (the only 320 shot) | the narrow header without the tile, the gutter, nothing wider than the window |
| interview: own answer open | 390 | `shots/stock-390-light-05-ask5.png` (the place of «Не знаю») and the own-number form of `styles.css:140-143` (no shot of it exists) | the form in the card grid |
| interview: waiting / writing the ТЗ | 1470, light | `shots/stock-1470-light-05-ask5.png`, the bubble «Считаю позиции…» over desk 3 | the bubble's box and bold short text |
| interview: error | 390 | no sample shot; `docs/uat/M2PROJ-20261124-01-g21/02-client-project-ru-390x844-light.png` for the message look | label, sentence, orange button |
| ТЗ page | 1470, light | `shots/stock-1470-light-06-result.png` | heading at the left, the cream receipt under it, the card with the big orange button at the right, lists below |
| ТЗ page approved | 1470, dark | `shots/stock-1470-light-06-result.png` (the stamp «ГОТОВО») | the stamp beside the approval sentence |
| ТЗ page | 390 / 320 | `shots/stock-390-light-05-ask5.png` and the approved M2 screen `docs/uat/M2PROJ-20261124-01-g21/02-client-project-ru-390x844-light.png` | the phone column, the version rows with «Почему» |
| ТЗ edit form | 390 | `docs/uat/M2PROJ-20261124-01-g21/02-client-project-ru-390x844-light.png` («Изменить идею», «Почему», «Сохранить новую версию») | fields, labels, orange save button |
| comparison | 1470 / 320 | `shots/agency-1470-dark-12-board.png`, `shots/agency-320-dark-12-board.png` | the card: mono code at the top left, a mark at the right, the lines |
| «Начать опрос» on the project | 390 | `docs/uat/M2PROJ-20261124-01-g21/02-client-project-ru-390x844-light.png` | an orange button under the stage strip |

## 16. Known differences from the sample (for the owner's list at G21)

1. No office scene on these pages (decisions/0143 О9; the M2 pages have none either).
2. No «‹ Назад» on a question: an answer is final.
3. No pips of the progress: the number of questions is not known before the end; the words «Вопрос n из 15 — не
   больше» stay.
4. No digits «1»…«4», «0» on the cards and no digit keys.
5. Option cards without pictures; their texts are the AI's and may be long.
6. The bar has no price, effort, fit or sheet: only the count of answers (a link to the list) and «Хватит — составьте
   ТЗ».
7. The waiting bubble stands in the panel, not over a desk, and shows real seconds.
8. The stamp «Утверждено» is still (no slam).
9. The comparison card has the board card's shape, with no counters or phone numbers.

## 17. Open questions (each with the default this file uses)

| # | Question | Default |
|---|---|---|
| Q 1 | The keys of 13.2 are not in the design's list 4.11 (the answers heading and link, «Продолжить опрос», «Открыть ТЗ», the field labels, the list hint, the AI author name) | new keys as proposed in 13.2, written by FRONTEND-DEV in B9 with ru, kk, en and read by the fresh reader; the AI author reads `role_2` «Аналитик» |
| Q 2 | What `interview.html` shows with no interview, and `spec.html` with no version | go to `project.html?id=` and `interview.html?id=` (`location.replace`) |
| Q 3 | The speaker's sub-line: the stage word of desk 2 «Готовим документацию», or no sub-line | the stage word (the demo's rule) |
| Q 4 | REQ-122 says «the analyst asks from the first desk»; in Sai's stage the analyst sits at desk 2 (desk 1 is «Руководитель проекта») | the analyst's figure of desk 2; no desk is shown on the page |
| Q 5 | No «Отмена» for the edit form in the contract | none: the version links leave the form; nothing is stored until «Сохранить новую версию» |
| Q 6 | `#iv-wait` has `role="status"` while its number changes every second | the live region announces the line once; the seconds are in a part it does not read |

## 18. Trial record

`<outside the project>`: three static trial pages (`interview`, `spec`, `diff`) on byte copies of the base
`tokens.css` and `site.css` plus a trial sheet with exactly the rules of 9.2, one script that switches the state by the
address and measures, and a playwright-core 1.64.1 driver running headless Chrome 158.0.8127.89 on Windows with
reduced motion. States: interview — question, own answer open with its error, waiting, late, question error, draft
writing, draft error; ТЗ — proposed with a blocking question, approved; diff — three changes, empty; each at 1470×784,
390×844 and 320×568 in light and dark: 66 states, `scrollWidth` = `clientWidth` and no element beyond the window edge
in all 66. The numbers quoted [T] above come from that run; screenshots of six states at the three windows lie in the
same place. The trial pages are not Sai pages and nothing of them goes into `app/`.
