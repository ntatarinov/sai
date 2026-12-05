import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { TEXTS } from "../../public/shared/i18n/texts.js";
import {
  canonicalBytes,
  canonicalJson,
  specSha256,
} from "../../public/shared/spec/canonical.js";
import {
  ENUM_LABELS,
  FIELD_LABELS,
  MAIN_FIELDS,
  SECTION_KEYS,
  SOURCE_KEYS,
  enumLabelKey,
  renderSpec,
  safeInline,
  sourceLabel,
  sourceParts,
} from "../../public/shared/spec/render.js";
import { validateSpec } from "../../public/shared/spec/schema.js";
import {
  PICKS,
  addSigns,
  baseBody,
  baseContext,
  fillWith,
  ownBytes,
  textSlots,
  textTotal,
} from "../fixtures/spec.js";

// REQ-123 criterion 3 (the code design M3IV, 4.5.2, 4.5.4, F13, F14, F16; 7.2 c3 SR-1…SR-4) and the exports of
// render.js that the pages import (decisions/0146 Additions 4, 8 and 9, reviewer L2: SOURCE_KEYS, sourceParts,
// sourceLabel, enumLabelKey, ENUM_LABELS, FIELD_LABELS, MAIN_FIELDS). The canonical JSON and the sha256 are compared
// with literals of this test (the sha256 also computed here by node:crypto from the literal text), the render with
// literal lines, the render bound with the literal counts and picks of the code design; the render is measured as
// [...markdown].length.

/** The body of the rehearsal seed (app/test/fixtures/rehearsal/0005_interview_spec.sql), keys in its order. */
const SEED = {
  title: "Seed specification",
  summary: "Seed summary",
  language: "ru",
  goals: [{ id: "G1", text: "Seed goal", source_refs: ["idea:v1"] }],
  users_roles: [
    {
      id: "R1",
      name: "Seed role",
      needs: "Seed needs",
      source_refs: ["idea:v1"],
    },
  ],
  features: [
    {
      id: "F1",
      title: "Seed feature",
      description: "Seed description",
      priority: "must",
      acceptance: ["Seed acceptance"],
      source_refs: ["idea:v1"],
    },
  ],
  screens: [
    {
      id: "S1",
      title: "Seed screen",
      purpose: "Seed purpose",
      elements: ["Seed element"],
      source_refs: ["idea:v1"],
    },
  ],
  data: [],
  constraints: [],
  out_of_scope: [],
  assumptions: [],
  open_questions: [],
  acceptance_criteria: [],
  build_profile: { kind: "static-web" },
};

const SEED_CANONICAL =
  '{"acceptance_criteria":[],"assumptions":[],"build_profile":{"kind":"static-web"},"constraints":[],"data":[],"features":[{"acceptance":["Seed acceptance"],"description":"Seed description","id":"F1","priority":"must","source_refs":["idea:v1"],"title":"Seed feature"}],"goals":[{"id":"G1","source_refs":["idea:v1"],"text":"Seed goal"}],"language":"ru","open_questions":[],"out_of_scope":[],"screens":[{"elements":["Seed element"],"id":"S1","purpose":"Seed purpose","source_refs":["idea:v1"],"title":"Seed screen"}],"summary":"Seed summary","title":"Seed specification","users_roles":[{"id":"R1","name":"Seed role","needs":"Seed needs","source_refs":["idea:v1"]}]}';
const SEED_SHA =
  "674fa529548db5bfbbf9a7ba7ad721ac5a7e60ed7cd5c5f41e20a151f92c482c";

/** A small body with hostile texts and empty sections. */
const hostile = (/** @type {"ru" | "en"} */ language) => ({
  title: "Сайт # кофейни",
  summary: "# heading\n- item\r\n<script>alert(1)</script> *x* 1. y",
  language,
  goals: [
    {
      id: "G1",
      text: "Меню\tс ценами",
      source_refs: ["idea:v1", "turn:2", "edit:v3", "assumption:A1"],
    },
  ],
  users_roles: [
    { id: "R1", name: "Гость", needs: "> цитата", source_refs: ["idea:v1"] },
  ],
  features: [
    {
      id: "F1",
      title: "Меню",
      description: "`код` [ссылка](x) _к_ ~з~ a|b &amp; \\",
      priority: "should",
      acceptance: ["Видно", "1. Список"],
      source_refs: ["turn:1"],
    },
  ],
  screens: [
    {
      id: "S1",
      title: "Главная",
      purpose: "Вход",
      elements: [],
      source_refs: ["idea:v1"],
    },
  ],
  data: [],
  constraints: [],
  out_of_scope: ["Доставка"],
  assumptions: [{ id: "A1", text: "Одна кофейня", why: "Не знаю" }],
  open_questions: [
    {
      id: "Q1",
      question: "Английский?",
      why_it_matters: "Тексты",
      blocking: true,
      options: ["Да"],
    },
  ],
  acceptance_criteria: [],
  build_profile: { kind: "static-web" },
});

/** The literal lines of the render of `hostile("ru")`. */
const HOSTILE_RU = [
  "# Сайт \\# кофейни",
  "",
  "## Кратко",
  "",
  "**Суть:** \\# heading - item \\<script\\>alert(1)\\</script\\> \\*x\\* 1. y",
  "",
  "## Цели",
  "",
  "- **G1.** Меню с ценами (Откуда взято: из вашей идеи, версия 1; из ответа на вопрос 2; из вашей правки, версия 3; предположение A1)",
  "",
  "## Роли",
  "",
  "- **R1.** Гость: \\> цитата (Откуда взято: из вашей идеи, версия 1)",
  "",
  "## Функции",
  "",
  "- **F1.** Меню (желательно). \\`код\\` \\[ссылка\\](x) \\_к\\_ \\~з\\~ a\\|b \\&amp; \\\\ (Откуда взято: из ответа на вопрос 1)",
  "  - **F1.1.** Видно",
  "  - **F1.2.** 1. Список",
  "",
  "## Экраны",
  "",
  "- **S1.** Главная. Вход (Откуда взято: из вашей идеи, версия 1)",
  "",
  "## Данные",
  "",
  "",
  "## Ограничения",
  "",
  "",
  "## Не входит",
  "",
  "- **N1.** Доставка",
  "",
  "## Что мы предположили",
  "",
  "- **A1.** Одна кофейня Почему: Не знаю",
  "",
  "## Открытые вопросы",
  "",
  "- **Q1.** Английский? (мешает утверждению) Почему важно: Тексты",
  "  - **Q1.1.** Да",
  "",
  "## Как проверить, что всё готово",
  "",
];

const HEADINGS = Object.freeze({
  ru: [
    "Кратко",
    "Цели",
    "Роли",
    "Функции",
    "Экраны",
    "Данные",
    "Ограничения",
    "Не входит",
    "Что мы предположили",
    "Открытые вопросы",
    "Как проверить, что всё готово",
  ],
  en: [
    "Summary",
    "Goals",
    "Roles",
    "Features",
    "Screens",
    "Data",
    "Limits",
    "Not included",
    "What we assumed",
    "Open questions",
    "How to check that it is done",
  ],
});

const render = (/** @type {any} */ b) => [...renderSpec(b)].length;

test("SR-1 the canonical JSON and the sha256 of the seed body equal the literals (keys sorted at every level, in any order given); the render is the same twice, with the headings of the body's language, and hostile texts start no heading, list item, quote or tag (literal lines)", async () => {
  assert.equal(canonicalJson(SEED), SEED_CANONICAL);
  assert.equal(
    crypto.createHash("sha256").update(SEED_CANONICAL, "utf8").digest("hex"),
    SEED_SHA,
  );
  assert.equal(await specSha256(SEED), SEED_SHA);
  assert.equal(canonicalBytes(SEED), Buffer.byteLength(SEED_CANONICAL));
  // The same body with its keys in reverse order at every level.
  /** @param {any} v @returns {any} */
  const reversed = (v) =>
    Array.isArray(v)
      ? v.map(reversed)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .reverse()
              .map((k) => [k, reversed(v[k])]),
          )
        : v;
  assert.equal(canonicalJson(reversed(SEED)), SEED_CANONICAL);
  assert.equal(await specSha256(reversed(SEED)), SEED_SHA);
  // Keys by UTF-16 code units, strings and numbers as JSON.stringify writes them.
  assert.equal(
    canonicalJson({ b: 1.5, a: [{ z: true, é: null, Z: 'ж\n"' }] }),
    '{"a":[{"Z":"ж\\n\\"","z":true,"é":null}],"b":1.5}',
  );
  // The render: the same twice, the literal lines in ru, the headings in en.
  const ru = hostile("ru");
  assert.equal(renderSpec(ru), renderSpec(structuredClone(ru)));
  assert.equal(renderSpec(ru), `${HOSTILE_RU.join("\n")}\n`);
  const en = renderSpec(hostile("en")).split("\n");
  assert.deepEqual(
    en.filter((l) => l.startsWith("## ")),
    HEADINGS.en.map((h) => `## ${h}`),
  );
  assert.ok(
    en.includes(
      "**In short:** \\# heading - item \\<script\\>alert(1)\\</script\\> \\*x\\* 1. y",
    ),
  );
  assert.ok(
    en.includes(
      "- **G1.** Меню с ценами (Sources: from your idea, version 1; from the answer to question 2; from your edit, version 3; assumption A1)",
    ),
  );
  // No customer text starts a line: every line is empty, a heading of the code, or starts with a fixed prefix.
  for (const lang of /** @type {const} */ (["ru", "en"]))
    for (const line of renderSpec(hostile(lang)).split("\n").slice(1))
      assert.match(
        line,
        /^(|## [^\\]+|\*\*[^*]+\*\* .*|- \*\*[A-Z][0-9]+\.\*\* .*| {2}- \*\*[A-Z][0-9]+\.[0-9]+\.\*\* .*)$/,
        line,
      );
});

test("SR-2 the render bound: the enum picks equal the literals of the code design (ru could, browser, true; en should, browser, true); (a) the base body renders 15 603 (ru) / 16 829 (en), at most 40 000; (b) one more `a` in any text adds exactly one code point, the body filled to exactly 40 000 is accepted and one more `a` (40 001) is refused by the render rule", () => {
  for (const lang of /** @type {const} */ (["ru", "en"])) {
    // The picks: a one-item body with each value.
    const one = (/** @type {Record<string, unknown>} */ over) => {
      const b = baseBody(lang);
      for (const k of Object.keys(b))
        if (Array.isArray(b[k]) && b[k].length > 1) b[k].length = 1;
      b.features[0].priority = /** @type {string} */ (over.priority ?? "must");
      b.data[0].storage = /** @type {string} */ (over.storage ?? "none");
      b.open_questions[0].blocking = /** @type {boolean} */ (
        over.blocking ?? false
      );
      return render(b);
    };
    const pick = (
      /** @type {string} */ field,
      /** @type {unknown[]} */ values,
    ) =>
      values.reduce((best, v) =>
        one({ [field]: v }) > one({ [field]: best }) ? v : best,
      );
    assert.deepEqual(
      {
        priority: pick("priority", ["must", "should", "could"]),
        storage: pick("storage", ["none", "browser"]),
        blocking: pick("blocking", [true, false]),
      },
      { ...PICKS[lang] },
      lang,
    );
    // (a)
    const base = baseBody(lang);
    const ctx = baseContext(lang);
    assert.equal(base.features.length, 25);
    assert.equal(textSlots(base).length, 532);
    assert.equal(validateSpec(base, ctx), null);
    const r0 = render(base);
    assert.equal(r0, { ru: 15603, en: 16829 }[lang]);
    // (b) one more `a` in each text adds exactly one code point.
    textSlots(base).forEach((s, i) => {
      s.set(`${s.get()}a`);
      assert.equal(render(base), r0 + 1, `${lang} text ${i}`);
      s.set(s.get().slice(0, -1));
    });
    const exact = addSigns(baseBody(lang), 40000 - r0);
    assert.equal(render(exact), 40000);
    assert.equal(textTotal(exact), { ru: 24929, en: 23703 }[lang]);
    assert.ok(ownBytes(exact) <= 56000);
    assert.equal(validateSpec(exact, ctx), null);
    const over = addSigns(baseBody(lang), 40001 - r0);
    assert.equal(render(over), 40001);
    assert.ok(textTotal(over) <= 40000 && ownBytes(over) <= 56000);
    assert.deepEqual(validateSpec(over, ctx), { path: "$", rule: "render" });
  }
});

test("SR-3 (c) for each of line feed, carriage return, tab, `<`, `\\` and `*`: the base body with every text `a` and then the sign to its limit, stopped before the total or the canonical size breaks, is accepted exactly when it renders at most 40 000, and a refusal names the render rule", () => {
  /** @type {Record<string, [string, Record<string, number>, boolean]>} the stop, the render ru/en, accepted */
  const expected = {
    "\n": ["bytes", { ru: 38641, en: 39854 }, true],
    "\r": ["bytes", { ru: 38641, en: 39854 }, true],
    "\t": ["bytes", { ru: 38641, en: 39854 }, true],
    "<": ["total", { ru: 94539, en: 95765 }, false],
    "\\": ["bytes", { ru: 61679, en: 62879 }, false],
    "*": ["total", { ru: 94539, en: 95765 }, false],
  };
  for (const lang of /** @type {const} */ (["ru", "en"]))
    for (const [ch, [stop, renders, accepted]] of Object.entries(expected)) {
      const b = baseBody(lang);
      assert.equal(fillWith(b, ch), stop, JSON.stringify(ch));
      assert.ok(textTotal(b) <= 40000 && ownBytes(b) <= 56000);
      const r = render(b);
      assert.equal(r, renders[lang], `${lang} ${JSON.stringify(ch)}`);
      const found = validateSpec(b, baseContext(lang));
      assert.equal(found === null, accepted, JSON.stringify(ch));
      assert.equal(found === null, r <= 40000);
      if (found !== null)
        assert.deepEqual(found, { path: "$", rule: "render" });
    }
});

test("SR-4 the eleven section headings come from keys spec_sec_<section> of texts.js, one per section of the literal list, each with non-empty ru, kk and en values; the render's headings are their ru and en values", () => {
  const sections = [
    "summary",
    "goals",
    "users_roles",
    "features",
    "screens",
    "data",
    "constraints",
    "out_of_scope",
    "assumptions",
    "open_questions",
    "acceptance_criteria",
  ];
  assert.deepEqual([...SECTION_KEYS], sections);
  const texts = /** @type {Record<string, Record<string, string>>} */ (TEXTS);
  sections.forEach((s, i) => {
    const v = texts[`spec_sec_${s}`];
    for (const lang of ["ru", "kk", "en"])
      assert.ok(
        typeof v?.[lang] === "string" && v[lang].trim() !== "",
        `${s} ${lang}`,
      );
    assert.equal(v.ru, HEADINGS.ru[i]);
    assert.equal(v.en, HEADINGS.en[i]);
  });
});

test("SR-5 the words of a ТЗ live once in render.js (decisions/0146 Additions 4, 8, 9): the source-ref keys and parts, the labels in ru and en (an assumption by its id), the label keys of the closed sets and the fields, the main field of each section, safeInline; canonicalJson refuses a value JSON cannot write", () => {
  assert.deepEqual(
    { ...SOURCE_KEYS },
    {
      idea: "spec_src_idea",
      turn: "spec_src_turn",
      edit: "spec_src_edit",
      assumption: "spec_src_assumption",
    },
  );
  assert.deepEqual(sourceParts("idea:v12"), {
    kind: "idea",
    key: "spec_src_idea",
    n: "12",
  });
  assert.deepEqual(sourceParts("turn:7"), {
    kind: "turn",
    key: "spec_src_turn",
    n: "7",
  });
  assert.deepEqual(sourceParts("edit:v3"), {
    kind: "edit",
    key: "spec_src_edit",
    n: "3",
  });
  assert.deepEqual(sourceParts("assumption:A2"), {
    kind: "assumption",
    key: "spec_src_assumption",
    n: "A2",
  });
  for (const ref of ["idea", "web:x", "toString:1", ""])
    assert.equal(sourceParts(ref), null, ref);
  assert.equal(sourceLabel("idea:v2", "ru"), "из вашей идеи, версия 2");
  assert.equal(sourceLabel("turn:13", "ru"), "из ответа на вопрос 13");
  assert.equal(sourceLabel("edit:v4", "ru"), "из вашей правки, версия 4");
  assert.equal(sourceLabel("assumption:A1", "ru"), "предположение A1");
  assert.equal(sourceLabel("turn:3", "en"), "from the answer to question 3");
  assert.equal(sourceLabel("assumption:A9", "en"), "assumption A9");
  assert.equal(sourceLabel("web:x", "ru"), "web:x");
  assert.equal(enumLabelKey("priority", "must"), "spec_prio_must");
  assert.equal(enumLabelKey("priority", "could"), "spec_prio_could");
  assert.equal(enumLabelKey("storage", "browser"), "spec_store_browser");
  assert.equal(enumLabelKey("blocking", true), "spec_blocking");
  assert.equal(enumLabelKey("blocking", false), "spec_not_blocking");
  assert.equal(enumLabelKey("priority", "later"), null);
  assert.equal(enumLabelKey("title", "x"), null);
  assert.equal(enumLabelKey("toString", "x"), null);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(ENUM_LABELS).map(([k, v]) => [k, v.map((p) => p[0])]),
    ),
    {
      priority: ["must", "should", "could"],
      storage: ["none", "browser"],
      blocking: [true, false],
    },
  );
  const texts = /** @type {Record<string, Record<string, string>>} */ (TEXTS);
  for (const key of [
    ...Object.values(SOURCE_KEYS),
    ...Object.values(FIELD_LABELS),
    ...Object.values(ENUM_LABELS).flatMap((v) => v.map((p) => p[1])),
  ])
    for (const lang of ["ru", "kk", "en"])
      assert.ok(texts[key]?.[lang]?.trim(), `${key} ${lang}`);
  assert.deepEqual(
    { ...MAIN_FIELDS },
    {
      goals: "text",
      users_roles: "name",
      features: "title",
      screens: "title",
      data: "entity",
      constraints: "text",
      assumptions: "text",
      open_questions: "question",
    },
  );
  assert.equal(FIELD_LABELS.source_refs, "spec_f_source_refs");
  assert.equal(
    safeInline("a\r\nb\nc\rd\te\vf\fg \\ ` * _ [ ] < > # | ~ &"),
    "a b c d e f g \\\\ \\` \\* \\_ \\[ \\] \\< \\> \\# \\| \\~ \\&",
  );
  for (const v of [undefined, () => 1, Symbol("s"), Number.NaN, Infinity, 1n])
    assert.throws(() => canonicalJson({ a: [v] }), TypeError);
  assert.throws(() => canonicalBytes({ a: 1n }), TypeError);
});
