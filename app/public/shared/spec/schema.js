// The one validator of a ТЗ body (the code design M3IV, 4.5.3): used by the server, the worker and the pages. Its
// rules, in this order, the first finding wins: (1) a plain object; (2) FIRST the canonical size, at most 56 000
// bytes; (3) the shape (keys, types, text signs and limits, counts, id and ref forms, distinct refs); (4) ids unique
// within a section; (5) with a context, the project's language; (6) every goal, role, feature, screen and constraint
// has at least one source ref ("no silent invention"); (7) every ref exists: an assumption ref names an item of the
// body's assumptions, and with a context an idea, a turn or an edit ref names one of the project; (8) all texts
// together at most 40 000 code points; (9) LAST the render, at most 40 000 code points, so no accepted body renders
// longer. Without a context (the build payload, which holds no turns or idea versions) every rule but the language
// and the idea, turn and edit refs is checked. Pure and safe in a browser.

import { checkShape } from "../ai/shape.js";
import { OPTIONS } from "../project/quick-facts.js";
import { canonicalBytes } from "./canonical.js";
import { renderSpec } from "./render.js";

/** @typedef {import("../ai/shape.js").Shape} Shape */
/** @typedef {import("../ai/shape.js").Finding} Finding */

/**
 * The refs of a project a body may cite, and the version the body will become.
 * @typedef {object} SpecContext
 * @property {"ru" | "en"} language the project's language
 * @property {readonly number[]} ideaVersions the project's idea version numbers
 * @property {readonly number[]} answerTurns n of every stored answer of the project's interview (`turn:<n>`)
 * @property {readonly number[]} editVersions the versions made by a manual edit
 * @property {{ version: number, byEdit: boolean }} making the version this body will become
 */

/** The limits of a body: sizes, the length of each text (code points) and the counts (the code design M3IV, 4.5.3). */
export const SPEC_LIMITS = Object.freeze({
  canonicalBytes: 56000,
  totalText: 40000,
  render: 40000,
  text: Object.freeze({
    title: 120,
    summary: 1000,
    description: 800,
    long: 300,
    short: 120,
    name: 80,
  }),
  counts: Object.freeze({
    goals: Object.freeze([1, 8]),
    users_roles: Object.freeze([1, 6]),
    features: Object.freeze([1, 25]),
    screens: Object.freeze([1, 12]),
    data: Object.freeze([0, 8]),
    constraints: Object.freeze([0, 12]),
    out_of_scope: Object.freeze([0, 12]),
    assumptions: Object.freeze([0, 12]),
    open_questions: Object.freeze([0, 8]),
    acceptance_criteria: Object.freeze([0, 15]),
  }),
  perItem: Object.freeze({
    acceptance: Object.freeze([0, 5]),
    elements: Object.freeze([0, 8]),
    fields: Object.freeze([1, 12]),
    options: Object.freeze([0, 4]),
    source_refs: Object.freeze([0, 4]),
  }),
});

const L = SPEC_LIMITS.text;

/** A source ref: `idea:v<N>`, `turn:<n>`, `edit:v<N>` or `assumption:A<n>`. */
const REF_FORM =
  /^(?:idea:v[1-9][0-9]{0,4}|turn:[1-9][0-9]?|edit:v[1-9][0-9]{0,4}|assumption:A[1-9][0-9]?)$/;

/**
 * @param {number} max
 * @returns {Shape}
 */
const text = (max) => Object.freeze({ type: "text", max });

/**
 * @param {Shape} items
 * @param {readonly number[]} range
 * @param {boolean} [distinct]
 * @returns {Shape}
 */
const list = (items, [min, max], distinct = false) =>
  Object.freeze(
    distinct
      ? { type: "array", items, min, max, distinct: true }
      : { type: "array", items, min, max },
  );

/**
 * The id of an item of a section: its letter and a number from 1 to 99.
 * @param {string} letter
 * @returns {Shape}
 */
const id = (letter) =>
  Object.freeze({ type: "form", re: new RegExp(`^${letter}[1-9][0-9]?$`) });

/**
 * @param {Readonly<Record<string, Shape>>} keys
 * @returns {Shape}
 */
const object = (keys) => Object.freeze({ type: "object", keys });

const SOURCE_REFS = list(
  Object.freeze({ type: "form", re: REF_FORM }),
  SPEC_LIMITS.perItem.source_refs,
  true,
);

/** The item of each section with ids, by its key. */
const ITEMS = Object.freeze({
  goals: object({ id: id("G"), text: text(L.long), source_refs: SOURCE_REFS }),
  users_roles: object({
    id: id("R"),
    name: text(L.name),
    needs: text(L.long),
    source_refs: SOURCE_REFS,
  }),
  features: object({
    id: id("F"),
    title: text(L.short),
    description: text(L.description),
    priority: Object.freeze({
      type: "enum",
      values: Object.freeze(["must", "should", "could"]),
    }),
    acceptance: list(text(L.long), SPEC_LIMITS.perItem.acceptance),
    source_refs: SOURCE_REFS,
  }),
  screens: object({
    id: id("S"),
    title: text(L.short),
    purpose: text(L.long),
    elements: list(text(L.short), SPEC_LIMITS.perItem.elements),
    source_refs: SOURCE_REFS,
  }),
  data: object({
    id: id("D"),
    entity: text(L.name),
    fields: list(text(L.name), SPEC_LIMITS.perItem.fields),
    storage: Object.freeze({
      type: "enum",
      values: Object.freeze(["none", "browser"]),
    }),
  }),
  constraints: object({
    id: id("C"),
    text: text(L.long),
    source_refs: SOURCE_REFS,
  }),
  assumptions: object({ id: id("A"), text: text(L.long), why: text(L.long) }),
  open_questions: object({
    id: id("Q"),
    question: text(L.long),
    why_it_matters: text(L.long),
    blocking: Object.freeze({ type: "bool" }),
    options: list(text(L.short), SPEC_LIMITS.perItem.options),
  }),
});

const C = SPEC_LIMITS.counts;

/** The shape of a body: its fourteen keys exactly, in the order of the sections. */
export const SPEC_SHAPE = object({
  title: text(L.title),
  summary: text(L.summary),
  language: Object.freeze({
    type: "enum",
    values: OPTIONS.lang,
  }),
  goals: list(ITEMS.goals, C.goals),
  users_roles: list(ITEMS.users_roles, C.users_roles),
  features: list(ITEMS.features, C.features),
  screens: list(ITEMS.screens, C.screens),
  data: list(ITEMS.data, C.data),
  constraints: list(ITEMS.constraints, C.constraints),
  out_of_scope: list(text(L.long), C.out_of_scope),
  assumptions: list(ITEMS.assumptions, C.assumptions),
  open_questions: list(ITEMS.open_questions, C.open_questions),
  acceptance_criteria: list(text(L.long), C.acceptance_criteria),
  build_profile: object({
    kind: Object.freeze({
      type: "enum",
      values: Object.freeze(["static-web"]),
    }),
  }),
});

/** The sections whose items have ids, in body order. */
const ID_SECTIONS = Object.freeze(Object.keys(ITEMS));

/** The sections whose every item needs a source ref ("no silent invention"). */
const SOURCED = Object.freeze([
  "goals",
  "users_roles",
  "features",
  "screens",
  "constraints",
]);

/**
 * @param {string} s
 * @returns {number}
 */
const codePoints = (s) => [...s].length;

/**
 * Every text of a body, in the order of the sections: every string value but the ids, the refs, language,
 * priority, storage and build_profile.kind. The body is one the shape accepts.
 * @param {any} body
 * @returns {string[]}
 */
export function textsOf(body) {
  /** @type {string[]} */
  const out = [body.title, body.summary];
  for (const g of body.goals) out.push(g.text);
  for (const r of body.users_roles) out.push(r.name, r.needs);
  for (const f of body.features)
    out.push(f.title, f.description, ...f.acceptance);
  for (const s of body.screens) out.push(s.title, s.purpose, ...s.elements);
  for (const d of body.data) out.push(d.entity, ...d.fields);
  for (const c of body.constraints) out.push(c.text);
  out.push(...body.out_of_scope);
  for (const a of body.assumptions) out.push(a.text, a.why);
  for (const q of body.open_questions)
    out.push(q.question, q.why_it_matters, ...q.options);
  out.push(...body.acceptance_criteria);
  return out;
}

/**
 * Whether a ref of the project exists in the context (an assumption ref is checked against the body).
 * @param {string} ref
 * @param {SpecContext} context
 * @returns {boolean}
 */
function projectRefExists(ref, context) {
  const at = ref.indexOf(":");
  const kind = ref.slice(0, at);
  const rest = ref.slice(at + 1);
  if (kind === "turn") return context.answerTurns.includes(Number(rest));
  const n = Number(rest.slice(1));
  if (kind === "idea") return context.ideaVersions.includes(n);
  return (
    context.editVersions.includes(n) ||
    (context.making.byEdit && n === context.making.version)
  );
}

/**
 * The first finding of a ТЗ body, or null when it is accepted. With a context the project's language and refs
 * are checked too.
 * @param {unknown} body
 * @param {SpecContext | null} context
 * @returns {Finding | null}
 */
export function validateSpec(body, context) {
  // (1) a plain object.
  if (body === null || typeof body !== "object" || Array.isArray(body))
    return { path: "$", rule: "type" };
  // (2) the canonical size, first. A value JSON cannot write has no canonical form: a wrong type.
  let bytes;
  try {
    bytes = canonicalBytes(body);
  } catch {
    return { path: "$", rule: "type" };
  }
  if (bytes > SPEC_LIMITS.canonicalBytes) return { path: "$", rule: "size" };
  // (3) the shape.
  const shaped = checkShape(body, SPEC_SHAPE, "$");
  if (shaped !== null) return shaped;
  const b = /** @type {any} */ (body);
  // (4) ids unique within a section.
  for (const section of ID_SECTIONS) {
    /** @type {Set<string>} */
    const seen = new Set();
    for (let i = 0; i < b[section].length; i += 1) {
      const itemId = b[section][i].id;
      if (seen.has(itemId))
        return { path: `$.${section}[${i}].id`, rule: "duplicate_id" };
      seen.add(itemId);
    }
  }
  // (5) the project's language.
  if (context !== null && b.language !== context.language)
    return { path: "$.language", rule: "language" };
  // (6) a source on every goal, role, feature, screen and constraint.
  for (const section of SOURCED)
    for (let i = 0; i < b[section].length; i += 1)
      if (b[section][i].source_refs.length === 0)
        return { path: `$.${section}[${i}].source_refs`, rule: "source" };
  // (7) every ref exists.
  /** @type {Set<string>} */
  const assumptionIds = new Set(
    b.assumptions.map((/** @type {{ id: string }} */ a) => a.id),
  );
  for (const section of SOURCED)
    for (let i = 0; i < b[section].length; i += 1) {
      const refs = /** @type {string[]} */ (b[section][i].source_refs);
      for (let j = 0; j < refs.length; j += 1) {
        const ref = refs[j];
        const exists = ref.startsWith("assumption:")
          ? assumptionIds.has(ref.slice("assumption:".length))
          : context === null || projectRefExists(ref, context);
        if (!exists)
          return {
            path: `$.${section}[${i}].source_refs[${j}]`,
            rule: "ref",
          };
      }
    }
  // (8) the texts together.
  let total = 0;
  for (const t of textsOf(b)) total += codePoints(t);
  if (total > SPEC_LIMITS.totalText) return { path: "$", rule: "total" };
  // (9) the render, last.
  if (codePoints(renderSpec(b)) > SPEC_LIMITS.render)
    return { path: "$", rule: "render" };
  return null;
}

/**
 * The shape of a ТЗ body for the registry of the job kinds: the whole validator without a context (its finding's
 * path under the given path), and the JSON Schema of SPEC_SHAPE.
 * @type {Shape}
 */
export const SPEC_BODY = Object.freeze({
  type: "custom",
  check: (/** @type {unknown} */ value, /** @type {string} */ path) => {
    const found = validateSpec(value, null);
    return found === null
      ? null
      : { path: `${path}${found.path.slice(1)}`, rule: found.rule };
  },
  schema: SPEC_SHAPE,
});

/**
 * The context of a `spec_draft` payload: the refs it holds, which are a part of the project's own (so a body the
 * worker accepts the server accepts too), and version 1, made by the AI.
 * @param {any} payload a payload validatePayload accepts
 * @returns {SpecContext}
 */
export function draftContext(payload) {
  return {
    language: payload.language,
    ideaVersions: [payload.idea.version],
    answerTurns: payload.transcript.map(
      (/** @type {{ turn: number }} */ t) => t.turn,
    ),
    editVersions: [],
    making: { version: 1, byEdit: false },
  };
}
