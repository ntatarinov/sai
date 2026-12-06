// Bodies of the ТЗ for the tests of REQ-123 (the code design M3IV, 4.5.3, 4.5.4; 7.2 c2, c3). No test here. The
// counts, the text limits and the order of the texts are written here as literals of the requirement and the code
// design, not read from the code; the canonical size is measured by an own canonical JSON (keys sorted by UTF-16 code
// units at every level, JSON.stringify for the rest) and Buffer.byteLength, never by canonical.js.

/** The largest count of each list (REQ-123 criterion 3 (a)). */
export const MAX_COUNTS = Object.freeze({
  goals: 8,
  users_roles: 6,
  features: 25,
  screens: 12,
  data: 8,
  constraints: 12,
  out_of_scope: 12,
  assumptions: 12,
  open_questions: 8,
  acceptance_criteria: 15,
  acceptance: 5,
  elements: 8,
  fields: 12,
  options: 4,
});

/** The four refs of every sourced item of the base body (a context of two idea versions and 15 answer turns). */
export const BASE_REFS = Object.freeze([
  "idea:v2",
  "turn:13",
  "turn:14",
  "turn:15",
]);

/** The context of the base body: language, idea versions 1-2, answer turns 1-15, version 2 made by an edit. */
export const baseContext = (/** @type {"ru" | "en"} */ language) => ({
  language,
  ideaVersions: [1, 2],
  answerTurns: Array.from({ length: 15 }, (_, i) => i + 1),
  editVersions: [],
  making: { version: 2, byEdit: true },
});

/** The enum picks of the longest render (the code design 4.5.4, F14). */
export const PICKS = Object.freeze({
  ru: Object.freeze({ priority: "could", storage: "browser", blocking: true }),
  en: Object.freeze({ priority: "should", storage: "browser", blocking: true }),
});

/**
 * The base body (REQ-123 criterion 3 (a)): every list at its largest count, every text the letter `a`, every
 * sourced item with the four BASE_REFS, priority, storage and blocking set to the given picks.
 * @param {"ru" | "en"} language
 * @param {{ priority: string, storage: string, blocking: boolean }} [picks]
 */
export function baseBody(language, picks = PICKS[language]) {
  const n = MAX_COUNTS;
  const a = () => "a";
  const many = (/** @type {number} */ k, /** @type {(i: number) => any} */ f) =>
    Array.from({ length: k }, (_, i) => f(i + 1));
  const refs = () => [...BASE_REFS];
  return {
    title: "a",
    summary: "a",
    language,
    goals: many(n.goals, (i) => ({
      id: `G${i}`,
      text: a(),
      source_refs: refs(),
    })),
    users_roles: many(n.users_roles, (i) => ({
      id: `R${i}`,
      name: a(),
      needs: a(),
      source_refs: refs(),
    })),
    features: many(n.features, (i) => ({
      id: `F${i}`,
      title: a(),
      description: a(),
      priority: picks.priority,
      acceptance: many(n.acceptance, a),
      source_refs: refs(),
    })),
    screens: many(n.screens, (i) => ({
      id: `S${i}`,
      title: a(),
      purpose: a(),
      elements: many(n.elements, a),
      source_refs: refs(),
    })),
    data: many(n.data, (i) => ({
      id: `D${i}`,
      entity: a(),
      fields: many(n.fields, a),
      storage: picks.storage,
    })),
    constraints: many(n.constraints, (i) => ({
      id: `C${i}`,
      text: a(),
      source_refs: refs(),
    })),
    out_of_scope: many(n.out_of_scope, a),
    assumptions: many(n.assumptions, (i) => ({
      id: `A${i}`,
      text: a(),
      why: a(),
    })),
    open_questions: many(n.open_questions, (i) => ({
      id: `Q${i}`,
      question: a(),
      why_it_matters: a(),
      blocking: picks.blocking,
      options: many(n.options, a),
    })),
    acceptance_criteria: many(n.acceptance_criteria, a),
    build_profile: { kind: "static-web" },
  };
}

/**
 * Every text of a body in the order of the sections, each as a slot that reads and writes it, with the limit of
 * REQ-123 in code points.
 * @param {any} b
 * @returns {Array<{ get: () => string, set: (v: string) => void, max: number }>}
 */
export function textSlots(b) {
  /** @type {Array<{ get: () => string, set: (v: string) => void, max: number }>} */
  const out = [];
  const slot = (
    /** @type {any} */ o,
    /** @type {string | number} */ k,
    /** @type {number} */ max,
  ) => out.push({ get: () => o[k], set: (v) => (o[k] = v), max });
  const each = (/** @type {any[]} */ list, /** @type {number} */ max) =>
    list.forEach((_, i) => slot(list, i, max));
  slot(b, "title", 120);
  slot(b, "summary", 1000);
  for (const g of b.goals) slot(g, "text", 300);
  for (const r of b.users_roles) {
    slot(r, "name", 80);
    slot(r, "needs", 300);
  }
  for (const f of b.features) {
    slot(f, "title", 120);
    slot(f, "description", 800);
    each(f.acceptance, 300);
  }
  for (const s of b.screens) {
    slot(s, "title", 120);
    slot(s, "purpose", 300);
    each(s.elements, 120);
  }
  for (const d of b.data) {
    slot(d, "entity", 80);
    each(d.fields, 80);
  }
  for (const c of b.constraints) slot(c, "text", 300);
  each(b.out_of_scope, 300);
  for (const a of b.assumptions) {
    slot(a, "text", 300);
    slot(a, "why", 300);
  }
  for (const q of b.open_questions) {
    slot(q, "question", 300);
    slot(q, "why_it_matters", 300);
    each(q.options, 120);
  }
  each(b.acceptance_criteria, 300);
  return out;
}

/** The code points of every text of a body together. @param {any} b */
export const textTotal = (b) =>
  textSlots(b).reduce((n, s) => n + [...s.get()].length, 0);

/**
 * The canonical JSON of a value, written here (the oracle of the tests, not canonical.js).
 * @param {unknown} v
 * @returns {string}
 */
export function ownCanonical(v) {
  if (Array.isArray(v)) return `[${v.map(ownCanonical).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = /** @type {Record<string, unknown>} */ (v);
    return `{${Object.keys(o)
      .sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))
      .map((k) => `${JSON.stringify(k)}:${ownCanonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** The UTF-8 bytes of the own canonical JSON. @param {unknown} v */
export const ownBytes = (v) => Buffer.byteLength(ownCanonical(v), "utf8");

/**
 * Appends `count` signs `ch` to the texts of a body in the order of the sections, each text within its limit;
 * throws when the texts have no room left for them.
 * @param {any} b
 * @param {number} count
 * @param {string} [ch]
 */
export function addSigns(b, count, ch = "a") {
  let left = count;
  for (const s of textSlots(b)) {
    if (left === 0) break;
    const room = s.max - [...s.get()].length;
    const k = Math.min(room, left);
    if (k > 0) {
      s.set(s.get() + ch.repeat(k));
      left -= k;
    }
  }
  if (left > 0) throw new Error(`addSigns: ${left} signs had no room`);
  return b;
}

/**
 * Fills every text of a body with `ch` up to its limit in the order of the sections, and stops where one more sign
 * would take the texts' total over 40 000 code points or the canonical JSON over 56 000 bytes (REQ-123 criterion 3
 * (c)). Returns why it stopped.
 * @param {any} b
 * @param {string} ch one code point
 * @returns {"total" | "bytes" | "full"}
 */
export function fillWith(b, ch) {
  let total = textTotal(b);
  let bytes = ownBytes(b);
  const inc = Buffer.byteLength(JSON.stringify(ch), "utf8") - 2;
  for (const s of textSlots(b)) {
    let text = s.get();
    let length = [...text].length;
    while (length < s.max) {
      if (total + 1 > 40000 || bytes + inc > 56000) {
        s.set(text);
        return total + 1 > 40000 ? "total" : "bytes";
      }
      text += ch;
      length += 1;
      total += 1;
      bytes += inc;
    }
    s.set(text);
  }
  return "full";
}

/** A small good body in Russian (the rehearsal seed's form with a few more items). */
export function smallBody() {
  return {
    title: "Сайт кофейни",
    summary: "Сайт-визитка для кофейни у дома.",
    language: "ru",
    goals: [
      { id: "G1", text: "Гости находят меню", source_refs: ["idea:v1"] },
      {
        id: "G2",
        text: "Гости находят дорогу",
        source_refs: ["turn:2", "assumption:A1"],
      },
    ],
    users_roles: [
      {
        id: "R1",
        name: "Гость",
        needs: "Видеть меню и цены",
        source_refs: ["idea:v1"],
      },
    ],
    features: [
      {
        id: "F1",
        title: "Меню",
        description: "Список напитков с ценами",
        priority: "must",
        acceptance: ["Видны все напитки"],
        source_refs: ["idea:v1", "turn:1"],
      },
      {
        id: "F2",
        title: "Карта",
        description: "Как дойти",
        priority: "could",
        acceptance: [],
        source_refs: ["turn:3"],
      },
    ],
    screens: [
      {
        id: "S1",
        title: "Главная",
        purpose: "Первое, что видит гость",
        elements: ["Меню", "Карта"],
        source_refs: ["idea:v1"],
      },
    ],
    data: [
      {
        id: "D1",
        entity: "Напиток",
        fields: ["Название", "Цена"],
        storage: "none",
      },
    ],
    constraints: [
      { id: "C1", text: "Только статический сайт", source_refs: ["idea:v1"] },
      { id: "C2", text: "Без оплаты на сайте", source_refs: ["turn:2"] },
    ],
    out_of_scope: ["Доставка"],
    assumptions: [
      { id: "A1", text: "Кофейня одна", why: "Гость ответил «Не знаю»" },
    ],
    open_questions: [
      {
        id: "Q1",
        question: "Нужен ли английский?",
        why_it_matters: "Меняет тексты",
        blocking: false,
        options: ["Да", "Нет"],
      },
    ],
    acceptance_criteria: ["Сайт открывается на телефоне"],
    build_profile: { kind: "static-web" },
  };
}

/** The context of smallBody: idea versions 1-2, answer turns 1-3, the edit that makes version 2. */
export const smallContext = () => ({
  language: /** @type {"ru"} */ ("ru"),
  ideaVersions: [1, 2],
  answerTurns: [1, 2, 3],
  editVersions: [],
  making: { version: 2, byEdit: true },
});
