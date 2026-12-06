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
import { TEXTS } from "../../public/shared/i18n/texts.js";
import { readApp } from "../fixtures/helpers.js";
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

test("SP-2 the edit form keeps what was not touched: the title and every short text are textareas of class short, as many rows high as their lines; one goal edited posts every other text byte for byte (LF, CR, CRLF, tab and edge spaces kept) and gives only that goal edit:v2; an edited title and feature title keep their line breaks (CR and CRLF as LF) and tab", async (t) => {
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

// ---- the words round of decisions/0146 Additions 10 and 11 (step 06i): SP-5…SP-10. The expected texts are this
// test's own literals; the frame says the words of the texts module where a test asks a language.

/**
 * The real ТЗ page on version `o.v` (else the newest) of the versions holding `o.bodies` (version i + 1 holds
 * bodies[i], demo by o.demo[i], status by o.status[i], else proposed) at stage `o.stage` (else spec); every POST
 * …/specs is recorded in `sent` and answered 201.
 * @param {import("node:test").TestContext} t
 * @param {{ bodies: any[], demo?: boolean[], status?: string[], stage?: string, v?: number, lang?: string, role?: string }} o
 */
async function openSpec(t, o) {
  /** @type {any[]} */
  const sent = [];
  const versions = o.bodies.map((_, i) => ({
    version: i + 1,
    parent_version: i === 0 ? null : i,
    author_kind: i === 0 ? "ai" : "user",
    author: i === 0 ? { ai: true } : { name: "U" },
    reason: i === 0 ? null : "r",
    sha256: "0".repeat(64),
    status: o.status?.[i] ?? "proposed",
    demo: o.demo?.[i] ?? false,
    created_at: "2026-12-03T00:00:00.000Z",
  }));
  const w = await pageWorld(t, "js/pages/spec.js", {
    search: `?id=${PID}${o.v === undefined ? "" : `&v=${o.v}`}`,
    lang: o.lang,
    role: o.role,
    api: async (method, p, payload) => {
      if (method === "GET" && p === `/api/projects/${PID}/specs`)
        return {
          ok: true,
          status: 200,
          body: {
            stage: o.stage ?? "spec",
            approved_version:
              versions.find((v) => v.status === "approved")?.version ?? null,
            draft: null,
            versions,
          },
        };
      const m = /^\/api\/projects\/[0-9a-f-]+\/specs\/(\d+)$/.exec(p);
      if (method === "GET" && m !== null && Number(m[1]) <= versions.length)
        return {
          ok: true,
          status: 200,
          body: {
            version: versions[Number(m[1]) - 1],
            body: structuredClone(o.bodies[Number(m[1]) - 1]),
          },
        };
      if (method === "POST" && p === `/api/projects/${PID}/specs`) {
        sent.push(payload);
        return {
          ok: true,
          status: 201,
          body: { version: versions.length + 1 },
        };
      }
      return { ok: false, status: 404, code: "not_found" };
    },
  });
  const byId = (/** @type {string} */ id) => w.doc.getElementById(id);
  return {
    ...w,
    sent,
    byId,
    /** Presses «Редактировать» and answers the form. */
    async edit() {
      await byId("spec-edit").click();
      await settle();
      return byId("spec-form");
    },
  };
}

test("SP-5 a short field (the title, a role's name, a feature's or a screen's title, an entity) is as many rows high as its text has lines, on typing and on a paste (CRLF and CR read as LF), never fewer than one; Enter and Shift+Enter in it are refused (no line, nothing sent) while the Enter that ends an IME composition is not; the summary, a list and the reason keep their Enter and rows; a short field of an item added in the form does the same (decisions/0146 Additions 9 and 10)", async (t) => {
  const w = await openSpec(t, { bodies: [body()] });
  const form = await w.edit();
  const top = form.querySelector('fieldset[data-section="$"]');
  const shorts = {
    title: controlOf(top, "title"),
    name: controlOf(itemOf(form, "users_roles", "R1"), "name"),
    featureTitle: controlOf(itemOf(form, "features", "F1"), "title"),
    screenTitle: controlOf(itemOf(form, "screens", "S1"), "title"),
    entity: controlOf(itemOf(form, "data", "D1"), "entity"),
  };
  const others = {
    summary: controlOf(top, "summary"),
    description: controlOf(itemOf(form, "features", "F1"), "description"),
    acceptance: controlOf(itemOf(form, "features", "F1"), "acceptance"),
    outOfScope: form
      .querySelector('fieldset.spec-fs[data-section="out_of_scope"]')
      .querySelector("textarea"),
    reason: w.byId("spec-reason"),
  };
  /** Sets a text as typing or a paste does and answers the rows. @param {any} c @param {string} v */
  const typed = async (c, v, inputType = "insertText") => {
    c.value = v;
    await c.fire("input", { inputType });
    return c.getAttribute("rows");
  };
  /** How many times a key press was refused. @param {any} c @param {Record<string, unknown>} key */
  const press = async (c, key) => {
    let refused = 0;
    await c.fire("keydown", {
      key: "Enter",
      shiftKey: false,
      isComposing: false,
      ...key,
      preventDefault: () => {
        refused += 1;
      },
    });
    return refused;
  };
  /** @type {Array<[string, string, string]>} the text, how it comes in, the rows */
  const table = [
    ["Одна строка", "insertText", "1"],
    ["", "deleteContentBackward", "1"],
    ["две\nстроки", "insertLineBreak", "2"],
    ["Онлайн-меню\r\nс ценами", "insertFromPaste", "2"],
    ["a\rb\rc", "insertFromPaste", "3"],
    ["\n", "insertFromPaste", "2"],
    ["a\n\n\nb", "insertFromPaste", "4"],
    ["снова одна", "insertText", "1"],
  ];
  for (const [field, c] of Object.entries(shorts)) {
    assert.equal(c.className, "fld short", field);
    for (const [text, how, rows] of table)
      assert.equal(
        await typed(c, text, how),
        rows,
        `${field} ${how} ${JSON.stringify(text)}`,
      );
    // The pasted line break is kept in the value.
    await typed(c, "Онлайн-меню\r\nс ценами", "insertFromPaste");
    assert.equal(c.value, "Онлайн-меню\nс ценами", field);
    assert.equal(await press(c, {}), 1, `${field} Enter`);
    assert.equal(await press(c, { shiftKey: true }), 1, `${field} Shift+Enter`);
    assert.equal(
      await press(c, { isComposing: true }),
      0,
      `${field} IME Enter`,
    );
    assert.equal(await press(c, { key: "a" }), 0, `${field} a letter`);
    assert.equal(c.getAttribute("rows"), "2", field);
  }
  for (const [field, c] of Object.entries(others)) {
    const before = c.getAttribute("rows");
    assert.equal(await press(c, {}), 0, `${field} Enter`);
    assert.equal(await press(c, { shiftKey: true }), 0, `${field} Shift+Enter`);
    assert.equal(
      await typed(c, "1\n2\n3\n4\n5", "insertFromPaste"),
      before,
      field,
    );
    assert.notEqual(c.className.split(" ").includes("short"), true, field);
  }
  // An item added in the form: its name is a short field too.
  await form
    .querySelector('fieldset.spec-fs[data-section="users_roles"]')
    .querySelector(".msg-acts button")
    .click();
  await settle();
  const added = controlOf(itemOf(form, "users_roles", "R2"), "name");
  assert.equal(added.getAttribute("rows"), "1");
  assert.equal(await press(added, {}), 1);
  assert.equal(await press(added, { isComposing: true }), 0);
  assert.equal(await typed(added, "Гость\r\nкафе", "insertFromPaste"), "2");
  assert.deepEqual(w.sent, []);
});

test("SP-6 the ТЗ page shows the title, every item's main text and its second text with their line breaks (decisions/0146 Addition 10), with no item code on screen (Addition 14): #spec-h holds the stored title, each item row (li#spec-<id>) its main text in its own span.pre as the first part of its bold line, which holds no code, and the second text (needs, description, purpose) in small.pre; spec.html gives h1#spec-h the class pre and the style sheet makes .pre pre-wrap", async (t) => {
  const b = body();
  b.goals[1].text = "вторая\nцель";
  b.screens[0].purpose = "строка 1\r\nстрока 2";
  b.constraints = [
    { id: "C1", text: "только\nрусский", source_refs: ["idea:v1"] },
  ];
  b.open_questions[0].question = "вопрос\rв две строки";
  const w = await openSpec(t, { bodies: [b] });
  assert.equal(w.byId("spec-h").textContent, b.title);
  /** The main field and the second field of each section, as the design's render names them. */
  const MAIN = {
    goals: ["text", null],
    users_roles: ["name", "needs"],
    features: ["title", "description"],
    screens: ["title", "purpose"],
    data: ["entity", null],
    constraints: ["text", null],
    assumptions: ["text", null],
    open_questions: ["question", null],
  };
  let rows = 0;
  for (const [section, [main, second]] of Object.entries(MAIN))
    for (const item of b[section]) {
      const li = w.byId(`spec-${item.id}`);
      assert.equal(li.localName, "li", item.id);
      const bold = li.querySelector("b");
      const parts = bold.children;
      assert.equal(parts[0].localName, "span", item.id);
      assert.equal(parts[0].className, "pre", item.id);
      assert.equal(parts[0].textContent, item[main], item.id);
      assert.equal(bold.textContent.includes(item.id), false, item.id);
      const small = li.querySelector("small");
      if (second === null) assert.equal(small === null, true, item.id);
      else {
        assert.equal(small.className, "pre", item.id);
        assert.equal(small.textContent, item[second], item.id);
      }
      rows += 1;
    }
  assert.equal(rows, 9);
  // The markup and the style: the h1 and every .pre keep the line breaks of their text.
  const html = readApp("public/spec.html").toString("utf8");
  const h1 = /<h1\b([^>]*)>/.exec(html);
  assert.ok(h1, "an h1");
  assert.match(h1[1], /\bid="spec-h"/);
  assert.ok(
    (/\bclass="([^"]*)"/.exec(h1[1])?.[1] ?? "").split(/\s+/).includes("pre"),
    h1[0],
  );
  const css = readApp("public/css/site.css").toString("utf8");
  const pre = /(?:^|\n)\.pre \{([^}]*)\}/.exec(css);
  assert.ok(pre, "the .pre rule");
  assert.match(pre[1], /(?:^|\n)\s*white-space: pre-wrap;/);
});

test("SP-7 the test-AI mark (decisions/0146 Additions 10 and 17): on the version the test AI wrote; on a later version that still holds a text beginning with the label of the test AI in any of the three languages, also after leading white space, wherever it stands in the body (the title, the summary, an item's text, a list in an item); hidden once no such text is left, for a label not at the beginning of a text or in another case, on every version when no earlier version is the test AI's (a later demo version marks only itself)", async (t) => {
  const LABEL = { ru: "Тестовый ИИ: ", kk: "Тест ЖИ: ", en: "Test AI: " };
  /** @param {(b: any) => void} change */
  const changed = (change) => {
    const b = body();
    change(b);
    return b;
  };
  const plain = body();
  /** @type {Array<[string, boolean[], any[], number, boolean]>} the case, demo of each version, bodies, the version shown, the mark shown */
  const table = [
    ["the version of the test AI", [true], [plain], 1, true],
    [
      "v2 with a ru label in a feature's acceptance",
      [true, false],
      [
        plain,
        changed((b) => (b.features[0].acceptance[1] = `${LABEL.ru}проверка`)),
      ],
      2,
      true,
    ],
    [
      "v2 with a kk label in the title",
      [true, false],
      [plain, changed((b) => (b.title = `${LABEL.kk}Сайт`))],
      2,
      true,
    ],
    [
      "v2 with an en label in an open question's option",
      [true, false],
      [
        plain,
        changed((b) => (b.open_questions[0].options[0] = `${LABEL.en}x`)),
      ],
      2,
      true,
    ],
    [
      "v2 with a ru label in the summary",
      [true, false],
      [plain, changed((b) => (b.summary = `${LABEL.ru}кратко`))],
      2,
      true,
    ],
    [
      "v3 after two edits with a label in a goal",
      [true, false, false],
      [plain, plain, changed((b) => (b.goals[0].text = `${LABEL.ru}цель`))],
      3,
      true,
    ],
    ["v2 with no such text left", [true, false], [plain, plain], 2, false],
    [
      "v2 with the label inside a text, not at its beginning",
      [true, false],
      [plain, changed((b) => (b.summary = `См. ${LABEL.ru}кратко`))],
      2,
      false,
    ],
    [
      "v2 with a ru label after a leading space in the summary (decisions/0146 Addition 17)",
      [true, false],
      [plain, changed((b) => (b.summary = ` ${LABEL.ru}кратко`))],
      2,
      true,
    ],
    [
      "v2 with an en label after a line break and a tab in an open question's option",
      [true, false],
      [
        plain,
        changed((b) => (b.open_questions[0].options[0] = `\n\t${LABEL.en}x`)),
      ],
      2,
      true,
    ],
    [
      "v2 with the label in another case",
      [true, false],
      [plain, changed((b) => (b.title = `тестовый ии: Сайт`))],
      2,
      false,
    ],
    [
      "v2 with a label and no earlier version of the test AI",
      [false, false],
      [plain, changed((b) => (b.title = `${LABEL.ru}Сайт`))],
      2,
      false,
    ],
    [
      "v1 with a label before a demo v2",
      [false, true],
      [changed((b) => (b.title = `${LABEL.ru}Сайт`)), plain],
      1,
      false,
    ],
    [
      "the demo v2 itself",
      [false, true],
      [changed((b) => (b.title = `${LABEL.ru}Сайт`)), plain],
      2,
      true,
    ],
  ];
  for (const [name, demo, bodies, v, shown] of table) {
    const w = await openSpec(t, { bodies, demo, v });
    assert.equal(w.byId("spec-app").hidden, false, name);
    assert.equal(w.byId("spec-test-ai").hidden, !shown, name);
  }
});

test("SP-8 an empty or blank reason gets its own message under the reason field (decisions/0146 Addition 10): #spec-reason-err says «Напишите, почему вы изменили ТЗ.», the reason is aria-invalid, described by that message and focused, the general error line stays empty and nothing is sent; typing clears it, and so does the next refusal of another kind; a reason over 2 000 signs or over 8 002 bytes keeps the general bad_body line", async (t) => {
  const EMPTY = "Напишите, почему вы изменили ТЗ.";
  const BAD = "Проверьте введённые данные: одно из полей заполнено неверно.";
  for (const blank of ["", "   ", "\n\t \r\n", " "]) {
    const w = await openSpec(t, { bodies: [body()], lang: "ru" });
    const form = await w.edit();
    const reason = w.byId("spec-reason");
    const line = w.byId("spec-reason-err");
    assert.equal(line.hidden, true, "hidden at first");
    assert.deepEqual(
      reason.getAttribute("aria-describedby").split(" ").sort(),
      ["spec-reason-count", "spec-reason-err"],
    );
    reason.value = blank;
    await form.fire("submit");
    await settle();
    const label = JSON.stringify(blank);
    assert.deepEqual(w.sent, [], label);
    assert.equal(line.hidden, false, label);
    assert.equal(line.textContent, EMPTY, label);
    assert.equal(reason.getAttribute("aria-invalid"), "true", label);
    assert.equal(w.doc.activeElement?.id, "spec-reason", label);
    assert.equal(w.byId("err").textContent, "", label);
    // Typing clears it; the next save is sent.
    reason.value = `${blank}Уточнили название`;
    await reason.fire("input", { inputType: "insertText" });
    assert.equal(line.hidden, true, label);
    assert.equal(line.textContent, "", label);
    assert.equal(reason.hasAttribute("aria-invalid"), false, label);
    await form.fire("submit");
    await settle();
    assert.equal(w.sent.length, 1, label);
    assert.equal(
      w.sent[0].reason,
      `${blank}Уточнили название`.replace(/\r\n/g, "\n"),
    );
  }
  // Too long by signs or by bytes: the general line, not the own message; the own message of an earlier empty
  // reason goes with the next refusal even with no typing in between.
  const VT = "\u000b";
  for (const long of ["я".repeat(2001), `a${VT.repeat(1334)}`]) {
    const w = await openSpec(t, { bodies: [body()], lang: "ru" });
    const form = await w.edit();
    const reason = w.byId("spec-reason");
    const line = w.byId("spec-reason-err");
    reason.value = "";
    await form.fire("submit");
    await settle();
    assert.equal(line.hidden, false);
    reason.value = long;
    await form.fire("submit");
    await settle();
    assert.deepEqual(w.sent, []);
    assert.equal(line.hidden, true, `${long.length}`);
    assert.equal(line.textContent, "");
    assert.equal(w.byId("err").textContent, BAD);
    assert.equal(reason.getAttribute("aria-invalid"), "true");
    assert.equal(w.doc.activeElement?.id, "spec-reason");
  }
});

test("SP-9 every «Убрать» and «Добавить» of the edit form names what it removes or adds (decisions/0146 Addition 10) without the item's code (Addition 14): «Убрать эту цель» … «Убрать этот вопрос» and «Добавить цель» … «Добавить вопрос» in ru, kk and en, when the form is built in that language and after each switch of the language buttons, also on an item added in the form", async (t) => {
  /** The names of the «Убрать» buttons of body() in form order, and of the eight «Добавить», per language. */
  const NAMES = {
    ru: {
      remove: [
        "Убрать эту цель",
        "Убрать эту цель",
        "Убрать эту роль",
        "Убрать эту функцию",
        "Убрать этот экран",
        "Убрать эти данные",
        "Убрать это предположение",
        "Убрать этот вопрос",
      ],
      add: [
        "Добавить цель",
        "Добавить роль",
        "Добавить функцию",
        "Добавить экран",
        "Добавить данные",
        "Добавить ограничение",
        "Добавить предположение",
        "Добавить вопрос",
      ],
      added: "Убрать эту цель",
    },
    kk: {
      remove: [
        "Бұл мақсатты алып тастау",
        "Бұл мақсатты алып тастау",
        "Бұл рөлді алып тастау",
        "Бұл функцияны алып тастау",
        "Бұл экранды алып тастау",
        "Бұл деректерді алып тастау",
        "Бұл болжамды алып тастау",
        "Бұл сұрақты алып тастау",
      ],
      add: [
        "Мақсат қосу",
        "Рөл қосу",
        "Функция қосу",
        "Экран қосу",
        "Деректер қосу",
        "Шектеу қосу",
        "Болжам қосу",
        "Сұрақ қосу",
      ],
      added: "Бұл мақсатты алып тастау",
    },
    en: {
      remove: [
        "Remove this goal",
        "Remove this goal",
        "Remove this role",
        "Remove this feature",
        "Remove this screen",
        "Remove this data",
        "Remove this assumption",
        "Remove this question",
      ],
      add: [
        "Add a goal",
        "Add a role",
        "Add a feature",
        "Add a screen",
        "Add data",
        "Add a limit",
        "Add an assumption",
        "Add a question",
      ],
      added: "Remove this goal",
    },
  };
  /** The names the form shows now: «Убрать» of every item, «Добавить» of every section. @param {any} form */
  const names = (form) => ({
    remove: form
      .querySelectorAll("fieldset.spec-item .spec-item-h button")
      .map((/** @type {any} */ b) => b.textContent),
    add: form
      .querySelectorAll("fieldset.spec-fs .msg-acts button")
      .map((/** @type {any} */ b) => b.textContent),
  });
  // Built in each language.
  for (const lang of /** @type {const} */ (["ru", "kk", "en"])) {
    const w = await openSpec(t, { bodies: [body()], lang });
    const form = await w.edit();
    assert.deepEqual(
      names(form),
      { remove: NAMES[lang].remove, add: NAMES[lang].add },
      lang,
    );
  }
  // Built in ru, then the language buttons; a goal added in kk.
  const w = await openSpec(t, { bodies: [body()], lang: "ru" });
  const form = await w.edit();
  for (const lang of /** @type {const} */ (["en", "kk"])) {
    await w.switchLang(lang);
    assert.deepEqual(
      names(form),
      { remove: NAMES[lang].remove, add: NAMES[lang].add },
      `to ${lang}`,
    );
  }
  await form
    .querySelector('fieldset.spec-fs[data-section="goals"]')
    .querySelector(".msg-acts button")
    .click();
  await settle();
  const g3 = () =>
    itemOf(form, "goals", "G3").querySelector(".spec-item-h button")
      .textContent;
  assert.equal(g3(), NAMES.kk.added);
  for (const lang of /** @type {const} */ (["ru", "en"])) {
    await w.switchLang(lang);
    assert.equal(g3(), NAMES[lang].added, lang);
    const now = names(form);
    assert.deepEqual(now.add, NAMES[lang].add, lang);
    assert.deepEqual(
      now.remove,
      [
        ...NAMES[lang].remove.slice(0, 2),
        NAMES[lang].added,
        ...NAMES[lang].remove.slice(2),
      ],
      lang,
    );
  }
});

test("SP-10 the versions card of the ТЗ page has its heading (decisions/0146 Addition 10): in spec.html the section that holds ul#spec-versions is named by aria-labelledby after its own h3#spec-versions-h (data-t spec_versions, the static «Версии ТЗ»), which stands before the list and is the only element of that id; the key says «Версии ТЗ», «ТТ нұсқалары» and «Versions of the specification»", () => {
  const html = readApp("public/spec.html").toString("utf8");
  const list = html.indexOf('id="spec-versions"');
  assert.ok(list > 0, "ul#spec-versions");
  const open = html.lastIndexOf("<section", list);
  const close = html.indexOf("</section>", list);
  assert.ok(open >= 0 && close > list, "inside a section");
  assert.equal(html.slice(open, list).includes("</section>"), false);
  const section = html.slice(open, close);
  const tag = /^<section\b([^>]*)>/.exec(section);
  assert.ok(tag, section.slice(0, 80));
  assert.match(tag[1], /\baria-labelledby="spec-versions-h"/);
  const h = /<h3\b([^>]*)>([^<]*)<\/h3>/.exec(section);
  assert.ok(h, "an h3 in the section");
  assert.match(h[1], /\bid="spec-versions-h"/);
  assert.match(h[1], /\bdata-t="spec_versions"/);
  assert.equal(h[2].trim(), "Версии ТЗ");
  assert.ok(
    h.index < section.indexOf('id="spec-versions"'),
    "the heading first",
  );
  assert.equal(html.split('id="spec-versions-h"').length - 1, 1);
  assert.deepEqual(
    { ...TEXTS.spec_versions },
    {
      ru: "Версии ТЗ",
      kk: "ТТ нұсқалары",
      en: "Versions of the specification",
    },
  );
});

// ---- the third words round (decisions/0146 Additions 14, 16 and 17; step 06k): SP-11…SP-16. The expected texts are
// this test's own literals.

test("SP-11 the version words (decisions/0146 Addition 14): the status line and the versions list mark the newest version «…, последняя», call an older version that is not approved «Прежняя версия» and only the newest one not approved «Черновик», an approved one «Утверждено»; with 1, 2 and 3 versions and an approved newest one, whichever version is shown; in ru, kk and en and after a language switch", async (t) => {
  const W = {
    ru: {
      v: (/** @type {number} */ n) => `Версия ${n}`,
      latest: (/** @type {number} */ n) => `Версия ${n}, последняя`,
      draft: "Черновик",
      earlier: "Прежняя версия",
      approved: "Утверждено",
    },
    kk: {
      v: (/** @type {number} */ n) => `${n}-нұсқа`,
      latest: (/** @type {number} */ n) => `${n}-нұсқа, соңғы`,
      draft: "Нобай",
      earlier: "Алдыңғы нұсқа",
      approved: "Бекітілді",
    },
    en: {
      v: (/** @type {number} */ n) => `Version ${n}`,
      latest: (/** @type {number} */ n) => `Version ${n}, latest`,
      draft: "Draft",
      earlier: "Earlier version",
      approved: "Approved",
    },
  };
  /** The status line now: [the mark, the version's name]. @param {any} w */
  const line = (w) =>
    w.byId("spec-status").children.map((/** @type {any} */ x) => x.textContent);
  /** The versions list now: [name, mark] per version, oldest first. @param {any} w */
  const listed = (w) =>
    w
      .byId("spec-versions")
      .children.map((/** @type {any} */ li) => [
        li.children[0].textContent,
        li.children[1].textContent,
      ]);
  /** @type {Array<[string, string[], number, "ru" | "kk" | "en"]>} the case: statuses, the version shown, language */
  const cases = [
    ["one version", ["proposed"], 1, "ru"],
    ["two, the newest shown", ["proposed", "proposed"], 2, "ru"],
    ["two, the older shown", ["proposed", "proposed"], 1, "ru"],
    ["three, the middle shown", ["proposed", "proposed", "proposed"], 2, "ru"],
    ["three, the first shown", ["proposed", "proposed", "proposed"], 1, "kk"],
    ["two, the newest approved and shown", ["proposed", "approved"], 2, "ru"],
    [
      "two, the newest approved, the older shown",
      ["proposed", "approved"],
      1,
      "en",
    ],
    ["three, the newest shown", ["proposed", "proposed", "proposed"], 3, "en"],
    ["one approved version", ["approved"], 1, "kk"],
  ];
  for (const [name, status, v, lang] of cases) {
    const words = W[lang];
    const newest = status.length;
    /** The words of version n: [name, mark]. @param {number} n */
    const of = (n) => [
      n === newest ? words.latest(n) : words.v(n),
      status[n - 1] === "approved"
        ? words.approved
        : n === newest
          ? words.draft
          : words.earlier,
    ];
    const w = await openSpec(t, {
      bodies: status.map(() => body()),
      status,
      stage: status.includes("approved") ? "approved" : "spec",
      v,
      lang,
    });
    const [nameOf, markOf] = of(v);
    assert.deepEqual(line(w), [markOf, nameOf], `${name}: the status line`);
    assert.deepEqual(
      listed(w),
      status.map((_, i) => of(i + 1)),
      `${name}: the list`,
    );
  }
  // The language buttons: an older version shown in ru, then en and kk.
  const w = await openSpec(t, {
    bodies: [body(), body()],
    v: 1,
    lang: "ru",
  });
  assert.deepEqual(line(w), ["Прежняя версия", "Версия 1"]);
  await w.switchLang("en");
  assert.deepEqual(line(w), ["Earlier version", "Version 1"]);
  assert.deepEqual(listed(w), [
    ["Version 1", "Earlier version"],
    ["Version 2, latest", "Draft"],
  ]);
  await w.switchLang("kk");
  assert.deepEqual(listed(w), [
    ["1-нұсқа", "Алдыңғы нұсқа"],
    ["2-нұсқа, соңғы", "Нобай"],
  ]);
});

test("SP-12 the hints of the action card (decisions/0146 Additions 14 and 16): #spec-draft-hint only on the newest version not approved, saying «…его можно изменить» to a person who may edit at stage spec and only «…ещё не утверждено» to a viewer or outside stage spec; #spec-approve-hint shown exactly when «Утвердить эту версию» is, which spec.html describes by it; #spec-next only once the version shown is approved; in ru, kk and en and after a language switch; the approval line, keyed in spec.html, says its own words of decisions/0146 Addition 21 in ru, kk and en and after a switch", async (t) => {
  // The hints do not repeat «Черновик»: the status badge says it (decisions/0146 Addition 19).
  const EDIT = {
    ru: "ТЗ ещё не утверждено, его можно изменить.",
    kk: "ТТ әлі бекітілмеген, оны өзгертуге болады.",
    en: "The specification is not approved yet and can still be changed.",
  };
  const VIEW = {
    ru: "ТЗ ещё не утверждено.",
    kk: "ТТ әлі бекітілмеген.",
    en: "The specification is not approved yet.",
  };
  /**
   * @type {Array<[string, string, string, string[], number, null | Record<string, string>, boolean, boolean]>}
   * the case, role, stage, statuses, the version shown, the draft hint, «Утвердить» shown, «Что дальше» shown
   */
  const table = [
    [
      "the owner, newest at spec",
      "org_owner",
      "spec",
      ["proposed"],
      1,
      EDIT,
      true,
      false,
    ],
    [
      "an admin, newest at spec",
      "org_admin",
      "spec",
      ["proposed"],
      1,
      EDIT,
      false,
      false,
    ],
    [
      "a member, newest at spec",
      "member",
      "spec",
      ["proposed", "proposed"],
      2,
      EDIT,
      false,
      false,
    ],
    [
      "a viewer, newest at spec",
      "viewer",
      "spec",
      ["proposed"],
      1,
      VIEW,
      false,
      false,
    ],
    [
      "the owner, newest outside stage spec",
      "org_owner",
      "archived",
      ["proposed"],
      1,
      VIEW,
      false,
      false,
    ],
    [
      "a member, newest outside stage spec",
      "member",
      "interview",
      ["proposed", "proposed"],
      2,
      VIEW,
      false,
      false,
    ],
    [
      "the owner, an older version",
      "org_owner",
      "spec",
      ["proposed", "proposed"],
      1,
      null,
      false,
      false,
    ],
    [
      "a viewer, an older version",
      "viewer",
      "spec",
      ["proposed", "proposed"],
      1,
      null,
      false,
      false,
    ],
    [
      "the owner, the approved newest",
      "org_owner",
      "approved",
      ["proposed", "approved"],
      2,
      null,
      false,
      true,
    ],
    [
      "a viewer, the approved newest",
      "viewer",
      "approved",
      ["approved"],
      1,
      null,
      false,
      true,
    ],
    [
      "the owner, older than the approved one",
      "org_owner",
      "approved",
      ["proposed", "approved"],
      1,
      null,
      false,
      false,
    ],
  ];
  for (const lang of /** @type {const} */ (["ru", "kk", "en"]))
    for (const [name, role, stage, status, v, hint, approve, next] of table) {
      const w = await openSpec(t, {
        bodies: status.map(() => body()),
        status,
        stage,
        v,
        role,
        lang,
      });
      const shown = `${lang} ${name}`;
      const draftHint = w.byId("spec-draft-hint");
      assert.equal(draftHint.hidden, hint === null, shown);
      if (hint !== null) assert.equal(draftHint.textContent, hint[lang], shown);
      assert.equal(w.byId("spec-approve").hidden, !approve, shown);
      assert.equal(w.byId("spec-approve-hint").hidden, !approve, shown);
      assert.equal(w.byId("spec-next").hidden, !next, shown);
    }
  // The language buttons: the draft hint follows, for the owner and for a viewer.
  for (const [role, words] of /** @type {const} */ ([
    ["org_owner", EDIT],
    ["viewer", VIEW],
  ])) {
    const w = await openSpec(t, { bodies: [body()], role, lang: "ru" });
    const draftHint = w.byId("spec-draft-hint");
    assert.equal(draftHint.textContent, words.ru, role);
    await w.switchLang("en");
    assert.equal(draftHint.textContent, words.en, role);
    await w.switchLang("kk");
    assert.equal(draftHint.textContent, words.kk, role);
  }
  // The words of the approval line (decisions/0146 Addition 21) in ru, kk and en, also after a language switch
  // (06m F2). The line is static: spec.html marks #spec-approve-hint with its key (data-t), and the frame says that
  // key's words. The test world does not load the markup, so the key read from spec.html is put on the world's
  // element, and the switch must then show the words of each language.
  const APPROVE = {
    ru: "После утверждения эту версию нельзя будет изменить. По ней команда Sai будет делать ваш продукт.",
    kk: "Бекіткеннен кейін бұл нұсқаны өзгертуге болмайды. Sai командасы өніміңізді осы нұсқа бойынша жасайды.",
    en: "Once approved, this version cannot be changed. The Sai team will build your product from it.",
  };
  const page = readApp("public/spec.html").toString("utf8");
  const hintTag = /<p\b([^>]*\bid="spec-approve-hint"[^>]*)>/.exec(page);
  assert.ok(hintTag, "p#spec-approve-hint");
  const hintKey = /\bdata-t="([^"]+)"/.exec(hintTag[1]);
  assert.ok(hintKey, "p#spec-approve-hint has data-t");
  const hintWords = /** @type {Record<string, Record<string, string>>} */ (
    TEXTS
  )[hintKey[1]];
  assert.ok(hintWords, hintKey[1]);
  for (const lang of /** @type {const} */ (["ru", "kk", "en"]))
    assert.equal(hintWords[lang], APPROVE[lang], `${hintKey[1]} ${lang}`);
  {
    const w = await openSpec(t, { bodies: [body()], lang: "ru" });
    const hint = w.byId("spec-approve-hint");
    assert.equal(hint.hidden, false);
    hint.setAttribute("data-t", hintKey[1]);
    for (const lang of /** @type {const} */ (["en", "kk", "ru"])) {
      await w.switchLang(lang);
      assert.equal(hint.textContent, APPROVE[lang], `switch ${lang}`);
      assert.equal(hint.hidden, false, `switch ${lang}`);
    }
  }
  // The markup: «Утвердить эту версию» is described by the one #spec-approve-hint.
  const html = readApp("public/spec.html").toString("utf8");
  const button = /<button\b([^>]*\bid="spec-approve"[^>]*)>/.exec(html);
  assert.ok(button, "button#spec-approve");
  assert.match(button[1], /\baria-describedby="spec-approve-hint"/);
  assert.equal(html.split('id="spec-approve-hint"').length - 1, 1);
});

test("SP-13 every item of the edit form is named without its code for a screen reader (decisions/0146 Addition 14): its hidden legend (class sr) says the section and the text of its main field («Цель «первая цель»», white space as one space; the section heading while the text is empty), and its «Убрать» has the accessible name «Убрать эту цель: первая цель» (none while the text is empty, so the visible words name it); both follow typing in the main field, the language buttons and an item added in the form", async (t) => {
  const NAMES = {
    ru: {
      legend: [
        "Цель «первая цель»",
        "Цель «вторая цель»",
        "Роль «Хозяин пекарни 1»",
        "Функция «Меню и цены недели»",
        "Экран «Главная страница»",
        "Данные «Заказ недели»",
        "Предположение «t»",
        "Вопрос «q»",
      ],
      remove: [
        "Убрать эту цель: первая цель",
        "Убрать эту цель: вторая цель",
        "Убрать эту роль: Хозяин пекарни 1",
        "Убрать эту функцию: Меню и цены недели",
        "Убрать этот экран: Главная страница",
        "Убрать эти данные: Заказ недели",
        "Убрать это предположение: t",
        "Убрать этот вопрос: q",
      ],
      goals: "Цели",
      goal: (/** @type {string} */ x) => `Цель «${x}»`,
      removeGoal: (/** @type {string} */ x) => `Убрать эту цель: ${x}`,
    },
    kk: {
      legend: [
        "«первая цель» мақсаты",
        "«вторая цель» мақсаты",
        "«Хозяин пекарни 1» рөлі",
        "«Меню и цены недели» функциясы",
        "«Главная страница» экраны",
        "«Заказ недели» деректері",
        "«t» болжамы",
        "«q» сұрағы",
      ],
      remove: [
        "Бұл мақсатты алып тастау: первая цель",
        "Бұл мақсатты алып тастау: вторая цель",
        "Бұл рөлді алып тастау: Хозяин пекарни 1",
        "Бұл функцияны алып тастау: Меню и цены недели",
        "Бұл экранды алып тастау: Главная страница",
        "Бұл деректерді алып тастау: Заказ недели",
        "Бұл болжамды алып тастау: t",
        "Бұл сұрақты алып тастау: q",
      ],
      goals: "Мақсаттар",
      goal: (/** @type {string} */ x) => `«${x}» мақсаты`,
      removeGoal: (/** @type {string} */ x) => `Бұл мақсатты алып тастау: ${x}`,
    },
    en: {
      legend: [
        "Goal “первая цель”",
        "Goal “вторая цель”",
        "Role “Хозяин пекарни 1”",
        "Feature “Меню и цены недели”",
        "Screen “Главная страница”",
        "Data “Заказ недели”",
        "Assumption “t”",
        "Question “q”",
      ],
      remove: [
        "Remove this goal: первая цель",
        "Remove this goal: вторая цель",
        "Remove this role: Хозяин пекарни 1",
        "Remove this feature: Меню и цены недели",
        "Remove this screen: Главная страница",
        "Remove this data: Заказ недели",
        "Remove this assumption: t",
        "Remove this question: q",
      ],
      goals: "Goals",
      goal: (/** @type {string} */ x) => `Goal “${x}”`,
      removeGoal: (/** @type {string} */ x) => `Remove this goal: ${x}`,
    },
  };
  /** The item fieldsets of the form in order. @param {any} form */
  const sets = (form) => form.querySelectorAll("fieldset.spec-item");
  /** [legend, «Убрать» aria-label or null] of every item. @param {any} form */
  const named = (form) => ({
    legend: sets(form).map((/** @type {any} */ s) => s.children[0].textContent),
    remove: sets(form).map((/** @type {any} */ s) =>
      s.querySelector(".spec-item-h button").getAttribute("aria-label"),
    ),
  });
  // Built in each language: the legend is the first child, a legend of class sr, and holds no item code.
  for (const lang of /** @type {const} */ (["ru", "kk", "en"])) {
    const w = await openSpec(t, { bodies: [body()], lang });
    const form = await w.edit();
    assert.deepEqual(
      named(form),
      { legend: NAMES[lang].legend, remove: NAMES[lang].remove },
      lang,
    );
    for (const s of sets(form)) {
      const legend = s.children[0];
      assert.equal(legend.localName, "legend", lang);
      assert.deepEqual(legend.classList.list(), ["sr"], lang);
      assert.equal(
        legend.textContent.includes(String(s.getAttribute("data-id"))),
        false,
        legend.textContent,
      );
    }
  }
  // Typing in the main field of G1: the names follow; spaces alone give the heading and no accessible name.
  const w = await openSpec(t, { bodies: [body()], lang: "ru" });
  const form = await w.edit();
  const g1 = itemOf(form, "goals", "G1");
  const text = controlOf(g1, "text");
  const g1Names = () => [
    g1.children[0].textContent,
    g1.querySelector(".spec-item-h button").getAttribute("aria-label"),
  ];
  text.value = "  новая\n\tцель ";
  await text.fire("input");
  assert.deepEqual(g1Names(), [
    NAMES.ru.goal("новая цель"),
    NAMES.ru.removeGoal("новая цель"),
  ]);
  text.value = " \n ";
  await text.fire("input");
  assert.deepEqual(g1Names(), [NAMES.ru.goals, null]);
  // The language buttons: the names of every item follow, the empty G1 keeps the heading of the new language.
  for (const lang of /** @type {const} */ (["en", "kk"])) {
    await w.switchLang(lang);
    const now = named(form);
    assert.deepEqual(
      now,
      {
        legend: [NAMES[lang].goals, ...NAMES[lang].legend.slice(1)],
        remove: [null, ...NAMES[lang].remove.slice(1)],
      },
      lang,
    );
  }
  // An item added in the form (in kk): named by the heading until its text is typed.
  await form
    .querySelector('fieldset.spec-fs[data-section="goals"]')
    .querySelector(".msg-acts button")
    .click();
  await settle();
  const g3 = itemOf(form, "goals", "G3");
  const g3Names = () => [
    g3.children[0].textContent,
    g3.querySelector(".spec-item-h button").getAttribute("aria-label"),
  ];
  assert.deepEqual(g3Names(), [NAMES.kk.goals, null]);
  const g3Text = controlOf(g3, "text");
  g3Text.value = "третья";
  await g3Text.fire("input");
  assert.deepEqual(g3Names(), [
    NAMES.kk.goal("третья"),
    NAMES.kk.removeGoal("третья"),
  ]);
  await w.switchLang("ru");
  assert.deepEqual(g3Names(), [
    NAMES.ru.goal("третья"),
    NAMES.ru.removeGoal("третья"),
  ]);
});

test("SP-14 the two list sections of the edit form print their heading once (decisions/0146 Addition 14, N-4): «Не входит» and «Как проверить, что всё готово» are the visible legend of their fieldset, while the label of the field under it says the same words for a screen reader only (class sr) and stays tied to the field; the label of every other field stays visible", async (t) => {
  const HEAD = {
    out_of_scope: "Не входит",
    acceptance_criteria: "Как проверить, что всё готово",
  };
  const w = await openSpec(t, { bodies: [body()], lang: "ru" });
  const form = await w.edit();
  for (const [section, words] of Object.entries(HEAD)) {
    const fs = form.querySelector(
      `fieldset.spec-fs[data-section="${section}"]`,
    );
    const legend = fs.children[0];
    assert.equal(legend.localName, "legend", section);
    assert.equal(legend.textContent, words, section);
    assert.equal(legend.classList.contains("sr"), false, section);
    const label = fs.querySelector(`.spec-fld[data-field="${section}"] label`);
    assert.equal(label.textContent, words, section);
    assert.deepEqual(label.classList.list(), ["sr"], section);
    const control = controlOf(fs, section);
    assert.equal(label.getAttribute("for"), control.id, section);
    // The heading is seen once: no other visible legend or label of the fieldset says it.
    const seen = fs
      .querySelectorAll("legend, label")
      .filter(
        (/** @type {any} */ x) =>
          x.textContent === words && !x.classList.contains("sr"),
      );
    assert.equal(seen.length, 1, section);
  }
  // Every other label of the form (the title, the summary, the fields of the items, the reason) is visible.
  const others = form
    .querySelectorAll("label")
    .filter(
      (/** @type {any} */ l) =>
        !Object.hasOwn(
          HEAD,
          String(l.parentElement.getAttribute("data-field")),
        ),
    );
  assert.ok(others.length >= 20, `${others.length} labels`);
  for (const label of others)
    assert.equal(label.classList.contains("sr"), false, label.textContent);
});

test("SP-15 no item code is shown in the sub-lists of an item or in the rows of the two list sections (decisions/0146 Addition 14): every li of ol.si-sub (a feature's acceptance, a screen's elements, an entity's fields, a question's options) holds exactly its entry, and every row li#spec-N<k> / li#spec-K<k> exactly its text, while the ids stay for the links", async (t) => {
  const b = body();
  b.acceptance_criteria = ["первый\nкритерий", "второй"];
  b.out_of_scope = [" край ", "оплата"];
  const w = await openSpec(t, { bodies: [b], lang: "ru" });
  /** @type {Array<[string, string[]]>} the item and its sub-list */
  const subs = [
    ["F1", b.features[0].acceptance],
    ["S1", b.screens[0].elements],
    ["D1", b.data[0].fields],
    ["Q1", b.open_questions[0].options],
  ];
  for (const [id, entries] of subs) {
    const li = w.byId(`spec-${id}`);
    const ol = li.querySelector("ol.si-sub");
    assert.ok(ol, id);
    assert.deepEqual(
      ol.children.map((/** @type {any} */ x) => x.textContent),
      entries,
      id,
    );
  }
  /** @type {Array<[string, string[]]>} the letter and its section's texts */
  const rows = [
    ["N", b.out_of_scope],
    ["K", b.acceptance_criteria],
  ];
  for (const [letter, entries] of rows)
    entries.forEach((entry, k) => {
      const li = w.doc
        .getElementById("spec-body")
        .querySelector(`#spec-${letter}${k + 1}`);
      assert.ok(li, `${letter}${k + 1}`);
      assert.equal(li.localName, "li");
      assert.equal(li.textContent, entry, `${letter}${k + 1}`);
    });
});

test("SP-16 the look notes of the round, pinned by the markup and the style sheet (decisions/0146 Additions 14 and 16): the row a source link jumps to (li.si inside ul.rl, the link's #spec-A1) is marked by the 4-px bar of `.rl li.si:target`; the reason's own message stands right after the reason field inside its .spec-fld, which `.spec-fld > .fld + .fld-err` puts 10 px under the field", async (t) => {
  const css = readApp("public/css/site.css").toString("utf8");
  const target = /(?:^|\n)\.rl li\.si:target \{([^}]*)\}/.exec(css);
  assert.ok(target, "the :target rule");
  assert.match(
    target[1],
    /(?:^|\n)\s*box-shadow: inset 4px 0 0 var\(--acc2\);/,
  );
  const gap = /(?:^|\n)\.spec-fld > \.fld \+ \.fld-err \{([^}]*)\}/.exec(css);
  assert.ok(gap, "the gap rule");
  assert.match(gap[1], /(?:^|\n)\s*margin-top: 10px;/);
  // The page: the link of an assumption leads to a row the rule selects.
  const w = await openSpec(t, { bodies: [body()], lang: "ru" });
  const link = w
    .byId("spec-F1")
    .querySelectorAll("p.spec-src a")
    .find((/** @type {any} */ a) => a.getAttribute("href") === "#spec-A1");
  assert.ok(link, "the link to A1");
  const row = w.byId("spec-A1");
  assert.equal(row.localName, "li");
  assert.equal(row.matches(".rl li.si"), true);
  // The form: the message follows the reason field (class fld) at once, inside .spec-fld.
  const form = await w.edit();
  const reason = w.byId("spec-reason");
  const box = reason.parentElement;
  assert.equal(box.classList.contains("spec-fld"), true);
  assert.equal(form.contains(box), true);
  const kids = box.children;
  const at = kids.indexOf(reason);
  assert.equal(reason.classList.contains("fld"), true);
  assert.equal(kids[at + 1].id, "spec-reason-err");
  assert.equal(kids[at + 1].classList.contains("fld-err"), true);
});

// ---- the third words round of decisions/0146 Addition 19 (step 08g): SP-17, SP-18. The expected texts are this
// test's own literals.

test("SP-17 a source that cites an assumption names it by the assumption's own text cut short, never by its code (decisions/0146 Addition 19): white space collapsed; up to 60 code points whole; over 60 cut at the last space in the last third of the 60, else at 60 code points, and «…» added; still a link to #spec-<id>; the same words in the edit form's read-only source line; in ru, kk and en and after a language switch; a ref to an assumption the body does not hold keeps the former words; markup and «{n}» in the text are shown as those signs (one text node, «{n}» not filled); the last third is counted in code points and begins at code point 41 (a space at 41 cuts there, a space at 36 or 40 does not, the last space within the 60 is taken, not a later one)", async (t) => {
  const words10 = Array.from({ length: 10 }, () => "Слово").join(" ");
  const b = body();
  b.assumptions = [
    {
      id: "A1",
      text: " Тексты для  страниц\nпришлёт\tвладелец дела. ",
      why: "w",
    },
    { id: "A2", text: `${words10}!`, why: "w" },
    {
      id: "A3",
      text: Array.from({ length: 12 }, () => "Слово").join(" "),
      why: "w",
    },
    { id: "A4", text: `${"ё".repeat(30)}${"😀".repeat(40)}`, why: "w" },
    { id: "A5", text: `Короткое начало ${"Я".repeat(60)}`, why: "w" },
    // Markup and a placeholder inside the text: shown as these very signs, never as markup, «{n}» not filled again.
    { id: "A6", text: "<b>Жирно</b> &amp; {n} <img src=x>", why: "w" },
    // The only space is the 21st code point but the 41st UTF-16 unit: before the last third of the 60 code points,
    // so the text is cut at 60 code points, not at that space.
    { id: "A7", text: `${"😀".repeat(20)} ${"Я".repeat(50)}`, why: "w" },
    // The cut rule itself (06m F1; code points counted from 1). A10: ten words of 7 letters; the spaces stand at
    // code points 8, 16, …, 56, 64, …; the 60th code point is the 4th letter of the 8th word and more words follow,
    // so the text is cut at the last space within the 60 (code point 56), not at 60 and not at a later space.
    {
      id: "A10",
      text: Array.from({ length: 10 }, () => "Длинное").join(" "),
      why: "w",
    },
    // A11: the last space within the 60 at code point 36 (before the last third): cut at 60 code points.
    { id: "A11", text: `${"Б".repeat(35)} ${"В".repeat(40)}`, why: "w" },
    // A12: the last space at code point 41, the first of the last third: cut at that space.
    { id: "A12", text: `${"Г".repeat(40)} ${"Д".repeat(30)}`, why: "w" },
    // A13: the last space at code point 40, the last one before the last third: cut at 60 code points.
    { id: "A13", text: `${"Г".repeat(39)} ${"Д".repeat(30)}`, why: "w" },
  ];
  b.goals[1].source_refs = [
    "idea:v1",
    "assumption:A2",
    "assumption:A3",
    "assumption:A4",
    "assumption:A5",
  ];
  b.features[0].source_refs = [
    "assumption:A1",
    "assumption:A9",
    "assumption:A6",
    "assumption:A7",
  ];
  b.screens[0].source_refs = [
    "assumption:A10",
    "assumption:A11",
    "assumption:A12",
    "assumption:A13",
  ];
  /** The shortened texts, in the order of the refs of G2, F1 and S1. */
  const SHORT = {
    A1: "Тексты для страниц пришлёт владелец дела.",
    A2: `${words10}!`,
    A3: `${words10}…`,
    A4: `${"ё".repeat(30)}${"😀".repeat(30)}…`,
    A5: `Короткое начало ${"Я".repeat(44)}…`,
    A6: "<b>Жирно</b> &amp; {n} <img src=x>",
    A7: `${"😀".repeat(20)} ${"Я".repeat(39)}…`,
    A10: "Длинное Длинное Длинное Длинное Длинное Длинное Длинное…",
    A11: `${"Б".repeat(35)} ${"В".repeat(24)}…`,
    A12: `${"Г".repeat(40)}…`,
    A13: `${"Г".repeat(39)} ${"Д".repeat(20)}…`,
  };
  /** The words of a cited assumption in each language. */
  const LABEL = {
    ru: (/** @type {string} */ s) => `предположение «${s}»`,
    kk: (/** @type {string} */ s) => `«${s}» болжамы`,
    en: (/** @type {string} */ s) => `assumption “${s}”`,
  };
  const FORMER = {
    ru: "предположение A9",
    kk: "A9 болжам",
    en: "assumption A9",
  };
  const IDEA = {
    ru: "из вашей идеи, версия 1",
    kk: "идеяңыздан, 1-нұсқа",
    en: "from your idea, version 1",
  };
  /** The links of a source line: [href, text]. @param {any} line */
  const links = (line) =>
    line
      .querySelectorAll("a")
      .map((/** @type {any} */ a) => [a.getAttribute("href"), a.textContent]);
  /** What the two lines must show in a language. @param {"ru" | "kk" | "en"} lang */
  const expected = (lang) => ({
    G2: [
      ["#spec-A2", LABEL[lang](SHORT.A2)],
      ["#spec-A3", LABEL[lang](SHORT.A3)],
      ["#spec-A4", LABEL[lang](SHORT.A4)],
      ["#spec-A5", LABEL[lang](SHORT.A5)],
    ],
    F1: [
      ["#spec-A1", LABEL[lang](SHORT.A1)],
      ["#spec-A9", FORMER[lang]],
      ["#spec-A6", LABEL[lang](SHORT.A6)],
      ["#spec-A7", LABEL[lang](SHORT.A7)],
    ],
    S1: [
      ["#spec-A10", LABEL[lang](SHORT.A10)],
      ["#spec-A11", LABEL[lang](SHORT.A11)],
      ["#spec-A12", LABEL[lang](SHORT.A12)],
      ["#spec-A13", LABEL[lang](SHORT.A13)],
    ],
  });
  /** The links of a source line hold one text node each and no element (the text of A6 is no markup). @param {any} line @param {string} what */
  const plainLinks = (line, what) => {
    for (const a of line.querySelectorAll("a"))
      assert.deepEqual(
        a.childNodes.map((/** @type {any} */ c) => c.constructor.name),
        ["Text"],
        `${what} ${a.getAttribute("href")}`,
      );
  };
  /** The view's lines. @param {any} w */
  const seen = (w) => ({
    G2: links(w.byId("spec-G2").querySelector("p.spec-src")),
    F1: links(w.byId("spec-F1").querySelector("p.spec-src")),
    S1: links(w.byId("spec-S1").querySelector("p.spec-src")),
  });
  for (const lang of /** @type {const} */ (["ru", "kk", "en"])) {
    const w = await openSpec(t, { bodies: [b], lang });
    assert.deepEqual(seen(w), expected(lang), lang);
    // The idea stays plain words before the assumptions, the code never shown as words.
    const line = w.byId("spec-G2").querySelector("p.spec-src");
    assert.ok(line.textContent.includes(IDEA[lang]), lang);
    for (const code of ["A2", "A3", "A4", "A5"])
      assert.equal(line.textContent.includes(code), false, `${lang} ${code}`);
    // The edit form's read-only source line says the same.
    const form = await w.edit();
    const inForm = {
      G2: links(itemOf(form, "goals", "G2").querySelector("p.spec-src")),
      F1: links(itemOf(form, "features", "F1").querySelector("p.spec-src")),
      S1: links(itemOf(form, "screens", "S1").querySelector("p.spec-src")),
    };
    assert.deepEqual(inForm, expected(lang), `${lang} form`);
    plainLinks(w.byId("spec-F1").querySelector("p.spec-src"), lang);
    plainLinks(
      itemOf(form, "features", "F1").querySelector("p.spec-src"),
      `${lang} form`,
    );
  }
  // A language switch: the view's lines follow; so do the form's.
  const w = await openSpec(t, { bodies: [b], lang: "ru" });
  await w.switchLang("en");
  assert.deepEqual(seen(w), expected("en"));
  const form = await w.edit();
  await w.switchLang("kk");
  assert.deepEqual(
    links(itemOf(form, "goals", "G2").querySelector("p.spec-src")),
    expected("kk").G2,
  );
});

test("SP-18 the reason field after the last section has the same gap from the field above as every other label (decisions/0146 Addition 19, 08c N-5): `.spec-fs + .spec-fld` is in the rule of `.spec-fld + .spec-fld` (margin-top 8 px), and in the form the reason's .spec-fld follows the last section's fieldset.spec-fs at once", async (t) => {
  const css = readApp("public/css/site.css").toString("utf8");
  const rule = /(?:^|\n)((?:[^{}\n]+,\n)*[^{}\n]+) \{([^}]*)\}/g;
  /** @type {string[] | null} */
  let selectors = null;
  /** @type {string} */
  let declarations = "";
  for (const m of css.matchAll(rule)) {
    const list = m[1].split(",\n").map((s) => s.trim());
    if (list.includes(".spec-fld + .spec-fld")) {
      selectors = list;
      declarations = m[2];
    }
  }
  assert.ok(selectors, "the rule of the gap between fields");
  assert.ok(selectors.includes(".spec-fs + .spec-fld"), selectors.join());
  assert.match(declarations, /(?:^|\n)\s*margin-top: 8px;/);
  const w = await openSpec(t, { bodies: [body()], lang: "ru" });
  const form = await w.edit();
  const box = w.byId("spec-reason").parentElement;
  const kids = form.children;
  const at = kids.indexOf(box);
  assert.equal(box.classList.contains("spec-fld"), true);
  assert.ok(at > 0, "the reason's box in the form");
  assert.equal(kids[at - 1].localName, "fieldset");
  assert.equal(kids[at - 1].classList.contains("spec-fs"), true);
  assert.equal(
    kids[at - 1].getAttribute("data-section"),
    "acceptance_criteria",
  );
});
