# ISS-0063 — Pixel Office: слово «окончание не записано» в панели «Задачи» читается слабо — контраст 4,02 : 1 против 4,5 : 1

Серьёзность: LOW. Статус: closed, 2026-11-30, won't fix (decisions/0140). Найдено: UAT-RUNNER (прогон `REQ042-20261013-01`, шаг 8b, сценарий 38, находка «Ф4»), измерено заново RELEASE-VALIDATOR (шаг 9, F2), заведено DOC-UPDATER (шаг 10), 2026-10-13. Пункт планки: Q3 (читаемость слова состояния не проверялась). Требования: REQ-042 (критерий 5 — слова состояний; критерия о контрасте нет), REQ-007.

## Что не так

Слово «окончание не записано» — красный текст `rgb(239, 107, 94)` (токен `--err`) размером 10,5 px на тёмно-красной плашке `rgba(239, 107, 94, 0.16)` поверх фона строки — имеет расчётный контраст 4,02 : 1 (UAT-RUNNER по снимку в увеличении — 4,06). Общепринятая граница для такого текста — 4,5 : 1 (формула WCAG; число взято из сценария 38 `docs/uat/REQ-042.md`, не из пункта планки Sai). Остальные слова состояний по измерению RELEASE-VALIDATOR: «в работе» 5,77, «закончила работу, итог не записан» 5,23, «нет свежих данных» 7,01, «сервер перезапускался…» 9,14, «Идёт» 9,09.

Цвет этого слова работой REQ-042 не менялся: правило `.item[data-state="unrecorded"] .item-state` в `tools/src/pixel-office/public/style.css` прежнее (`git diff base/REQ042-20261013-01 -- tools/src/pixel-office/public/style.css` его не содержит). Критериев о цвете у REQ-042 нет («вид, цвета и анимация» названы вне объёма), поэтому PASS шага 9 не затронут.

Тест `FS-20` (`tools/test/pixel-office-panels.test.js`) считает контраст по формуле WCAG на токенах `style.css`, но только для **новых** серых меток («нет свежих данных» и «сервер перезапускался…») — пятую метку «окончание не записано» он не проверяет и поэтому не краснеет.

CODE-FIXER (шаг 4a, `result.issues` I3) отметил ещё одно место ниже 4,5 : 1: `.session-times` (цвет `--muted`) — 4,44 : 1. Это его оценка из прогона; RELEASE-VALIDATOR и UAT-RUNNER этого места не измеряли, поэтому в этот дефект оно входит как «проверить и, если подтвердится, исправить вместе».

## Доказательство

`docs/uat/REQ-042-RUN.md`, находка «Ф4» (`evidence/s38/contrast.json`, `evidence/s38/pixel-contrast.json`, `evidence/s38/01-tasks.png` — файлы вне проекта); `handoffs/REQ042-20261013-01/step-09-release-validator.json` (F2, I5); `handoffs/REQ042-20261013-01/step-04a-code-fixer.json` (I3). Воспроизвести: стенд с сессией, закрытой событием `SessionEnd`, при задаче без события окончания → слово «окончание не записано» в панели «Задачи»; измерить цвет слова и плашки.

## Как исправить

WF-03 с шага 1. Предложение RELEASE-VALIDATOR: осветлить текст слова или затемнить плашку до 4,5 : 1 и расширить `FS-20` на все пять слов состояний (чтобы пятая метка не выпадала из проверки). Предложение «поднять планку: контраст слов не ниже 4,5 : 1» — не принято владельцем и в `docs/quality-bar.md` не внесено (quality-bar §4); оформляет его ORCH записью в `decisions/`, если захочет.

## Маршрут

ISSUE-FIXER → CODE-DESIGNER → CODE-DESIGN-VALIDATOR → TEST-DESIGNER → TEST-DESIGN-VALIDATOR → CODE-FIXER → TEST-RUNNER → RELEASE-VALIDATOR → DOC-UPDATER → RELEASE-FINALIZER. Можно вместе с ISS-0062 (те же файлы страницы).

## Закрыто

Закрыто 2026-11-30T02:39:23Z (время с часов), прогон `M2WORK-20261129-01` (WF-02, шаг 10, DOC-UPDATER), как «won't fix (decisions/0140)»: по `decisions/0140` пункт 5 местный инструмент Pixel Office (`tools/src/pixel-office/`) больше не развивается, ничего не удалено. Why: the word is in the task panel of the local Pixel Office page (`tools/src/pixel-office/public/style.css`); the tool is no longer developed and no product page uses this style. Nothing was changed and there is no regression test; the text above stays as the record. If the tool is developed again, this point is opened again under a new number.
