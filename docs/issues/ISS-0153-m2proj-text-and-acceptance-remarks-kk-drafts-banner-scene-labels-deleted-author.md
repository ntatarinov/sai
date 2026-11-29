# ISS-0153 — Low points of texts and acceptance left by the run M2PROJ-20261124-01: kk drafts, the old banner, the scene labels at 390, the deleted author

Серьёзность: LOW. Статус: open. Найдено: REVIEWER (шаг 04c R1 и R3), UAT-RUNNER (шаг 08c, замечания R-1 … R-5) и RELEASE-VALIDATOR (шаг 9b, V-1 и прогулка по публичным страницам); заведено DOC-UPDATER, 2026-11-29T08:47:29Z, под следующим свободным номером (grep), run M2PROJ-20261124-01, шаг 10. Пункт планки: Q10. Ни одна точка не нарушает критерий.
Требования: REQ-116, REQ-117; REQ-111 (the public pages and the banner); ISS-0127 (kk practice).

## Что не так

- **(a) Step 04c R1.** The kk lines of M2 (`test_mode_m2` kk and the new kk keys of 02f and 02g) are drafts that no native speaker has read; they follow the ISS-0127 practice (hidden by G9).
- **(b) Step 04c R3.** Check that no M2 design text still names the old banner (the banner of the public pages is not changed by this run, `decisions/0138` Addition 5). **Outdated 2026-11-29T10:43:49Z by the run M2POL-20261129-01:** the owner approved the new sentence (`decisions/0139` item 5), the five public pages carry it under the one key `test_mode`, and `test_mode_m2` is deleted; the design text that named the split now carries a history pointer (`docs/design/M2AUTH-accounts-tenancy-backup.md`). Nothing is left to check here; the item is not a defect any more.
- **(c) R-1, acceptance.** On the released public pages `index`, `how` and `demo` the pixel-office scene puts the labels of desks 3 and 4 to the right of the window, inside the clipped scene, at 390 wide; the walk of RELEASE-VALIDATOR saw it also at 320 (12 of 20 public cells). The pages are not changed by this run (REQ-111, REQ-112).
- **(d) R-2, acceptance.** «Открыта карточка заявки» is written to the audit for every card load; repeated loads are not folded.
- **(e) R-3, acceptance.** In en the owner's version of an idea is signed «Тест Владелец (Sai team)» on the card, and the client page signs it «The Sai team».
- **(f) R-4, acceptance.** At 390 the square mark of each footer line is centred on a paragraph that wraps to two or three lines.
- **(g) R-5 (= M-1), acceptance.** Chrome prints console lines for the expected refusals of the server.
- **(h) V-1, step 9b.** A version written by a member who was later deleted shows the server placeholder «Deleted account» (`DELETED_NAME` in `app/server/services/orgs.js`) as its author on the client project page and on the owner's card, also on ru pages. It is not a key of `texts.js`.

## Доказательство

`docs/uat/M2PROJ-20261124-01.md` (R-1 … R-5), `handoffs/M2PROJ-20261124-01/step-04c-reviewer.json` (R1, R3), `step-08c-uat-runner.json`, `step-09b-release-validator.json` (summary.for_doc_updater.low_points_to_record_as_defects; the pass-1 walk for V-1).

## Как исправить

1. (a) A person who knows Kazakh reads the kk lines (the same job as ISS-0127); (b) outdated, see item (b) above.
2. (c) Place the labels of desks 3 and 4 inside the scene at 320 and 390 (REQ-111 micro-amendment and the owner's G21 on the scene).
3. (d) Fold repeated loads of the same card in one session into one audit row, or accept it.
4. (e) Use the same signature on both pages in en.
5. (f) Align the mark to the first line of its paragraph.
6. (g) Accept, or make the page not call what it already knows is refused.
7. (h) Put the placeholder into `texts.js` in ru, en and kk (a REQ-117 amendment) or accept the English word.

## Маршрут

WF-03 as texts and layout batches; (c) and (e) with the owner's G21; LOW because none stops an invited client.
