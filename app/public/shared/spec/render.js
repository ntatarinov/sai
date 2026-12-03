// The render of a ТЗ body as canonical Markdown (the code design M3IV, 4.5.4): the title line, then each of the
// eleven sections as an empty line, its heading, an empty line and one line per item and sub-item; the lines joined
// by LF and one LF at the end. The headings and the fixed labels are values of ../i18n/texts.js in the body's
// language. Every text of the customer stands after a fixed prefix on its own line and passes safeInline: a line
// feed, a carriage return, CRLF, a tab, a vertical tab and a form feed become one space, and each of \ ` * _ [ ] < >
// # | ~ & gets a backslash, so no text starts a heading, a list item, a quote, a code block or a tag. Deterministic:
// no clock, no locale call. The validator (schema.js) refuses a body whose render is longer than 40 000 code points,
// so every accepted body renders within that bound. The words of a ТЗ live here once for every reader: the label
// keys of the source refs, the fields and the values of the closed sets, which the ТЗ page and the comparison page
// import.

import { TEXTS } from "../i18n/texts.js";

/** The eleven sections that have a heading, in their order (the heading key is `spec_sec_<key>`). */
export const SECTION_KEYS = Object.freeze([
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
]);

/** The key of the label of each kind of source ref. */
export const SOURCE_KEYS = Object.freeze({
  idea: "spec_src_idea",
  turn: "spec_src_turn",
  edit: "spec_src_edit",
  assumption: "spec_src_assumption",
});

/** The field that is the main text of an item of each section with ids (the ТЗ page and the comparison page). */
export const MAIN_FIELDS = Object.freeze({
  goals: "text",
  users_roles: "name",
  features: "title",
  screens: "title",
  data: "entity",
  constraints: "text",
  assumptions: "text",
  open_questions: "question",
});

/** The label key of each field of an item, of title and summary, and of the sources (the edit form, the comparison). */
export const FIELD_LABELS = Object.freeze({
  title: "spec_f_title",
  summary: "spec_f_summary",
  text: "spec_f_text",
  name: "spec_f_name",
  needs: "spec_f_needs",
  description: "spec_f_description",
  priority: "spec_f_priority",
  acceptance: "spec_f_acceptance",
  purpose: "spec_f_purpose",
  elements: "spec_f_elements",
  entity: "spec_f_entity",
  fields: "spec_f_fields",
  storage: "spec_f_storage",
  why: "spec_md_why",
  question: "spec_f_question",
  why_it_matters: "spec_md_matters",
  blocking: "spec_f_blocking",
  options: "spec_f_options",
  source_refs: "spec_f_source_refs",
});

/**
 * The values of the three closed sets in their order, each with the key of its label.
 * @type {Readonly<Record<string, ReadonlyArray<readonly [unknown, string]>>>}
 */
export const ENUM_LABELS = Object.freeze({
  priority: [
    ["must", "spec_prio_must"],
    ["should", "spec_prio_should"],
    ["could", "spec_prio_could"],
  ],
  storage: [
    ["none", "spec_store_none"],
    ["browser", "spec_store_browser"],
  ],
  blocking: [
    [true, "spec_blocking"],
    [false, "spec_not_blocking"],
  ],
});

/**
 * The key of the label of a value of a closed set, or null when the field is no closed set or the value none of it.
 * @param {string} field
 * @param {unknown} value
 * @returns {string | null}
 */
export function enumLabelKey(field, value) {
  if (!Object.hasOwn(ENUM_LABELS, field)) return null;
  const hit = ENUM_LABELS[field].find(([v]) => v === value);
  return hit === undefined ? null : hit[1];
}

/**
 * The safe inline form of a text: CRLF, then each of U+0009 to U+000D, becomes one space; then each of
 * \ ` * _ [ ] < > # | ~ & gets a backslash before it.
 * @param {string} text
 * @returns {string}
 */
export function safeInline(text) {
  return text
    .replace(/\r\n|[\t\n\v\f\r]/g, " ")
    .replace(/[\\\x60*_[\]<>#|~&]/g, (sign) => `\\${sign}`);
}

/**
 * The text of a key in a language.
 * @param {string} key
 * @param {string} language
 * @returns {string}
 */
function label(key, language) {
  const entry = /** @type {Record<string, Record<string, string>>} */ (TEXTS)[
    key
  ];
  return entry[language];
}

/**
 * The parts of one source ref: its kind, the key of its label and the value of {n} in it (`idea:vN` and `edit:vN`
 * give their number N, `turn:n` its number n, `assumption:An` its id An); null for a ref of no known kind.
 * @param {string} ref
 * @returns {{ kind: string, key: string, n: string } | null}
 */
export function sourceParts(ref) {
  const at = ref.indexOf(":");
  if (at < 0) return null;
  const kind = ref.slice(0, at);
  if (!Object.hasOwn(SOURCE_KEYS, kind)) return null;
  const rest = ref.slice(at + 1);
  const n = kind === "idea" || kind === "edit" ? rest.slice(1) : rest;
  const key = /** @type {Record<string, string>} */ (SOURCE_KEYS)[kind];
  return { kind, key, n };
}

/**
 * The label of one source ref in a language («из ответа на вопрос 3»); a ref of no known kind is its own text.
 * @param {string} ref
 * @param {string} language
 * @returns {string}
 */
export function sourceLabel(ref, language) {
  const parts = sourceParts(ref);
  if (parts === null) return ref;
  return label(parts.key, language).replace("{n}", parts.n);
}

/**
 * The sources of an item after its texts: ` (<label> <source>; <source>…)`.
 * @param {readonly string[]} refs
 * @param {string} language
 * @returns {string}
 */
function sourcesOf(refs, language) {
  const labels = refs.map((ref) => sourceLabel(ref, language));
  return ` (${label("spec_md_sources", language)} ${labels.join("; ")})`;
}

/**
 * The canonical Markdown of a ТЗ body, in the body's language. The body is one the validator's shape accepts.
 * @param {any} body
 * @returns {string}
 */
export function renderSpec(body) {
  const lang = /** @type {string} */ (body.language);
  const t = (/** @type {string} */ key) => label(key, lang);
  /** The label of a value of a closed set. @param {string} field @param {unknown} value */
  const mark = (field, value) =>
    t(/** @type {string} */ (enumLabelKey(field, value)));
  /** @type {string[]} */
  const out = [`# ${safeInline(body.title)}`];
  const section = (/** @type {string} */ key) => {
    out.push("", `## ${t(`spec_sec_${key}`)}`, "");
  };
  /** @param {string} id @param {readonly string[]} list */
  const subItems = (id, list) => {
    list.forEach((text, i) => {
      out.push(`  - **${id}.${i + 1}.** ${safeInline(text)}`);
    });
  };

  section("summary");
  out.push(`**${t("spec_md_summary")}** ${safeInline(body.summary)}`);

  section("goals");
  for (const g of body.goals)
    out.push(
      `- **${g.id}.** ${safeInline(g.text)}${sourcesOf(g.source_refs, lang)}`,
    );

  section("users_roles");
  for (const r of body.users_roles)
    out.push(
      `- **${r.id}.** ${safeInline(r.name)}: ${safeInline(r.needs)}${sourcesOf(r.source_refs, lang)}`,
    );

  section("features");
  for (const f of body.features) {
    out.push(
      `- **${f.id}.** ${safeInline(f.title)} (${mark("priority", f.priority)}). ${safeInline(f.description)}${sourcesOf(f.source_refs, lang)}`,
    );
    subItems(f.id, f.acceptance);
  }

  section("screens");
  for (const s of body.screens) {
    out.push(
      `- **${s.id}.** ${safeInline(s.title)}. ${safeInline(s.purpose)}${sourcesOf(s.source_refs, lang)}`,
    );
    subItems(s.id, s.elements);
  }

  section("data");
  for (const d of body.data) {
    out.push(
      `- **${d.id}.** ${safeInline(d.entity)} (${mark("storage", d.storage)})`,
    );
    subItems(d.id, d.fields);
  }

  section("constraints");
  for (const c of body.constraints)
    out.push(
      `- **${c.id}.** ${safeInline(c.text)}${sourcesOf(c.source_refs, lang)}`,
    );

  section("out_of_scope");
  body.out_of_scope.forEach(
    (/** @type {string} */ text, /** @type {number} */ i) => {
      out.push(`- **N${i + 1}.** ${safeInline(text)}`);
    },
  );

  section("assumptions");
  for (const a of body.assumptions)
    out.push(
      `- **${a.id}.** ${safeInline(a.text)} ${t("spec_md_why")} ${safeInline(a.why)}`,
    );

  section("open_questions");
  for (const q of body.open_questions) {
    const blocking = q.blocking === true ? ` (${t("spec_blocking")})` : "";
    out.push(
      `- **${q.id}.** ${safeInline(q.question)}${blocking} ${t("spec_md_matters")} ${safeInline(q.why_it_matters)}`,
    );
    subItems(q.id, q.options);
  }

  section("acceptance_criteria");
  body.acceptance_criteria.forEach(
    (/** @type {string} */ text, /** @type {number} */ i) => {
      out.push(`- **K${i + 1}.** ${safeInline(text)}`);
    },
  );

  return `${out.join("\n")}\n`;
}
