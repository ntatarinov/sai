# ISS-0168 — The signed-in pages read any failure of `GET /api/auth/me` as «not signed in», so a short database outage, a network drop or the rate limit shows «Войдите, чтобы продолжить.»

Серьёзность: MEDIUM. Статус: closed, 2026-12-06T13:22:08Z. Найдено: AUD-003, SECURITY-AUDITOR + ARCHITECTURE-AUDITOR (pages), 2026-12-06 (находка FRONT-APP-01 (Medium)); заведено ORCH, 2026-12-06. Пункт планки: Q10 (every failure handled and named honestly).
Требования: REQ-114 (accounts), REQ-116, REQ-117, REQ-122, REQ-123 (the pages that need a session).

## Что не так

Thirteen page scripts (`app/public/js/pages/projects.js`, `project.js`, `project-new.js`, `interview.js`, `spec.js`, `spec-diff.js`, `account.js`, `admin-totp.js`, `app/public/js/admin/admin.js`, `admin-request.js`, `admin-invites.js`, `admin-deletions.js`, `admin-audit.js`) do `if (!mine.ok) { gate.hidden = false; return; }` after `me()`. `api.js` maps a failed fetch to `db_unavailable`; the server answers 503 `db_unavailable` on a database error and 429 `rate_limited` from the per-session limit. In all these cases a signed-in client sees «Войдите, чтобы продолжить.» and an admin «Страница не найдена.»; the existing texts `auth_err_db_unavailable` and `auth_err_rate_limited` are never shown for this call.

## Доказательство

`docs/audits/AUD-003/app/pages.json` (FRONT-APP-01); ORCH re-read `app/public/js/api.js` lines 134-174 and `app/public/js/pages/projects.js` lines 47-51, `app/public/js/admin/admin.js` lines 437-440.

## Как исправить

1. One rule in `app/public/js/api.js`: the gate only for `auth_required` (and on admin pages also for a session without `platform_admin`); any other code shows its error text and keeps the gate hidden.
2. All thirteen pages use it; regression tests for 503, a network failure, 429 and 401 on one client page, one admin page and the helper.

## Маршрут

WF-03 inside AUD-003 (`decisions/0148` item 2).

## Закрыто

Закрыто 2026-12-06T13:22:08Z, аудит AUD-003 (WF-03 внутри аудита, `decisions/0148`).

- **Что сделано.** `signedOut()` в `app/public/js/api.js`: экран входа только для `auth_required` (и на страницах админа для сессии без `platform_admin` — по-прежнему «Страница не найдена»); любой другой код показывает свой текст ошибки. Все 13 страниц. Тесты M2P-6, M2P-7, M2P-8 в `app/test/unit/m2-pages.test.js` (503, обрыв сети, 429, 401, не-админ).
- **Как проверено.** Проверено на GitHub на снимке `ci/aud003-3` (дерево `m0-records` 0e35f4a): `check.yml` 47652997969 зелёный (tools 2374 теста, traces «следов 0», handoffs-check «нарушений 0», e2e), `app.yml` 47652997999 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью исправлений PASS (`docs/audits/AUD-003/review.json`); маршрут — `decisions/0148` п. 2.
