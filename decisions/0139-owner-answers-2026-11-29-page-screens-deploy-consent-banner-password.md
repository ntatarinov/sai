# 0139 — The owner's answers of 2026-11-29: the «what is happening» page disputes, the eight screens, the deploy, the first client, the banner, the password length

Status: **accepted** (the owner's words, 2026-11-29, chat).

## Question

After the release of M2.3 ORCH asked the owner six things: the two disputes about the page «что происходит» (the number of failed checks before a stop; Russian notes inside English handoff files), G21 on the eight screens of M2.3, the deploy, G7 «б» for the first real client with the consent sentences 2 and 5, the public banner, and a minimum password length of 12.

## Owner's words (verbatim)

> 1. Страница «что происходит».
>    - Спор о проверках: действует правило, которое уже записано в Sai.
>      Мой текст его не меняет.
>    - Русские заметки в английских файлах: можно, но только в поле
>      заметки для владельца. Всё остальное в файле остаётся английским.
> 2. Экраны: скопируй 8 экранов из временной папки в постоянное место
>    и покажи мне каждый рядом с образцом. Отвечу по каждому «похоже»
>    или «не похоже».
> 3. Выкладка: дай точные шаги по одному. Секреты ввожу сам.
> 4. Первый клиент: «разрешаю» пока не даю, остаются только мои учётные
>    записи. Перепиши второе и пятое предложения согласия простыми
>    словами и подготовь одну страницу для юриста: что ему показать
>    и какие вопросы задать.
> 5. Баннер: да, меняй.
> 6. Пароль: да, 12 символов.

## Decision

1. **Stops after failed checks:** the rule already recorded in Sai holds — the third FAIL of a gate is a stop and a report to the owner (decisions/0079 item 4). **Russian notes:** allowed only in the owner-note field of a handoff; everything else in the file stays English (decisions/0080 stays).
2. **G21 on M2.3:** the eight screens are kept in `docs/uat/M2PROJ-20261124-01-g21/` with `index.html`, each next to the nearest snapshot of the approved sample (`docs/design/samples/picker-v3-approved-2026-10-26/`); the owner answers screen by screen.
3. **Deploy:** ORCH gives exact steps one at a time; the owner enters every secret himself; no secret passes through ORCH or any file.
4. **G7 stays «а»** (only the owner's own accounts). The plain rewrite of consent sentences 2 and 5 and the one-page brief for the lawyer are in `docs/owner-requests/2026-11-29-lawyer-brief.md`; the rewrite enters the product (REQ-116 amendment) only after the lawyer's answer.
5. **Banner:** the released public banner (`test_mode`, REQ-111 criterion 2) takes the new sentence «Sai в закрытом тесте: вход только по приглашению, платные заказы пока не принимаем.»; one key serves every page again.
6. **Password:** the minimum length becomes 12 characters (REQ-114 criterion 1 and every page and rule that names 10).

## Basis

The owner's chat message of 2026-11-29 quoted above; decisions/0079, 0080, 0133, 0134, 0137, 0138.

## Addition 1 — ORCH's answers to the design of run M2POL-20261129-01, 2026-11-29

- **О1 (the common-password list)** The list keeps only entries of 12 characters or more (the 10-11 ones can never be reached at a minimum of 12); the module is filtered once from itself, its header says so, and traces runs over it. No new source.
- **О2 (the longer banner on the released public pages)** The owner's «Баннер: да, меняй.» approves the sentence; ORCH adds the public home page with the new banner at 390 and 1470 px to the G21 page of M2.3 so he sees the final look before the deploy.
- **О3** The kk banner stays a draft until a native speaker reads it (ISS-0127).
