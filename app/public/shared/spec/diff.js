// The difference of two ТЗ bodies (the code design M3IV, 4.5.5): by section in body order, then by id in number
// order. The items of the eight sections with ids are compared by their id: added, removed, or modified with the
// names of the changed fields (sorted) and their before and after; two values are equal when their canonical JSON is
// (the order of keys never counts). title and summary are reported as {section: "$", id}. The two lists of texts,
// out_of_scope and acceptance_criteria, are compared as multisets (a reorder is no change) and a change is one
// `modified` entry with the whole list before and after. Equal bodies give []. Pure.

import { canonicalJson } from "./canonical.js";

/**
 * @typedef {{ name: string, before: unknown, after: unknown }} FieldChange
 * @typedef {{ section: string, id: string, change: "added" | "removed" | "modified", fields?: FieldChange[] }} DiffItem
 */

/** The body order of every section that can change, with the kind of its comparison. */
const ORDER = Object.freeze([
  ["$", "top"],
  ["goals", "items"],
  ["users_roles", "items"],
  ["features", "items"],
  ["screens", "items"],
  ["data", "items"],
  ["constraints", "items"],
  ["out_of_scope", "list"],
  ["assumptions", "items"],
  ["open_questions", "items"],
  ["acceptance_criteria", "list"],
]);

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
const same = (a, b) => canonicalJson(a) === canonicalJson(b);

/**
 * The number of an id (`F12` → 12).
 * @param {string} itemId
 * @returns {number}
 */
const numberOf = (itemId) => Number(itemId.slice(1));

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const byCodeUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The changes of one section with ids.
 * @param {string} section
 * @param {Array<Record<string, unknown>>} from
 * @param {Array<Record<string, unknown>>} to
 * @returns {DiffItem[]}
 */
function itemChanges(section, from, to) {
  const before = new Map(from.map((item) => [String(item.id), item]));
  const after = new Map(to.map((item) => [String(item.id), item]));
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort(
    (a, b) => numberOf(a) - numberOf(b),
  );
  /** @type {DiffItem[]} */
  const out = [];
  for (const itemId of ids) {
    const x = before.get(itemId);
    const y = after.get(itemId);
    if (x === undefined) out.push({ section, id: itemId, change: "added" });
    else if (y === undefined)
      out.push({ section, id: itemId, change: "removed" });
    else {
      const names = [...new Set([...Object.keys(x), ...Object.keys(y)])]
        .filter((name) => name !== "id" && !same(x[name], y[name]))
        .sort(byCodeUnits);
      if (names.length > 0)
        out.push({
          section,
          id: itemId,
          change: "modified",
          fields: names.map((name) => ({
            name,
            before: x[name],
            after: y[name],
          })),
        });
    }
  }
  return out;
}

/**
 * The changes from one body to another; both are bodies the validator's shape accepts.
 * @param {any} from
 * @param {any} to
 * @returns {DiffItem[]}
 */
export function diffSpecs(from, to) {
  /** @type {DiffItem[]} */
  const out = [];
  for (const [section, kind] of ORDER) {
    if (kind === "top") {
      for (const key of ["title", "summary"])
        if (!same(from[key], to[key]))
          out.push({
            section: "$",
            id: key,
            change: "modified",
            fields: [{ name: key, before: from[key], after: to[key] }],
          });
    } else if (kind === "items") {
      out.push(...itemChanges(section, from[section], to[section]));
    } else {
      const a = [...from[section]].sort(byCodeUnits);
      const b = [...to[section]].sort(byCodeUnits);
      if (!same(a, b))
        out.push({
          section,
          id: section,
          change: "modified",
          fields: [
            { name: section, before: from[section], after: to[section] },
          ],
        });
    }
  }
  return out;
}
