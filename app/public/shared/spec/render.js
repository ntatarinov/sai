// The render of a ТЗ body as canonical Markdown (the code design M3IV, 4.5.4): the title line, then each of the
// eleven sections as an empty line, its heading, an empty line and one line per item and sub-item; the lines joined
// by LF and one LF at the end. The headings and the fixed labels are values of ../i18n/texts.js in the body's
// language. Every text of the customer stands after a fixed prefix on its own line and passes safeInline: a line
// feed, a carriage return, CRLF, a tab, a vertical tab and a form feed become one space, and each of \ ` * _ [ ] < >
// # | ~ & gets a backslash, so no text starts a heading, a list item, a quote, a code block or a tag. Deterministic:
// no clock, no locale call. The validator (schema.js) refuses a body whose render is longer than 40 000 code points,
// so every accepted body renders within that bound.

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
const SOURCE_KEYS = Object.freeze({
  idea: "spec_src_idea",
  turn: "spec_src_turn",
  edit: "spec_src_edit",
  assumption: "spec_src_assumption",
});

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
 * The label of one source ref: `idea:vN`, `turn:n` and `edit:vN` give their number, `assumption:An` its id.
 * @param {string} ref
 * @param {string} language
 * @returns {string}
 */
function sourceLabel(ref, language) {
  const at = ref.indexOf(":");
  const kind = ref.slice(0, at);
  const rest = ref.slice(at + 1);
  const n = kind === "idea" || kind === "edit" ? rest.slice(1) : rest;
  const key = /** @type {Record<string, string>} */ (SOURCE_KEYS)[kind];
  return label(key, language).replace("{n}", n);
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
      `- **${f.id}.** ${safeInline(f.title)} (${t(`spec_prio_${f.priority}`)}). ${safeInline(f.description)}${sourcesOf(f.source_refs, lang)}`,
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
      `- **${d.id}.** ${safeInline(d.entity)} (${t(`spec_store_${d.storage}`)})`,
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
