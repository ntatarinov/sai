# 0140 — The owner's answers of 2026-11-29 (second message): the ten screens «похоже», the page trial helps in part, «дальше сам делай»

Status: **accepted** (the owner's words, 2026-11-29, chat).

## Question

After M2POL reached `main` (6f80008) ORCH asked the owner five things: G21 «похоже / не похоже» on the ten screens of `docs/uat/M2PROJ-20261124-01-g21/index.html` (the eight screens of M2.3 and the home page with the new banner at 390 and 1470 px); whether the chat trial of the read-only page «что происходит» helps; the first deploy step; the proposal for Pixel Office; the lawyer's answers.

## Owner's words (verbatim)

> Похоже
> Частично помогает, но сам не могу понять до конца
>
>
> А дальше сам делай

## Decision

1. **G21 on the ten screens: «Похоже».** One word for the whole page, so ORCH reads it as the answer for every screen of it (screens 1-8 of M2.3, REQ-116 and REQ-117; screens 9-10, the home page with the banner of REQ-111 criterion 2). G21 for M2.3 and for the new banner is in force. It does not cover the deploy: that stays his (item 4).
2. **The page «что происходит»: helps in part.** This is not the word «помогает» that his order of 2026-11-29 puts before the requirement (step 3). His last line hands the next steps to ORCH, and his own rule for that page says «Сомневаешься — не спрашивай, а запиши допущение». ORCH's assumptions:
   - (a) what he could not follow in the trial is the words of the team, not the four blocks: the trial still carried codes and file names (REQ-113, M2POL, STATE.md, `main`, «передача шаг 01»), role names (оркестратор, агент проверки требований) and a technical proof line («совпадает по отпечатку»);
   - (b) so step 3 goes ahead: the requirement is written for a **plain first version** — every line in everyday Russian, no code, file name, run name or English word on the page itself; the source of a line is shown as a plain phrase («ваше решение от 29.11», «запись проверки от 29.11») with the file behind it as a link; at most one short sentence per line; a short glossary is not a substitute for plain words;
   - (c) his rule «Ничего не строй, пока я не скажу «да»» stays: the requirement is written and gated, nothing of the page is built until his «да»; with the requirement he gets a second, plainer trial on a current task to check assumption (a);
   - (d) the requirement keeps his boundaries word for word: read-only, Windows, nothing invented or translated by the page, only what is recorded, «записи нет» where nothing is recorded, nothing personal and no secret in the notes (the repository is public), Pixel Office not ported.
3. **«А дальше сам делай».** It confirms decisions/0133 and 0134: ORCH goes on along PLAN M2 → M3 → M4 without asking each step. Next is task M2.4 (REQ-118 the job queue and the worker API, REQ-119 the worker as a Linux container), run `M2WORK-20261129-01`, WF-02 FULL.
4. **What it does not change.** The deploy (with the secrets he enters himself, decisions/0139 item 3), deletion of data or branches, G2 (real model runs, money), G6 (the API key) and G7 «б» (the first real client) stay his. The consent sentences 2 and 5 wait for the lawyer.
5. **Pixel Office.** He did not answer the proposal itself; under item 3 ORCH takes it as proposed, because it is easy to undo: no further development of the local Pixel Office tool (`tools/src/pixel-office/`), nothing deleted; its open defects whose subject is that tool alone are closed as «won't fix (decisions/0140)» in their files, each with one line why. The stage scene of the public landing (`app/public/office/`, REQ-112) is product, not that tool, and is not touched by this item.

## Basis

The owner's chat message of 2026-11-29 quoted above; his page request of 2026-11-29 (the order step 1 → step 4, the rule about assumptions); decisions/0133, 0134, 0139.
