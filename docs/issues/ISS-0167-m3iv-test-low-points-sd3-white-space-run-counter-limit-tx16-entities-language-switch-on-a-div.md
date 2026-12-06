# ISS-0167 — Test Low points of the run M3IV-20261203-01: SD-3 has no inner white-space run, the counter's «15» is fixed while the number follows `max_questions`, TX-16 does not decode character references, the language switch of SP-12/SD-4 runs on a div

Серьёзность: LOW. Статус: open. Найдено: TEST-DESIGN-VALIDATOR (шаг 06l, находки 1 и 2; шаг 06o, F1), REVIEWER (шаг 04i, находка 1), прогон `M3IV-20261203-01`; подтверждено RELEASE-VALIDATOR (шаг 09, список для DOC-UPDATER, п. 3 (d)-(f); шаг 09b, F1 и п. 3 (g)); заведено DOC-UPDATER, 2026-12-06T11:20:59Z, шаг 10, под номером ORCH (`context.write_set` шага 10). Пункт планки: Q5 (тест держит то, что называет). Требования: REQ-122 (критерии 7, 13), REQ-123 (критерии 6, 12); все критерии выполнены по записи RELEASE-VALIDATOR (шаги 09, 09b). Ни одна точка не скрывает ошибку на сегодняшних страницах.

## Что не так

- **(a) 06l finding 1 — SD-3 and a run of white space.** `app/test/unit/spec-diff.test.js` SD-3 names an item whose title is «  Новая\nфункция\tс тортами »: only single white-space characters stand between the words, and `trim()` removes the edges. The own mutant L21 (`.replace(/\s/g, " ")` in `itemName` of `app/public/js/pages/spec-diff.js`: every white-space character becomes a space, runs are not collapsed) passes SD-3 and the whole file, although the test name claims «white space as one space» (AP-110). The same rule in the edit form is pinned by SP-13.
- **(b) 06l finding 2 — the counter's limit.** The counter text `iv_progress` has the limit 15 written into its words («Вопрос {n}. Всего будет не больше 15» since `decisions/0146` Addition 21), while the number is capped at the interview's `max_questions`; IVW-11 of `app/test/unit/interview-page.test.js` pins that sentence also for a case with `max_questions` 10. The server always sends the constant 15 today, so no person can see a mismatch; it matters only if the limit ever varies.
- **(c) 04i finding 1 — TX-16 and character references.** `staticTextFindings` of `app/test/unit/texts.test.js` (TX-16: every static text of a page equals its ru value) reads the text of a node without decoding character references, so a page text written with `&nbsp;` or `&laquo;` would be reported as a mismatch although the shown text is the same. Strict, not loose (it can only go red); no page uses one today.
- **(d) 06o F1 — the language switch on a div.** The language-switch part of SD-4 (`spec-diff.test.js`, «Назад к ТЗ») and SP-12 (`spec-page.test.js`, the approval line) runs on the element of the test world `app/test/fixtures/minidom.js`, which is a `<div>` (the markup is not loaded), not the real `<a>` and `<p>`. The own mutant N14 (`applyTexts` of `app/public/js/dom.js` skips `<a>` elements, so «Назад к ТЗ» stays Russian after a switch) survives spec-diff, spec-page and texts. The key and the words are pinned from the real HTML.

## Доказательство

- `handoffs/M3IV-20261203-01/step-06l-test-design-validator-words3.json`, `result.findings` 1 (mutant L21) and 2; `decisions/0146` Addition 18.
- `handoffs/M3IV-20261203-01/step-04i-reviewer.json`, `result.findings` 1.
- `handoffs/M3IV-20261203-01/step-06o-test-design-validator-words-final2.json`, `result.findings` F1 and `result.mutants` (N14 survives).
- `handoffs/M3IV-20261203-01/step-09-release-validator.json`, `result.doc_updater_list_for_the_pass` item 3 (d)-(f); `step-09b-release-validator.json`, finding F1 and `result.doc_updater_list` item 3 (g).

## Как исправить

1. (a) TEST-DESIGNER gives one SD-3 title an inner run, for example «Новая \n\t функция с тортами», with the same expected names; no code change.
2. (b) If `max_questions` ever varies: the text gets a placeholder for the limit, and IVW-11 the matching expectation. Nothing now.
3. (c) If a page ever needs a character reference: decode the few named ones in the reader of TX-16. Nothing now.
4. (d) The test makes the world's `#diff-to-spec` an `<a>` and `#spec-approve-hint` a `<p>` before the page starts, or `minidom` takes the tag of an id from the page's HTML; mutant N14 must then be red.

## Маршрут

With the next test step of the interview and ТЗ pages (TEST-DESIGNER → TEST-DESIGN-VALIDATOR → the run on GitHub); points (b) and (c) only when their condition comes.
