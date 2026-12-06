# ISS-0161 — `publishResultFile` leaves a `.partial-<name>` file in `files/` when its write or flush fails

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: REVIEWER (шаг 04, `result.issues` I1), прогон `M3CORE-20261130-01`; принято ORCH как Low (`decisions/0144` Addition 5, I1); подтверждено CODE-FIXER (шаг 05a, I2); заведено DOC-UPDATER, 2026-12-03T17:33:13Z, шаг 10, под следующим свободным номером по заданию ORCH. Пункт планки: Q10 (сбой диска оставляет мусор вместо чистого отказа). Требования: REQ-009 (файлы результата), REQ-102 (байт в байт, CORE-0); к критериям REQ-125 не относится.

## Что не так

`tools/src/team/files.js`, `publishResultFile` (lines 95-123 at the work line of the run): the comment above it says «On failure nothing is left», but the flag `created` is set only after `fs.writeFileSync(partial, …, { flag: "wx", flush: true })` returns. When that call itself fails after the file was opened (a write error, `ENOSPC`, or a flush error such as `EIO`), `created` is still `false`, the `catch` does not remove the temporary file, and `files/` keeps `.partial-<name>`. The refusal itself is right (`E_DISK`), only the leftover is wrong.

The same flaw was found in the new site writer of REQ-125 (`writeSiteFiles`) and fixed there in the same run (step 05a: the temporary file is removed on every failure after the «wx» open, test SP-13); `publishResultFile` is base code outside the write set of that run and was left as it is.

Importance: it needs a disk error first; no event names the partial file and nothing leaves the project folder. Not measured: whether the leftover makes a later write of the same result name fail (the «wx» open of the same partial name would meet it); ISSUE-FIXER measures it first.

## Доказательство

- `handoffs/M3CORE-20261130-01/step-04-reviewer.json` (`result.issues` I1): measured with an injected flush failure, fsync `EIO` → `E_DISK`, `files/` = `[".partial-t-0001-1-a.md"]`.
- `handoffs/M3CORE-20261130-01/step-05a-code-fixer.json` (`result.issues` I2); `decisions/0144` Addition 5, I1.
- Code: `tools/src/team/files.js` lines 100-121 (`let created = false;` … `created = true;` after the write; `if (created) unlinkQuietly(partial);`); compare lines 358-373 (`writeSiteFiles`, fixed).

## Как исправить

1. Mark the temporary file as created right after a successful «wx» open (or remove it in the `catch` unless the error is `EEXIST` of the open itself), as `writeSiteFiles` now does; keep one `writeFileSync` call if the counting tests of the write places need it (TM-04, EN-72, EX-51).
2. A test next to TM-63 / the REQ-102 tests: an injected write failure and an injected flush failure each give `E_DISK` and leave `files/` exactly as before (the list of names and their sha256); a mutant that goes back to «created only after the write» is red.

## Маршрут

WF-03: ISSUE-FIXER → CODE-DESIGN-VALIDATOR → CODE-FIXER → SECURITY-REVIEWER and REVIEWER → TEST-DESIGNER → TEST-DESIGN-VALIDATOR → TEST-RUNNER (on GitHub) → RELEASE-VALIDATOR → DOC-UPDATER. Can ride with the next change of `tools/src/team/files.js`.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** `publishResultFile` (`tools/src/team/files.js`) удаляет частичный файл при любом сбое записи, кроме EEXIST при открытии. Два теста TM-63 (ISS-0161).
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
