# ISS-0151 — Low points of code shape, design text and record wording left by the run M2PROJ-20261124-01

Серьёзность: LOW. Статус: open. Найдено: REVIEWER (шаги 04, 04b, 04d), REQ-VALIDATOR (шаг 01f, gate), TEST-DESIGN-VALIDATOR (шаг 05b) и RELEASE-VALIDATOR (шаг 9b, V-2, V-3, V-4); заведено DOC-UPDATER, 2026-11-29T08:47:29Z, под следующим свободным номером (grep), run M2PROJ-20261124-01, шаг 10. Пункт планки: Q10, Q14. Ни одна точка не нарушает критерий.
Требования: REQ-116, REQ-117; `docs/design/M2PROJ-invites-projects.md`; `decisions/0100` item 3.

## Что не так

- **(a) Step 04 F1-F5.** `keysOf` is copied three times and the role list twice; the design text says `planCreate(req)` while the code takes `ctx`; `site.css` form rules go beyond the design list; `admin.js` and `auth.js` have duplicate and unordered imports; some exported helpers have no product caller.
- **(b) Step 04b R1-R3.** `auth_h_enrol` is unused; the gate refusal text quotes the label of `adm_f_owner_identity` word for word (stale when the label changes); the audit action label table is closed by hand with a silent fallback.
- **(c) Step 04d R1.** The row N8 and the `admin-request.html` row of the design do not say that only active accounts are listed on the card, nor that the mailto is built from percent-encoded parts and is absent for a malformed address (the text is narrower than the code, not against it); add the two clauses at the next design edit.
- **(d) Step 04d R2 and the note of 03e.** A plus sign in a local part reads `%2B` in the mailto (same mailbox); a later test of a plus address is written against the encoded form (ACC-1 step 8b pins `tag%2Bx`).
- **(e) Step 05b F5.** Design section 5 lists `audit_log` as unchanged on a wrong password, though one `auth.reauth_failed` row is written.
- **(f) Step 01f gate.** `decisions/0100` item 3 still quotes the old footer «Anthropic (за рубежом)» (superseded by REQ-117 and `decisions/0138` Addition 4).
- **(g) V-2, step 9b.** REQ-117 criterion 7 says the page grep over `app/public/js/pages` and `app/public/js/admin` prints nothing, but the released `demo.js` line 185 holds «with no Intl» in a comment and KZ-6 leaves that file out: the wording needs a micro-amendment or a named exception (also 05b F4).
- **(h) V-3, step 9b.** REQ-117 criteria 10 and 12 ask that the e2e log shows `app/test/e2e/accounts.test.js`; the node runner prints test ids (ACC-1, ACC-2), not file names; the tie is NPM-7. A wording point.
- **(i) V-4, step 9b.** `docs/uat/M2PROJ-20261124-01.md` lists 320 x 568 as not carried out although REQ-117 criterion 11 names it. The window was walked by RELEASE-VALIDATOR in pass 1 (152 cells, all fine); the record should point to it.

## Доказательство

`handoffs/M2PROJ-20261124-01/step-09b-release-validator.json` (summary.for_doc_updater.low_points_to_record_as_defects), `step-04-reviewer.json`, `step-04b-reviewer.json`, `step-04d-reviewer.json`, `step-05b-test-design-validator.json`, `step-01f-req-validator-footer-gate.json`, `step-09-release-validator.json` (the 320 x 568 walk).

## Как исправить

1. (a), (b) One module for `keysOf` and the role list; align the design text or the code; order the imports; remove or use the helpers.
2. (c), (d), (e) Add the clauses to the design at its next edit.
3. (f) A note in `decisions/0100` or a new decision; (g), (h) WF-01 micro-amendment of the two criteria wordings with the REQ-VALIDATOR gate; (i) one sentence in the UAT record that points to the pass-1 walk.

## Маршрут

WF-03 as one batch with the next M2 or M3 design edit; LOW, no behavior is wrong.
