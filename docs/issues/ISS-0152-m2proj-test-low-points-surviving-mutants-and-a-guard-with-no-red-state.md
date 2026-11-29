# ISS-0152 — Low points of the tests of the run M2PROJ-20261124-01: two mutants that survive and a guard with no red state

Серьёзность: LOW. Статус: open. Найдено: TEST-DESIGN-VALIDATOR (шаги 05b F3 и 05f T1) и RELEASE-VALIDATOR (шаг 9b); заведено DOC-UPDATER, 2026-11-29T08:47:29Z, под следующим свободным номером (grep), run M2PROJ-20261124-01, шаг 10. Пункт планки: Q5, Q6. Ни одна точка не нарушает критерий.
Требования: REQ-116, REQ-117 (все критерии выполнены).

## Что не так

- **(a) Step 05b F3.** The mutants M16 and M17 survive or cannot be killed by a route test: M16 is the list read without the organisation filter, M17 is the read by id alone.
- **(b) Step 05f T1.** PRJ-14 is a guard with no red state before the change. No mutant run of TT-9, BRD-3b and PRJ-14 was made on the owner's PC, because the decisions do not allow tests there (`decisions/0110`, `0127`, `0129`).

## Доказательство

`handoffs/M2PROJ-20261124-01/step-05b-test-design-validator.json` (F3), `step-05f-test-design-validator.json` (T1), `step-09b-release-validator.json` (summary.for_doc_updater.low_points_to_record_as_defects).

## Как исправить

1. (a) Add a test (at the store level, if a route test cannot reach it) that fails when the filter is missing, for the list and for the read by id; run the two mutants.
2. (b) On GitHub or a machine where the decisions allow tests, run one mutant pass of TT-9, BRD-3b and PRJ-14 and record which die.

## Маршрут

WF-03, with the next change that touches the project store or the board; LOW because the criteria are met and the tests of the run are green.
