# ISS-0171 — `app/README.md`, the root `README.md` and the «Now» part of the program progress describe an older state of the project

Серьёзность: MEDIUM. Статус: closed, 2026-12-06T13:22:08Z. Найдено: AUD-003, DOC-AUDITOR, 2026-12-06 (находки DOCS-01, DOCS-02, DOCS-03 (Medium), DOCS-05, DOCS-06 (Low)); заведено ORCH, 2026-12-06. Пункт планки: Q14 (the records match the files).
Требования: REQ-103 (the root README), REQ-108 (the app README).

## Что не так

- DOCS-01: `app/README.md` speaks of «the five pages» of the first skeleton; `app/public/` has 23 pages, and the worker (`app/worker`, `Dockerfile.worker`, `compose.yaml`) and the variables `SECRET_PEPPER`, `SETUP_TOKEN_HASH` are not named.
- DOCS-02: the root `README.md`, «what already works», gives 113 requirements and 114 open defects with 4 high (now 126 and 121 with 1 high), says there are no user accounts and does not name the site.
- DOCS-03: the «Now» part of `docs/program/public-v1/PROGRESS.md` names acc5937 as the local last commit and says the app code was never on `main`.
- DOCS-05 (Low): the table heading of `PLAN.md` says «checked and not yet done» while 15 of its 20 rows are done.
- DOCS-06 (Low): the REQ-103 row of the requirements table in PROGRESS says pending; the requirement is in_progress.

## Доказательство

`docs/audits/AUD-003/docs/documentation.json` (DOCS-01 … DOCS-03, DOCS-05, DOCS-06).

## Как исправить

Rewrite the named lines to the state of `main` (a document change; DOC-UPDATER's area, ORCH for PROGRESS and PLAN by the list of CLAUDE.md).

## Маршрут

WF-03 inside AUD-003 (`decisions/0148` item 2).

## Закрыто

Закрыто 2026-12-06T13:22:08Z, аудит AUD-003 (WF-03 внутри аудита, `decisions/0148`).

- **Что сделано.** Переписаны: `app/README.md` (все страницы, маршруты, переменные окружения, раздел о программе-исполнителе), корневой `README.md` (сайт, счётчики), строка «Last commit» и строка REQ-103 в `docs/program/public-v1/PROGRESS.md`, заголовок таблицы `PLAN.md`.
- **Как проверено.** Проверено на GitHub на снимке `ci/aud003-3` (дерево `m0-records` 0e35f4a): `check.yml` 47652997969 зелёный (tools 2374 теста, traces «следов 0», handoffs-check «нарушений 0», e2e), `app.yml` 47652997999 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью исправлений PASS (`docs/audits/AUD-003/review.json`); маршрут — `decisions/0148` п. 2.
