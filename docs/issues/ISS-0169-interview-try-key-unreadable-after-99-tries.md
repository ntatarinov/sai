# ISS-0169 — The interview reads a try number of at most two digits, while «Повторить» makes try 100 after 99 failed tries: the answer of try 100 is dropped and the interview stands

Серьёзность: LOW. Статус: closed, 2026-12-06T13:22:08Z. Найдено: AUD-003, ARCHITECTURE-AUDITOR (app), 2026-12-06 (находка LOGIC-APP-01 (Low), reproduced by the auditor's own script against the real module); заведено ORCH, 2026-12-06. Пункт планки: Q10.
Требования: REQ-122.

## Что не так

`app/server/services/interview.js`: the pattern of the question key (near line 75) reads a try number of one or two digits, and the retry (near line 531) makes `try + 1` with no upper bound. After 99 failed tries the 100th «Повторить» queues a job whose key the service cannot read: if it succeeds, its answer is thrown away and the question is never stored (only «Хватит» leads out); if it fails, the next retry answers 200 and queues nothing. Reaching it needs 99 failed AI answers in one question, so no person meets it today.

## Доказательство

`docs/audits/AUD-003/app/architecture.json` (LOGIC-APP-01).

## Как исправить

Make the writer and the reader of the key agree (read every try number that can be written, or refuse a retry past the readable maximum with an existing error code), with a regression test at try 99 → 100.

## Маршрут

WF-03 inside AUD-003 (`decisions/0148` item 2).

## Закрыто

Закрыто 2026-12-06T13:22:08Z, аудит AUD-003 (WF-03 внутри аудита, `decisions/0148`).

- **Что сделано.** Шаблон ключа вопроса `TURN_KEY` в `app/server/services/interview.js` читает номер попытки до 15 цифр, как его пишет `runRetry`; попытки 1–99 читаются как раньше. Тест IV-18 в `app/test/int/interview.test.js` (99 → 100 → 101).
- **Как проверено.** Проверено на GitHub на снимке `ci/aud003-3` (дерево `m0-records` 0e35f4a): `check.yml` 47652997969 зелёный (tools 2374 теста, traces «следов 0», handoffs-check «нарушений 0», e2e), `app.yml` 47652997999 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью исправлений PASS (`docs/audits/AUD-003/review.json`); маршрут — `decisions/0148` п. 2.
