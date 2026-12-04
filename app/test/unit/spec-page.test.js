import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REASON_MAX,
  controlChanged,
  controlText,
  controlValue,
  itemSources,
  linesOf,
  readItem,
} from "../../public/shared/spec/edit.js";
import { pageWorld, settle } from "../fixtures/minidom.js";

// REQ-123 criteria 5 and 12 (the code design M3IV, 4.10) with the answers of the code review and the fix rounds:
// decisions/0146 Addition 7 (I2: an untouched control keeps the stored value byte for byte, an item counts as changed
// only when a control changed; I3: removing a cited assumption drops its refs and the citing items get the edit's
// source; the error mark and the focus go only to a field control), Addition 8 (shared/spec/edit.js) and Addition 9
// (one computation of the edit's ref; a short text is a one-row textarea that keeps LF, CR and tab). SP-1 runs the
// pure rules of edit.js on literal controls; SP-2…SP-4 run the real page script js/pages/spec.js on the DOM model of
// fixtures/minidom.js (an <input> drops CR and LF, a <textarea> reads CRLF and CR as LF) with js/api.js stubbed; the
// body the page posts is compared with literals of this test.

const PID = "11111111-2222-4333-8444-555555555555";

/** A version of a body with line breaks, tabs and edge spaces in short and long texts. */
const body = () => ({
  title: "Сайт\nдля\rпекарни\r\nи\tкафе",
  summary: "Первая строка\r\nвторая строка ",
  language: "ru",
  goals: [
    {
      id: "G1",
      text: "первая цель",
      source_refs: ["idea:v1", "assumption:A1"],
    },
    { id: "G2", text: "вторая цель", source_refs: ["idea:v1"] },
  ],
  users_roles: [
    {
      id: "R1",
      name: "Хозяин\nпекарни\t1",
      needs: "нужды\rстарый перевод",
      source_refs: ["idea:v1"],
    },
  ],
  features: [
    {
      id: "F1",
      title: "Меню\rи\r\nцены\tнедели",
      description: "d",
      priority: "must",
      acceptance: [" с пробелом", "две\nстроки"],
      source_refs: ["assumption:A1"],
    },
  ],
  screens: [
    {
      id: "S1",
      title: "Главная\nстраница",
      purpose: "p",
      elements: ["a\nb", "c "],
      source_refs: ["idea:v1"],
    },
  ],
  data: [
    { id: "D1", entity: "Заказ\tнедели\r", fields: ["x"], storage: "browser" },
  ],
  constraints: [],
  out_of_scope: [" край "],
  assumptions: [{ id: "A1", text: "t", why: "w" }],
  open_questions: [
    {
      id: "Q1",
      question: "q",
      why_it_matters: "w",
      blocking: false,
      options: ["x\ny"],
    },
  ],
  acceptance_criteria: [],
  build_profile: { kind: "static-web" },
});

/**
 * Opens the real ТЗ page on the newest version `newest` holding `b`, presses «Редактировать», runs `act` on the
 * form, fills the reason and submits. Answers what was posted, the error line and the focused element.
 * @param {import("node:test").TestContext} t
 * @param {any} b
 * @param {number} newest
 * @param {(doc: any, form: any) => Promise<any>} act
 */
async function editOnPage(t, b, newest, act) {
  /** @type {any[]} */
  const sent = [];
  const versions = Array.from({ length: newest }, (_, i) => ({
    version: i + 1,
    parent_version: i === 0 ? null : i,
    author_kind: i === 0 ? "ai" : "user",
    author: i === 0 ? { ai: true } : { name: "U" },
    reason: i === 0 ? null : "r",
    sha256: "0".repeat(64),
    status: "proposed",
    demo: false,
    created_at: "2026-12-03T00:00:00.000Z",
  }));
  const w = await pageWorld(t, "js/pages/spec.js", {
    search: `?id=${PID}`,
    api: async (method, p, payload) => {
      if (method === "GET" && p === `/api/projects/${PID}/specs`)
        return {
          ok: true,
          status: 200,
          body: {
            stage: "spec",
            approved_version: null,
            draft: null,
            versions,
          },
        };
      if (method === "GET" && p === `/api/projects/${PID}/specs/${newest}`)
        return {
          ok: true,
          status: 200,
          body: { version: versions[newest - 1], body: structuredClone(b) },
        };
      if (method === "POST" && p === `/api/projects/${PID}/specs`) {
        sent.push(payload);
        return { ok: true, status: 201, body: { version: newest + 1 } };
      }
      return { ok: false, status: 404, code: "not_found" };
    },
  });
  const doc = w.doc;
  await doc.getElementById("spec-edit").click();
  await settle();
  const form = doc.getElementById("spec-form");
  const seen = await act(doc, form);
  doc.getElementById("spec-reason").value = "правка";
  await form.fire("submit");
  await settle();
  return { sent: sent[0] ?? null, seen, doc, focus: doc.activeElement };
}

/** @param {any} form @param {string} section @param {string} id */
const itemOf = (form, section, id) =>
  form.querySelector(
    `fieldset.spec-item[data-section="${section}"][data-id="${id}"]`,
  );
/** @param {any} root @param {string} field */
const controlOf = (root, field) =>
  root
    .querySelector(`.spec-fld[data-field="${field}"]`)
    .querySelector("input, textarea");

test("SP-1 the read rules of the edit form (shared/spec/edit.js): an untouched control gives the stored value byte for byte, a changed one its own text, a text changed to the same value no change; the sources drop the edit's own ref and refs of removed assumptions and get the edit's ref when changed (in place of the last of four); the reason limit is 2 000", () => {
  assert.equal(REASON_MAX, 2000);
  assert.deepEqual(linesOf(" a \r\n\r\nb\rc\n "), ["a", "b", "c"]);
  assert.equal(controlText("lines", ["a\nb", "c"]), "a\nb\nc");
  assert.equal(controlText("lines", undefined), "");
  assert.equal(controlText("enum", "must"), '"must"');
  assert.equal(controlText("enum", undefined), "null");
  assert.equal(controlText("short", "x\ny"), "x\ny");
  // Untouched: the stored value, even where the browser changed the text it was filled with.
  const stored = ["a\nb", " c "];
  const untouched = {
    kind: "lines",
    filled: "a\nb\n c ",
    now: "a\nb\n c ",
    stored,
  };
  assert.equal(controlValue(/** @type {any} */ (untouched)), stored);
  assert.equal(controlChanged(/** @type {any} */ (untouched)), false);
  const crlf = { kind: "short", filled: "x\ny", now: "x\ny", stored: "x\r\ny" };
  assert.equal(controlValue(/** @type {any} */ (crlf)), "x\r\ny");
  // Changed: its own text, a list by lines, a closed set by its JSON.
  const edited = {
    kind: "lines",
    filled: "a\nb\n c ",
    now: "a\nb\n c \nd",
    stored,
  };
  assert.deepEqual(controlValue(/** @type {any} */ (edited)), [
    "a",
    "b",
    "c",
    "d",
  ]);
  assert.equal(controlChanged(/** @type {any} */ (edited)), true);
  const picked = {
    kind: "enum",
    filled: '"must"',
    now: '"could"',
    stored: "must",
  };
  assert.equal(controlValue(/** @type {any} */ (picked)), "could");
  assert.equal(controlChanged(/** @type {any} */ (picked)), true);
  // Typed and typed back: no change.
  const back = { kind: "short", filled: "x", now: "x", stored: "x" };
  assert.equal(controlChanged(/** @type {any} */ (back)), false);
  // A text that differs from what it was filled with but gives the same value is no change (Addition 7 I2, both
  // clauses; step 06b V22): a list with an added empty line, with spaces and CRLF around its entries.
  for (const now of ["a\nb\n", " a \r\n\r\nb "]) {
    const same = { kind: "lines", filled: "a\nb", now, stored: ["a", "b"] };
    assert.deepEqual(controlValue(/** @type {any} */ (same)), ["a", "b"]);
    assert.equal(controlChanged(/** @type {any} */ (same)), false, now);
    assert.deepEqual(
      readItem(
        "F1",
        [["acceptance", /** @type {any} */ (same)]],
        { id: "F1", acceptance: ["a", "b"], source_refs: ["idea:v1"] },
        { sources: true, editRef: "edit:v2", assumptions: new Set() },
      ),
      {
        item: { id: "F1", acceptance: ["a", "b"], source_refs: ["idea:v1"] },
        changed: false,
      },
      now,
    );
  }
  // Sources.
  const form = { editRef: "edit:v4", assumptions: new Set(["A2"]) };
  assert.deepEqual(
    itemSources(["idea:v1", "assumption:A1", "assumption:A2"], {
      ...form,
      changed: false,
    }),
    { refs: ["idea:v1", "assumption:A2", "edit:v4"], changed: true },
  );
  assert.deepEqual(itemSources(["idea:v1"], { ...form, changed: false }), {
    refs: ["idea:v1"],
    changed: false,
  });
  assert.deepEqual(
    itemSources(["idea:v1", "edit:v4"], { ...form, changed: false }),
    {
      refs: ["idea:v1"],
      changed: false,
    },
  );
  assert.deepEqual(
    itemSources(["idea:v1", "turn:1", "turn:2", "turn:3"], {
      ...form,
      changed: true,
    }),
    { refs: ["idea:v1", "turn:1", "turn:2", "edit:v4"], changed: true },
  );
  // An item: untouched fields stored, a new item always changed.
  const r = readItem(
    "G1",
    [
      [
        "text",
        /** @type {any} */ ({
          kind: "long",
          filled: "t",
          now: "t",
          stored: "t\r\n",
        }),
      ],
    ],
    { id: "G1", text: "t\r\n", source_refs: ["idea:v1"] },
    { sources: true, ...form },
  );
  assert.deepEqual(r, {
    item: { id: "G1", text: "t\r\n", source_refs: ["idea:v1"] },
    changed: false,
  });
  const added = readItem(
    "G3",
    [
      [
        "text",
        /** @type {any} */ ({
          kind: "long",
          filled: "",
          now: "новая",
          stored: undefined,
        }),
      ],
    ],
    undefined,
    { sources: true, ...form },
  );
  assert.deepEqual(added, {
    item: { id: "G3", text: "новая", source_refs: ["edit:v4"] },
    changed: true,
  });
  const noPick = readItem(
    "F2",
    [
      [
        "priority",
        /** @type {any} */ ({
          kind: "enum",
          filled: "null",
          now: "null",
          stored: undefined,
        }),
      ],
    ],
    undefined,
    { sources: false, ...form },
  );
  assert.deepEqual(noPick, { item: { id: "F2" }, changed: true });
});

test("SP-2 the edit form keeps what was not touched: the title and every short text are one-row textareas; one goal edited posts every other text byte for byte (LF, CR, CRLF, tab and edge spaces kept) and gives only that goal edit:v2; an edited title and feature title keep their line breaks (CR and CRLF as LF) and tab", async (t) => {
  const b = body();
  const r = await editOnPage(t, b, 1, async (doc, form) => {
    const top = form.querySelector('fieldset[data-section="$"]');
    const kind = (/** @type {any} */ c) =>
      `${c.localName}:${c.getAttribute("rows")}:${c.className}`;
    const controls = {
      title: kind(controlOf(top, "title")),
      summary: kind(controlOf(top, "summary")),
      name: kind(controlOf(itemOf(form, "users_roles", "R1"), "name")),
      featureTitle: kind(controlOf(itemOf(form, "features", "F1"), "title")),
      screenTitle: kind(controlOf(itemOf(form, "screens", "S1"), "title")),
      entity: kind(controlOf(itemOf(form, "data", "D1"), "entity")),
    };
    controlOf(itemOf(form, "goals", "G2"), "text").value =
      "вторая цель, исправлена";
    return controls;
  });
  assert.deepEqual(r.seen, {
    title: "textarea:4:fld short",
    summary: "textarea:3:fld",
    name: "textarea:2:fld short",
    featureTitle: "textarea:3:fld short",
    screenTitle: "textarea:2:fld short",
    entity: "textarea:2:fld short",
  });
  assert.ok(r.sent, "posted");
  assert.equal(r.sent.base_version, 1);
  const expected = body();
  expected.goals[1] = {
    id: "G2",
    text: "вторая цель, исправлена",
    source_refs: ["idea:v1", "edit:v2"],
  };
  assert.deepEqual(r.sent.body, expected);
  // Edited by a word at the end: the line breaks and the tab stay.
  const e = await editOnPage(t, body(), 1, async (doc, form) => {
    const top = form.querySelector('fieldset[data-section="$"]');
    const title = controlOf(top, "title");
    title.value = `${title.value} и бар`;
    const ft = controlOf(itemOf(form, "features", "F1"), "title");
    ft.value = `${ft.value}!`;
  });
  assert.ok(e.sent, "posted");
  assert.equal(e.sent.body.title, "Сайт\nдля\nпекарни\nи\tкафе и бар");
  assert.equal(e.sent.body.features[0].title, "Меню\nи\nцены\tнедели!");
  assert.deepEqual(e.sent.body.features[0].source_refs, [
    "assumption:A1",
    "edit:v2",
  ]);
  assert.equal(e.sent.body.users_roles[0].name, "Хозяин\nпекарни\t1");
  assert.deepEqual(e.sent.body.users_roles[0].source_refs, ["idea:v1"]);
});

test("SP-3 «Убрать» on an assumption that items cite: the citing items lose its ref and get the edit's own ref at once in their source line, the save is accepted with exactly those refs (one computation: newest 3 gives edit:v4 shown and saved, also on an item typed in; base_version 3)", async (t) => {
  const b = body();
  b.goals[0].source_refs = ["idea:v1", "edit:v2", "assumption:A1"];
  const r = await editOnPage(t, b, 3, async (doc, form) => {
    await itemOf(form, "assumptions", "A1")
      .querySelector(".spec-item-h button")
      .click();
    await settle();
    controlOf(itemOf(form, "goals", "G2"), "text").value =
      "вторая цель, точнее";
    const line = (/** @type {string} */ s, /** @type {string} */ id) =>
      itemOf(form, s, id)
        .querySelector("p.spec-src")
        ?.getAttribute("data-refs");
    return {
      G1: line("goals", "G1"),
      G2: line("goals", "G2"),
      F1: line("features", "F1"),
      G1text: itemOf(form, "goals", "G1").querySelector("p.spec-src")
        ?.textContent,
    };
  });
  assert.deepEqual(
    r.seen.G1,
    JSON.stringify(["idea:v1", "edit:v2", "edit:v4"]),
  );
  assert.deepEqual(r.seen.F1, JSON.stringify(["edit:v4"]));
  assert.deepEqual(r.seen.G2, JSON.stringify(["idea:v1"]));
  assert.ok(r.seen.G1text.includes("из вашей правки, версия 4"), r.seen.G1text);
  assert.ok(!r.seen.G1text.includes("предположение"), r.seen.G1text);
  assert.ok(r.sent, "posted");
  assert.equal(r.sent.base_version, 3);
  assert.deepEqual(r.sent.body.assumptions, []);
  assert.deepEqual(r.sent.body.goals[0].source_refs, [
    "idea:v1",
    "edit:v2",
    "edit:v4",
  ]);
  assert.deepEqual(r.sent.body.features[0].source_refs, ["edit:v4"]);
  // G2 was typed in: the same edit ref as the lines shown after «Убрать».
  assert.deepEqual(r.sent.body.goals[1].source_refs, ["idea:v1", "edit:v4"]);
  // The untouched texts of the citing feature are byte-equal.
  assert.deepEqual(
    r.sent.body.features[0].acceptance,
    b.features[0].acceptance,
  );
});

test("SP-4 a refused form marks and focuses only a field control: every goal removed (a finding on the section) posts nothing and focuses the error line, never «Убрать» or «Добавить»; an empty goal text focuses that goal's textarea with aria-invalid", async (t) => {
  const m = await editOnPage(t, body(), 1, async (doc, form) => {
    for (const id of ["G1", "G2"])
      await itemOf(form, "goals", id)
        .querySelector(".spec-item-h button")
        .click();
  });
  assert.equal(m.sent, null);
  assert.equal(m.focus?.id, "err");
  assert.notEqual(m.focus?.localName, "button");
  assert.equal(
    m.doc.getElementById("err").textContent,
    "auth_err_spec_invalid",
  );
  for (const node of m.doc.root.descendants())
    if (node.getAttribute("aria-invalid") === "true")
      assert.notEqual(node.localName, "button", "a button marked");
  const f = await editOnPage(t, body(), 1, async (doc, form) => {
    controlOf(itemOf(form, "goals", "G2"), "text").value = "   ";
  });
  assert.equal(f.sent, null);
  assert.equal(f.focus?.localName, "textarea");
  assert.equal(f.focus?.getAttribute("aria-invalid"), "true");
  assert.equal(
    f.focus?.closest("fieldset.spec-item")?.getAttribute("data-id"),
    "G2",
  );
});
