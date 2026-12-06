# ISS-0173 — Remainders of the round of `decisions/0149`: the split of `mountSurvey`, the team engine refactor items, the question «a result set all or nothing?», one false positive of the traces rule

Серьёзность: LOW. Статус: open. Найдено: ORCH и независимое ревью раунда `decisions/0149` (`docs/audits/AUD-003/review-0149.json`, R149-8), исправители раунда, 2026-12-06; заведено ORCH, 2026-12-06. Пункт планки: Q10, Q12.
Требования: REQ-111 (the demo), REQ-011, REQ-013 (the team engine), REQ-014 (traces).

## Что не так

- **From ISS-0136 (ARCH-APP-03).** `mountSurvey` in `app/public/js/pages/demo.js` is one function of about 886 lines. A split into named functions is a refactor with the whole e2e suite as its guard, not a fix; `decisions/0149` item 3 left it out.
- **From ISS-0138 (ARCH-TEAM-03 … 07).** The scripted executor reports `spawned: true` for a run cancelled before it started; two import cycles; copied helpers; 32 exported names with no user; `createEngine` 944 lines, `runTask` 586 lines, `createWebServer` 374 lines. One refactor pass in a later iteration.
- **The question «all or nothing?» (ISS-0138, ARCH-TEAM-02).** A result set of several files keeps its earlier files when a later one fails (`decisions/0105` item 7, now pinned by EX-54 (c) and (d)). The source of the already accepted first file also stays in `work/` after the second file fails, while the first sentence of `decisions/0105` item 7 says the source of an accepted file leaves `work/`. Whether a set must be all or nothing is a question for the owner; the cleanup of `work/` follows his answer.
- **R149-8 (traces).** The rule for the encoded form of a Windows home folder (a drive letter, two hyphens, the word for the users folder, a hyphen and a name) still flags a CSS class name of the same shape when it stands at the very start of a line with no sign before it; an exception line lifts it. No such text is in the repository; the review names its sample in `review-0149.json`.

## Доказательство

`decisions/0149` items 1 and 3; `docs/issues/ISS-0136-*.md` and `ISS-0138-*.md` («Закрыто»); `docs/audits/AUD-003/review-0149.json` (R149-8); `docs/design/REQ-014-traces.md` section 3.2; `tools/test/exec-closure.test.js` (EX-54 (c), (d)).

## Как исправить

1. The two refactors: each as its own WF-03 run with the full check (and for `mountSurvey` the e2e suite) as the guard, no behaviour change.
2. The question goes to the owner in the next report; then a micro-amendment of `decisions/0105` item 7 or a change of the engine.
3. R149-8: only if such a text ever appears; the exception line is the tool.

## Маршрут

WF-03 per item; item 2 after the owner's answer.
