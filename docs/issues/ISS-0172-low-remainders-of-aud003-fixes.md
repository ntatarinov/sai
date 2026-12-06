# ISS-0172 — Low remainders of the AUD-003 fixes: rarer spellings of a Windows home path and Windows temp roots, the TLS warning on `ssl=true` and upper case, the wording of the migrate rollback, and 57P01 read as a statement error

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: AUD-003, the independent review of the fixes (SECURITY-REVIEWER + REVIEWER, R-1 … R-3, Minor) and the fixer's notes, 2026-12-06; заведено ORCH, 2026-12-06. Пункт планки: Q7 (traces), Q10.
Требования: REQ-014, REQ-038 (traces); REQ-108 (the database layer).

## Что не так

- **R-1 (traces).** `hasHomePath` in `tools/src/traces/rules.js` finds `C:\Users\<name>` in its plain, JSON-escaped and slash forms and the Git Bash form `/c/Users/<name>` (ISS-0134), but not WSL `/mnt/c/Users/<name>`, `/cygdrive/c/Users/<name>`, the lower-case Git Bash `/c/users/<name>` or the lower-case encoded `c--users-<name>-`; a URL like `file:///users/<name>` is flagged. The temp roots of Windows (`AppData\Local\Temp`) are not a rule of REQ-038 yet. No such text is in the repository today.
- **R-2 (TLS warning).** `configWarnings` in `app/server/config.js` warns also for `ssl=true` and `sslmode=no-verify` (TLS is used) and for `sslmode=REQUIRE` or the host `LOCALHOST` in upper case. The line holds no URL, password or host.
- **R-3 (wording).** The comment of `app/server/db/migrate.js` and the design REQ-108-109 4.9 say the server rolls back and frees the lock «when the session ends»; Postgres keeps a running statement and its lock until it next writes to the client. All or nothing still holds.
- **57P01.** An «admin shutdown» of the server (SQLSTATE 57P01) is still read as a statement error, so `/api/health` says `db: "ok"` for it.

## Доказательство

`docs/audits/AUD-003/review.json` (R-1 … R-3); the fixer's notes of ISS-0134 and ISS-0135 in their «Закрыто» sections.

## Как исправить

1. R-1: one more rule pass (WF-01 micro-amendment of REQ-014 and REQ-038 first), with the same placeholder rules and tests.
2. R-2: read `sslmode`/`ssl` case-insensitively and accept `ssl=true` and `no-verify` as TLS; a unit row each.
3. R-3: correct the sentence in the comment and the design.
4. 57P01 (and 57P02, 57P03): map to the lost-connection code, with an HL row.

## Маршрут

WF-03, with the next change of the traces check or of the database layer.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** R-1: `hasHomePath` находит WSL, Cygwin, Git Bash в нижнем регистре и закодированную форму, путь сразу после JSON-escape (`\n`, `\t`; замечание ревью R149-1); `hasTempPath` (H11) — временную папку Windows; микропоправки REQ-014 и REQ-038. Тесты TC-2x, HC-4e3, HC-4a5. R-2: `configWarnings` читает `sslmode`/`ssl` без учёта регистра и по последнему значению, `ssl=true`, `no-verify` — TLS. R-3: формулировка в `migrate.js` и дизайне 4.9. 57P01-57P03, 57P05, 25P03 — потеря соединения (HL-5, HL-7).
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
