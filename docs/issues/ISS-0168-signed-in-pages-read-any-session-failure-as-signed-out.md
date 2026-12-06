# ISS-0168 — The signed-in pages read any failure of `GET /api/auth/me` as «not signed in», so a short database outage, a network drop or the rate limit shows «Войдите, чтобы продолжить.»

Серьёзность: MEDIUM. Статус: open. Найдено: AUD-003, SECURITY-AUDITOR + ARCHITECTURE-AUDITOR (pages), 2026-12-06 (находка FRONT-APP-01 (Medium)); заведено ORCH, 2026-12-06. Пункт планки: Q10 (every failure handled and named honestly).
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
