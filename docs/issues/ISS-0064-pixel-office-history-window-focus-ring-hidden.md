# ISS-0064 — Pixel Office: в окне «Просмотр истории» не видно кольца фокуса, когда фокус на теле окна

Серьёзность: LOW. Статус: closed, 2026-11-30, won't fix (decisions/0140). Найдено: UAT-RUNNER (прогон `REQ042-20261013-01`, шаг 8b, сценарий 39, находка «Ф5»); RELEASE-VALIDATOR (шаг 9, F3) клавиатурой сценарий не повторял, опирался на наблюдение UAT-RUNNER и на то, что CSS фокуса работой не менялся; заведено DOC-UPDATER (шаг 10), 2026-10-13. Пункт планки: Q3 (видимый фокус не проверялся ни тестом, ни приёмкой до этого сценария). Требования: REQ-008 (критерий 10: Esc, возврат фокуса, Tab по кругу — видимое кольцо в критерии не названо), REQ-042 (критериев о фокусе нет).

## Что не так

Окно «Просмотр истории» (область REQ-008) открывается клавишей Enter. Esc закрывает его, Tab ходит по кругу «Закрыть» ↔ тело окна — как требует критерий 10 REQ-008. Но когда фокус на теле окна, кольца фокуса на снимке нет: страница считает `:focus-visible` и `outline: solid 2px` (`outline-offset` 2 px), однако тело окна занимает всё окно, и кольцо вероятно обрезается границей окна (`overflow: hidden` у окна — предположение UAT-RUNNER, не проверено). Кнопка «Закрыть» в этот момент уже без кольца — на экране не видно, где фокус. На «Закрыть» кольцо видно.

Правила фокуса в `style.css` работой REQ-042 не менялись (`git diff base/REQ042-20261013-01 -- tools/src/pixel-office/public/style.css` не содержит `focus` и `outline` в добавленных строках), поэтому дефект старой работы (REQ-008), найденный приёмкой REQ-042.

## Доказательство

`docs/uat/REQ-042-RUN.md`, находка «Ф5» (`evidence/s39/02-opened.png`, `evidence/s39/05-body-focus.png`, `evidence/s39/focus-pixels.json`: синих пикселей кольца у левого, правого и нижнего края окна 0 — файлы вне проекта); `handoffs/REQ042-20261013-01/step-09-release-validator.json` (F3, I3). Воспроизвести: открыть окно клавишей Enter на строке задачи, нажать Tab до тела окна, снять страницу.

## Как исправить

WF-03 с шага 1. Предложение UAT-RUNNER и RELEASE-VALIDATOR: кольцо внутрь окна (отрицательный `outline-offset`) для тела окна либо перенос фокуса на видимый элемент. Тест — по возможности проверка правила для тела окна; видимость кольца — проверка в браузере (сценарий 39 `docs/uat/REQ-042.md`). Поскольку критерий 10 REQ-008 видимое кольцо не называет, возможно, сначала нужен WF-01 (дописать критерий) — решает ORCH.

## Маршрут

ISSUE-FIXER → (REQ-ANALYST, если нужен критерий) → CODE-DESIGNER → CODE-DESIGN-VALIDATOR → TEST-DESIGNER → TEST-DESIGN-VALIDATOR → CODE-FIXER → TEST-RUNNER → RELEASE-VALIDATOR → DOC-UPDATER → RELEASE-FINALIZER.

## Закрыто

Закрыто 2026-11-30T02:39:23Z (время с часов), прогон `M2WORK-20261129-01` (WF-02, шаг 10, DOC-UPDATER), как «won't fix (decisions/0140)»: по `decisions/0140` пункт 5 местный инструмент Pixel Office (`tools/src/pixel-office/`) больше не развивается, ничего не удалено. Why: the focus ring is in the history window of the local Pixel Office page; the tool is no longer developed and no product page uses it. Nothing was changed and there is no regression test; the text above stays as the record. If the tool is developed again, this point is opened again under a new number.
