# 0141 — The owner's working rules for every session, and the data the page «что происходит» may read

Status: **accepted** (the owner's words, 2026-11-29, chat; he asked twice for them to be recorded as a decision).

## Question

In his request for the read-only page «что происходит» (`docs/owner-requests/2026-11-29-what-is-happening-page.md`) the owner said: «Моё слово: этой странице можно брать данные из файлов передач, решений и моих запросов … Запиши это как решение.» and, under «КАК СО МНОЙ РАБОТАТЬ», «Запиши эти правила в Sai как решение, чтобы они действовали в каждой сессии, а не только в этой.» This record does both. The page itself is decided in decisions/0140 item 2.

## Owner's words (verbatim)

> - Моё слово: этой странице можно брать данные из файлов передач, решений
>   и моих запросов, а не только из событий Claude Code. Правило правды
>   остаётся: ничего выдуманного, ничего задним числом, время настоящее.
>   Запиши это как решение. Это слово только про эту страницу: открытый
>   вопрос про офис проекта в продукте (G22) оно не закрывает.

> КАК СО МНОЙ РАБОТАТЬ
> - Моё слово о самостоятельности остаётся: технические решения без
>   существенного риска команда принимает сама.
> - Когда задачу даю я своими словами: один раз в начале коротко напиши,
>   как понял, и дождись моего «да». Для задач, которые команда берёт
>   сама из плана, ждать не нужно: понимание видно на странице.
> - Сомневаешься — не спрашивай, а запиши допущение. Я увижу и поправлю.
> - Спрашивай сразу только в двух случаях: решение трудно отменить, или
>   мои слова можно понять двумя очень разными способами.
> - Отвечаю я в чате. Страница только показывает.
> - Когда я что-то подтвердил — обнови инструкции агентов обычным порядком
>   Sai и покажи это в блоке «Подтверждено».
> - Веди себя как опытный разработчик: предлагай, предупреждай о рисках,
>   говори прямо, где не уверен, и спорь со мной, если я не прав.
> - Остановки, которые в Sai уже есть (три неудачные проверки, мои решения
>   о деньгах, публикации и удалении), остаются как есть.
> - Запиши эти правила в Sai как решение, чтобы они действовали в каждой
>   сессии, а не только в этой.

> - Репозиторий открыт всем: в заметках только про задачу, ничего личного
>   обо мне и никаких секретов.

## Decision

1. **Data of the page.** The page «что происходит» may read the handoff files (`handoffs/**`), the decisions (`decisions/**`) and the owner's requests (`docs/owner-requests/**`), not only Claude Code events. The rule of truth (quality-bar R2) stays: nothing invented, nothing written after the fact, real times. This permission is for that page only; G22 (the event source of the product's project office) stays open.
2. **Working rules, in force in every session from 2026-11-29** (they add to decisions/0133 and 0134 and change neither):
   - (a) technical decisions without significant risk are taken by the team;
   - (b) a task the owner gives in his own words: ORCH writes once, at the start, briefly how it understood it and waits for his «да»; a task the team takes from the plan does not wait;
   - (c) on a doubt ORCH does not ask: it records an assumption where he will see it (the report, and the page «Сомнения» once it exists);
   - (d) ORCH asks at once only when a decision is hard to undo or his words can be read in two very different ways;
   - (e) he answers in the chat; the page only shows;
   - (f) what he confirms is written into the agents' instructions by the usual order of Sai (a decision record, then the role or workflow file through its own run) and shown to him as «what changed»;
   - (g) ORCH acts as an experienced developer: proposes, warns about risks, says plainly where it is not sure, and argues when it thinks he is wrong;
   - (h) the existing stops stay as they are: the third FAIL of a gate (decisions/0079 item 4, decisions/0139 item 1), and his decisions about money, publication and deletion;
   - (i) the repository is public: notes hold only the task, nothing personal about the owner and no secret.
3. **How this is kept across sessions.** This record is in `decisions/` and wins over the role and workflow files (CLAUDE.md, «If instructions disagree»). The fitting role and workflow wording follows through a run of its own when the page requirement is built (decisions/0140 item 2); until then this record is the rule.

## Basis

The owner's request of 2026-11-29 (`docs/owner-requests/2026-11-29-what-is-happening-page.md`, sections «ОТКУДА БЕРУТСЯ СЛОВА», «КАК СО МНОЙ РАБОТАТЬ», «ГРАНИЦЫ»); decisions/0079, 0133, 0134, 0139, 0140; quality-bar R2.

## Addition 1 — ORCH's answers to the open questions of REQ-121 (run PAGE-20261129-01, step 01), 2026-11-29

- **О1 (the source of «Ждёт тебя»).** The owner said «Бери их из списка, который в Sai уже ведётся»; that list is «Owner actions pending» in `docs/program/public-v1/PROGRESS.md` («Now»). ORCH reads item 1 of this decision together with that sentence: the page may also read that one bullet. Each item of it gets one plain Russian line as its owner note (decisions/0139 item 1: Russian only in the field meant for the owner), next to the English text. Recorded as an assumption for the owner; he can correct it. The list is brought up to date by the next DOC-UPDATER.
- **О2** a local command at the start of a session, a fixed port outside 4780-4782 and 4790, the link kept as a bookmark: taken. **О3** «ты», as his own heading: taken. **О4** «главный агент» for ORCH, an agent named by its stage: taken. **О6** the order check plus the live snapshots, no stronger proof: taken. **О7** one rule inside the existing `handoffs-check`, no new role or review step: taken (his words forbid new roles and checks «сверх обычного порядка Sai»; a rule of the existing check command is that order).
- **О5** (a page for him or the first try of the client office) stays his: «Не решай сам». It is asked with the two-week question.
- Process note: ORCH wrote a `started_at` a few minutes ahead of the clock in this handoff and in `handoffs/M2WORK-20261129-01/step-01-code-designer.json`; `handoffs-check` H6 caught it until the clock passed. Times are read from the clock from now on.

## Addition 2 — ORCH's corrections after the REQ-VALIDATOR FAIL of REQ-121 (step 02, pass 1), 2026-11-29

- **О1 corrected (finding F1, I1).** Addition 1 named a bullet «Owner actions pending» in `PROGRESS.md`; there is none. The list Sai keeps is the paragraph «Owner actions pending» of `STATE.md`, written by DOC-UPDATER under REQ-103 (checked by CD-2). The page may read that paragraph; DOC-UPDATER is its one writer and keeps it current at the end of every run; each item carries one plain Russian line as its owner note. Still an assumption for the owner.
- **The time of ORCH's note (F3).** `context.owner_note.at` is ORCH's own clock reading when it fills the handoff: not earlier than `created_at`, not later than the agent's `understood.at`. `handoff new` is not changed for this.
- **A local server on Windows (F4, I2).** decisions/0134 item 4 and REQ-110 make Windows a client for the team tools; the owner's newer and narrower words for this page («Я открываю её в браузере на Windows») ask for a page there. ORCH reads them as allowing ONE read-only local server for this page only, listed by name next to the thin tools; nothing else of `tools/` starts on Windows and Pixel Office stays not ported. Recorded as an assumption for the owner, easy to undo (the page can become a static file written by a command instead).
