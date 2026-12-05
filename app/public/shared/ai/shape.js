// The one shape walker of the shared modules (the code design M3IV, 4.5.1; moved out of schemas.js of M2WORK with
// the behaviour of its types unchanged, and the three types bool, form and custom added). A shape describes a JSON
// value: checkShape answers the first finding from the left, or null, and jsonSchemaOf the JSON Schema of the shape
// in the subset the Messages API takes for a structured answer. Plain data and pure functions, safe in a browser:
// the registry of the job kinds (schemas.js) and the validator of the ТЗ body (../spec/schema.js) describe their
// values with these shapes.

import { forbiddenSign } from "../text-rules.js";

/**
 * A shape of a value.
 * - text: a string of at most `max` code points, at least one sign that is not a space, no forbidden sign;
 * - enum: one of `values`;
 * - int: a safe integer from `min` to `max`;
 * - bool: true or false;
 * - form: a string that matches `re` (an id, a source ref);
 * - object: exactly the keys of `keys`, each by its shape;
 * - array: `min` to `max` items, each by `items`, all different when `distinct`;
 * - variants: an object whose key `tag` names one of `variants`, and then exactly that key and the keys of the
 *   variant;
 * - custom: the finding of `check`, which reads the whole value; `schema` gives its JSON Schema.
 * @typedef {{ type: "text", max: number }
 *   | { type: "enum", values: readonly string[] }
 *   | { type: "int", min: number, max: number }
 *   | { type: "bool" }
 *   | { type: "form", re: RegExp }
 *   | { type: "object", keys: Readonly<Record<string, Shape>> }
 *   | { type: "array", items: Shape, min: number, max: number, distinct?: boolean }
 *   | { type: "variants", tag: string, variants: Readonly<Record<string, Readonly<Record<string, Shape>>>> }
 *   | { type: "custom", check: (value: unknown, path: string) => Finding | null, schema: Shape }} Shape
 */

/**
 * @typedef {{ path: string, rule: string }} Finding
 */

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
    const found = checkShape(value[key], shape, `${path}.${key}`);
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
export function checkShape(value, shape, path) {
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
    case "bool":
      return typeof value === "boolean" ? null : { path, rule: "type" };
    case "form":
      if (typeof value !== "string") return { path, rule: "type" };
      return shape.re.test(value) ? null : { path, rule: "form" };
    case "object":
      if (!isPlainObject(value)) return { path, rule: "type" };
      return checkKeys(value, shape.keys, path);
    case "array": {
      if (!Array.isArray(value)) return { path, rule: "type" };
      if (value.length < shape.min || value.length > shape.max)
        return { path, rule: "count" };
      for (let i = 0; i < value.length; i += 1) {
        const found = checkShape(value[i], shape.items, `${path}[${i}]`);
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
    case "custom":
      return shape.check(value, path);
  }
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
    properties[key] = jsonSchemaOf(shape);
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
 * count, number and form stay in the shape; the answer is checked by checkShape after it comes.
 * @param {Shape} shape
 * @returns {Record<string, unknown>}
 */
export function jsonSchemaOf(shape) {
  switch (shape.type) {
    case "text":
      return { type: "string" };
    case "enum":
      return { type: "string", enum: [...shape.values] };
    case "int":
      return { type: "integer" };
    case "bool":
      return { type: "boolean" };
    case "form":
      return { type: "string" };
    case "object":
      return objectSchema(shape.keys);
    case "array":
      return { type: "array", items: jsonSchemaOf(shape.items) };
    case "variants":
      return {
        anyOf: Object.entries(shape.variants).map(([name, keys]) =>
          objectSchema({
            [shape.tag]: { type: "enum", values: [name] },
            ...keys,
          }),
        ),
      };
    case "custom":
      return jsonSchemaOf(shape.schema);
  }
}
