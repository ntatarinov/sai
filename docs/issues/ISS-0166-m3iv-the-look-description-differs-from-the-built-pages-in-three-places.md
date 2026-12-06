# ISS-0166 — The look description `docs/design/M3IV-ui.md` differs from the built interview, ТЗ and comparison pages in three places (card height in a short window, the change-card head, the viewer's action card)

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: DESIGN-QA-VALIDATOR (шаг 07c, F1, F3, F4; F2 — только заметка), прогон `M3IV-20261203-01`; подтверждено RELEASE-VALIDATOR (шаг 09, список для DOC-UPDATER, п. 3 (a)-(c); шаг 09b, тот же список); заведено DOC-UPDATER, 2026-12-06T11:20:59Z, шаг 10, под номером ORCH (`context.write_set` шага 10). Пункт планки: Q12 (описание и построенное не расходятся молча). Требования: REQ-122 (критерий 12), REQ-123 (критерий 12); все критерии выполнены по записи RELEASE-VALIDATOR (шаги 09, 09b). Код менять не нужно: страницы построены верно, отстаёт описание.

## Что не так

- **(a) 07c F1 — the option card in a short phone window.** Section 4.4 says the option card is at least 94 px high below 760 px. At 320 × 568 it is 88 px, by the released rule `@media (max-height: 640px) and (max-width: 759px) .card { min-height: 88px }` of `app/public/css/site.css` (base code, not changed by this run). At 390 × 844 it is 94 px, as described.
- **(b) 07c F3 — the head of a change card.** Section 7.2 and rule N14 of section 9.2 describe the head as «{id} · {section heading}» in 13 / 800 mono `--acct`, with the item text in bold under the head. The page shows «Функция «…»» / «Вопрос «…»» in the text font, 800, `--ink`, with no line under the head (the name holds the text), and the mark «Удалено» in `--err`. This follows `decisions/0146` Addition 14 (an item is named by its section and title, no bare codes).
- **(c) 07c F4 — the viewer and the action card.** Section 5.3 says «A viewer, a member on a version that is not the newest, and every reader at another stage see no action card», but the same section 5.3 and section 10 («approved») put the stamp and `#spec-approved` in that card. The page shows the viewer the card with the stamp, «ТЗ утверждено…» and «Что дальше…», and no write control (seen at 1470 and 390).
- **Note, not a defect: 07c F2.** In kk at 320 px the phone bar of the interview page is 85.6 px high (the longer kk label of the button takes one more line), while section 4.6 gives 80 px measured on the ru text; section 13.3 allows a longer kk value to wrap.

## Доказательство

- `handoffs/M3IV-20261203-01/step-07c-design-qa-validator.json`, `result.findings` F1-F4 (the measured values, the windows and the sections).
- `handoffs/M3IV-20261203-01/step-09-release-validator.json`, `result.doc_updater_list_for_the_pass` items 3 and 6; `step-09b-release-validator.json`, `result.doc_updater_list` items 3 and 6.
- `grep -n "max-height: 640px" -A3 app/public/css/site.css` → the rule with `min-height: 88px`; `grep -n "see no action card" docs/design/M3IV-ui.md` → section 5.3.

## Как исправить

1. GUI-DESIGN-ANALYST, at the next touch of `docs/design/M3IV-ui.md`: (a) adds the short-window rule (88 px when the window is at most 640 px high) to 4.4; (b) rewrites 7.2 and N14 to the built head (the item named by section and title in the text font, `--ink`, no line under it); (c) makes the 5.3 sentence read «see no write control» for these readers.
2. No code change. The later design change the owner may ask for (`decisions/0147` item 2) is a new section with its own G21, and can carry these edits.

## Маршрут

A description edit by GUI-DESIGN-ANALYST with a DESIGN-QA-VALIDATOR read, together with the next design change of these pages; no WF-03 code steps.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** Текст `docs/design/M3IV-ui.md` (п. 4.4, 7.2, N14, 5.3) описывает построенные страницы.
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
