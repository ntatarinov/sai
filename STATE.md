# Sai — the current state

One screen. DOC-UPDATER rewrites the lines of this block at the end of every run and adds no dated sections (REQ-103, `decisions/0091` item 6). The journal up to the run M0DOCS-20261117-01 is `docs/archive/STATE-until-M0DOCS-20261117-01.md`, a byte copy of the file this one replaced. The iteration is in `PLAN.md`; the program is `docs/program/public-v1/PLAN.md`, its checkpoint `docs/program/public-v1/PROGRESS.md`.

**State:** the program PUBLIC-V1 (`decisions/0091`; the owner's choice of the finished product, `decisions/0115`): milestones M0 «Clean start», M1 «Public URL» and M2 «Accounts, projects, request board» are in progress and M3 has started; the first audit AUD-001 is closed («готов», `docs/audits/README.md`). The check commands run on GitHub only, never on the owner's Windows PC (`decisions/0110`, `0129`); the figures of a run (the GitHub runs, the counts, how it was checked, what is not proved, its Low defects and error-journal entries) are in its release report, named below, and in the status comment of its requirements. **Live on production** https://sai-team.vercel.app (`main` dd54f43, deployed 2026-11-22): the closed-test site on the skeleton (REQ-108, REQ-109, `done` since 2026-11-22 after the re-check `M1RECHECK-20261122-01`; the parts of REQ-108 criteria 2, 11 and 14 that nobody ran in Linux CI are open as ISS-0129), the public landing, how it works, the one-tap demo and the stage scene (REQ-111, REQ-112; `docs/releases/M1CODE-20261119-01.md`, post-deploy record `docs/uat/M1CODE-20261119-01-prod.md` PASS) and the visitor status block «Что работает сейчас» (REQ-113; `docs/releases/M1STATUS-20261122-02.md`, post-deploy record `docs/uat/M1WORDS-20261122-02-prod.md` PASS; the first deploy command answered 404 for two to three minutes, AP-176). Open there: the kk lines are drafts that no native speaker has read (ISS-0127; kk hidden by G9), the owner's look at the two REQ-113 pages on his phone, ISS-0139, ISS-0143. **On `main` since 56387b5, not deployed** (`check.yml` 46344701593 and `app.yml` 46344701533 green on that sha), so production still has no login: accounts, tenancy and backup (M2.2: REQ-114, REQ-115, REQ-120; `docs/releases/M2AUTH-20261123-01.md`); invitations, consent, projects and the request board (M2.3: REQ-116, REQ-117; `docs/releases/M2PROJ-20261124-01.md`; G21 «Похоже» 2026-11-29); the one banner sentence and passwords of 12 to 128 characters (REQ-111 criterion 2, REQ-114 criterion 1; `docs/releases/M2POL-20261129-01.md`; G21 «Похоже»); the job queue, the worker API, the admin section «Программы-исполнители» and the worker program as one Linux container (M2.4: REQ-118, REQ-119; `docs/releases/M2WORK-20261129-01.md`; the owner's G21 on its six final screens is not asked yet). All are `done`. Not proved for them: nothing was read on production; the Neon restore point and the post-deploy records wait for the deploy; no real AI call and no API key (G2, G6). **On `main` a5a2b2d** (`check.yml` 47168315174 and `app.yml` 47168315137 green on that sha, read with `gh run list` on 2026-12-03): the team core changes the build needs (REQ-125, R1.5, run `M3CORE-20261130-01`, `done` 2026-12-03): ENGINE event time that never steps back (ISS-0065 closed), `--bare` and the auth modes subscription and api-key, `--model`, the software role profile and its site writer, lock instances, the CLI version pin, the host hooks `isAuthorized` and `onEvent`, the barrel `tools/src/team/index.js`; RELEASE-VALIDATOR PASS at step 09c, `check.yml` 47158019594 (tools 2369 of 2369) and `app.yml` 47158019544 green on `ci/m3core-5`; `docs/releases/M3CORE-20261130-01.md` (written before the push). The owner sees nothing of it until the build handler (REQ-124). Open from it: ISS-0161 … ISS-0163 (Low), ISS-0164 (Medium: the e2e browser start on GitHub failed two first attempts); ISS-0165 closed by it; AP-188 repeated, AP-189, AP-190. **In work:** REQ-122 (the AI interview) and REQ-123 (the ТЗ versions and approval), `in_progress` since 2026-12-03 (run `M3IV-20261203-01`, `decisions/0145` item 4): the code design `docs/design/M3IV-interview-spec.md` is in rework (step 01c) after the FAIL of its first gate pass (step 01b); the look `docs/design/M3IV-ui.md` is written (step 01g); ORCH's answers to its questions are `decisions/0146`. **Written and checked, not built:** REQ-124 (the build handler of the worker, `pending`, run `M3SPEC-20261130-01`, `decisions/0143`) and REQ-126 (closed-trial guests, `pending`, run `G7ACQ-20261203-01`, `decisions/0145` items 2-3 and Addition 1: at most 3 acquaintances with explicit consent, the AI only when the owner switches it on, never a build; REQ-VALIDATOR PASS at pass 3 of 3, step 02c; REQ-116 got a one-phrase micro-amendment to match and stays `done`); REQ-016, REQ-080, REQ-088 and REQ-091 are `cancelled` with a pointer; the page «что происходит» (REQ-121, run `PAGE-20261129-01`) waits for the owner's «да». **The tools:** every command of `tools/` refuses a Node below 22.23.4 before it writes anything (REQ-110; ISS-0092 closed), and the tools run only on Linux and macOS: on Windows `team`, `team-web`, `pixel-office`, `pixel-office-note` and the e2e runner stop with one Russian line and the real executor refuses with `E_PLATFORM`, while `traces`, `handoffs-check`, `handoff`, `picker` and the WF-06 commands still run (ISS-0132 closed); how each was checked is in the «Закрыто» sections of `docs/issues/ISS-0092-*.md` and `docs/issues/ISS-0132-*.md` and in the REQ-110 status comment; open Low ISS-0140 … ISS-0142, ISS-0144, ISS-0146. The audit AUD-002 (`decisions/0129`) is in progress: wave 1 is done; open ISS-0131 (High, the rewrite of the public history, its own run with a rehearsal, `decisions/0132` item 4) and ISS-0134 … ISS-0138 (Medium). **Decided:** the owner's answers of 2026-12-03 (`decisions/0145`): the worker on a small server, two stages (guests get the interview and the ТЗ first, builds for guests only after the credential proxy), acquaintances as the first guests before the lawyer's answer, the «meeting → ТЗ» prototype tried by him first and the AI-interview decision after 28 January, recordings as sound with a separate transcription, the real API only for showing to live people under a 5-dollar cap; the local Pixel Office tool is no longer developed and nothing of it is deleted; its 14 tool-only defects are closed as «won't fix» (`decisions/0140` item 5); the owner said «Похоже» on the landing (О49, `decisions/0124`), on REQ-113 (`decisions/0132`, which also delegates the release, the protection of `main` and the history) and on M2.3 with the banner (`decisions/0140` item 1); the speaker row of the demo is laid out by content (О45); the reader test uses the pack of pages (`decisions/0131`); temporary `ci/*` branches may be pushed without asking (`decisions/0130`); `playwright-core` 1.64.1 and `@anthropic-ai/sdk` 1.8.0 are pinned (`decisions/0001` Additions); kk stays hidden on production (G9); the work line `m0-records` reaches `main` fast-forward with each release and the records go with it (`decisions/0134` item 2); ORCH closes a handoff only with its written `orch_check` (`decisions/0144` Addition 9).

- Requirements (`docs/requirements.yaml`, the status lines of the blocks, read 2026-12-03T19:02:52Z): 126 in total — 52 done, 4 in progress, 3 blocked, 41 pending, 26 cancelled.
- Open defects (`docs/issues/`, the first line «Серьёзность: …» of each file, read 2026-12-03T19:02:52Z): 119 — 0 critical, 1 high, 13 medium, 105 low.

**Open gates:** the rows of «Owner gates» in `docs/program/public-v1/PROGRESS.md` with no recorded answer (read 2026-12-03T19:04:31Z):

- G6 API key, limit, model (report #M0, after P1)
- G7 Personal data (report #M2)
- G8 Vercel Pro (with G4)
- G9 Kazakh public (report #M1)
- G10 «Открывай»
- G11 «Начинай» (+ `stop` right for customers)
- G14 Domain and Kazakhstan hosting
- G15 Docker on the Mac; server (report #M4)
- G16 E-mail provider (report #M7)
- G17 Anthropic confirmation (report #M7)
- G19 Mac residual risk (only if S4 or P1(c) fails)
- G20 Admin second factor (report #M2)
- G22 Office event source, quality-bar R2 (report #M1)
- WF-05 step 8 (AUD-001)

Owner actions pending (the same file, «Now»): G21 on the six final screens of «Программы-исполнители» of M2.4, the page docs/uat/M2WORK-20261129-01-g21/index.html with the wishes of ISS-0159, before any deploy (owner note: «Посмотри шесть экранов раздела программ-исполнителей и скажи похоже или нет: без этого раздел не выкладываем на сайт»); The deploy of M2.2 to M2.4, all on main 56387b5, by docs/runbooks/release.md: the Neon restore point, SECRET_PEPPER and SETUP_TOKEN_HASH in Vercel, the deploy, /setup.html once, SETUP_TOKEN_HASH removed and a redeploy, then the post-deploy records of M2.2 and M2.3 with his second identity as docs/releases/M2AUTH-20261123-01.md and docs/releases/M2PROJ-20261124-01.md say (owner note: «Сайт пока старый и без входа. Нужны точка восстановления базы и два секрета от тебя: потом выкладка и твой первый вход»); The API key plan, G2 and G6, before any real AI call: the key, the spending limit and the model (decisions/0140 item 4); his answers of 2026-12-03 (decisions/0145 items 1, 2, 7): the worker on a small server that he buys and fills with secrets himself after ORCH's two or three options, real AI only for showing to live people under a 5-dollar cap, builds for guests only after the credential proxy; still open: whether his key may sit in the build process of his own organisation until the credential proxy exists, decisions/0143 lane B О5 (owner note: «Ключ для настоящего ИИ, предел расходов и сервер для исполнителя даёшь только ты: до этого всё работает на тестовых ответах и денег не тратит»); The «meeting → ТЗ» trial, decisions/0145 items 4-6: he tries the prototype himself on his own meetings, a recording goes as sound with a separate transcription (ORCH first shows him two or three ways), the decision about the AI interview comes after 28 January; no code for it is written (owner note: «Запись встречи в ТЗ сначала пробуешь сам на своих встречах: я покажу два-три способа перевести звук в текст, решение про ИИ-интервью после 28 января»); The lawyer's answers on the consent sentences 2 and 5, docs/owner-requests/2026-11-29-lawyer-brief.md (owner note: «Нужны ответы юриста по двум фразам согласия: без них нельзя звать первого настоящего клиента»); G7 «б» before the first real client: until then only his own identities can be invited, and up to 3 acquaintances as closed-trial guests once REQ-126 is built (decisions/0145 item 3) (owner note: «Реши можно ли приглашать других людей: сейчас приглашение работает только на твои собственные адреса, до трёх знакомых можно будет позвать после постройки гостевого входа»); His «да» to build the page «что происходит», REQ-121, written and gated in PAGE-20261129-01 but not built, decisions/0140 item 2 (owner note: «Скажи да и мы построим страницу что происходит: описание готово но без твоего слова не строим»); His answers to three open questions: the two ASVS values of REQ-114, the session lifetimes and the stateful session, the address of a disabled account on the owner card, ISS-0150 f, and whether the page «что происходит» is for him or the first try of the client office, REQ-121 О5 (owner note: «Ждут твоего ответа три вопроса: сколько живёт вход на сайт и нужен ли адрес отключённой записи на карточке и для кого страница что происходит»); His yes to delete the 36 temporary ci/* branches on origin (read with git ls-remote on 2026-12-03T19:04Z) in one batch, decisions/0130 (owner note: «Можно ли удалить временные ветки проверок: без твоего слова мы ничего не удаляем»); A person who knows Kazakh for the kk lines, ISS-0127 and G9 (owner note: «Нужен человек со знанием казахского: до этого казахский язык на сайте скрыт»); REQ-014: the two checks, the count of npm run traces against his private name list and a clone of the repository on another computer (owner note: «Нужны две твои проверки на другом компьютере: без них эта старая работа не закрыта»); His look at the two pages of REQ-113 on his phone, not a gate (owner note: «Открой две страницы на телефоне и скажи всё ли видно: это по желанию и ничего не держит»)

**Next step:** the run M3IV-20261203-01 (REQ-122, REQ-123; R3.1, R3.2): CODE-DESIGNER reworks the code design `docs/design/M3IV-interview-spec.md` by the findings of its first gate pass (step 01c), the design gate runs again, then REQ-122 and REQ-123 are built by WF-02 on the work line. Then, in this order: (1) REQ-124, the build handler of the worker (R3.3), by its own code design and WF-02 run; the low points of its gate are in `decisions/0143` Addition 6, the host rules (pass `env`, never a ready `opts.config`; software builds with bare; synchronous host functions) in `decisions/0144` Addition 6 and `tools/README.md` «A host process»; (2) REQ-126, closed-trial guests, by its own code design and WF-02 run after REQ-122 and REQ-123 are built (`decisions/0145` Addition 1; the gate's Low remarks F10 and F11 go to that design); (3) the owner's open questions: the API key plan and the server (G2, G6, lane B О5 of `decisions/0143`, `decisions/0145` items 1 and 7) and the transcription ways for his «meeting → ТЗ» trial (`decisions/0145` item 5); (4) with the owner: his G21 on the six final screens of M2.4, then M2.5 — the Neon restore point, SECRET_PEPPER and SETUP_TOKEN_HASH in Vercel, the deploy by `docs/runbooks/release.md`, `/setup.html` once, the post-deploy records of M2.2 and M2.3 and report #M2 (it asks G7 and G20). Also open: M1 — report #M1 with the URL (it asks G9 and G22), ISS-0129 and the open items of the re-check `M1RECHECK-20261122-01`; M0 — the run M0DOCS-20261117-01 after its test gate 05d (REQ-103 `in_progress`), M0.13 the records release (the records reach `main` with each release since 8730201; its own acceptance is not recorded) and report #M0 (M0.14); ISS-0131 and the AUD-002 defects ISS-0134 … ISS-0138 with its further waves (`decisions/0129`); ISS-0164 before the next long series of GitHub runs. The open Low defects of each run are named in its release report; those of the landing run are ISS-0124 … ISS-0127 (error-journal entries AP-164 … AP-170). Next free numbers read by ls and grep on 2026-12-03: ISS-0166, AP-191, decision 0147. The checkpoint is `docs/program/public-v1/PROGRESS.md` («Now»).

The three sections below the line are copied verbatim from the old file: the code (`tools/src/contract.js`, `tools/src/apply.js`) and the test TM-01 (`tools/test/team-docs.test.js`) read them. Their text is the record of 2026-10-06, not the current plan.

---

### Решение владельца о старте

**2026-10-06 — решение о старте разработки продукта «виртуальная команда» принято владельцем.** Слова владельца: «Твоя задача — ДОВЕСТИ ПРОДУКТ ДО РАБОЧЕГО СОСТОЯНИЯ.» и «Главная задача этой сессии — получить максимально большой РЕАЛЬНЫЙ прирост готовности продукта». Проверка спроса (ниже) для этого продукта не проводилась — это названный риск (см. `decisions/0015-product-virtual-team-start.md`); владелец может отменить решение. Условие старта ниже относится к прежней идее (примерка одежды / квизы) и сохранено как история.

Прежнее условие (идея с магазинами одежды): не принято. Условие старта, о котором договорились:

1. Написать 20 Instagram-магазинам одежды в Алматы: сколько раз в день спрашивают
   «какой размер взять?», сколько обменов и возвратов из-за размера в месяц.
2. Тем, у кого часто, предложить платный пилот на месяц (ориентир 10 000 ₸).
3. **Старт**, если 1–2 магазина готовы заплатить. **Стоп**, если никто.

Когда владелец примет решение, записать его сюда: дата, результат проверки, решение.

Пометка 2026-10-11 (DOC-UPDATER, прогон `DOC-20261011-01`): прежнее условие с магазинами одежды снято решением владельца
`decisions/0033-drop-clothing-shop-product.md` — это история, не план.

<!-- sai:wf06:start -->
### Рекомендация агентов (WF-06)

Прогон `WF06-20260926-01`, вердикт версии 2 от 2026-09-28.
Рекомендованная идея: **Идея 1 — квизы, которые приводят заявки малому бизнесу** (`01-kviz-zayavki`), уверенность: низкая.

Причины:
- Отрыв минимальный и неустойчивый: 01-kviz-zayavki — 21, 02-sai — 20, разница 1 балл из 30 возможных. Он появился только в раунде 3: в раунде 1 впереди была 02-sai, 23 против 21. Все три правки 02-sai — по −1 (competition_gap 3→2, owner_goals 4→3, no_selling_self 5→4). Если отменить любую одну — ничья 21:21; любые две — 02-sai впереди 22:21; все три — 23:21, как в раунде 1. У 01 правок нет. Поэтому уверенность низкая, а следующий кандидат при провале проверки 01 — 02-sai.
- У 01-kviz-zayavki лучший из четырёх уровень доказательства спроса — demand_evidence 4: оплата самой категории подтверждена фактами покупок (у платного модуля concept.quiz «более 1000» установок), платные тарифы есть у Marquiz, MadTest, Enquiz и др., в Казахстане квиз-модули Битрикса продаются за тенге (Ready.kz, Adena). Не 5: отзывов, кейсов или жалоб именно от казахстанских бизнесов не найдено ни по одному конкуренту, а продажа за тенге — предложение реселлеров, не доказанные покупки. У 02-sai здесь 3: готовность магазинов платить прямо не доказана.
- Из шести критериев у 01-kviz-zayavki и 02-sai три равны (competition_gap 2 и 2, owner_goals 3 и 3, no_selling_self 4 и 4) и три различаются: 01 выше по demand_evidence (4 против 3) и build_fit (4 против 3), 02 выше по cost_to_test (5 против 4). build_fit 4 у 01: механика знакома по Advisor (код пишется заново), фото покупателей нет; у 02 — 3 из-за R3, платной примерки 35–40 ₸ за картинку и замеров каждой вещи. cost_to_test 4 у 01: ручная проверка за 2–4 недели с порогом «2 из 3 платят» до любой постройки; у 02 она ещё дешевле (без кода, 1–2 недели) — 5.

Условия:
- Рекомендуется начать с проверки спроса 01-kviz-zayavki, а не с разработки: код конструктора не пишется, пока после пробного периода фактически не заплатили не меньше 2 из 3 бизнесов (порог из самой идеи).
- Оплатой считаются только полученные деньги — не устное согласие и не похвала («Все хвалят, но никто не платит» — сигнал закрытия в самой идее).
- Считаются целевые заявки, а не все: в конкурентных нишах квизы собирают много некачественных заявок (vc.ru в исследовании 01). Что такое целевая заявка и какое число заявок считать «единицами», записывается до начала проверки.
- Хотя бы один из трёх бизнесов — не личный знакомый владельца: аналитик execution отметил, что готовность знакомых платить завышена, аналитики market и owner_fit в раунде 2 с этим согласились.
- Проверка включает доставку заявки владельцу бизнеса в WhatsApp — единственное из заявленных отличий, которого исследование не нашло у конкурентов; записывается, за что именно бизнес платит, и сравнивается с расходом на WhatsApp-шлюз. В источниках две цены таких сервисов: Wazzup — от 6000 ₸/мес за канал, ChatPush через Albato — от 1690 ₽/мес; оба найдены как платные внешние сервисы для Marquiz, а Wazzup по справке Marquiz пишет клиенту, прошедшему квиз, а не владельцу бизнеса. Расход на собственную доставку заявок владельцу в WhatsApp в источниках не указан — он определяется до начала проверки.
- Если бизнес не разместил ссылку на квиз в своей рекламе или Instagram, его результат записывается как «не проверено», а не как «нет спроса».
- Отрыв от 02-sai — 1 балл, и он держится на каждой из трёх правок раунда 3. Если проверка 01 остановлена по критериям остановки, следующим кандидатом рассматривается 02-sai по её собственному плану (20 Instagram-магазинов в Алматы, 1–2 недели, без кода, платный пилот около 10 000 ₸), а не 03-zhivoy-most (15) или 04-kamery-kpp (11). Решает владелец.
- Вердикт — рекомендация. Проверка начинается только после письменного решения владельца.

Остановиться, если:
- По окончании срока проверки (не более 4 недель) и пробного периода фактически заплатили меньше 2 из 3 бизнесов — конструктор не строится, проверка 01 закрывается.
- У бизнесов, которые разместили ссылку на квиз, целевых заявок за срок проверки нет или меньше порога, записанного до старта («Заявок нет или единицы» — сигнал закрытия в самой идее), — закрыть.
- Через 2 недели квизом не занимается ни один из бизнесов (сигнал закрытия в самой идее) — закрыть.
- Цена, которую бизнесы согласились платить в месяц, не покрывает расход на доставку их заявок в WhatsApp, определённый до начала проверки, — единственное найденное отличие не окупается; в таком виде 01 закрывается.

Решение принимает владелец. До его записи код продукта не пишется.
Подробно: `runs/WF06-20260926-01/verdict-2.md`; следующие шаги для ORCH: `runs/WF06-20260926-01/proposed-actions.json`.
<!-- sai:wf06:end -->

### Что делать дальше — по порядку

1. Владелец: решения одним списком — `PLAN.md`, итерация 6. **Ждёт владельца:** перезапуск
   сервера Pixel Office на порту 4780 (`cd tools && npm run pixel-office`: работает старый код —
   без записи текста и без окна «Просмотр истории»); подтверждение сходства офиса и окна с
   образцами и вида в 2K (снимки `office-actual-1920x1080-2026-10-05.png`,
   `office-actual-2560x1440-2026-10-05.png`, `history-window-1920x1080-2026-10-06.png`,
   `history-window-2560x1440-2026-10-06.png`); согласие на настоящую сессию Claude Code для UAT
   (REQ-001, REQ-007, REQ-008; без него REQ-001 и REQ-007 не станут done); переменная
   `SAI_PIXEL_OFFICE_STORE_TEXT` — по умолчанию хранение текста включено, выключить можно `0`,
   задавать надо и у сервера, и у Claude Code; подтверждение решений 0003–0016 (0015 меняет границу `CLAUDE.md` и `0001`, владелец может отменить); согласие на реальные запуски движка и потолок расходов (ключ API для основного варианта не нужен — вход Claude Code под подпиской); перезапуск сервера Pixel Office после выхода кода; развилка по
   процессам (`docs/business-plan/README.md`, «Решения владельца», решение 2); предложения П1–П8 (`decisions/0006-proposals-to-raise-the-bar.md`, по одному).
2. Владелец: путь на ближайшие 30 дней и остальные решения бизнес-плана —
   `docs/business-plan/README.md`, «Решения владельца»; по Pixel Office — Вопрос 2 документа
   `docs/business-plan/pixel-office-brief.md` (может ли платная версия читать текст сессий на
   компьютере пользователя). Страницу с предоплатой не запускать.
3. ORCH: итерация 2 — шаг 2f (свой репозиторий), затем 2g (проверка на чистой копии, поиск
   следов по всем признакам сразу — AP-024, и первая перепроверка требований в статусе
   done по WF-05).
4. ORCH: после слов владельца по итерации 3 — UAT на настоящей сессии и учёт REQ-001 и
   REQ-007 (статус done ставит DOC-UPDATER только после PASS RELEASE-VALIDATOR).
5. ORCH: итерация 5 — ISS-0002 (возобновить TEST-DESIGNER по
   `handoffs/ISS-0002-20260930-01/step-06-test-designer-r2.json`, затем проверка тестов,
   TEST-RUNNER, RELEASE-VALIDATOR по критерию 11 REQ-002 и учёт), ISS-0003, ISS-0004,
   ISS-0005 (под наблюдением).
6. ORCH до следующего настоящего `apply-verdict`: решить, что делать с `apply-report.json`
   прогона `WF06-20260926-01` — в нём записан более старый хеш `STATE.md`
   (`handoffs/ISS-0002-20260930-01/step-05-reviewer.json`, находка F7).
7. ORCH: дописать в `docs/workflows/WF-06-idea-selection.md`, что делать при E_WRITE и
   остатках прерванного запуска.
8. Учётчики прогонов ISS-0002 и Pixel Office: внести в `docs/anti-patterns.md` оставшиеся
   ошибки процесса — `handoffs/BP-20260930-01/orch-notes.md`, «Кандидаты в журнал ошибок»
   (пп. 2, 3, 5, 7, 8 — ISS-0002; п. 4 (а), (б) — Pixel Office; п. 4 (в) близок к AP-026 —
   сверить), записи хода 2026-10-01 о тестах ISS-0002 и раздел 11 (Q13) проекта
   `docs/design/REQ-001-pixel-office.md`. Следующий свободный номер — AP-039. Номер AP-015 в
   `handoffs/ISS-0002-20260930-01/step-01-issue-fixer.json` и в строке Q13 проекта ISS-0002
   занят записью о знаменателе — ссылку в проекте поправить.
9. После старта: решение 0001 (`decisions/README.md`) — стек и одна команда проверки (Q4).
10. Требования продукта — через WF-01 (REQ-ANALYST → REQ-VALIDATOR).
