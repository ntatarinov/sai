// The registry of the job kinds (the code design M2WORK, 4.7): for each kind the shape of its payload and of
// its result, the length of its lease, the number of attempts and the most one spend entry may book. Plain
// data and pure functions, safe in a browser (no schema library): the server checks every payload it enqueues
// and every result a worker hands back with these shapes, and the worker asks the model for the JSON Schema
// that apiSchema derives from the same shape. A value is checked whole: an unknown key, a missing key, a wrong
// type, a text over its limit or holding a control or invisible sign, a count outside its range is a finding.
// Only interview_turn is registered; a kind that is not here is never enqueued, claimed or completed.

import { OPTIONS } from "../project/quick-facts.js";
import { forbiddenSign } from "../text-rules.js";
import { TEXT } from "./limits.js";

/**
 * A shape of a value.
 * - text: a string of at most `max` code points, at least one sign that is not a space, no forbidden sign;
 * - enum: one of `values`;
 * - int: a safe integer from `min` to `max`;
 * - object: exactly the keys of `keys`, each by its shape;
 * - array: `min` to `max` items, each by `items`, all different when `distinct`;
 * - variants: an object whose key `tag` names one of `variants`, and then exactly that key and the keys of the
 *   variant.
 * @typedef {{ type: "text", max: number }
 *   | { type: "enum", values: readonly string[] }
 *   | { type: "int", min: number, max: number }
 *   | { type: "object", keys: Readonly<Record<string, Shape>> }
 *   | { type: "array", items: Shape, min: number, max: number, distinct?: boolean }
 *   | { type: "variants", tag: string, variants: Readonly<Record<string, Readonly<Record<string, Shape>>>> }} Shape
 */

/**
 * @typedef {{ payload: Shape, result: Shape, leaseMs: number, maxAttempts: number, capUsd: number }} Kind
 * @typedef {{ path: string, rule: string }} Finding
 */

/**
 * @param {number} max
 * @returns {Shape}
 */
const text = (max) => Object.freeze({ type: "text", max });

/** The three quick facts of a project, by the closed sets of the new-project page. */
const QUICK_FACTS = Object.freeze({
  type: "object",
  keys: Object.freeze({
    what: Object.freeze({ type: "enum", values: OPTIONS.what }),
    whom: Object.freeze({ type: "enum", values: OPTIONS.whom }),
    lang: Object.freeze({ type: "enum", values: OPTIONS.lang }),
  }),
});

/** @type {Shape} */
const INTERVIEW_PAYLOAD = Object.freeze({
  type: "object",
  keys: Object.freeze({
    language: Object.freeze({ type: "enum", values: OPTIONS.lang }),
    idea: text(TEXT.idea),
    quick_facts: QUICK_FACTS,
    transcript: Object.freeze({
      type: "array",
      min: 0,
      max: 20,
      items: Object.freeze({
        type: "object",
        keys: Object.freeze({
          question: text(TEXT.question),
          options: Object.freeze({
            type: "array",
            min: 2,
            max: 4,
            items: text(TEXT.option),
          }),
          answer: text(TEXT.answer),
        }),
      }),
    }),
    question_count: Object.freeze({ type: "int", min: 0, max: 20 }),
  }),
});

/** @type {Shape} */
const INTERVIEW_RESULT = Object.freeze({
  type: "variants",
  tag: "kind",
  variants: Object.freeze({
    question: Object.freeze({
      text: text(TEXT.question),
      options: Object.freeze({
        type: "array",
        min: 2,
        max: 4,
        distinct: true,
        items: text(TEXT.option),
      }),
    }),
    done: Object.freeze({}),
  }),
});

/** The registered kinds. */
export const KINDS = Object.freeze({
  interview_turn: Object.freeze({
    payload: INTERVIEW_PAYLOAD,
    result: INTERVIEW_RESULT,
    leaseMs: 60000,
    maxAttempts: 3,
    capUsd: 1.5,
  }),
});

/**
 * A registry of kinds: the frozen KINDS above by default; the server and the worker may pass their own (the code
 * design M2WORK, C2: the tests plant one that also holds build).
 * @typedef {Readonly<Record<string, Kind>>} KindRegistry
 */

/**
 * Whether `name` is a kind of the registry.
 * @param {unknown} name
 * @param {KindRegistry} [kinds]
 * @returns {boolean}
 */
export function isKind(name, kinds = KINDS) {
  return typeof name === "string" && Object.hasOwn(kinds, name);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The findings of the keys of an object: exactly the keys of `keys`, each by its shape. The first finding
 * from the left is the answer.
 * @param {Record<string, unknown>} value
 * @param {Readonly<Record<string, Shape>>} keys
 * @param {string} path
 * @returns {Finding | null}
 */
function checkKeys(value, keys, path) {
  for (const key of Object.keys(value))
    if (!Object.hasOwn(keys, key))
      return { path: `${path}.${key}`, rule: "unknown_key" };
  for (const [key, shape] of Object.entries(keys)) {
    if (!Object.hasOwn(value, key))
      return { path: `${path}.${key}`, rule: "missing_key" };
    const found = check(value[key], shape, `${path}.${key}`);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The first finding of a value against a shape, or null.
 * @param {unknown} value
 * @param {Shape} shape
 * @param {string} path
 * @returns {Finding | null}
 */
function check(value, shape, path) {
  switch (shape.type) {
    case "text":
      if (typeof value !== "string") return { path, rule: "type" };
      if (forbiddenSign(value) !== null) return { path, rule: "sign" };
      if ([...value].length > shape.max || value.trim() === "")
        return { path, rule: "length" };
      return null;
    case "enum":
      if (typeof value !== "string") return { path, rule: "type" };
      return shape.values.includes(value) ? null : { path, rule: "value" };
    case "int":
      if (typeof value !== "number" || !Number.isSafeInteger(value))
        return { path, rule: "type" };
      return value < shape.min || value > shape.max
        ? { path, rule: "range" }
        : null;
    case "object":
      if (!isPlainObject(value)) return { path, rule: "type" };
      return checkKeys(value, shape.keys, path);
    case "array": {
      if (!Array.isArray(value)) return { path, rule: "type" };
      if (value.length < shape.min || value.length > shape.max)
        return { path, rule: "count" };
      for (let i = 0; i < value.length; i += 1) {
        const found = check(value[i], shape.items, `${path}[${i}]`);
        if (found !== null) return found;
      }
      if (shape.distinct === true && new Set(value).size !== value.length)
        return { path, rule: "distinct" };
      return null;
    }
    case "variants": {
      if (!isPlainObject(value)) return { path, rule: "type" };
      const tagPath = `${path}.${shape.tag}`;
      if (!Object.hasOwn(value, shape.tag))
        return { path: tagPath, rule: "missing_key" };
      const name = value[shape.tag];
      if (typeof name !== "string") return { path: tagPath, rule: "type" };
      if (!Object.hasOwn(shape.variants, name))
        return { path: tagPath, rule: "value" };
      const rest = { ...value };
      delete rest[shape.tag];
      return checkKeys(rest, shape.variants[name], path);
    }
  }
}

/**
 * The first finding of a payload of a kind of the registry, or null when the payload is good.
 * @param {string} kind
 * @param {unknown} value
 * @param {KindRegistry} [kinds]
 * @returns {Finding | null}
 */
export function validatePayload(kind, value, kinds = KINDS) {
  if (!isKind(kind, kinds)) return { path: "$", rule: "kind" };
  return check(value, kinds[kind].payload, "$");
}

/**
 * The first finding of a result of a kind of the registry, or null when the result is good.
 * @param {string} kind
 * @param {unknown} value
 * @param {KindRegistry} [kinds]
 * @returns {Finding | null}
 */
export function validateResult(kind, value, kinds = KINDS) {
  if (!isKind(kind, kinds)) return { path: "$", rule: "kind" };
  return check(value, kinds[kind].result, "$");
}

/**
 * The JSON Schema of an object with exactly these keys, all required.
 * @param {Readonly<Record<string, Shape>>} keys
 * @returns {Record<string, unknown>}
 */
function objectSchema(keys) {
  /** @type {Record<string, unknown>} */
  const properties = {};
  for (const [key, shape] of Object.entries(keys))
    properties[key] = schemaOf(shape);
  return {
    type: "object",
    properties,
    required: Object.keys(keys),
    additionalProperties: false,
  };
}

/**
 * The JSON Schema of a shape in the subset the Messages API takes for a structured answer: type, enum,
 * properties, required, items, anyOf and additionalProperties false on every object. The limits of length,
 * count and number stay in the shape; the answer is checked by validateResult after it comes.
 * @param {Shape} shape
 * @returns {Record<string, unknown>}
 */
function schemaOf(shape) {
  switch (shape.type) {
    case "text":
      return { type: "string" };
    case "enum":
      return { type: "string", enum: [...shape.values] };
    case "int":
      return { type: "integer" };
    case "object":
      return objectSchema(shape.keys);
    case "array":
      return { type: "array", items: schemaOf(shape.items) };
    case "variants":
      return {
        anyOf: Object.entries(shape.variants).map(([name, keys]) =>
          objectSchema({
            [shape.tag]: { type: "enum", values: [name] },
            ...keys,
          }),
        ),
      };
  }
}

/**
 * The JSON Schema of the result of a kind of the registry, for the structured answer of the model. A name that
 * is not a kind of the registry throws a RangeError.
 * @param {string} kind
 * @param {KindRegistry} [kinds]
 * @returns {Record<string, unknown>}
 */
export function apiSchema(kind, kinds = KINDS) {
  if (!isKind(kind, kinds))
    throw new RangeError(`not a registered kind: ${kind}`);
  return schemaOf(kinds[kind].result);
}
