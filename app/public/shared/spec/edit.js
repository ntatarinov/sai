// The read of the ТЗ edit form (the code design M3IV, 4.10, with the answers I2 and I3 of the code review) and the
// limit of the reason of an edit. The page keeps, for every control, the text the control held right after it was
// filled and the version's value of its field; these rules make the body from them. A control the person did not
// touch gives the stored value byte for byte (no trimming, no change of a line break, also where the browser changed
// the text it was filled with), and an item counts as changed only when one of its controls differs from what it
// was filled with and gives another value. The ref of an assumption removed in the form is dropped from the sources
// of every item that cites it, and each such item counts as changed, so it gets the source of the edit and never
// ends without a source. Pure and safe in a browser.

/** The most code points of the reason of an edit (C9; the reason field of `POST /api/projects/:id/specs`). */
export const REASON_MAX = 2000;

/** The prefix of a source ref that names an assumption of the body. */
const ASSUMPTION = "assumption:";

/** The most source refs of an item (the validator's per-item limit). */
const MAX_REFS = 4;

/**
 * One control of the form: the kind of its field, the text it held right after it was filled (read back from the
 * control), the text it holds now, and the version's value of its field (undefined for an item added in the form).
 * For a closed set the texts are the JSON of the value picked.
 * @typedef {{ kind: "short" | "long" | "lines" | "enum", filled: string, now: string, stored: unknown }} Control
 */

/**
 * The entries of a list field: one per line, each trimmed, the empty lines left out.
 * @param {string} value
 * @returns {string[]}
 */
export const linesOf = (value) =>
  value
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

/**
 * The text a control is filled with: a list one entry per line, a value of a closed set as its JSON (null when
 * none is picked), any other value as its text.
 * @param {Control["kind"]} kind
 * @param {unknown} value
 * @returns {string}
 */
export function controlText(kind, value) {
  if (kind === "lines")
    return (Array.isArray(value) ? value : []).map(String).join("\n");
  if (kind === "enum") return JSON.stringify(value ?? null);
  return String(value ?? "");
}

/**
 * The value of a field: the stored value when its control still holds the text it was filled with, else the value
 * read from the control (a list one entry per line by linesOf, a closed set by its JSON, a text as it is).
 * @param {Control} control
 * @returns {unknown}
 */
export function controlValue(control) {
  if (control.now === control.filled && control.stored !== undefined)
    return control.stored;
  if (control.kind === "lines") return linesOf(control.now);
  if (control.kind === "enum") return JSON.parse(control.now);
  return control.now;
}

/**
 * Whether a control changes its field: its text differs from the text it was filled with and its value from the
 * stored value.
 * @param {Control} control
 * @returns {boolean}
 */
export function controlChanged(control) {
  return (
    control.now !== control.filled &&
    JSON.stringify(controlValue(control)) !==
      JSON.stringify(control.stored ?? null)
  );
}

/**
 * The sources of an item read from the form: its stored refs without the edit's own ref and without a ref to an
 * assumption the form no longer holds; an item that changed, or lost such a ref, gets the edit's ref (in place of
 * its last ref when it already has four).
 * @param {readonly string[]} stored
 * @param {{ changed: boolean, editRef: string, assumptions: ReadonlySet<string> }} form
 * @returns {{ refs: string[], changed: boolean }}
 */
export function itemSources(stored, { changed, editRef, assumptions }) {
  /** @type {string[]} */
  const refs = [];
  let dropped = false;
  for (const ref of stored) {
    if (ref === editRef) continue;
    if (
      ref.startsWith(ASSUMPTION) &&
      !assumptions.has(ref.slice(ASSUMPTION.length))
    ) {
      dropped = true;
      continue;
    }
    refs.push(ref);
  }
  const edited = changed || dropped;
  if (edited) {
    if (refs.length >= MAX_REFS) refs[refs.length - 1] = editRef;
    else refs.push(editRef);
  }
  return { refs, changed: edited };
}

/**
 * One item read from the form: its id, the value of each field (a field with no value, such as a closed set not yet
 * picked on a new item, is left out) and, for a section with sources, its sources by itemSources. An item added in
 * the form (no stored item) always counts as changed.
 * @param {string} id
 * @param {ReadonlyArray<readonly [string, Control]>} controls the field name and the control of each field
 * @param {any} stored the version's item, or undefined for an item added in the form
 * @param {{ sources: boolean, editRef: string, assumptions: ReadonlySet<string> }} form
 * @returns {{ item: Record<string, unknown>, changed: boolean }}
 */
export function readItem(id, controls, stored, form) {
  /** @type {Record<string, unknown>} */
  const item = { id };
  let changed = stored === undefined;
  for (const [field, control] of controls) {
    const value = controlValue(control);
    if (value !== null) item[field] = value;
    if (controlChanged(control)) changed = true;
  }
  if (!form.sources) return { item, changed };
  const sources = itemSources(stored?.source_refs ?? [], {
    changed,
    editRef: form.editRef,
    assumptions: form.assumptions,
  });
  item.source_refs = sources.refs;
  return { item, changed: sources.changed };
}
