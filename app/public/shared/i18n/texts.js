// The texts of the public pages, key → { ru, kk, en } (the code design of the public landing, 4.1;
// ARCH §17): data only. A page script sets every text by textContent in the language of the page;
// the static pages hold the ru value. A placeholder {name} is filled by the page. The keys with the
// prefix order_ are the order texts, which the public set of the build leaves out; no other key
// starts with it. Every value keeps the text rules of ../text-rules.js and the word lists of the
// lint in its language.
import { SOURCE_LANGS } from "./lang.js";

export const LANGS = SOURCE_LANGS;

export const TEXTS = Object.freeze({
  // The frame of every page: the skip link, the header bar, the test-mode strip and the footer.
  skip_link: Object.freeze({
    ru: "Перейти к основному содержанию",
    kk: "Басты мазмұнға өту",
    en: "Skip to main content",
  }),
  brand_name: Object.freeze({ ru: "Sai", kk: "Sai", en: "Sai" }),
  brand_tile: Object.freeze({ ru: "S", kk: "S", en: "S" }),
  lang_group: Object.freeze({ ru: "Язык", kk: "Тіл", en: "Language" }),
  lang_ru: Object.freeze({ ru: "RU", kk: "RU", en: "RU" }),
  lang_kk: Object.freeze({ ru: "ҚАЗ", kk: "ҚАЗ", en: "ҚАЗ" }),
  lang_en: Object.freeze({ ru: "EN", kk: "EN", en: "EN" }),
  theme_name: Object.freeze({ ru: "Тема", kk: "Тақырып", en: "Theme" }),
  theme_auto: Object.freeze({ ru: "Авто", kk: "Авто", en: "Auto" }),
  theme_light: Object.freeze({ ru: "Светлая", kk: "Ашық", en: "Light" }),
  theme_dark: Object.freeze({ ru: "Тёмная", kk: "Қараңғы", en: "Dark" }),
  test_mode: Object.freeze({
    ru: "Sai в закрытом тесте: вход только по приглашению, платные заказы пока не принимаем.",
    kk: "Sai жабық сынақта: кіру тек шақыру бойынша, ақылы тапсырыстарды әзірге қабылдамаймыз.",
    en: "Sai is in a closed test: sign-in by invitation only; we do not take paid orders yet.",
  }),
  ai_disclosure: Object.freeze({
    ru: "Работу в Sai выполняют ИИ-агенты (искусственный интеллект). Их ответы могут быть неточными.",
    kk: "Sai-дағы жұмысты ЖИ-агенттер (жасанды интеллект) орындайды. Олардың жауаптары дәл болмауы мүмкін.",
    en: "The work in Sai is done by AI agents (artificial intelligence). Their answers may be inaccurate.",
  }),
  nav_landing: Object.freeze({ ru: "Главная", kk: "Басты бет", en: "Home" }),
  nav_how: Object.freeze({
    ru: "Как это работает",
    kk: "Бұл қалай жұмыс істейді",
    en: "How it works",
  }),
  nav_demo: Object.freeze({
    ru: "Демо-опрос",
    kk: "Демо-сауалнама",
    en: "Demo survey",
  }),
  to_landing: Object.freeze({
    ru: "На главную",
    kk: "Басты бетке",
    en: "Go to the home page",
  }),
  kk_note: Object.freeze({
    ru: "Перевод на казахский язык ещё проверяется и может быть неточным.",
    kk: "Қазақ тіліне аударма әлі тексерілуде және дәл болмауы мүмкін.",
    en: "The Kazakh translation is still being checked and may be inaccurate.",
  }),

  // The page titles.
  closed_test: Object.freeze({
    ru: "Sai — закрытое тестирование",
    kk: "Sai — жабық тестілеу",
    en: "Sai — closed testing",
  }),
  title_how: Object.freeze({
    ru: "Как это работает — Sai",
    kk: "Бұл қалай жұмыс істейді — Sai",
    en: "How it works — Sai",
  }),
  title_demo: Object.freeze({
    ru: "Демо-опрос — Sai",
    kk: "Демо-сауалнама — Sai",
    en: "Demo survey — Sai",
  }),
  title_404: Object.freeze({
    ru: "Страница не найдена — Sai",
    kk: "Бет табылмады — Sai",
    en: "Page not found — Sai",
  }),

  // The stage scene: the stage words and the role titles of the four desks, the door, «Вы», the
  // caption, the text list and the live lines.
  stage_1: Object.freeze({ ru: "Принято", kk: "Қабылданды", en: "Accepted" }),
  stage_2: Object.freeze({
    ru: "Готовим документацию",
    kk: "Құжаттама дайындалуда",
    en: "Preparing documentation",
  }),
  stage_3: Object.freeze({
    ru: "Готовим спецификацию",
    kk: "Спецификация дайындалуда",
    en: "Preparing specification",
  }),
  stage_4: Object.freeze({
    ru: "Готово к просмотру",
    kk: "Қарауға дайын",
    en: "Ready to view",
  }),
  role_1: Object.freeze({
    ru: "Руководитель проекта",
    kk: "Жоба жетекшісі",
    en: "Project manager",
  }),
  role_2: Object.freeze({ ru: "Аналитик", kk: "Талдаушы", en: "Analyst" }),
  role_3: Object.freeze({
    ru: "Разработчик",
    kk: "Әзірлеуші",
    en: "Developer",
  }),
  role_4: Object.freeze({ ru: "Проверяющий", kk: "Тексеруші", en: "Reviewer" }),
  you: Object.freeze({ ru: "Вы", kk: "Сіз", en: "You" }),
  scene_caption: Object.freeze({
    ru: "Картинка показывает этапы работы, а не движения людей.",
    kk: "Сурет адам қимылын емес, жұмыс кезеңдерін көрсетеді.",
    en: "The picture shows work stages, not people’s movements.",
  }),
  scene_alt: Object.freeze({
    ru: "Пиксельный офис Sai: дверь и четыре стола с этапами работы",
    kk: "Sai пиксельдік кеңсесі: есік және жұмыс кезеңдері бар төрт үстел",
    en: "Sai's pixel office: a door and four desks, one for each stage of work",
  }),
  door_tagline: Object.freeze({
    ru: "ИИ-команда",
    kk: "ЖИ-команда",
    en: "AI team",
  }),
  you_at_door: Object.freeze({
    ru: "Вы у двери",
    kk: "Сіз есік алдындасыз",
    en: "You are at the door",
  }),
  you_at_desk: Object.freeze({
    ru: "Вы у стола {n}: {stage}",
    kk: "Сіз {n}-үстелдің жанындасыз: {stage}",
    en: "You are at desk {n}: {stage}",
  }),
  desk_line: Object.freeze({
    ru: "{n} · {stage} — {role}",
    kk: "{n} · {stage} — {role}",
    en: "{n} · {stage} — {role}",
  }),
  live_answer: Object.freeze({
    ru: "Ответ принят: {option}",
    kk: "Жауап қабылданды: {option}",
    en: "Answer accepted: {option}",
  }),
  live_back: Object.freeze({
    ru: "Назад к вопросу {i}",
    kk: "{i}-сұраққа оралу",
    en: "Back to question {i}",
  }),
  live_result: Object.freeze({
    ru: "Результат готов: {kind}",
    kk: "Нәтиже дайын: {kind}",
    en: "Result ready: {kind}",
  }),
  live_desk: Object.freeze({
    ru: "Стол {n}: {stage}",
    kk: "{n}-үстел: {stage}",
    en: "Desk {n}: {stage}",
  }),

  // The landing: the hero and the four stages.
  landing_h1: Object.freeze({
    ru: "ИИ-команда для вашей идеи",
    kk: "Идеяңызға арналған ЖИ-команда",
    en: "An AI team for your idea",
  }),
  landing_pitch: Object.freeze({
    ru: "Вы описываете идею своими словами, а ИИ-агенты уточняют её, пишут ТЗ и после вашего одобрения собирают результат.",
    kk: "Идеяны өз сөзіңізбен сипаттайсыз, ал ЖИ-агенттер оны нақтылап, ТТ жазады және сіз мақұлдаған соң нәтижені құрастырады.",
    en: "You describe your idea in your own words. AI agents clarify it, write the requirements and, once you approve, build the result.",
  }),
  cta_demo: Object.freeze({
    ru: "Пройти демо-опрос",
    kk: "Демо-сауалнамадан өту",
    en: "Take the demo survey",
  }),
  cta_how: Object.freeze({
    ru: "Как это работает",
    kk: "Бұл қалай жұмыс істейді",
    en: "How it works",
  }),
  stages_title: Object.freeze({
    ru: "Четыре этапа работы",
    kk: "Жұмыстың төрт кезеңі",
    en: "Four stages of work",
  }),
  stage_1_sub: Object.freeze({
    ru: "Идея и короткий опрос",
    kk: "Идея және қысқа сауалнама",
    en: "Idea and a short interview",
  }),
  stage_2_sub: Object.freeze({
    ru: "Техническое задание и правки",
    kk: "Техникалық тапсырма мен түзетулер",
    en: "Requirements and edits",
  }),
  stage_3_sub: Object.freeze({
    ru: "Задачи и разработка по ТЗ",
    kk: "Тапсырмалар, ТТ бойынша әзірлеу",
    en: "Tasks and development based on the requirements",
  }),
  stage_4_sub: Object.freeze({
    ru: "Вы проверяете и принимаете работу",
    kk: "Сіз жұмысты тексеріп, қабылдайсыз",
    en: "You check and accept the work",
  }),

  // «How it works»: the intro, the text of each stage and the topic panels.
  how_eyebrow: Object.freeze({
    ru: "Как это работает",
    kk: "Бұл қалай жұмыс істейді",
    en: "How it works",
  }),
  how_h1: Object.freeze({
    ru: "От идеи до готового результата",
    kk: "Идеядан дайын нәтижеге дейін",
    en: "From an idea to a finished result",
  }),
  how_pitch: Object.freeze({
    ru: "Четыре этапа: идея, техническое задание, разработка и проверка. На каждом этапе видно, кто работает и что решаете вы.",
    kk: "Төрт кезең: идея, техникалық тапсырма, әзірлеу және тексеру. Әр кезеңде кім жұмыс істеп жатқаны және сіз нені шешетініңіз көрінеді.",
    en: "Four stages: the idea, the requirements, development and review. At each stage you can see who is working and what you decide.",
  }),
  how_stage_1_text: Object.freeze({
    ru: "Вы описываете идею своими словами. ИИ-аналитик задаёт уточняющие вопросы, пока задача не станет ясной.",
    kk: "Сіз идеяны өз сөзіңізбен сипаттайсыз. ЖИ-талдаушы міндет анық болғанша нақтылау сұрақтарын қояды.",
    en: "You describe your idea in your own words. The AI analyst asks clarifying questions until the task is clear.",
  }),
  how_stage_2_text: Object.freeze({
    ru: "По вашим ответам ИИ-аналитик пишет техническое задание. Вы читаете его, комментируете и правите, а когда всё верно, утверждаете.",
    kk: "Жауаптарыңыз бойынша ЖИ-талдаушы техникалық тапсырма жазады. Сіз оны оқып, пікір қалдырып, түзетесіз, ал бәрі дұрыс болғанда бекітесіз.",
    en: "Based on your answers, the AI analyst writes the requirements. You read them, comment on them and make edits, and when everything is right, you approve them.",
  }),
  how_stage_3_text: Object.freeze({
    ru: "Когда разработка запущена, руководитель проекта делит утверждённое ТЗ на задачи, а разработчик собирает по ним продукт.",
    kk: "Әзірлеу іске қосылғанда жоба жетекшісі бекітілген ТТ-ны тапсырмаларға бөледі, ал әзірлеуші солар бойынша өнімді құрастырады.",
    en: "Once development has started, the project manager splits the approved requirements into tasks. The developer builds the product from them.",
  }),
  how_stage_4_text: Object.freeze({
    ru: "Проверяющий сверяет работу с ТЗ. Затем вы открываете результат, проверяете его и принимаете или просите исправить.",
    kk: "Тексеруші жұмысты ТТ-мен салыстырады. Содан кейін сіз нәтижені ашып, тексересіз және қабылдайсыз немесе түзетуді сұрайсыз.",
    en: "The reviewer checks the work against the requirements. Then you open the result, check it and accept it or ask for fixes.",
  }),
  how_what_title: Object.freeze({
    ru: "Что такое Sai",
    kk: "Sai деген не",
    en: "What Sai is",
  }),
  how_what_text: Object.freeze({
    ru: "Sai — команда ИИ-агентов для бизнеса. Вы описываете идею, а агенты уточняют её, пишут техническое задание и собирают результат. Сейчас Sai работает в закрытом тестовом режиме.",
    kk: "Sai — бизнеске арналған ЖИ-агенттер командасы. Сіз идеяны сипаттайсыз, ал агенттер оны нақтылап, техникалық тапсырма жазады және нәтижені құрастырады. Қазір Sai жабық сынақ режимінде жұмыс істейді.",
    en: "Sai is a team of AI agents for business. You describe an idea, and the agents clarify it, write the requirements and build the result. Sai is currently running in closed test mode.",
  }),
  how_ai_title: Object.freeze({
    ru: "Что умеют ИИ-агенты и чего не умеют",
    kk: "ЖИ-агенттер не істей алады және не істей алмайды",
    en: "What AI agents can and cannot do",
  }),
  how_ai_text: Object.freeze({
    ru: "ИИ-агенты задают вопросы, пишут техническое задание и код, проверяют работу друг друга. Они не делают серверы, вход по паролю, приём оплаты и мобильные приложения. Агенты могут ошибаться, поэтому ТЗ утверждаете вы, и результат принимаете тоже вы.",
    kk: "ЖИ-агенттер сұрақтар қояды, техникалық тапсырма мен код жазады, бір-бірінің жұмысын тексереді. Олар серверлерді, құпиясөзбен кіруді, төлем қабылдауды және мобильді қосымшаларды жасамайды. Агенттер қателесуі мүмкін, сондықтан ТТ-ны сіз бекітесіз, нәтижені де сіз қабылдайсыз.",
    en: "AI agents ask questions, write the requirements and the code, and check each other’s work. They do not build servers, password sign-in, payment processing or mobile apps. Agents can make mistakes, so you approve the requirements and you are the one who accepts the result.",
  }),
  idea_title: Object.freeze({
    ru: "Как описать идею",
    kk: "Идеяны қалай сипаттау керек",
    en: "How to describe an idea",
  }),
  idea_text: Object.freeze({
    ru: "Напишите простыми словами, для кого это, что человек должен сделать и что увидеть в итоге. О технике не думайте: уточняющие вопросы задаст ИИ-аналитик.",
    kk: "Қарапайым сөздермен жазыңыз: бұл кімге арналған, адам не істеуі керек және соңында не көреді. Техникалық жағы туралы ойламаңыз: нақтылау сұрақтарын ЖИ-талдаушы қояды.",
    en: "Write in plain words who it is for. Say what a person needs to do and what they should see at the end. Do not worry about the technical side: the AI analyst will ask clarifying questions.",
  }),
  idea_example: Object.freeze({
    ru: "Пример хорошего описания: «Страница для моей студии йоги: расписание занятий, тренеры и запись по телефону».",
    kk: "Жақсы сипаттаманың мысалы: «Йога студиям үшін бет: сабақтар кестесі, жаттықтырушылар және телефон арқылы жазылу».",
    en: "Example of a good description: “A page for my yoga studio: class schedule, instructors and booking by phone.”",
  }),
  idea_invited: Object.freeze({
    ru: "В тестовом режиме идеи описывают только приглашённые участники.",
    kk: "Сынақ режимінде идеяларды тек шақырылған қатысушылар сипаттайды.",
    en: "In test mode, only invited participants describe ideas.",
  }),
  how_interview_title: Object.freeze({
    ru: "Как проходит опрос",
    kk: "Сауалнама қалай өтеді",
    en: "How the interview goes",
  }),
  how_interview_text: Object.freeze({
    ru: "ИИ-аналитик задаёт вопросы по вашей идее по одному. К каждому есть готовые ответы в одно нажатие, вариант «Не знаю» и поле для своего ответа. Опрос заканчивается, когда всё ясно, или раньше, если вы так решите.",
    kk: "ЖИ-талдаушы идеяңыз бойынша сұрақтарды бір-бірден қояды. Әр сұраққа бір басумен таңдалатын дайын жауаптар, «Білмеймін» нұсқасы және өз жауабыңызға арналған өріс бар. Сауалнама бәрі анық болғанда аяқталады, ал сіз шешсеңіз — одан ертерек.",
    en: "The AI analyst asks questions about your idea one at a time. Each question comes with ready-made answers you can choose with one tap. There is also a “Not sure” option and a field for your own answer. The interview ends when everything is clear, or earlier if you choose.",
  }),
  how_spec_title: Object.freeze({
    ru: "Как создаётся техническое задание",
    kk: "Техникалық тапсырма қалай жасалады",
    en: "How the requirements are written",
  }),
  how_spec_text: Object.freeze({
    ru: "По ответам ИИ-аналитик пишет первую версию ТЗ: цели, экраны, данные, ограничения и открытые вопросы. У каждого пункта видно, из какого ответа он взят, а догадки отмечены отдельно.",
    kk: "Жауаптар бойынша ЖИ-талдаушы ТТ-ның бірінші нұсқасын жазады: мақсаттар, экрандар, деректер, шектеулер және ашық сұрақтар. Әр тармақтың қай жауаптан алынғаны көрінеді, ал болжамдар бөлек белгіленеді.",
    en: "From the answers, the AI analyst writes the first version of the requirements. It covers goals, screens, data, constraints and open questions. Each item shows which answer it came from, and assumptions are marked separately.",
  }),
  how_fix_title: Object.freeze({
    ru: "Как проверить и исправить ТЗ",
    kk: "ТТ-ны қалай тексеріп, түзетуге болады",
    en: "How to check and fix the requirements",
  }),
  how_fix_text: Object.freeze({
    ru: "Прочитайте ТЗ, оставьте комментарий к любому разделу или исправьте текст сами. Каждая правка даёт новую версию с причиной изменения, и две версии можно сравнить рядом.",
    kk: "ТТ-ны оқып, кез келген бөлімге пікір қалдырыңыз немесе мәтінді өзіңіз түзетіңіз. Әр түзету өзгеріс себебі көрсетілген жаңа нұсқа береді, ал екі нұсқаны қатар салыстыруға болады.",
    en: "Read the requirements, leave a comment on any section or edit the text yourself. Each edit makes a new version with the reason for the change. Two versions can be compared side by side.",
  }),
  how_approve_title: Object.freeze({
    ru: "Как утвердить требования",
    kk: "Талаптарды қалай бекітуге болады",
    en: "How to approve the requirements",
  }),
  how_approve_text: Object.freeze({
    ru: "Когда ТЗ вас устраивает, вы утверждаете эту версию. Утверждённая версия больше не меняется: новая правка станет следующей версией и потребует нового утверждения.",
    kk: "ТТ сізді қанағаттандырғанда, осы нұсқаны бекітесіз. Бекітілген нұсқа енді өзгермейді: жаңа түзету келесі нұсқа болады және қайта бекітуді қажет етеді.",
    en: "When you are happy with the requirements, you approve this version. An approved version no longer changes: a new edit becomes the next version and needs approval again.",
  }),
  how_start_title: Object.freeze({
    ru: "Как запускается разработка",
    kk: "Әзірлеу қалай іске қосылады",
    en: "How development starts",
  }),
  how_start_text: Object.freeze({
    ru: "Разработка начинается только с утверждённого ТЗ. В тестовом режиме её запускает только владелец Sai и подтверждает запуск своим паролем.",
    kk: "Әзірлеу тек бекітілген ТТ бойынша басталады. Сынақ режимінде оны тек Sai иесі іске қосады және іске қосуды өз құпиясөзімен растайды.",
    en: "Development starts only from approved requirements. In test mode, only the owner of Sai starts it and confirms the start with a password.",
  }),
  how_office_title: Object.freeze({
    ru: "Для чего нужен пиксельный офис",
    kk: "Пиксельдік кеңсе не үшін қажет",
    en: "What the pixel office is for",
  }),
  how_office_text: Object.freeze({
    ru: "У каждого проекта есть свой закрытый пиксельный офис. Он показывает только настоящую работу агентов над этим проектом и открывается только тем, у кого есть доступ. Картинка на этой странице лишь показывает этапы работы.",
    kk: "Әр жобаның өз жабық пиксельдік кеңсесі бар. Ол агенттердің осы жоба бойынша нақты жұмысын ғана көрсетеді және тек рұқсаты барларға ашылады. Осы беттегі сурет тек жұмыс кезеңдерін көрсетеді.",
    en: "Each project has its own private pixel office. It shows only the agents’ real work on that project and opens only to people with access. The picture on this page only shows the stages of work.",
  }),
  how_result_title: Object.freeze({
    ru: "Как получить, проверить и принять результат",
    kk: "Нәтижені қалай алуға, тексеруге және қабылдауға болады",
    en: "How to get, check and accept the result",
  }),
  how_result_text: Object.freeze({
    ru: "Готовый результат открывается для просмотра в отдельной вкладке и скачивается архивом. Сверьте его с утверждённым ТЗ: если всё верно, примите работу, если нет, опишите, что исправить.",
    kk: "Дайын нәтиже бөлек қойындыда қарау үшін ашылады және мұрағат түрінде жүктеп алынады. Оны бекітілген ТТ-мен салыстырыңыз: бәрі дұрыс болса, жұмысты қабылдаңыз, болмаса, нені түзету керегін жазыңыз.",
    en: "The finished result opens for viewing in a separate tab and can be downloaded as an archive. Compare it with the approved requirements. If everything is right, accept the work; if not, describe what to fix.",
  }),

  // The demo survey: its states and messages, the live strip, the result and the «Описать идею»
  // panel.
  demo_loading: Object.freeze({
    ru: "Загружаем вопросы…",
    kk: "Сұрақтар жүктелуде…",
    en: "Loading the questions…",
  }),
  demo_error: Object.freeze({ ru: "Ошибка", kk: "Қате", en: "Error" }),
  demo_failed: Object.freeze({
    ru: "Не удалось загрузить данные",
    kk: "Деректерді жүктеу мүмкін болмады",
    en: "Could not load the data",
  }),
  demo_offline: Object.freeze({
    ru: "Нет связи с сервером",
    kk: "Сервермен байланыс жоқ",
    en: "No connection to the server",
  }),
  demo_what_now: Object.freeze({
    ru: "Попробуйте ещё раз или вернитесь на главную.",
    kk: "Қайталап көріңіз немесе басты бетке өтіңіз.",
    en: "Try again or go back to the home page.",
  }),
  demo_retry: Object.freeze({
    ru: "Повторить",
    kk: "Қайталау",
    en: "Try again",
  }),
  demo_question_of: Object.freeze({
    ru: "Вопрос {i} из {n}",
    kk: "Сұрақ {i} / {n}",
    en: "Question {i} of {n}",
  }),
  demo_back: Object.freeze({ ru: "Назад", kk: "Артқа", en: "Back" }),
  demo_unsure: Object.freeze({
    ru: "Не знаю",
    kk: "Білмеймін",
    en: "Not sure",
  }),
  demo_your_answers: Object.freeze({
    ru: "Ваши ответы",
    kk: "Жауаптар",
    en: "Your answers",
  }),
  demo_k_of_n: Object.freeze({
    ru: "{k} из {n}",
    kk: "{k} / {n}",
    en: "{k} of {n}",
  }),
  demo_start_hint: Object.freeze({
    ru: "Ответьте на вопрос — здесь появятся ваши ответы.",
    kk: "Сұраққа жауап беріңіз — жауаптарыңыз осында шығады.",
    en: "Answer a question — your answers will appear here.",
  }),
  demo_enough: Object.freeze({
    ru: "Хватит, к результату",
    kk: "Жеткілікті, нәтижеге өту",
    en: "That’s enough, show the result",
  }),
  demo_not_sure: Object.freeze({
    ru: "Не знаю",
    kk: "Білмеймін",
    en: "Not sure",
  }),
  demo_close: Object.freeze({ ru: "Закрыть", kk: "Жабу", en: "Close" }),
  demo_result_title: Object.freeze({
    ru: "Результат по вашим ответам",
    kk: "Жауаптарыңыз бойынша нәтиже",
    en: "Result based on your answers",
  }),
  demo_result_sub: Object.freeze({
    ru: "Любой ответ можно изменить одним нажатием.",
    kk: "Кез келген жауапты бір басумен өзгертуге болады.",
    en: "You can change any answer with one tap.",
  }),
  demo_receipt_head: Object.freeze({
    ru: "Sai · демо-опрос",
    kk: "Sai · демо-сауалнама",
    en: "Sai · demo survey",
  }),
  demo_fits: Object.freeze({
    ru: "Подходит",
    kk: "Сәйкес келеді",
    en: "Good fit",
  }),
  demo_accuracy: Object.freeze({
    ru: "Учтено ответов",
    kk: "Ескерілген жауаптар",
    en: "Answers counted",
  }),
  demo_also_fits: Object.freeze({
    ru: "Также подходит: {names}",
    kk: "Сондай-ақ сәйкес келеді: {names}",
    en: "Also a good fit: {names}",
  }),
  demo_putting: Object.freeze({
    ru: "Собираем результат…",
    kk: "Нәтиже дайындалуда…",
    en: "Putting the result together…",
  }),
  demo_includes: Object.freeze({
    ru: "Что входит",
    kk: "Не кіреді",
    en: "What it includes",
  }),
  demo_not_fit: Object.freeze({
    ru: "Лучше другое решение, если",
    kk: "Басқа шешім қажет болатын жағдайлар",
    en: "Another solution is better if",
  }),
  nobuild_title: Object.freeze({
    ru: "Чего Sai пока не делает",
    kk: "Sai әзірге не істемейді",
    en: "What Sai does not build yet",
  }),
  nobuild_1: Object.freeze({
    ru: "Серверы, API и базы данных",
    kk: "Серверлер, API және дерекқорлар",
    en: "Servers, APIs and databases",
  }),
  nobuild_2: Object.freeze({
    ru: "Вход по логину и паролю",
    kk: "Логин мен құпиясөз арқылы кіру",
    en: "Sign-in with a login and password",
  }),
  nobuild_3: Object.freeze({
    ru: "Приём оплаты",
    kk: "Төлем қабылдау",
    en: "Accepting payments",
  }),
  nobuild_4: Object.freeze({
    ru: "Настоящая отправка писем и сообщений в мессенджеры",
    kk: "Хаттар мен мессенджер хабарламаларын нақты жіберу",
    en: "Sending real emails and messenger messages",
  }),
  nobuild_5: Object.freeze({
    ru: "Связь с внешними системами учёта и CRM",
    kk: "Сыртқы есеп жүйелерімен және CRM-мен байланыс",
    en: "Connections to external accounting and CRM systems",
  }),
  nobuild_6: Object.freeze({
    ru: "Сбор данных с чужих сайтов",
    kk: "Бөгде сайттардан деректер жинау",
    en: "Collecting data from third-party websites",
  }),
  nobuild_7: Object.freeze({
    ru: "Расширения для браузера",
    kk: "Браузерге арналған кеңейтімдер",
    en: "Browser extensions",
  }),
  nobuild_8: Object.freeze({
    ru: "Мобильные приложения",
    kk: "Мобильді қосымшалар",
    en: "Mobile apps",
  }),
  nobuild_9: Object.freeze({
    ru: "То, что требует секретных ключей или паролей",
    kk: "Құпия кілт немесе құпиясөз қажет ететін нәрселер",
    en: "Anything that needs secret keys or passwords",
  }),
  nobuild_10: Object.freeze({
    ru: "То, что нарушает правила использования ИИ",
    kk: "ЖИ-ді пайдалану ережелерін бұзатын нәрселер",
    en: "Anything that breaks the rules for using AI",
  }),
  idea_panel_title: Object.freeze({
    ru: "Хотите описать свою идею?",
    kk: "Идеяңызды сипаттағыңыз келе ме?",
    en: "Would you like to describe your idea?",
  }),
  idea_panel_lead: Object.freeze({
    ru: "Сейчас идею описать в Sai нельзя: по кнопке откроется подсказка, как о ней рассказать.",
    kk: "Қазір Sai-да идеяны сипаттау мүмкін емес: түймені басқанда оны қалай айту керегі туралы кеңес ашылады.",
    en: "You cannot describe an idea in Sai yet: the button opens tips on how to describe it.",
  }),
  describe_idea: Object.freeze({
    ru: "Описать идею",
    kk: "Идеяны сипаттау",
    en: "Describe your idea",
  }),
  now_title: Object.freeze({
    ru: "Что работает сейчас",
    kk: "Қазір не жұмыс істейді",
    en: "What works now",
  }),
  now_demo_t: Object.freeze({
    ru: "Демо-опрос",
    kk: "Демо-сауалнама",
    en: "Demo survey",
  }),
  now_demo_s: Object.freeze({
    ru: "Пять вопросов и подсказка, какой вид продукта вам подойдёт.",
    kk: "Бес сұрақ және қандай өнім түрі сізге сәйкес келетіні туралы кеңес.",
    en: "Five questions and a hint at which kind of product fits you.",
  }),
  now_idea_t: Object.freeze({
    ru: "Опрос по вашей идее и ТЗ",
    kk: "Идеяңыз бойынша сауалнама және ТТ",
    en: "Survey on your idea and the requirements",
  }),
  now_idea_s: Object.freeze({
    ru: "ИИ-аналитик задаёт вопросы и пишет техническое задание (ТЗ).",
    kk: "ЖИ-талдаушы сұрақтар қояды және техникалық тапсырма (ТТ) жазады.",
    en: "The AI analyst asks questions and writes the requirements.",
  }),
  now_build_t: Object.freeze({
    ru: "Сборка и результат",
    kk: "Құрастыру және нәтиже",
    en: "Build and result",
  }),
  now_build_s: Object.freeze({
    ru: "Разработчик собирает продукт, вы принимаете работу.",
    kk: "Әзірлеуші өнімді құрастырады, сіз жұмысты қабылдайсыз.",
    en: "The developer builds the product and you accept the work.",
  }),
  stat_on: Object.freeze({
    ru: "Работает",
    kk: "Жұмыс істейді",
    en: "Working",
  }),
  stat_off: Object.freeze({
    ru: "Пока нет",
    kk: "Әзірге жоқ",
    en: "Not yet",
  }),
  now_closing: Object.freeze({
    ru: "Даты запуска пока нет. Описать идею смогут только приглашённые участники. Способа получить приглашение пока нет. Готовый продукт посетителям пока не выдаётся.",
    kk: "Іске қосу датасы әзірге жоқ. Идеяны тек шақырылған қатысушылар сипаттай алады. Шақыру алудың жолы әзірге жоқ. Дайын өнім келушілерге әзірге берілмейді.",
    en: "No launch date is set yet. Only invited participants will be able to describe an idea. There is no way to get an invitation yet. Finished products are not handed out to visitors yet.",
  }),
  how_plan_note: Object.freeze({
    ru: "Ниже описано, как работа будет устроена, когда этапы запустятся.",
    kk: "Төменде кезеңдер басталғанда жұмыс қалай өтетіні сипатталған.",
    en: "Below is how the work will go once the stages start.",
  }),
  how_stage_1_note: Object.freeze({
    ru: "Название этапа описывает будущий проект. Заказы сейчас не принимаются.",
    kk: "Кезеңнің атауы болашақ жобаны сипаттайды. Тапсырыстар қазір қабылданбайды.",
    en: "The stage name describes a future project. Orders are not accepted now.",
  }),
  demo_accuracy_note: Object.freeze({
    ru: "Чем больше ответов, тем надёжнее подсказка. «Не знаю» считается за половину.",
    kk: "Жауап неғұрлым көп болса, кеңес соғұрлым сенімді. «Білмеймін» жарты болып саналады.",
    en: "The more answers, the more reliable the hint. “Not sure” counts as half.",
  }),
  demo_needs_js: Object.freeze({
    ru: "Для демо-опроса нужен JavaScript",
    kk: "Демо-сауалнама үшін JavaScript қажет",
    en: "The demo survey needs JavaScript",
  }),
  demo_needs_js_text: Object.freeze({
    ru: "Включите JavaScript в браузере и обновите страницу.",
    kk: "Браузерде JavaScript-ті қосып, бетті жаңартыңыз.",
    en: "Turn on JavaScript in your browser and reload the page.",
  }),

  // The 404 page.
  notfound_title: Object.freeze({
    ru: "Страница не найдена",
    kk: "Бет табылмады",
    en: "Page not found",
  }),
  notfound_pitch: Object.freeze({
    ru: "Такой страницы нет. Проверьте адрес или вернитесь на главную.",
    kk: "Мұндай бет жоқ. Мекенжайды тексеріңіз немесе басты бетке өтіңіз.",
    en: "This page does not exist. Check the address or go back to the home page.",
  }),

  // The order texts (local only while gate G8 holds «б»): the landing block of what can be
  // ordered, the panel of «how it works», the footer link and the examples page with its two
  // lists and three example requests.
  order_landing_title: Object.freeze({
    ru: "Что можно заказать в Sai",
    kk: "Sai-да неге тапсырыс беруге болады",
    en: "What you can order from Sai",
  }),
  order_examples_link: Object.freeze({
    ru: "Посмотреть примеры запросов",
    kk: "Сұрау мысалдарын қарау",
    en: "See example requests",
  }),
  order_how_title: Object.freeze({
    ru: "Что можно заказать и какие услуги даёт Sai",
    kk: "Неге тапсырыс беруге болады және Sai қандай қызметтер көрсетеді",
    en: "What you can order and which services Sai offers",
  }),
  order_how_text: Object.freeze({
    ru: "Агенты Sai собирают небольшие веб-продукты, которые работают прямо в браузере. Это лендинги, сайты-визитки и портфолио, каталоги, калькуляторы и формы, простые панели и одностраничные приложения. Платформа ведёт всю работу: опрос, техническое задание, разработку, проверки и выдачу результата.",
    kk: "Sai агенттері тікелей браузерде жұмыс істейтін шағын веб-өнімдер құрастырады. Бұлар — лендингтер, визитка-сайттар мен портфолио, каталогтар, калькуляторлар мен формалар, қарапайым панельдер және бір беттік қосымшалар. Платформа бүкіл жұмысты жүргізеді: сауалнама, техникалық тапсырма, әзірлеу, тексерулер және нәтижені беру.",
    en: "Sai agents build small web products that run right in the browser. These are landing pages, business-card and portfolio sites, catalogs, calculators and forms, simple dashboards and single-page apps. The platform runs the whole job: the interview, the requirements, development, checks and delivery of the result.",
  }),
  order_nav_examples: Object.freeze({
    ru: "Примеры запросов",
    kk: "Сұрау мысалдары",
    en: "Example requests",
  }),
  order_title_examples: Object.freeze({
    ru: "Примеры запросов — Sai",
    kk: "Сұрау мысалдары — Sai",
    en: "Example requests — Sai",
  }),
  order_examples_h1: Object.freeze({
    ru: "Примеры запросов",
    kk: "Сұрау мысалдары",
    en: "Example requests",
  }),
  order_examples_pitch: Object.freeze({
    ru: "Что агенты Sai уже собирают и чего пока не делают. Ниже три примера запросов.",
    kk: "Sai агенттері қазір не құрастырады және әзірге не істемейді. Төменде үш сұрау мысалы берілген.",
    en: "What Sai agents already build and what they do not build yet. Below are three example requests.",
  }),
  order_example_label: Object.freeze({
    ru: "Пример запроса",
    kk: "Сұрау мысалы",
    en: "Example request",
  }),
  order_gets_label: Object.freeze({
    ru: "Что вы получите",
    kk: "Сіз не аласыз",
    en: "What you get",
  }),
  order_not_label: Object.freeze({
    ru: "Что не входит",
    kk: "Не кірмейді",
    en: "What is not included",
  }),
  order_can_title: Object.freeze({
    ru: "Что можно заказать",
    kk: "Неге тапсырыс беруге болады",
    en: "What you can order",
  }),
  order_can_1: Object.freeze({
    ru: "Лендинги — сайты из одной страницы",
    kk: "Лендингтер — бір беттен тұратын сайттар",
    en: "Landing pages — one-page websites",
  }),
  order_can_2: Object.freeze({
    ru: "Сайты-визитки и портфолио",
    kk: "Визитка-сайттар мен портфолио",
    en: "Business-card and portfolio sites",
  }),
  order_can_3: Object.freeze({
    ru: "Небольшие каталоги со встроенными данными",
    kk: "Деректері ішіне енгізілген шағын каталогтар",
    en: "Small catalogs with built-in data",
  }),
  order_can_4: Object.freeze({
    ru: "Калькуляторы, тесты и формы с результатом на экране или в браузере",
    kk: "Нәтижесі экранда немесе браузерде қалатын калькуляторлар, тесттер мен формалар",
    en: "Calculators, quizzes and forms whose result stays on the screen or in the browser",
  }),
  order_can_5: Object.freeze({
    ru: "Простые панели показателей на примерных данных",
    kk: "Үлгі деректердегі қарапайым көрсеткіштер панельдері",
    en: "Simple dashboards with sample data",
  }),
  order_can_6: Object.freeze({
    ru: "Небольшие одностраничные приложения",
    kk: "Шағын бір беттік қосымшалар",
    en: "Small single-page apps",
  }),
  order_cannot_title: Object.freeze({
    ru: "Что пока нельзя заказать",
    kk: "Әзірге неге тапсырыс беруге болмайды",
    en: "What you cannot order yet",
  }),
  order_cannot_1: Object.freeze({
    ru: "Серверы, API и базы данных",
    kk: "Серверлер, API және дерекқорлар",
    en: "Servers, APIs and databases",
  }),
  order_cannot_2: Object.freeze({
    ru: "Вход по паролю и приём оплаты",
    kk: "Құпиясөзбен кіру және төлем қабылдау",
    en: "Password sign-in and accepting payments",
  }),
  order_cannot_3: Object.freeze({
    ru: "Настоящая отправка писем и сообщений в мессенджеры",
    kk: "Хаттар мен мессенджер хабарламаларын нақты жіберу",
    en: "Sending real emails and messenger messages",
  }),
  order_cannot_4: Object.freeze({
    ru: "Мобильные приложения",
    kk: "Мобильді қосымшалар",
    en: "Mobile apps",
  }),
  order_cannot_5: Object.freeze({
    ru: "Связь с внешними системами учёта и CRM",
    kk: "Сыртқы есеп жүйелерімен және CRM-мен байланыс",
    en: "Connections to external accounting and CRM systems",
  }),
  order_example_1_kind: Object.freeze({
    ru: "Лендинг",
    kk: "Лендинг",
    en: "Landing page",
  }),
  order_example_1_request: Object.freeze({
    ru: "«Нужна одна страница для моего цветочного магазина: букеты, адрес и как с нами связаться.»",
    kk: "«Гүл дүкеніме бір бет керек: гүл шоқтары, мекенжай және бізбен байланысу жолы.»",
    en: "“I need one page for my flower shop: bouquets, the address and how to reach us.”",
  }),
  order_example_1_gets_1: Object.freeze({
    ru: "Одна страница с разделами о магазине",
    kk: "Дүкен туралы бөлімдері бар бір бет",
    en: "One page with sections about the shop",
  }),
  order_example_1_gets_2: Object.freeze({
    ru: "Галерея букетов с описаниями",
    kk: "Сипаттамалары бар гүл шоқтарының галереясы",
    en: "A gallery of bouquets with descriptions",
  }),
  order_example_1_gets_3: Object.freeze({
    ru: "Адрес и телефон для связи",
    kk: "Байланысуға арналған мекенжай мен телефон",
    en: "The address and a contact phone number",
  }),
  order_example_1_not_1: Object.freeze({
    ru: "Приём заказов и оплаты на сайте",
    kk: "Сайтта тапсырыстар мен төлем қабылдау",
    en: "Taking orders and payments on the site",
  }),
  order_example_1_not_2: Object.freeze({
    ru: "Отправка писем покупателям",
    kk: "Сатып алушыларға хат жіберу",
    en: "Sending emails to customers",
  }),
  order_example_2_kind: Object.freeze({
    ru: "Каталог",
    kk: "Каталог",
    en: "Catalog",
  }),
  order_example_2_request: Object.freeze({
    ru: "«Хочу каталог из полусотни товаров мастерской: с поиском по названию и фильтром по виду.»",
    kk: "«Шеберханамның елуге жуық тауарынан тұратын каталог керек: атауы бойынша іздеу және түрі бойынша сүзгі.»",
    en: "“I want a catalog of about fifty products from my workshop. It needs search by name and a filter by type.”",
  }),
  order_example_2_gets_1: Object.freeze({
    ru: "Страница каталога с карточками товаров",
    kk: "Тауар карточкалары бар каталог беті",
    en: "A catalog page with product cards",
  }),
  order_example_2_gets_2: Object.freeze({
    ru: "Поиск по названию",
    kk: "Атауы бойынша іздеу",
    en: "Search by name",
  }),
  order_example_2_gets_3: Object.freeze({
    ru: "Фильтр по виду товара",
    kk: "Тауар түрі бойынша сүзгі",
    en: "A filter by product type",
  }),
  order_example_2_not_1: Object.freeze({
    ru: "Корзина и оплата",
    kk: "Себет және төлем",
    en: "Cart and payment",
  }),
  order_example_2_not_2: Object.freeze({
    ru: "Связь со складской программой",
    kk: "Қойма бағдарламасымен байланыс",
    en: "Connection to warehouse software",
  }),
  order_example_3_kind: Object.freeze({
    ru: "Калькулятор",
    kk: "Калькулятор",
    en: "Calculator",
  }),
  order_example_3_request: Object.freeze({
    ru: "«Нужен калькулятор площади для ремонта: человек вводит размеры комнаты и сразу видит площадь стен и пола.»",
    kk: "«Жөндеуге арналған аудан калькуляторы керек: адам бөлменің өлшемдерін енгізіп, қабырға мен еденнің ауданын бірден көреді.»",
    en: "“I need a renovation area calculator: people enter room sizes and instantly see wall and floor area.”",
  }),
  order_example_3_gets_1: Object.freeze({
    ru: "Поля для размеров комнаты",
    kk: "Бөлме өлшемдеріне арналған өрістер",
    en: "Fields for room dimensions",
  }),
  order_example_3_gets_2: Object.freeze({
    ru: "Расчёт площади стен и пола",
    kk: "Қабырға мен еден ауданын есептеу",
    en: "Wall and floor area calculation",
  }),
  order_example_3_gets_3: Object.freeze({
    ru: "Результат остаётся на экране",
    kk: "Нәтиже экранда қалады",
    en: "The result stays on the screen",
  }),
  order_example_3_not_1: Object.freeze({
    ru: "Отправка расчёта на почту",
    kk: "Есептеуді электрондық поштаға жіберу",
    en: "Sending the calculation by email",
  }),
  order_example_3_not_2: Object.freeze({
    ru: "Сохранение расчётов на сервере",
    kk: "Есептеулерді серверде сақтау",
    en: "Saving calculations on a server",
  }),

  // The account pages (setup, login, reset, admin two-step sign-in): titles, headings, labels, buttons.
  auth_title_setup: Object.freeze({
    ru: "Первая настройка — Sai",
    kk: "Алғашқы баптау — Sai",
    en: "First setup — Sai",
  }),
  auth_title_login: Object.freeze({
    ru: "Вход — Sai",
    kk: "Кіру — Sai",
    en: "Sign in — Sai",
  }),
  auth_title_reset: Object.freeze({
    ru: "Новый пароль — Sai",
    kk: "Жаңа құпиясөз — Sai",
    en: "New password — Sai",
  }),
  auth_title_totp: Object.freeze({
    ru: "Двухфакторный вход — Sai",
    kk: "Екі факторлы кіру — Sai",
    en: "Two-step sign-in — Sai",
  }),
  auth_h_setup: Object.freeze({
    ru: "Первая настройка",
    kk: "Алғашқы баптау",
    en: "First setup",
  }),
  auth_h_login: Object.freeze({ ru: "Вход", kk: "Кіру", en: "Sign in" }),
  auth_h_reset: Object.freeze({
    ru: "Новый пароль",
    kk: "Жаңа құпиясөз",
    en: "New password",
  }),
  auth_h_totp: Object.freeze({
    ru: "Двухфакторный вход администратора",
    kk: "Әкімшінің екі факторлы кіруі",
    en: "Administrator two-step sign-in",
  }),
  auth_f_token: Object.freeze({
    ru: "Код установки",
    kk: "Орнату коды",
    en: "Setup code",
  }),
  auth_f_email: Object.freeze({
    ru: "Электронная почта",
    kk: "Электрондық пошта",
    en: "E-mail",
  }),
  auth_f_name: Object.freeze({ ru: "Имя", kk: "Аты", en: "Name" }),
  auth_f_password: Object.freeze({
    ru: "Пароль",
    kk: "Құпиясөз",
    en: "Password",
  }),
  auth_f_language: Object.freeze({
    ru: "Язык интерфейса",
    kk: "Интерфейс тілі",
    en: "Interface language",
  }),
  auth_f_code: Object.freeze({
    ru: "Код из приложения или резервный код",
    kk: "Қолданбадағы код немесе қосалқы код",
    en: "Code from the app or a backup code",
  }),
  auth_f_code_next: Object.freeze({
    ru: "Следующий код из приложения или резервный код",
    kk: "Қолданбадағы келесі код немесе қосалқы код",
    en: "Next code from the app or a backup code",
  }),
  auth_f_code_app: Object.freeze({
    ru: "Код из приложения (6 цифр)",
    kk: "Қолданбадағы код (6 цифр)",
    en: "Code from the app (6 digits)",
  }),
  auth_f_new_password: Object.freeze({
    ru: "Новый пароль",
    kk: "Жаңа құпиясөз",
    en: "New password",
  }),
  auth_f_repeat: Object.freeze({
    ru: "Повторите новый пароль",
    kk: "Жаңа құпиясөзді қайталаңыз",
    en: "Repeat new password",
  }),
  auth_label_error: Object.freeze({
    ru: "Не получилось",
    kk: "Болмады",
    en: "That didn't work",
  }),
  auth_hint_password: Object.freeze({
    ru: "Не короче 12 символов. Простые и известные пароли не подходят.",
    kk: "Кемінде 12 таңба. Қарапайым және белгілі құпиясөздер жарамайды.",
    en: "At least 12 characters. Common or easy-to-guess passwords are not allowed.",
  }),
  auth_b_setup: Object.freeze({
    ru: "Создать учётную запись",
    kk: "Тіркелгі жасау",
    en: "Create account",
  }),
  auth_b_login: Object.freeze({ ru: "Войти", kk: "Кіру", en: "Sign in" }),
  auth_b_logout: Object.freeze({ ru: "Выйти", kk: "Шығу", en: "Sign out" }),
  auth_b_reset: Object.freeze({
    ru: "Сохранить пароль",
    kk: "Құпиясөзді сақтау",
    en: "Save password",
  }),
  auth_b_start: Object.freeze({
    ru: "Продолжить",
    kk: "Жалғастыру",
    en: "Continue",
  }),
  auth_b_check: Object.freeze({
    ru: "Продолжить",
    kk: "Жалғастыру",
    en: "Continue",
  }),
  auth_b_confirm: Object.freeze({
    ru: "Подтвердить код",
    kk: "Кодты растау",
    en: "Confirm code",
  }),
  auth_b_off: Object.freeze({
    ru: "Отключить двухфакторный вход",
    kk: "Екі факторлы кіруді өшіру",
    en: "Turn off two-step sign-in",
  }),
  auth_done_setup: Object.freeze({
    ru: "Готово: учётная запись администратора создана.",
    kk: "Дайын: әкімші тіркелгісі жасалды.",
    en: "Done. The administrator account has been created.",
  }),
  auth_done_reset: Object.freeze({
    ru: "Готово: новый пароль сохранён.",
    kk: "Дайын: жаңа құпиясөз сақталды.",
    en: "Done. The new password has been saved.",
  }),
  auth_to_login: Object.freeze({
    ru: "Перейти ко входу",
    kk: "Кіруге өту",
    en: "Sign in",
  }),
  auth_signed_in: Object.freeze({
    ru: "Вы вошли как {name}.",
    kk: "Сіз {name} ретінде кірдіңіз.",
    en: "You are signed in as {name}.",
  }),
  auth_to_totp: Object.freeze({
    ru: "Двухфакторный вход",
    kk: "Екі факторлы кіру",
    en: "Two-step sign-in",
  }),
  auth_mismatch: Object.freeze({
    ru: "Пароли не совпадают.",
    kk: "Құпиясөздер сәйкес келмейді.",
    en: "The passwords do not match.",
  }),
  auth_totp_enrol_note: Object.freeze({
    ru: "Добавьте этот ключ в приложение-аутентификатор: выберите ввод ключа вручную. Затем введите код, который покажет приложение.",
    kk: "Бұл кілтті аутентификатор қолданбасына қосыңыз: кілтті қолмен енгізуді таңдаңыз. Содан кейін қолданба көрсеткен кодты енгізіңіз.",
    en: "Add this key to your authenticator app: choose to enter the key manually. Then enter the code the app shows.",
  }),
  auth_totp_secret: Object.freeze({
    ru: "Ключ для приложения",
    kk: "Қолданбаға арналған кілт",
    en: "Key for the app",
  }),
  auth_totp_link: Object.freeze({
    ru: "Тот же ключ одной ссылкой (для приложений, которые её принимают)",
    kk: "Сол кілт бір сілтемемен (оны қабылдайтын қолданбалар үшін)",
    en: "The same key as one link (for apps that accept it)",
  }),
  auth_totp_on: Object.freeze({
    ru: "Двухфакторный вход включён.",
    kk: "Екі факторлы кіру қосылды.",
    en: "Two-step sign-in is turned on.",
  }),
  auth_totp_off_done: Object.freeze({
    ru: "Двухфакторный вход отключён.",
    kk: "Екі факторлы кіру өшірілді.",
    en: "Two-step sign-in is turned off.",
  }),
  auth_totp_codes_h: Object.freeze({
    ru: "Резервные коды",
    kk: "Қосалқы кодтар",
    en: "Backup codes",
  }),
  auth_totp_save: Object.freeze({
    ru: "Сохраните их сейчас: больше мы их не покажем.",
    kk: "Оларды қазір сақтаңыз: біз оларды қайта көрсетпейміз.",
    en: "Save them now: we will not show them again.",
  }),
  auth_totp_codes_note: Object.freeze({
    ru: "Каждый код срабатывает один раз. Он нужен, если телефона нет под рукой.",
    kk: "Әр код бір рет жарайды. Ол телефон қолыңызда болмаған кезде керек.",
    en: "Each code works once. Use one when your phone is not at hand.",
  }),
  auth_totp_to_board: Object.freeze({
    ru: "Готово, к заявкам",
    kk: "Дайын, өтінімдерге",
    en: "Done, back to requests",
  }),
  auth_totp_off_next: Object.freeze({
    ru: "Пароль принят. Введите следующий код из приложения или резервный код.",
    kk: "Құпиясөз қабылданды. Қолданбадағы келесі кодты немесе қосалқы кодты енгізіңіз.",
    en: "Password accepted. Enter the next code from the app or a backup code.",
  }),
  auth_totp_lead: Object.freeze({
    ru: "Чтобы включить двухфакторный вход, введите пароль. Понадобится приложение-аутентификатор на телефоне, например Google Authenticator.",
    kk: "Екі факторлы кіруді қосу үшін құпиясөзді енгізіңіз. Телефонда аутентификатор қолданбасы керек, мысалы Google Authenticator.",
    en: "To turn on two-step sign-in, enter your password. You will need an authenticator app on your phone, such as Google Authenticator.",
  }),
  auth_totp_is_on: Object.freeze({
    ru: "Пароль верный, но двухфакторный вход уже включён. Чтобы отключить его, введите пароль ещё раз и код из приложения.",
    kk: "Құпиясөз дұрыс, бірақ екі факторлы кіру қосулы тұр. Оны өшіру үшін құпиясөзді қайта және қолданбадағы кодты енгізіңіз.",
    en: "The password is right, but two-step sign-in is already on. To turn it off, enter your password again and a code from the app.",
  }),

  // Plain words for every code the account routes can answer (AUTH_CODES of the server).
  auth_err_not_found: Object.freeze({
    ru: "Страница не найдена.",
    kk: "Бет табылмады.",
    en: "Page not found.",
  }),
  auth_err_body_too_large: Object.freeze({
    ru: "Запрос слишком большой.",
    kk: "Сұраныс тым үлкен.",
    en: "The request is too large.",
  }),
  auth_err_site_closed: Object.freeze({
    ru: "Сервис временно остановлен владельцем.",
    kk: "Қызметті иесі уақытша тоқтатты.",
    en: "The service is paused by the owner.",
  }),
  auth_err_bad_json: Object.freeze({
    ru: "Запрос не удалось прочитать. Обновите страницу и повторите.",
    kk: "Сұранысты оқу мүмкін болмады. Бетті жаңартып, қайталаңыз.",
    en: "The request could not be read. Refresh the page and try again.",
  }),
  auth_err_bad_body: Object.freeze({
    ru: "Проверьте введённые данные: одно из полей заполнено неверно.",
    kk: "Енгізілген деректерді тексеріңіз: өрістердің бірі қате толтырылған.",
    en: "Check what you entered: one of the fields is wrong.",
  }),
  auth_err_server_error: Object.freeze({
    ru: "Что-то пошло не так на нашей стороне. Попробуйте позже.",
    kk: "Біздің жағымызда бірдеңе дұрыс болмады. Кейінірек қайталаңыз.",
    en: "Something went wrong on our side. Try again later.",
  }),
  auth_err_server_config: Object.freeze({
    ru: "Вход пока не настроен. Попробуйте позже.",
    kk: "Кіру әлі бапталмаған. Кейінірек қайталаңыз.",
    en: "Sign-in is not set up yet. Try again later.",
  }),
  auth_err_auth_required: Object.freeze({
    ru: "Войдите, чтобы продолжить.",
    kk: "Жалғастыру үшін кіріңіз.",
    en: "Sign in to continue.",
  }),
  auth_err_invalid_credentials: Object.freeze({
    ru: "Неверная почта или пароль.",
    kk: "Пошта немесе құпиясөз қате.",
    en: "Wrong e-mail or password.",
  }),
  auth_err_totp_required: Object.freeze({
    ru: "Пароль верный. Теперь нужен код из приложения-аутентификатора.",
    kk: "Құпиясөз дұрыс. Енді аутентификатор қолданбасындағы код керек.",
    en: "The password is right. Now enter the code from your authenticator app.",
  }),
  auth_err_totp_invalid: Object.freeze({
    ru: "Код не подошёл. Введите другой.",
    kk: "Код сәйкес келмеді. Басқасын енгізіңіз.",
    en: "The code was not accepted. Enter another one.",
  }),
  auth_err_origin_refused: Object.freeze({
    ru: "Запрос отклонён. Откройте страницу заново.",
    kk: "Сұраныс қабылданбады. Бетті қайта ашыңыз.",
    en: "The request was refused. Open the page again.",
  }),
  auth_err_csrf_refused: Object.freeze({
    ru: "Сессия устарела. Обновите страницу и повторите.",
    kk: "Сессия ескірді. Бетті жаңартып, қайталаңыз.",
    en: "The session is out of date. Refresh the page and try again.",
  }),
  auth_err_reauth_required: Object.freeze({
    ru: "Подтвердите пароль ещё раз.",
    kk: "Құпиясөзді қайта растаңыз.",
    en: "Confirm the password again.",
  }),
  auth_err_unsupported_type: Object.freeze({
    ru: "Запрос отклонён. Обновите страницу и повторите.",
    kk: "Сұраныс қабылданбады. Бетті жаңартып, қайталаңыз.",
    en: "The request was refused. Refresh the page and try again.",
  }),
  auth_err_password_rules: Object.freeze({
    ru: "Пароль не подходит: он слишком короткий, слишком длинный или слишком известный.",
    kk: "Құпиясөз жарамайды: тым қысқа, тым ұзын немесе тым белгілі.",
    en: "The password is not accepted: too short, too long or too well known.",
  }),
  auth_err_unknown_purpose: Object.freeze({
    ru: "Это действие недоступно.",
    kk: "Бұл әрекет қолжетімсіз.",
    en: "This action is not available.",
  }),
  auth_err_reset_invalid: Object.freeze({
    ru: "Ссылка недействительна или уже использована. Попросите новую.",
    kk: "Сілтеме жарамсыз немесе қолданылып қойған. Жаңасын сұраңыз.",
    en: "The link is not valid or was already used. Ask for a new one.",
  }),
  auth_err_totp_state: Object.freeze({
    ru: "Сейчас это действие недоступно: проверьте, включён ли двухфакторный вход.",
    kk: "Қазір бұл әрекет қолжетімсіз: екі факторлы кіру қосулы ма, тексеріңіз.",
    en: "This action is not available now: check whether two-step sign-in is on.",
  }),
  auth_err_locked: Object.freeze({
    ru: "Слишком много неудачных попыток. Попробуйте позже.",
    kk: "Сәтсіз әрекеттер тым көп. Кейінірек қайталаңыз.",
    en: "Too many failed attempts. Try again later.",
  }),
  auth_err_reauth_locked: Object.freeze({
    ru: "Слишком много неудачных проверок пароля. Попробуйте позже.",
    kk: "Құпиясөзді сәтсіз тексеру тым көп. Кейінірек қайталаңыз.",
    en: "Too many failed password checks. Try again later.",
  }),
  auth_err_rate_limited: Object.freeze({
    ru: "Слишком много запросов. Попробуйте позже.",
    kk: "Сұраныстар тым көп. Кейінірек қайталаңыз.",
    en: "Too many requests. Try again later.",
  }),
  auth_err_db_unavailable: Object.freeze({
    ru: "Сервис сейчас недоступен. Попробуйте позже.",
    kk: "Қызмет қазір қолжетімсіз. Кейінірек қайталаңыз.",
    en: "The service is unavailable now. Try again later.",
  }),
  m2_footer: Object.freeze({
    ru: "Закрытый тест. Данные хранятся за рубежом (Германия, Франкфурт); тексты для ИИ обрабатывает Anthropic в США.",
    kk: "Жабық сынақ. Деректер шетелде сақталады (Германия, Франкфурт); ЖИ мәтіндерін АҚШ-тағы Anthropic өңдейді.",
    en: "Closed test. Data is stored abroad (Germany, Frankfurt); texts for the AI are processed by Anthropic in the USA.",
  }),
  consent_s1: Object.freeze({
    ru: "Я соглашаюсь на обработку моих данных, чтобы работать в Sai по приглашению.",
    kk: "Мен Sai жүйесінде шақыру бойынша жұмыс істеу үшін деректерімді өңдеуге келісемін.",
    en: "I agree to the processing of my data so that I can work in Sai by invitation.",
  }),
  consent_s2: Object.freeze({
    ru: "Данные: адрес почты, имя, хеш пароля, запись об этом согласии и HMAC-код IP-адреса.",
    kk: "Деректер: пошта мекенжайы, аты, құпиясөз хэші, осы келісім туралы жазба және IP мекенжайының HMAC коды.",
    en: "Data: e-mail, name, password hash, this consent record and an HMAC code of the IP.",
  }),
  consent_s3: Object.freeze({
    ru: "Данные хранятся до удаления учётной записи.",
    kk: "Деректер есептік жазба жойылғанға дейін сақталады.",
    en: "The data is kept until the account is deleted.",
  }),
  consent_s4: Object.freeze({
    ru: "Данные хранятся в Германии (Франкфурт); тексты для ИИ обрабатывает Anthropic в США.",
    kk: "Деректер Германияда (Франкфурт) сақталады; ЖИ мәтіндерін АҚШ-тағы Anthropic өңдейді.",
    en: "The data is stored in Germany (Frankfurt); texts for the AI are processed by Anthropic in the USA.",
  }),
  consent_s5: Object.freeze({
    ru: "Согласие можно отозвать, а данные удалить по запросу в течение 15 рабочих дней.",
    kk: "Келісімді қайтарып алуға болады, ал деректер сұраныс бойынша 15 жұмыс күні ішінде жойылады.",
    en: "I can withdraw consent, and the data is deleted on request within 15 working days.",
  }),
  inv_title: Object.freeze({
    ru: "Приглашение — Sai",
    kk: "Шақыру — Sai",
    en: "Invitation — Sai",
  }),
  inv_h: Object.freeze({
    ru: "Приглашение",
    kk: "Шақыру",
    en: "Invitation",
  }),
  inv_lead: Object.freeze({
    ru: "Вас пригласили в Sai — сервис, где ИИ-агенты помогают сделать сайт, бота или программу для бизнеса.",
    kk: "Сізді Sai-ға шақырды — бұл ЖИ-агенттер бизнеске сайт, бот немесе бағдарлама жасауға көмектесетін сервис.",
    en: "You are invited to Sai, where AI agents help build a website, a bot or business software.",
  }),
  inv_f_org: Object.freeze({
    ru: "Организация",
    kk: "Ұйым",
    en: "Organisation",
  }),
  inv_f_role: Object.freeze({
    ru: "Роль",
    kk: "Рөл",
    en: "Role",
  }),
  inv_note_new: Object.freeze({
    ru: "Для вас будет создана новая организация.",
    kk: "Сіз үшін жаңа ұйым құрылады.",
    en: "A new organisation will be created for you.",
  }),
  inv_f_email: Object.freeze({
    ru: "Почта, на которую вас пригласили",
    kk: "Шақыру жіберілген пошта",
    en: "E-mail the invitation was sent to",
  }),
  inv_email_hint: Object.freeze({
    ru: "Если не уверены, спросите у того, кто прислал ссылку.",
    kk: "Сенімді болмасаңыз, сілтемені жіберген адамнан сұраңыз.",
    en: "Not sure? Ask the person who sent you the link.",
  }),
  inv_h_consent: Object.freeze({
    ru: "Согласие на обработку данных",
    kk: "Деректерді өңдеуге келісім",
    en: "Consent to data processing",
  }),
  inv_f_consent: Object.freeze({
    ru: "Даю согласие",
    kk: "Келісім беремін",
    en: "I give my consent",
  }),
  inv_b_accept: Object.freeze({
    ru: "Принять приглашение",
    kk: "Шақыруды қабылдау",
    en: "Accept invitation",
  }),
  inv_check: Object.freeze({
    ru: "Ссылка не подходит: она неверная, устарела или уже использована. Попросите новую ссылку у того, кто вас пригласил.",
    kk: "Сілтеме жарамайды: ол қате, ескірген немесе қолданылған. Сізді шақырған адамнан жаңа сілтеме сұраңыз.",
    en: "This link does not work: it is invalid, expired or already used. Ask the person who invited you for a new one.",
  }),
  inv_gate: Object.freeze({
    ru: "Сейчас это приглашение принять нельзя. Напишите тому, кто его прислал.",
    kk: "Бұл шақыруды қазір қабылдау мүмкін емес. Оны жіберген адамға жазыңыз.",
    en: "This invitation cannot be accepted now. Write to the person who sent it.",
  }),
  inv_role_org_owner: Object.freeze({
    ru: "Владелец организации",
    kk: "Ұйым иесі",
    en: "Organisation owner",
  }),
  inv_role_org_admin: Object.freeze({
    ru: "Администратор организации",
    kk: "Ұйым әкімшісі",
    en: "Organisation admin",
  }),
  inv_role_member: Object.freeze({
    ru: "Участник",
    kk: "Қатысушы",
    en: "Member",
  }),
  inv_role_viewer: Object.freeze({
    ru: "Наблюдатель",
    kk: "Бақылаушы",
    en: "Viewer",
  }),
  acc_title: Object.freeze({
    ru: "Учётная запись — Sai",
    kk: "Есептік жазба — Sai",
    en: "Account — Sai",
  }),
  acc_h: Object.freeze({
    ru: "Учётная запись",
    kk: "Есептік жазба",
    en: "Account",
  }),
  acc_h_del: Object.freeze({
    ru: "Удаление учётной записи",
    kk: "Есептік жазбаны жою",
    en: "Account deletion",
  }),
  acc_del_text: Object.freeze({
    ru: "Чтобы удалить учётную запись и данные, введите пароль и отправьте запрос.",
    kk: "Есептік жазба мен деректерді жою үшін құпиясөзді енгізіп, сұрау жіберіңіз.",
    en: "To delete your account and data, enter your password and send the request.",
  }),
  acc_b_del: Object.freeze({
    ru: "Запросить удаление",
    kk: "Жоюды сұрау",
    en: "Request deletion",
  }),
  acc_del_note: Object.freeze({
    ru: "Запрос отправлен: {when}. Команда Sai удалит вашу учётную запись и данные. Если в организации больше никого нет, удалятся и её проекты. До удаления всё работает как обычно. Отменить запрос на сайте нельзя. После удаления войти будет нельзя.",
    kk: "Сұрау жіберілді: {when}. Sai командасы есептік жазбаңыз бен деректеріңізді жояды. Ұйымда басқа ешкім болмаса, оның жобалары да жойылады. Жойылғанға дейін бәрі әдеттегідей жұмыс істейді. Сұрауды сайтта болдырмау мүмкін емес. Жойылғаннан кейін кіру мүмкін болмайды.",
    en: "Request sent: {when}. The Sai team will delete your account and data. If no one else is in your organisation, its projects go too. Until then everything works as usual. The request cannot be cancelled on the site. After the deletion you will not be able to sign in.",
  }),
  acc_to_projects: Object.freeze({
    ru: "Мои проекты",
    kk: "Менің жобаларым",
    en: "My projects",
  }),
  acc_to_account: Object.freeze({
    ru: "Моя учётная запись",
    kk: "Менің есептік жазбам",
    en: "My account",
  }),
  acc_to_admin: Object.freeze({
    ru: "Заявки клиентов",
    kk: "Клиенттердің өтінімдері",
    en: "Client requests",
  }),
  prj_title: Object.freeze({
    ru: "Мои проекты — Sai",
    kk: "Менің жобаларым — Sai",
    en: "My projects — Sai",
  }),
  prj_h: Object.freeze({
    ru: "Мои проекты",
    kk: "Менің жобаларым",
    en: "My projects",
  }),
  prj_b_new: Object.freeze({
    ru: "Новый проект",
    kk: "Жаңа жоба",
    en: "New project",
  }),
  prj_empty: Object.freeze({
    ru: "Проектов пока нет. Нажмите «Новый проект» и опишите идею своими словами. Команда Sai изучит её и свяжется с вами.",
    kk: "Жобалар әзірге жоқ. «Жаңа жоба» түймесін басып, идеяңызды өз сөзіңізбен сипаттаңыз. Sai командасы оны зерттеп, сізбен хабарласады.",
    en: "No projects yet. Click “New project” and describe your idea in your own words. The Sai team will study it and get back to you.",
  }),
  prj_title_new: Object.freeze({
    ru: "Новый проект — Sai",
    kk: "Жаңа жоба — Sai",
    en: "New project — Sai",
  }),
  prj_h_new: Object.freeze({
    ru: "Новый проект",
    kk: "Жаңа жоба",
    en: "New project",
  }),
  prj_f_title: Object.freeze({
    ru: "Название проекта",
    kk: "Жоба атауы",
    en: "Project name",
  }),
  prj_f_idea: Object.freeze({
    ru: "Опишите вашу идею своими словами",
    kk: "Идеяңызды өз сөзіңізбен сипаттаңыз",
    en: "Describe your idea in your own words",
  }),
  prj_b_create: Object.freeze({
    ru: "Создать",
    kk: "Құру",
    en: "Create",
  }),
  prj_err_facts: Object.freeze({
    ru: "Выберите вариант в каждом из трёх вопросов.",
    kk: "Үш сұрақтың әрқайсысынан нұсқа таңдаңыз.",
    en: "Pick an option in each of the three questions.",
  }),
  prj_to_list: Object.freeze({
    ru: "К списку проектов",
    kk: "Жобалар тізіміне",
    en: "Back to projects",
  }),
  prj_title_view: Object.freeze({
    ru: "Проект — Sai",
    kk: "Жоба — Sai",
    en: "Project — Sai",
  }),
  prj_h_stage: Object.freeze({
    ru: "Этап проекта",
    kk: "Жоба кезеңі",
    en: "Project stage",
  }),
  prj_next_draft: Object.freeze({
    ru: "Сейчас заявка у команды Sai: она изучит идею и свяжется с вами.",
    kk: "Қазір өтінім Sai командасында: ол идеяны зерттеп, сізбен хабарласады.",
    en: "Your request is with the Sai team now: they will study the idea and get back to you.",
  }),
  prj_next_interview: Object.freeze({
    ru: "Начните опрос: ИИ-аналитик задаст несколько вопросов по вашей идее и составит техническое задание (ТЗ).",
    kk: "Сауалнаманы бастаңыз: ЖИ-талдаушы идеяңыз бойынша бірнеше сұрақ қойып, техникалық тапсырма (ТТ) жасайды.",
    en: "Start the interview: the AI analyst will ask a few questions about your idea and write the specification.",
  }),
  prj_h_facts: Object.freeze({
    ru: "О проекте",
    kk: "Жоба туралы",
    en: "About the project",
  }),
  prj_qf_what_label: Object.freeze({
    ru: "Что хотите сделать",
    kk: "Не жасағыңыз келеді",
    en: "What you want to build",
  }),
  prj_qf_whom_label: Object.freeze({
    ru: "Для кого",
    kk: "Кімге арналған",
    en: "Who it is for",
  }),
  prj_qf_lang_label: Object.freeze({
    ru: "Язык работы",
    kk: "Жұмыс тілі",
    en: "Working language",
  }),
  prj_h_versions: Object.freeze({
    ru: "Версии идеи",
    kk: "Идея нұсқалары",
    en: "Idea history",
  }),
  prj_version: Object.freeze({
    ru: "Версия {n}",
    kk: "{n}-нұсқа",
    en: "Version {n}",
  }),
  prj_f_why: Object.freeze({
    ru: "Почему",
    kk: "Неліктен",
    en: "Why",
  }),
  prj_why_hint: Object.freeze({
    ru: "Коротко: что изменилось и почему.",
    kk: "Қысқаша: не өзгерді және неге.",
    en: "In short: what changed and why.",
  }),
  prj_h_edit: Object.freeze({
    ru: "Изменить идею",
    kk: "Идеяны өзгерту",
    en: "Edit idea",
  }),
  prj_f_text: Object.freeze({
    ru: "Текст идеи",
    kk: "Идея мәтіні",
    en: "Your idea",
  }),
  prj_b_edit: Object.freeze({
    ru: "Сохранить новую версию",
    kk: "Жаңа нұсқаны сақтау",
    en: "Save new version",
  }),
  prj_author_platform: Object.freeze({
    ru: "Команда Sai",
    kk: "Sai командасы",
    en: "The Sai team",
  }),
  adm_title: Object.freeze({
    ru: "Заявки — Sai",
    kk: "Өтінімдер — Sai",
    en: "Requests — Sai",
  }),
  adm_h: Object.freeze({
    ru: "Заявки",
    kk: "Өтінімдер",
    en: "Requests",
  }),
  board_new: Object.freeze({
    ru: "Новые",
    kk: "Жаңа",
    en: "New",
  }),
  adm_to_invites: Object.freeze({
    ru: "Приглашения",
    kk: "Шақырулар",
    en: "Invitations",
  }),
  adm_to_deletions: Object.freeze({
    ru: "Запросы на удаление",
    kk: "Жою сұраулары",
    en: "Deletion requests",
  }),
  adm_to_audit: Object.freeze({
    ru: "Журнал действий",
    kk: "Әрекеттер журналы",
    en: "Action log",
  }),
  adm_to_board: Object.freeze({
    ru: "К заявкам",
    kk: "Өтінімдерге",
    en: "Back to requests",
  }),
  adm_board_empty: Object.freeze({
    ru: "Заявок пока нет. Чтобы клиент мог подать заявку, отправьте ему приглашение на странице «Приглашения».",
    kk: "Өтінімдер әзірге жоқ. Клиент өтінім бере алуы үшін оған «Шақырулар» бетінде шақыру жіберіңіз.",
    en: "No requests yet. To let a client send one, invite them on the “Invitations” page.",
  }),
  adm_title_request: Object.freeze({
    ru: "Заявка — Sai",
    kk: "Өтінім — Sai",
    en: "Request — Sai",
  }),
  adm_h_request: Object.freeze({
    ru: "Заявка",
    kk: "Өтінім",
    en: "Request",
  }),
  adm_f_stage: Object.freeze({
    ru: "Этап",
    kk: "Кезең",
    en: "Stage",
  }),
  adm_f_created: Object.freeze({
    ru: "Создана",
    kk: "Құрылды",
    en: "Created",
  }),
  adm_f_updated: Object.freeze({
    ru: "Обновлена",
    kk: "Жаңартылды",
    en: "Updated",
  }),
  adm_f_client: Object.freeze({
    ru: "Клиент",
    kk: "Клиент",
    en: "Client",
  }),
  adm_client_none: Object.freeze({
    ru: "В организации никого нет.",
    kk: "Ұйымда ешкім жоқ.",
    en: "No one is in the organisation.",
  }),
  adm_b_edit: Object.freeze({
    ru: "Изменить заявку",
    kk: "Өтінімді өзгерту",
    en: "Edit request",
  }),
  adm_edit_h: Object.freeze({
    ru: "Новая версия заявки",
    kk: "Өтінімнің жаңа нұсқасы",
    en: "New version of the request",
  }),
  adm_edit_note: Object.freeze({
    ru: "Клиент увидит эту версию с подписью «Команда Sai».",
    kk: "Клиент бұл нұсқаны «Sai командасы» деген қолтаңбамен көреді.",
    en: "The client will see this version signed “The Sai team”.",
  }),
  adm_admin_mark: Object.freeze({
    ru: "команда Sai",
    kk: "Sai командасы",
    en: "Sai team",
  }),
  adm_title_audit: Object.freeze({
    ru: "Журнал действий — Sai",
    kk: "Әрекеттер журналы — Sai",
    en: "Action log — Sai",
  }),
  adm_h_audit: Object.freeze({
    ru: "Журнал действий",
    kk: "Әрекеттер журналы",
    en: "Action log",
  }),
  adm_b_more: Object.freeze({
    ru: "Ещё",
    kk: "Тағы",
    en: "More",
  }),
  adm_empty_audit: Object.freeze({
    ru: "Записей нет.",
    kk: "Жазбалар жоқ.",
    en: "No entries.",
  }),
  adm_actor_admin: Object.freeze({
    ru: "Владелец Sai",
    kk: "Sai иесі",
    en: "Sai owner",
  }),
  adm_actor_user: Object.freeze({
    ru: "Клиент",
    kk: "Клиент",
    en: "Client",
  }),
  adm_actor_system: Object.freeze({
    ru: "Система",
    kk: "Жүйе",
    en: "System",
  }),
  adm_actor_worker: Object.freeze({
    ru: "ИИ-агент",
    kk: "ЖИ агенті",
    en: "AI agent",
  }),
  adm_actor_other: Object.freeze({
    ru: "Неизвестно кто",
    kk: "Белгісіз",
    en: "Unknown",
  }),
  adm_target_user: Object.freeze({
    ru: "Учётная запись",
    kk: "Есептік жазба",
    en: "Account",
  }),
  adm_target_project: Object.freeze({
    ru: "Проект",
    kk: "Жоба",
    en: "Project",
  }),
  adm_target_invite: Object.freeze({
    ru: "Приглашение",
    kk: "Шақыру",
    en: "Invitation",
  }),
  adm_target_worker: Object.freeze({
    ru: "Исполнитель",
    kk: "Орындаушы",
    en: "Worker",
  }),
  adm_target_worker_named: Object.freeze({
    ru: "Исполнитель «{name}»",
    kk: "Орындаушы «{name}»",
    en: "Worker “{name}”",
  }),
  adm_target_other: Object.freeze({
    ru: "Запись",
    kk: "Жазба",
    en: "Record",
  }),
  adm_act_auth_setup: Object.freeze({
    ru: "Первая настройка Sai",
    kk: "Sai алғашқы баптауы",
    en: "First setup of Sai",
  }),
  adm_act_auth_login: Object.freeze({
    ru: "Вход",
    kk: "Кіру",
    en: "Signed in",
  }),
  adm_act_auth_login_failed: Object.freeze({
    ru: "Неудачный вход",
    kk: "Сәтсіз кіру",
    en: "Failed sign-in",
  }),
  adm_act_auth_logout: Object.freeze({
    ru: "Выход",
    kk: "Шығу",
    en: "Signed out",
  }),
  adm_act_auth_password_change: Object.freeze({
    ru: "Пароль изменён",
    kk: "Құпиясөз өзгертілді",
    en: "Password changed",
  }),
  adm_act_auth_reset_link_issued: Object.freeze({
    ru: "Выдана ссылка для нового пароля",
    kk: "Жаңа құпиясөзге сілтеме берілді",
    en: "New password link issued",
  }),
  adm_act_auth_reset_used: Object.freeze({
    ru: "Новый пароль задан по ссылке",
    kk: "Жаңа құпиясөз сілтеме арқылы қойылды",
    en: "New password set by link",
  }),
  adm_act_auth_reset_failed: Object.freeze({
    ru: "Ссылка для нового пароля не подошла",
    kk: "Жаңа құпиясөз сілтемесі жарамады",
    en: "New password link refused",
  }),
  adm_act_auth_reauth: Object.freeze({
    ru: "Пароль подтверждён",
    kk: "Құпиясөз расталды",
    en: "Password confirmed",
  }),
  adm_act_auth_reauth_failed: Object.freeze({
    ru: "Пароль или код не подошёл",
    kk: "Құпиясөз немесе код сәйкес келмеді",
    en: "Wrong password or code",
  }),
  adm_act_auth_totp_enrol: Object.freeze({
    ru: "Начато подключение двухфакторного входа",
    kk: "Екі факторлы кіруді қосу басталды",
    en: "Two-step sign-in setup started",
  }),
  adm_act_auth_totp_confirm: Object.freeze({
    ru: "Двухфакторный вход включён",
    kk: "Екі факторлы кіру қосылды",
    en: "Two-step sign-in turned on",
  }),
  adm_act_auth_totp_off: Object.freeze({
    ru: "Двухфакторный вход отключён",
    kk: "Екі факторлы кіру өшірілді",
    en: "Two-step sign-in turned off",
  }),
  adm_act_auth_totp_recovery_used: Object.freeze({
    ru: "Использован резервный код",
    kk: "Қосалқы код қолданылды",
    en: "Backup code used",
  }),
  adm_act_invite_create: Object.freeze({
    ru: "Создано приглашение",
    kk: "Шақыру құрылды",
    en: "Invitation created",
  }),
  adm_act_invite_accept: Object.freeze({
    ru: "Приглашение принято",
    kk: "Шақыру қабылданды",
    en: "Invitation accepted",
  }),
  adm_act_project_create: Object.freeze({
    ru: "Создан проект",
    kk: "Жоба құрылды",
    en: "Project created",
  }),
  adm_act_project_idea_version: Object.freeze({
    ru: "Новая версия идеи",
    kk: "Идеяның жаңа нұсқасы",
    en: "New version of the idea",
  }),
  adm_act_project_stage: Object.freeze({
    ru: "Изменён этап проекта",
    kk: "Жоба кезеңі өзгертілді",
    en: "Project stage changed",
  }),
  adm_act_admin_read: Object.freeze({
    ru: "Открыта карточка заявки",
    kk: "Өтінім картасы ашылды",
    en: "Request card opened",
  }),
  adm_act_account_deletion_request: Object.freeze({
    ru: "Запрошено удаление учётной записи",
    kk: "Есептік жазбаны жою сұралды",
    en: "Account deletion requested",
  }),
  adm_act_account_delete: Object.freeze({
    ru: "Учётная запись удалена",
    kk: "Есептік жазба жойылды",
    en: "Account deleted",
  }),
  adm_act_worker_create: Object.freeze({
    ru: "Создан ключ доступа",
    kk: "Кіру кілті жасалды",
    en: "Access key created",
  }),
  adm_act_worker_revoke: Object.freeze({
    ru: "Исполнитель отключён",
    kk: "Орындаушы өшірілді",
    en: "Worker turned off",
  }),
  adm_act_other: Object.freeze({
    ru: "Другое действие",
    kk: "Басқа әрекет",
    en: "Other action",
  }),
  // The section «Программы-исполнители» of the request board: the list of the workers, a new access key shown
  // once with the line of what to do with it until the next step, and switching a worker off in a form under its
  // row, with the warning above its own password field.
  wrk_h: Object.freeze({
    ru: "Программы-исполнители",
    kk: "Орындаушы бағдарламалар",
    en: "Worker programs",
  }),
  wrk_lead: Object.freeze({
    ru: "Программа-исполнитель выполняет работу ИИ-агентов на вашем компьютере или сервере. Каждой программе нужен свой ключ доступа.",
    kk: "Орындаушы бағдарлама ЖИ-агенттердің жұмысын компьютеріңізде немесе серверіңізде орындайды. Әр бағдарламаға өз кіру кілті керек.",
    en: "A worker program does the AI agents’ work on your own computer or server. Each one needs its own access key.",
  }),
  wrk_empty: Object.freeze({
    ru: "Исполнителей пока нет.",
    kk: "Әзірге орындаушылар жоқ.",
    en: "No workers yet.",
  }),
  wrk_col_name: Object.freeze({
    ru: "Название",
    kk: "Атауы",
    en: "Name",
  }),
  wrk_col_mode: Object.freeze({
    ru: "Режим",
    kk: "Режимі",
    en: "Mode",
  }),
  wrk_col_isolation: Object.freeze({
    ru: "Где работает",
    kk: "Қайда жұмыс істейді",
    en: "Runs on",
  }),
  wrk_col_version: Object.freeze({
    ru: "Версия программы",
    kk: "Бағдарлама нұсқасы",
    en: "Program version",
  }),
  wrk_col_seen: Object.freeze({
    ru: "Последний раз на связи",
    kk: "Соңғы рет байланыста",
    en: "Last seen",
  }),
  wrk_col_state: Object.freeze({
    ru: "Состояние",
    kk: "Күйі",
    en: "Status",
  }),
  wrk_state_active: Object.freeze({
    ru: "Включён",
    kk: "Қосулы",
    en: "Active",
  }),
  wrk_state_revoked: Object.freeze({
    ru: "Отключён",
    kk: "Өшірілген",
    en: "Turned off",
  }),
  wrk_mode_api: Object.freeze({
    ru: "Настоящий ИИ (платно, за ваш счёт)",
    kk: "Нақты жасанды интеллект (ақылы, өз есебіңізден)",
    en: "Real AI (paid, at your expense)",
  }),
  wrk_mode_fake: Object.freeze({
    ru: "Тестовый ИИ (без оплаты, ответы-заготовки)",
    kk: "Сынақ режимі (төлемсіз, дайын жауаптар)",
    en: "Test AI (no charge, prepared answers)",
  }),
  wrk_isolation_host: Object.freeze({
    ru: "на вашем оборудовании",
    kk: "өз жабдығыңызда",
    en: "your own machine",
  }),
  wrk_seen_never: Object.freeze({
    ru: "Ещё не выходил на связь",
    kk: "Әлі байланысқа шыққан жоқ",
    en: "Never",
  }),
  wrk_revoke: Object.freeze({
    ru: "Отключить",
    kk: "Өшіру",
    en: "Turn off",
  }),
  wrk_revoke_note: Object.freeze({
    ru: "Отключённый исполнитель сразу теряет доступ. Включить его снова нельзя: программе понадобится новый ключ.",
    kk: "Өшірілген орындаушы бірден қолжетімділігін жоғалтады. Оны қайта қосу мүмкін емес: бағдарламаға жаңа кілт керек болады.",
    en: "A worker that is turned off loses access at once. This cannot be undone: the program will need a new key.",
  }),
  wrk_off_ask: Object.freeze({
    ru: "Отключить «{name}»?",
    kk: "«{name}» өшірілсін бе?",
    en: "Turn off “{name}”?",
  }),
  wrk_off_password: Object.freeze({
    ru: "Пароль, чтобы отключить «{name}»",
    kk: "«{name}» өшіру үшін құпиясөз",
    en: "Password to turn off “{name}”",
  }),
  wrk_off_cancel: Object.freeze({
    ru: "Отмена",
    kk: "Болдырмау",
    en: "Cancel",
  }),
  wrk_off_done: Object.freeze({
    ru: "Исполнитель «{name}» отключён: его ключ больше не работает.",
    kk: "«{name}» орындаушысы өшірілді: оның кілті енді жұмыс істемейді.",
    en: "“{name}” is turned off: its key no longer works.",
  }),
  wrk_new_h: Object.freeze({
    ru: "Новый исполнитель",
    kk: "Жаңа орындаушы",
    en: "New worker",
  }),
  wrk_name_label: Object.freeze({
    ru: "Название (например, Ноутбук дома)",
    kk: "Атауы (мысалы, Үйдегі ноутбук)",
    en: "Name (for example, Home laptop)",
  }),
  wrk_mode_label: Object.freeze({
    ru: "Режим",
    kk: "Режимі",
    en: "Mode",
  }),
  wrk_password_label: Object.freeze({
    ru: "Ваш пароль для подтверждения",
    kk: "Растау үшін құпиясөзіңіз",
    en: "Your password, to confirm",
  }),
  wrk_password_hint: Object.freeze({
    ru: "Пароль нужен, чтобы создать ключ доступа.",
    kk: "Кіру кілтін жасау үшін құпиясөз керек.",
    en: "Your password is needed to create an access key.",
  }),
  wrk_create: Object.freeze({
    ru: "Создать",
    kk: "Жасау",
    en: "Create",
  }),
  wrk_need_name: Object.freeze({
    ru: "Введите название исполнителя.",
    kk: "Орындаушының атауын енгізіңіз.",
    en: "Enter a name for the worker.",
  }),
  wrk_need_password: Object.freeze({
    ru: "Введите пароль, чтобы подтвердить действие.",
    kk: "Әрекетті растау үшін құпиясөзді енгізіңіз.",
    en: "Enter your password to confirm.",
  }),
  wrk_token_label: Object.freeze({
    ru: "Ключ доступа нового исполнителя",
    kk: "Жаңа орындаушының кіру кілті",
    en: "New worker’s access key",
  }),
  wrk_token_once: Object.freeze({
    ru: "Скопируйте ключ сейчас: больше он показан не будет.",
    kk: "Кілтті қазір көшіріп алыңыз: ол енді көрсетілмейді.",
    en: "Copy the key now: it will not be shown again.",
  }),
  wrk_token_use: Object.freeze({
    ru: "Этот ключ нужен программе-исполнителю. Не пересылайте его в чатах и никому не показывайте.",
    kk: "Бұл кілт орындаушы бағдарламаға керек. Оны чаттарда жібермеңіз және ешкімге көрсетпеңіз.",
    en: "The worker program needs this key. Do not send it in chats or show it to anyone.",
  }),
  wrk_token_next: Object.freeze({
    ru: "Как запустить программу с этим ключом, расскажем в одном из следующих обновлений Sai. А пока сохраните ключ в надёжном месте, например в менеджере паролей.",
    kk: "Бағдарламаны осы кілтпен қалай іске қосу керектігін Sai-дың келесі жаңартуларының бірінде айтамыз. Әзірге кілтті сенімді жерде, мысалы құпиясөз менеджерінде сақтаңыз.",
    en: "We will explain how to start the program with this key in a later update of Sai. Until then, keep the key somewhere safe, such as a password manager.",
  }),
  wrk_token_copy: Object.freeze({
    ru: "Скопировать ключ",
    kk: "Кілтті көшіру",
    en: "Copy key",
  }),
  wrk_copied: Object.freeze({
    ru: "Ключ скопирован.",
    kk: "Кілт көшірілді.",
    en: "Key copied.",
  }),
  wrk_copy_failed: Object.freeze({
    ru: "Не получилось скопировать. Выделите ключ и скопируйте его вручную.",
    kk: "Көшіру мүмкін болмады. Кілтті белгілеп, қолмен көшіріңіз.",
    en: "Could not copy. Select the key and copy it by hand.",
  }),
  adm_title_invites: Object.freeze({
    ru: "Новое приглашение — Sai",
    kk: "Жаңа шақыру — Sai",
    en: "New invitation — Sai",
  }),
  adm_h_invites: Object.freeze({
    ru: "Новое приглашение",
    kk: "Жаңа шақыру",
    en: "New invitation",
  }),
  adm_f_org_mode: Object.freeze({
    ru: "Организация приглашённого",
    kk: "Шақырылған адамның ұйымы",
    en: "The invited person's organisation",
  }),
  adm_org_existing: Object.freeze({
    ru: "Существующая организация",
    kk: "Бар ұйым",
    en: "Existing organisation",
  }),
  adm_org_new: Object.freeze({
    ru: "Новая организация",
    kk: "Жаңа ұйым",
    en: "New organisation",
  }),
  adm_f_organisation: Object.freeze({
    ru: "Идентификатор организации",
    kk: "Ұйым идентификаторы",
    en: "Organisation ID",
  }),
  adm_f_org_name: Object.freeze({
    ru: "Название новой организации",
    kk: "Жаңа ұйымның атауы",
    en: "New organisation name",
  }),
  adm_f_owner_identity: Object.freeze({
    ru: "Это моя учётная запись (владельца Sai)",
    kk: "Бұл менің есептік жазбам (Sai иесінің)",
    en: "This is my own account (the Sai owner's)",
  }),
  adm_owner_identity_hint: Object.freeze({
    ru: "Пока Sai приглашает только ваши собственные учётные записи — для проверки.",
    kk: "Әзірге Sai тек өз есептік жазбаларыңызды шақырады — тексеру үшін.",
    en: "For now Sai invites only your own accounts, for testing.",
  }),
  adm_f_password: Object.freeze({
    ru: "Ваш пароль для подтверждения",
    kk: "Растау үшін құпиясөзіңіз",
    en: "Your password, to confirm",
  }),
  adm_b_invite: Object.freeze({
    ru: "Создать приглашение",
    kk: "Шақыру құру",
    en: "Create invitation",
  }),
  adm_f_link: Object.freeze({
    ru: "Ссылка для приглашённого",
    kk: "Шақырылған адамға арналған сілтеме",
    en: "Invitation link",
  }),
  adm_link_note: Object.freeze({
    ru: "Ссылка показана один раз. Отправьте её приглашённому, например в WhatsApp.",
    kk: "Сілтеме бір рет көрсетіледі. Оны шақырылған адамға жіберіңіз, мысалы WhatsApp арқылы.",
    en: "The link is shown only once. Send it to the invited person, for example on WhatsApp.",
  }),
  adm_link_term: Object.freeze({
    ru: "Ссылка действует до {when}.",
    kk: "Сілтеме {when} дейін жарамды.",
    en: "The link works until {when}.",
  }),
  adm_b_copy: Object.freeze({
    ru: "Скопировать ссылку",
    kk: "Сілтемені көшіру",
    en: "Copy link",
  }),
  adm_copied: Object.freeze({
    ru: "Ссылка скопирована.",
    kk: "Сілтеме көшірілді.",
    en: "Link copied.",
  }),
  adm_copy_failed: Object.freeze({
    ru: "Не получилось скопировать. Выделите ссылку и скопируйте её вручную.",
    kk: "Көшіру мүмкін болмады. Сілтемені белгілеп, қолмен көшіріңіз.",
    en: "Could not copy. Select the link and copy it by hand.",
  }),
  adm_title_deletions: Object.freeze({
    ru: "Запросы на удаление — Sai",
    kk: "Жою сұраулары — Sai",
    en: "Deletion requests — Sai",
  }),
  adm_h_deletions: Object.freeze({
    ru: "Запросы на удаление",
    kk: "Жою сұраулары",
    en: "Deletion requests",
  }),
  adm_del_empty: Object.freeze({
    ru: "Открытых запросов нет.",
    kk: "Ашық сұраулар жоқ.",
    en: "No open requests.",
  }),
  adm_f_requested: Object.freeze({
    ru: "Запрос отправлен",
    kk: "Сұрау жіберілді",
    en: "Requested",
  }),
  adm_b_delete: Object.freeze({
    ru: "Удалить учётную запись",
    kk: "Есептік жазбаны жою",
    en: "Delete account",
  }),
  adm_del_warn: Object.freeze({
    ru: "Удалятся учётная запись и личные данные клиента. Если в его организации больше никого нет, удалятся и её проекты. Отменить нельзя.",
    kk: "Клиенттің есептік жазбасы мен жеке деректері жойылады. Ұйымында басқа ешкім болмаса, оның жобалары да жойылады. Қайтару мүмкін емес.",
    en: "This deletes the client's account and personal data. If no one else is in the organisation, its projects go too. This cannot be undone.",
  }),
  adm_qf_what_label: Object.freeze({
    ru: "Что нужно клиенту",
    kk: "Клиентке не керек",
    en: "What the client wants",
  }),
  adm_qf_whom_label: Object.freeze({
    ru: "Для кого",
    kk: "Кімге арналған",
    en: "Who it is for",
  }),
  adm_qf_lang_label: Object.freeze({
    ru: "Язык работы",
    kk: "Жұмыс тілі",
    en: "Working language",
  }),
  qf_what_label: Object.freeze({
    ru: "Что вы хотите сделать?",
    kk: "Нені жасағыңыз келеді?",
    en: "What do you want to make?",
  }),
  qf_whom_label: Object.freeze({
    ru: "Для кого это?",
    kk: "Бұл кімге арналған?",
    en: "Who is it for?",
  }),
  qf_lang_label: Object.freeze({
    ru: "На каком языке вести проект?",
    kk: "Жобаны қай тілде жүргіземіз?",
    en: "Which language should we work in?",
  }),
  qf_what_site: Object.freeze({
    ru: "Сайт",
    kk: "Сайт",
    en: "Website",
  }),
  qf_what_shop: Object.freeze({
    ru: "Интернет-магазин",
    kk: "Интернет-дүкен",
    en: "Online shop",
  }),
  qf_what_bot: Object.freeze({
    ru: "Бот",
    kk: "Бот",
    en: "Bot",
  }),
  qf_what_app: Object.freeze({
    ru: "Приложение",
    kk: "Қосымша",
    en: "App",
  }),
  qf_what_tool: Object.freeze({
    ru: "Программа для работы (учёт, заявки)",
    kk: "Жұмысқа арналған бағдарлама (есеп, өтінімдер)",
    en: "Business software (records, orders)",
  }),
  qf_what_unknown: Object.freeze({
    ru: "Пока не знаю",
    kk: "Әзірге білмеймін",
    en: "Not sure yet",
  }),
  qf_whom_customers: Object.freeze({
    ru: "Для клиентов",
    kk: "Клиенттер үшін",
    en: "For customers",
  }),
  qf_whom_team: Object.freeze({
    ru: "Для команды",
    kk: "Команда үшін",
    en: "For my team",
  }),
  qf_whom_myself: Object.freeze({
    ru: "Для себя",
    kk: "Өзім үшін",
    en: "For myself",
  }),
  qf_whom_unknown: Object.freeze({
    ru: "Пока не знаю",
    kk: "Әзірге білмеймін",
    en: "Not sure yet",
  }),
  qf_lang_ru: Object.freeze({
    ru: "Русский",
    kk: "Орыс тілі",
    en: "Russian",
  }),
  qf_lang_en: Object.freeze({
    ru: "Английский",
    kk: "Ағылшын тілі",
    en: "English",
  }),
  stage_draft: Object.freeze({
    ru: "Новая заявка",
    kk: "Жаңа өтінім",
    en: "New request",
  }),
  stage_interview: Object.freeze({
    ru: "Опрос",
    kk: "Сауалнама",
    en: "Interview",
  }),
  stage_spec: Object.freeze({
    ru: "Техническое задание",
    kk: "Техникалық тапсырма",
    en: "Requirements",
  }),
  stage_approved: Object.freeze({
    ru: "Утверждено",
    kk: "Бекітілді",
    en: "Approved",
  }),
  stage_dev_requested: Object.freeze({
    ru: "Разработка запрошена",
    kk: "Әзірлеу сұралды",
    en: "Development requested",
  }),
  stage_in_development: Object.freeze({
    ru: "В разработке",
    kk: "Әзірленуде",
    en: "In development",
  }),
  stage_built: Object.freeze({
    ru: "Собрано",
    kk: "Жиналды",
    en: "Built",
  }),
  stage_delivered: Object.freeze({
    ru: "Передано",
    kk: "Тапсырылды",
    en: "Delivered",
  }),
  stage_accepted: Object.freeze({
    ru: "Принято",
    kk: "Қабылданды",
    en: "Accepted",
  }),
  stage_returned: Object.freeze({
    ru: "Возвращено на доработку",
    kk: "Пысықтауға қайтарылды",
    en: "Returned for rework",
  }),
  stage_archived: Object.freeze({
    ru: "В архиве",
    kk: "Мұрағатта",
    en: "Archived",
  }),
  auth_err_personal_data_gate: Object.freeze({
    ru: "Пока приглашение можно создать только для своей учётной записи. Отметьте галочку выше и введите пароль ещё раз.",
    kk: "Әзірге шақыруды тек өз есептік жазбаңызға жасауға болады. Жоғарыдағы белгіні қойып, құпиясөзді қайта енгізіңіз.",
    en: "For now you can only invite your own account. Tick the box above and enter your password again.",
  }),
  auth_err_registration_closed: Object.freeze({
    ru: "Регистрация сейчас закрыта.",
    kk: "Тіркеу қазір жабық.",
    en: "Registration is closed now.",
  }),
  auth_err_forbidden: Object.freeze({
    ru: "У вас нет прав на это действие.",
    kk: "Бұл әрекетке құқығыңыз жоқ.",
    en: "You do not have permission for this action.",
  }),
  auth_err_owner_identity_required: Object.freeze({
    ru: "Для организации владельца нужна личность владельца.",
    kk: "Иесінің ұйымына иесінің жеке басы қажет.",
    en: "The owner organisation needs an owner identity.",
  }),
  auth_err_consent_required: Object.freeze({
    ru: "Поставьте галочку согласия, чтобы продолжить.",
    kk: "Жалғастыру үшін келісім белгісін қойыңыз.",
    en: "Tick the consent box to continue.",
  }),
  auth_err_consent_stale: Object.freeze({
    ru: "Текст согласия изменился. Обновите страницу и согласитесь ещё раз.",
    kk: "Келісім мәтіні өзгерді. Бетті жаңартып, қайта келісіңіз.",
    en: "The consent text has changed. Reload the page and agree again.",
  }),
  auth_err_account_exists: Object.freeze({
    ru: "Учётная запись с этой почтой уже есть.",
    kk: "Бұл поштамен есептік жазба бұрыннан бар.",
    en: "An account with this e-mail already exists.",
  }),
  auth_err_bad_request: Object.freeze({
    ru: "Запрос составлен неверно.",
    kk: "Сұраныс дұрыс құрылмаған.",
    en: "The request is not valid.",
  }),

  // Plain words for the twelve codes of the interview and ТЗ routes (the code design M3IV, 4.6.2, and draft_limit,
  // the limit of the draft retries). The kk values are drafts for a native speaker.
  auth_err_ai_not_enabled: Object.freeze({
    ru: "Для этой организации ИИ пока не включён.",
    kk: "Бұл ұйым үшін ЖИ әлі қосылмаған.",
    en: "AI is not switched on for this organisation yet.",
  }),
  auth_err_wrong_stage: Object.freeze({
    ru: "Сейчас это действие недоступно: проект на другом этапе. Обновите страницу.",
    kk: "Бұл әрекет қазір қолжетімсіз: жоба басқа кезеңде. Бетті жаңартыңыз.",
    en: "This action is not available now: the project is at another stage. Reload the page.",
  }),
  auth_err_interview_closed: Object.freeze({
    ru: "Опрос уже закончен. Обновите страницу.",
    kk: "Сауалнама аяқталды. Бетті жаңартыңыз.",
    en: "The interview has already ended. Reload the page.",
  }),
  auth_err_question_closed: Object.freeze({
    ru: "На этот вопрос уже есть ответ. Обновите страницу.",
    kk: "Бұл сұраққа жауап бұрыннан бар. Бетті жаңартыңыз.",
    en: "This question already has an answer. Reload the page.",
  }),
  auth_err_bad_answer: Object.freeze({
    ru: "Ответ не подходит: выберите вариант или напишите свой текст.",
    kk: "Жауап сәйкес емес: нұсқаны таңдаңыз немесе өз мәтініңізді жазыңыз.",
    en: "This answer does not fit: pick an option or write your own text.",
  }),
  auth_err_spec_invalid: Object.freeze({
    ru: "Изменения не сохранены: в ТЗ есть ошибки. Проверьте поля и попробуйте ещё раз.",
    kk: "Өзгерістер сақталмады: ТТ-да қателер бар. Өрістерді тексеріп, қайталап көріңіз.",
    en: "The changes were not saved: the specification has errors. Check the fields and try again.",
  }),
  auth_err_spec_unchanged: Object.freeze({
    ru: "Вы ничего не изменили, поэтому новая версия не создана.",
    kk: "Сіз ештеңе өзгертпедіңіз, сондықтан жаңа нұсқа жасалмады.",
    en: "You changed nothing, so no new version was made.",
  }),
  auth_err_not_newest: Object.freeze({
    ru: "Есть более новая версия ТЗ. Обновите страницу.",
    kk: "ТТ-ның жаңарақ нұсқасы бар. Бетті жаңартыңыз.",
    en: "There is a newer version of the specification. Reload the page.",
  }),
  auth_err_sha_mismatch: Object.freeze({
    ru: "Эта версия ТЗ отличается от той, что на экране. Обновите страницу.",
    kk: "ТТ-ның бұл нұсқасы экрандағыдан өзгеше. Бетті жаңартыңыз.",
    en: "This version of the specification differs from the one on the screen. Reload the page.",
  }),
  auth_err_confirm_needed: Object.freeze({
    ru: "Подтвердите, что открытые вопросы пока не решены.",
    kk: "Ашық сұрақтар әлі шешілмегенін растаңыз.",
    en: "Confirm that the open questions are not resolved yet.",
  }),
  auth_err_nothing_to_retry: Object.freeze({
    ru: "Повторять пока нечего: работа уже идёт или закончена. Обновите страницу.",
    kk: "Әзірге қайталайтын ештеңе жоқ: жұмыс жүріп жатыр немесе аяқталды. Бетті жаңартыңыз.",
    en: "There is nothing to repeat now: the work is under way or finished. Reload the page.",
  }),
  auth_err_draft_limit: Object.freeze({
    ru: "Аналитик так и не смог написать ТЗ, а повторять больше нельзя. Напишите владельцу Sai — он поможет.",
    kk: "Талдаушы ТТ-ны жаза алмады, енді қайталауға болмайды. Sai иесіне жазыңыз — ол көмектеседі.",
    en: "The analyst still could not write the specification, and it cannot be tried again. Please write to the Sai owner for help.",
  }),

  // The render of a ТЗ (the code design M3IV, 4.5.4 and 4.11): the eleven section headings, the fixed labels, the
  // priority and storage words, the blocking mark and the four source labels ({n} is the number or the id). The
  // kk values are drafts for a native speaker.
  spec_sec_summary: Object.freeze({
    ru: "Кратко",
    kk: "Қысқаша",
    en: "Summary",
  }),
  spec_sec_goals: Object.freeze({ ru: "Цели", kk: "Мақсаттар", en: "Goals" }),
  spec_sec_users_roles: Object.freeze({
    ru: "Роли",
    kk: "Рөлдер",
    en: "Roles",
  }),
  spec_sec_features: Object.freeze({
    ru: "Функции",
    kk: "Функциялар",
    en: "Features",
  }),
  spec_sec_screens: Object.freeze({
    ru: "Экраны",
    kk: "Экрандар",
    en: "Screens",
  }),
  spec_sec_data: Object.freeze({ ru: "Данные", kk: "Деректер", en: "Data" }),
  spec_sec_constraints: Object.freeze({
    ru: "Ограничения",
    kk: "Шектеулер",
    en: "Limits",
  }),
  spec_sec_out_of_scope: Object.freeze({
    ru: "Не входит",
    kk: "Кірмейді",
    en: "Not included",
  }),
  spec_sec_assumptions: Object.freeze({
    ru: "Что мы предположили",
    kk: "Біз нені болжадық",
    en: "What we assumed",
  }),
  spec_sec_open_questions: Object.freeze({
    ru: "Открытые вопросы",
    kk: "Ашық сұрақтар",
    en: "Open questions",
  }),
  spec_sec_acceptance_criteria: Object.freeze({
    ru: "Как проверить, что всё готово",
    kk: "Бәрі дайын екенін қалай тексеру",
    en: "How to check that it is done",
  }),
  spec_md_summary: Object.freeze({ ru: "Суть:", kk: "Мәні:", en: "In short:" }),
  spec_md_sources: Object.freeze({
    ru: "Откуда взято:",
    kk: "Қайдан алынды:",
    en: "Sources:",
  }),
  spec_md_why: Object.freeze({ ru: "Почему:", kk: "Неге:", en: "Why:" }),
  spec_md_matters: Object.freeze({
    ru: "Почему важно:",
    kk: "Неге маңызды:",
    en: "Why it matters:",
  }),
  spec_prio_must: Object.freeze({
    ru: "обязательно",
    kk: "міндетті",
    en: "must have",
  }),
  spec_prio_should: Object.freeze({
    ru: "желательно",
    kk: "қалаулы",
    en: "should have",
  }),
  spec_prio_could: Object.freeze({
    ru: "можно отложить",
    kk: "кейінге қалдыруға болады",
    en: "could wait",
  }),
  spec_store_none: Object.freeze({
    ru: "не хранится",
    kk: "сақталмайды",
    en: "not stored",
  }),
  spec_store_browser: Object.freeze({
    ru: "на устройстве посетителя",
    kk: "келушінің құрылғысында",
    en: "on the visitor's device",
  }),
  spec_blocking: Object.freeze({
    ru: "мешает утверждению",
    kk: "бекітуге кедергі",
    en: "blocks the approval",
  }),
  spec_src_idea: Object.freeze({
    ru: "из вашей идеи, версия {n}",
    kk: "идеяңыздан, {n}-нұсқа",
    en: "from your idea, version {n}",
  }),
  spec_src_turn: Object.freeze({
    ru: "из ответа на вопрос {n}",
    kk: "{n}-сұраққа жауаптан",
    en: "from the answer to question {n}",
  }),
  spec_src_edit: Object.freeze({
    ru: "из вашей правки, версия {n}",
    kk: "түзетуіңізден, {n}-нұсқа",
    en: "from your edit, version {n}",
  }),
  spec_src_assumption: Object.freeze({
    ru: "предположение {n}",
    kk: "{n} болжам",
    en: "assumption {n}",
  }),
  // On the ТЗ page an assumption is named by its own text cut short ({n}), never by its code; the Markdown export
  // keeps spec_src_assumption.
  spec_src_assumption_text: Object.freeze({
    ru: "предположение «{n}»",
    kk: "«{n}» болжамы",
    en: "assumption “{n}”",
  }),

  // The pages of the interview, the ТЗ and the comparison of two versions (the code design M3IV, 4.10 and 4.11; the
  // look of the three pages, 13). {n} is a number, in spec_item_<section> the item's title (an item is named by its
  // section and title, never by its code); fld_limit shows how many signs of the 2 000 are used. The kk values are
  // drafts for a native speaker.
  iv_disclosure: Object.freeze({
    ru: "Вопросы задаёт ИИ-аналитик Sai (искусственный интеллект). Ответы ИИ могут быть неточными — проверяйте ТЗ.",
    kk: "Сұрақтарды Sai ЖИ-талдаушысы (жасанды интеллект) қояды. ЖИ жауаптары дәл болмауы мүмкін — ТТ-ны тексеріңіз.",
    en: "Questions are asked by the Sai AI analyst (artificial intelligence). AI answers may be inaccurate — check the specification.",
  }),
  iv_title: Object.freeze({
    ru: "Опрос по вашей идее",
    kk: "Идеяңыз бойынша сауалнама",
    en: "Interview about your idea",
  }),
  iv_title_page: Object.freeze({
    ru: "Опрос по вашей идее — Sai",
    kk: "Идеяңыз бойынша сауалнама — Sai",
    en: "Interview about your idea — Sai",
  }),
  iv_progress: Object.freeze({
    ru: "Вопрос {n}. Всего будет не больше 15",
    kk: "{n}-сұрақ. Барлығы 15-тен аспайды",
    en: "Question {n}. There will be no more than 15",
  }),
  iv_dont_know: Object.freeze({
    ru: "Не знаю",
    kk: "Білмеймін",
    en: "I don't know",
  }),
  iv_own: Object.freeze({
    ru: "Свой ответ",
    kk: "Өз жауабым",
    en: "My own answer",
  }),
  iv_own_send: Object.freeze({
    ru: "Отправить ответ",
    kk: "Жауапты жіберу",
    en: "Send the answer",
  }),
  iv_wait: Object.freeze({
    ru: "Аналитик думает… {n}",
    kk: "Талдаушы ойлануда… {n}",
    en: "The analyst is thinking… {n}",
  }),
  iv_sec: Object.freeze({
    ru: "{n} с",
    kk: "{n} с",
    en: "{n} s",
  }),
  iv_min: Object.freeze({
    ru: "{n} мин",
    kk: "{n} мин",
    en: "{n} min",
  }),
  iv_late: Object.freeze({
    ru: "Следующий вопрос задерживается. Можно подождать или зайти позже — ничего не потеряется.",
    kk: "Келесі сұрақ кешігіп жатыр. Күтуге немесе кейінірек кіруге болады — ештеңе жоғалмайды.",
    en: "The next question is late. You can wait or come back later — nothing will be lost.",
  }),
  iv_late_first: Object.freeze({
    ru: "Первый вопрос задерживается. Можно подождать или зайти позже — ничего не потеряется.",
    kk: "Бірінші сұрақ кешігіп жатыр. Күтуге немесе кейінірек кіруге болады — ештеңе жоғалмайды.",
    en: "The first question is late. You can wait or come back later — nothing will be lost.",
  }),
  iv_draft_late: Object.freeze({
    ru: "ТЗ пишется дольше обычного. Можно подождать или зайти позже — ТЗ появится в проекте.",
    kk: "ТТ әдеттегіден ұзағырақ жазылып жатыр. Күтуге немесе кейінірек кіруге болады — ТТ жобада пайда болады.",
    en: "The specification is taking longer than usual. You can wait or come back later — it will appear in the project.",
  }),
  iv_failed: Object.freeze({
    ru: "Аналитик не смог подготовить вопрос. Ничего не потеряно.",
    kk: "Талдаушы сұрақ дайындай алмады. Ештеңе жоғалған жоқ.",
    en: "The analyst could not prepare a question. Nothing is lost.",
  }),
  iv_retry: Object.freeze({
    ru: "Повторить",
    kk: "Қайталау",
    en: "Try again",
  }),
  iv_finish: Object.freeze({
    ru: "Хватит — составьте ТЗ",
    kk: "Жетеді — ТТ құрастырыңыз",
    en: "Enough — write the specification",
  }),
  iv_test_ai: Object.freeze({
    ru: "Тестовый ИИ: пробные вопросы из готового списка, без оплаты",
    kk: "Тест ЖИ: дайын тізімнен алынған сынақ сұрақтар, ақы алынбайды",
    en: "Test AI: sample questions from a ready-made list, no charge",
  }),
  spec_test_ai: Object.freeze({
    ru: "Тестовый ИИ: тексты с этой пометкой — пробный образец, их писал не настоящий ИИ. Без оплаты.",
    kk: "Тест ЖИ: осындай белгісі бар мәтіндер — сынақ үлгісі, оларды нағыз ЖИ жазған жоқ. Ақы алынбайды.",
    en: "Test AI: texts with this mark are a sample, not written by a real AI. No charge.",
  }),
  iv_draft_wait: Object.freeze({
    ru: "Аналитик пишет ТЗ… {n}",
    kk: "Талдаушы ТТ жазуда… {n}",
    en: "The analyst is writing the specification… {n}",
  }),
  iv_wait_hint: Object.freeze({
    ru: "Обычно вопрос готов быстро. Страницу можно закрыть — ничего не потеряется.",
    kk: "Әдетте сұрақ тез дайын болады. Бетті жабуға болады — ештеңе жоғалмайды.",
    en: "A question is usually ready quickly. You can close the page — nothing will be lost.",
  }),
  iv_draft_hint: Object.freeze({
    ru: "ТЗ обычно пишется дольше, чем вопрос. Страницу можно закрыть — ответы сохранены, а ТЗ появится в проекте.",
    kk: "ТТ әдетте сұрақтан ұзағырақ жазылады. Бетті жабуға болады — жауаптарыңыз сақталды, ал ТТ жобада пайда болады.",
    en: "The specification usually takes longer than a question. You can close the page — your answers are saved and the specification will appear in the project.",
  }),
  iv_draft_hint_first: Object.freeze({
    ru: "ТЗ обычно пишется дольше, чем вопрос. Страницу можно закрыть — ТЗ появится в проекте.",
    kk: "ТТ әдетте сұрақтан ұзағырақ жазылады. Бетті жабуға болады — ТТ жобада пайда болады.",
    en: "The specification usually takes longer than a question. You can close the page — the specification will appear in the project.",
  }),
  iv_draft_failed: Object.freeze({
    ru: "Аналитик не смог написать ТЗ. Ваши ответы сохранены.",
    kk: "Талдаушы ТТ жаза алмады. Жауаптарыңыз сақталды.",
    en: "The analyst could not write the specification. Your answers are saved.",
  }),
  iv_now_asking: Object.freeze({
    ru: "Задаёт вопросы, чтобы составить техническое задание (ТЗ)",
    kk: "Техникалық тапсырма (ТТ) жасау үшін сұрақтар қояды",
    en: "Asks questions to write the specification",
  }),
  iv_now_writing: Object.freeze({
    ru: "Составляет техническое задание (ТЗ) по вашим ответам",
    kk: "Жауаптарыңыз бойынша техникалық тапсырма (ТТ) жасап жатыр",
    en: "Writes the specification from your answers",
  }),
  iv_answers: Object.freeze({
    ru: "Ваши ответы",
    kk: "Сіздің жауаптарыңыз",
    en: "Your answers",
  }),
  fld_limit: Object.freeze({
    ru: "{n} / 2000",
    kk: "{n} / 2000",
    en: "{n} / 2000",
  }),
  spec_title: Object.freeze({
    ru: "Техническое задание (ТЗ)",
    kk: "Техникалық тапсырма (ТТ)",
    en: "Specification",
  }),
  spec_title_page: Object.freeze({
    ru: "Техническое задание (ТЗ) — Sai",
    kk: "Техникалық тапсырма (ТТ) — Sai",
    en: "Specification — Sai",
  }),
  spec_edit: Object.freeze({
    ru: "Редактировать",
    kk: "Өңдеу",
    en: "Edit",
  }),
  spec_reason: Object.freeze({
    ru: "Почему изменено",
    kk: "Неге өзгертілді",
    en: "Why it was changed",
  }),
  spec_save: Object.freeze({
    ru: "Сохранить новую версию",
    kk: "Жаңа нұсқаны сақтау",
    en: "Save new version",
  }),
  spec_add_goals: Object.freeze({
    ru: "Добавить цель",
    kk: "Мақсат қосу",
    en: "Add a goal",
  }),
  spec_add_users_roles: Object.freeze({
    ru: "Добавить роль",
    kk: "Рөл қосу",
    en: "Add a role",
  }),
  spec_add_features: Object.freeze({
    ru: "Добавить функцию",
    kk: "Функция қосу",
    en: "Add a feature",
  }),
  spec_add_screens: Object.freeze({
    ru: "Добавить экран",
    kk: "Экран қосу",
    en: "Add a screen",
  }),
  spec_add_data: Object.freeze({
    ru: "Добавить данные",
    kk: "Деректер қосу",
    en: "Add data",
  }),
  spec_add_constraints: Object.freeze({
    ru: "Добавить ограничение",
    kk: "Шектеу қосу",
    en: "Add a limit",
  }),
  spec_add_assumptions: Object.freeze({
    ru: "Добавить предположение",
    kk: "Болжам қосу",
    en: "Add an assumption",
  }),
  spec_add_open_questions: Object.freeze({
    ru: "Добавить вопрос",
    kk: "Сұрақ қосу",
    en: "Add a question",
  }),
  spec_remove_goals: Object.freeze({
    ru: "Убрать эту цель",
    kk: "Бұл мақсатты алып тастау",
    en: "Remove this goal",
  }),
  spec_remove_users_roles: Object.freeze({
    ru: "Убрать эту роль",
    kk: "Бұл рөлді алып тастау",
    en: "Remove this role",
  }),
  spec_remove_features: Object.freeze({
    ru: "Убрать эту функцию",
    kk: "Бұл функцияны алып тастау",
    en: "Remove this feature",
  }),
  spec_remove_screens: Object.freeze({
    ru: "Убрать этот экран",
    kk: "Бұл экранды алып тастау",
    en: "Remove this screen",
  }),
  spec_remove_data: Object.freeze({
    ru: "Убрать эти данные",
    kk: "Бұл деректерді алып тастау",
    en: "Remove this data",
  }),
  spec_remove_constraints: Object.freeze({
    ru: "Убрать это ограничение",
    kk: "Бұл шектеуді алып тастау",
    en: "Remove this limit",
  }),
  spec_remove_assumptions: Object.freeze({
    ru: "Убрать это предположение",
    kk: "Бұл болжамды алып тастау",
    en: "Remove this assumption",
  }),
  spec_remove_open_questions: Object.freeze({
    ru: "Убрать этот вопрос",
    kk: "Бұл сұрақты алып тастау",
    en: "Remove this question",
  }),
  spec_item_goals: Object.freeze({
    ru: "Цель «{n}»",
    kk: "«{n}» мақсаты",
    en: "Goal “{n}”",
  }),
  spec_item_users_roles: Object.freeze({
    ru: "Роль «{n}»",
    kk: "«{n}» рөлі",
    en: "Role “{n}”",
  }),
  spec_item_features: Object.freeze({
    ru: "Функция «{n}»",
    kk: "«{n}» функциясы",
    en: "Feature “{n}”",
  }),
  spec_item_screens: Object.freeze({
    ru: "Экран «{n}»",
    kk: "«{n}» экраны",
    en: "Screen “{n}”",
  }),
  spec_item_data: Object.freeze({
    ru: "Данные «{n}»",
    kk: "«{n}» деректері",
    en: "Data “{n}”",
  }),
  spec_item_constraints: Object.freeze({
    ru: "Ограничение «{n}»",
    kk: "«{n}» шектеуі",
    en: "Limit “{n}”",
  }),
  spec_item_assumptions: Object.freeze({
    ru: "Предположение «{n}»",
    kk: "«{n}» болжамы",
    en: "Assumption “{n}”",
  }),
  spec_item_open_questions: Object.freeze({
    ru: "Вопрос «{n}»",
    kk: "«{n}» сұрағы",
    en: "Question “{n}”",
  }),
  spec_reason_empty: Object.freeze({
    ru: "Напишите, почему вы изменили ТЗ.",
    kk: "ТТ-ны неге өзгерткеніңізді жазыңыз.",
    en: "Write why you changed the specification.",
  }),
  spec_versions: Object.freeze({
    ru: "Версии ТЗ",
    kk: "ТТ нұсқалары",
    en: "Versions of the specification",
  }),
  spec_compare: Object.freeze({
    ru: "Сравнить с предыдущей версией",
    kk: "Алдыңғы нұсқамен салыстыру",
    en: "Compare with the previous version",
  }),
  spec_approve: Object.freeze({
    ru: "Утвердить эту версию",
    kk: "Осы нұсқаны бекіту",
    en: "Approve this version",
  }),
  spec_approve_hint: Object.freeze({
    ru: "После утверждения эту версию нельзя будет изменить. По ней команда Sai будет делать ваш продукт.",
    kk: "Бекіткеннен кейін бұл нұсқаны өзгертуге болмайды. Sai командасы өніміңізді осы нұсқа бойынша жасайды.",
    en: "Once approved, this version cannot be changed. The Sai team will build your product from it.",
  }),
  spec_confirm_blocking: Object.freeze({
    ru: "Я понимаю, что открытые вопросы ещё не решены",
    kk: "Ашық сұрақтар әлі шешілмегенін түсінемін",
    en: "I understand that the open questions are not resolved yet",
  }),
  spec_approved: Object.freeze({
    ru: "ТЗ утверждено. Эту версию больше нельзя изменить.",
    kk: "ТТ бекітілді. Бұл нұсқаны енді өзгертуге болмайды.",
    en: "The specification is approved. This version can no longer be changed.",
  }),
  spec_approved_next: Object.freeze({
    ru: "Что дальше: команда Sai посмотрит ТЗ и скажет, когда можно начать разработку.",
    kk: "Әрі қарай: Sai командасы ТТ-ны қарап, әзірлеуді қашан бастауға болатынын айтады.",
    en: "Next: the Sai team will look at the specification and tell you when the build can start.",
  }),
  spec_status_proposed: Object.freeze({
    ru: "Черновик",
    kk: "Нобай",
    en: "Draft",
  }),
  spec_status_approved: Object.freeze({
    ru: "Утверждено",
    kk: "Бекітілді",
    en: "Approved",
  }),
  spec_status_earlier: Object.freeze({
    ru: "Прежняя версия",
    kk: "Алдыңғы нұсқа",
    en: "Earlier version",
  }),
  spec_latest: Object.freeze({
    ru: "последняя",
    kk: "соңғы",
    en: "latest",
  }),
  spec_draft_hint: Object.freeze({
    ru: "ТЗ ещё не утверждено, его можно изменить.",
    kk: "ТТ әлі бекітілмеген, оны өзгертуге болады.",
    en: "The specification is not approved yet and can still be changed.",
  }),
  spec_draft_hint_view: Object.freeze({
    ru: "ТЗ ещё не утверждено.",
    kk: "ТТ әлі бекітілмеген.",
    en: "The specification is not approved yet.",
  }),
  spec_not_blocking: Object.freeze({
    ru: "не мешает утверждению",
    kk: "бекітуге кедергі емес",
    en: "does not block the approval",
  }),
  spec_hint_lines: Object.freeze({
    ru: "Каждый пункт — с новой строки.",
    kk: "Әр тармақты жаңа жолдан жазыңыз.",
    en: "Put each item on its own line.",
  }),
  spec_f_title: Object.freeze({
    ru: "Название",
    kk: "Атауы",
    en: "Title",
  }),
  spec_f_summary: Object.freeze({
    ru: "Кратко о проекте",
    kk: "Жоба туралы қысқаша",
    en: "The project in short",
  }),
  spec_f_text: Object.freeze({ ru: "Текст", kk: "Мәтін", en: "Text" }),
  spec_f_name: Object.freeze({ ru: "Роль", kk: "Рөл", en: "Role" }),
  spec_f_needs: Object.freeze({
    ru: "Что нужно",
    kk: "Не қажет",
    en: "What they need",
  }),
  spec_f_description: Object.freeze({
    ru: "Описание",
    kk: "Сипаттама",
    en: "Description",
  }),
  spec_f_priority: Object.freeze({
    ru: "Важность",
    kk: "Маңыздылығы",
    en: "Priority",
  }),
  spec_f_acceptance: Object.freeze({
    ru: "Как проверить",
    kk: "Қалай тексеру керек",
    en: "How to check it",
  }),
  spec_f_purpose: Object.freeze({
    ru: "Зачем нужен",
    kk: "Не үшін керек",
    en: "What it is for",
  }),
  spec_f_elements: Object.freeze({
    ru: "Что есть на экране",
    kk: "Экранда не бар",
    en: "What is on the screen",
  }),
  spec_f_entity: Object.freeze({
    ru: "Какие данные",
    kk: "Қандай деректер",
    en: "What data",
  }),
  spec_f_fields: Object.freeze({
    ru: "Из чего состоят",
    kk: "Неден тұрады",
    en: "What they consist of",
  }),
  spec_f_storage: Object.freeze({
    ru: "Где хранятся",
    kk: "Қайда сақталады",
    en: "Where they are kept",
  }),
  spec_f_question: Object.freeze({
    ru: "Вопрос",
    kk: "Сұрақ",
    en: "Question",
  }),
  spec_f_blocking: Object.freeze({
    ru: "Мешает ли утвердить ТЗ",
    kk: "ТТ-ны бекітуге кедергі ме",
    en: "Does it block the approval",
  }),
  spec_f_options: Object.freeze({
    ru: "Варианты ответа",
    kk: "Жауап нұсқалары",
    en: "Answer options",
  }),
  spec_f_source_refs: Object.freeze({
    ru: "Откуда взято",
    kk: "Қайдан алынды",
    en: "Sources",
  }),
  diff_added: Object.freeze({
    ru: "Добавлено",
    kk: "Қосылды",
    en: "Added",
  }),
  diff_removed: Object.freeze({
    ru: "Удалено",
    kk: "Жойылды",
    en: "Removed",
  }),
  diff_modified: Object.freeze({
    ru: "Изменено",
    kk: "Өзгертілді",
    en: "Changed",
  }),
  diff_before: Object.freeze({ ru: "было", kk: "бұрын", en: "before" }),
  diff_after: Object.freeze({ ru: "стало", kk: "қазір", en: "after" }),
  diff_empty: Object.freeze({
    ru: "Отличий нет",
    kk: "Айырмашылық жоқ",
    en: "No differences",
  }),
  diff_back: Object.freeze({
    ru: "Назад к ТЗ",
    kk: "ТТ-ға оралу",
    en: "Back to the specification",
  }),
  prj_start_interview: Object.freeze({
    ru: "Начать опрос",
    kk: "Сауалнаманы бастау",
    en: "Start the interview",
  }),
  prj_continue_interview: Object.freeze({
    ru: "Продолжить опрос",
    kk: "Сауалнаманы жалғастыру",
    en: "Continue the interview",
  }),
  prj_open_spec: Object.freeze({
    ru: "Открыть ТЗ",
    kk: "ТТ-ны ашу",
    en: "Open the specification",
  }),
  adm_act_spec_version: Object.freeze({
    ru: "Новая версия ТЗ",
    kk: "ТТ-ның жаңа нұсқасы",
    en: "New version of the specification",
  }),
  adm_act_spec_approve: Object.freeze({
    ru: "ТЗ утверждено",
    kk: "ТТ бекітілді",
    en: "Specification approved",
  }),
});
