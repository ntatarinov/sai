import assert from "node:assert/strict";
import { test } from "node:test";
import { diffSpecs } from "../../public/shared/spec/diff.js";
import { pageWorld } from "../fixtures/minidom.js";
import { smallBody } from "../fixtures/spec.js";

// REQ-123 criterion 6 (the code design M3IV, 4.5.5; 7.2 c6 SD-1): the difference of two ТЗ bodies, compared with the
// literal list of changes of this test: by section in body order, then by id in number order; items by id (never by
// position); a modified item names its changed fields sorted, with before and after; the lists of texts as
// multisets; equal bodies, and bodies that differ only in order, give [].

test("SD-1 diffSpecs: a modified title with before and after, an added S2, a removed C2, a modified feature with its changed fields sorted, the changed out-of-scope list, and nothing else; equal and reordered bodies give []", () => {
  const from = smallBody();
  const to = smallBody();
  to.title = "Сайт кофейни у дома";
  to.screens.push({
    id: "S2",
    title: "Контакты",
    purpose: "Как связаться",
    elements: [],
    source_refs: ["edit:v2"],
  });
  to.constraints = to.constraints.filter((c) => c.id !== "C2");
  to.features[0].title = "Меню и цены";
  to.features[0].source_refs = ["idea:v1", "turn:1", "edit:v2"];
  to.out_of_scope = ["Доставка", "Оплата"];
  assert.deepEqual(diffSpecs(from, to), [
    {
      section: "$",
      id: "title",
      change: "modified",
      fields: [
        { name: "title", before: "Сайт кофейни", after: "Сайт кофейни у дома" },
      ],
    },
    {
      section: "features",
      id: "F1",
      change: "modified",
      fields: [
        {
          name: "source_refs",
          before: ["idea:v1", "turn:1"],
          after: ["idea:v1", "turn:1", "edit:v2"],
        },
        { name: "title", before: "Меню", after: "Меню и цены" },
      ],
    },
    { section: "screens", id: "S2", change: "added" },
    { section: "constraints", id: "C2", change: "removed" },
    {
      section: "out_of_scope",
      id: "out_of_scope",
      change: "modified",
      fields: [
        {
          name: "out_of_scope",
          before: ["Доставка"],
          after: ["Доставка", "Оплата"],
        },
      ],
    },
  ]);
  // Equal bodies.
  assert.deepEqual(diffSpecs(smallBody(), smallBody()), []);
  // Reordered items, keys and list entries are no change.
  const a = smallBody();
  a.out_of_scope = ["Доставка", "Оплата"];
  a.acceptance_criteria = ["Первый", "Второй"];
  const b = smallBody();
  b.out_of_scope = ["Оплата", "Доставка"];
  b.acceptance_criteria = ["Второй", "Первый"];
  b.features.reverse();
  b.goals.reverse();
  b.goals = b.goals.map((g) => ({
    source_refs: g.source_refs,
    text: g.text,
    id: g.id,
  }));
  assert.deepEqual(diffSpecs(a, b), []);
  // Ids in number order (F10 after F9), sections in body order (the summary before goals).
  const c = smallBody();
  const d = smallBody();
  d.summary = "Другое";
  d.goals.push({ id: "G10", text: "Десятая", source_refs: ["idea:v1"] });
  d.goals.push({ id: "G9", text: "Девятая", source_refs: ["idea:v1"] });
  d.acceptance_criteria = [];
  assert.deepEqual(
    diffSpecs(c, d).map((x) => `${x.section}/${x.id}/${x.change}`),
    [
      "$/summary/modified",
      "goals/G9/added",
      "goals/G10/added",
      "acceptance_criteria/acceptance_criteria/modified",
    ],
  );
});

// The comparison page (decisions/0146 Addition 10, step 06i): the real page script js/pages/spec-diff.js on the DOM
// model of fixtures/minidom.js; the field names and the source words it should show are this test's own literals.

const PID = "11111111-2222-4333-8444-555555555555";

/**
 * The real comparison page of versions 1 and 2 holding `from` and `to`, the API answering `items` as the list of
 * changes (by default diffSpecs of the two, as the route answers it).
 * @param {import("node:test").TestContext} t
 * @param {any} from @param {any} to @param {any[]} [items] @param {string} [lang]
 */
async function comparison(
  t,
  from,
  to,
  items = diffSpecs(from, to),
  lang = "ru",
) {
  const w = await pageWorld(t, "js/pages/spec-diff.js", {
    search: `?id=${PID}&from=1&to=2`,
    lang,
    api: async (method, p) => {
      const base = `/api/projects/${PID}/specs`;
      if (method === "GET" && p === `${base}/2/diff/1`)
        return { ok: true, status: 200, body: { reason: "Уточнили", items } };
      if (method === "GET" && p === `${base}/1`)
        return { ok: true, status: 200, body: { body: from } };
      if (method === "GET" && p === `${base}/2`)
        return { ok: true, status: 200, body: { body: to } };
      return { ok: false, status: 404, code: "not_found" };
    },
  });
  const list = w.doc.getElementById("diff-list");
  return {
    w,
    /** Each card: the name of its item and the names of its changed fields in the order shown. */
    cards: () =>
      list.children.map((/** @type {any} */ li) => [
        li.querySelector(".dcard-h .dname").textContent,
        li
          .querySelectorAll(".dba")
          .map((/** @type {any} */ d) => d.children[0].textContent),
      ]),
    list,
  };
}

test("SD-2 the comparison page shows the change of the sources that an edit makes by itself inside the item's own card, after the fields the person changed (decisions/0146 Addition 10), and names each item by its section and title, never by its code (Addition 14): an edit of F1's title gives one card «Функция «Меню»» (the earlier title) with «Название», then «Откуда взято» (the route lists source_refs first), «было»/«стало» of the sources in words; wherever source_refs stands in the list it comes last, the other fields keep their order, a card of the sources alone shows them alone; also in en", async (t) => {
  const from = smallBody();
  const to = smallBody();
  to.features[0].title = "Онлайн-меню";
  to.features[0].source_refs = ["idea:v1", "turn:1", "edit:v2"];
  // The route's list names the fields sorted: the sources before the title.
  const items = diffSpecs(from, to);
  assert.deepEqual(
    items.map((/** @type {any} */ x) => [
      x.id,
      x.fields.map((/** @type {any} */ f) => f.name),
    ]),
    [["F1", ["source_refs", "title"]]],
  );
  const c = await comparison(t, from, to);
  assert.deepEqual(c.cards(), [
    ["Функция «Меню»", ["Название", "Откуда взято"]],
  ]);
  const parts = c.list
    .querySelectorAll(".dba")
    .map((/** @type {any} */ d) =>
      d.querySelectorAll("p.pre").map((/** @type {any} */ p) => p.textContent),
    );
  assert.deepEqual(parts, [
    ["Меню", "Онлайн-меню"],
    [
      "из вашей идеи, версия 1; из ответа на вопрос 1",
      "из вашей идеи, версия 1; из ответа на вопрос 1; из вашей правки, версия 2",
    ],
  ]);
  // Wherever the sources stand in the list, they come last; the other fields keep the list's order.
  const field = (/** @type {string} */ name) => ({
    name,
    before: "a",
    after: "b",
  });
  const sources = {
    name: "source_refs",
    before: ["idea:v1"],
    after: ["edit:v2"],
  };
  const hand = [
    {
      section: "features",
      id: "F1",
      change: "modified",
      fields: [sources, field("title"), field("description")],
    },
    {
      section: "features",
      id: "F2",
      change: "modified",
      fields: [field("title"), sources, field("description")],
    },
    {
      section: "goals",
      id: "G1",
      change: "modified",
      fields: [field("text"), sources],
    },
    { section: "screens", id: "S1", change: "modified", fields: [sources] },
    {
      section: "screens",
      id: "S2",
      change: "modified",
      fields: [field("purpose"), field("title")],
    },
  ];
  const ru = await comparison(t, from, to, hand);
  assert.deepEqual(ru.cards(), [
    ["Функция «Меню»", ["Название", "Описание", "Откуда взято"]],
    ["Функция «Карта»", ["Название", "Описание", "Откуда взято"]],
    ["Цель «Гости находят меню»", ["Текст", "Откуда взято"]],
    ["Экран «Главная»", ["Откуда взято"]],
    ["Экраны", ["Зачем нужен", "Название"]],
  ]);
  const en = await comparison(t, from, to, hand, "en");
  assert.deepEqual(en.cards(), [
    ["Feature “Меню”", ["Title", "Description", "Sources"]],
    ["Feature “Карта”", ["Title", "Description", "Sources"]],
    ["Goal “Гости находят меню”", ["Text", "Sources"]],
    ["Screen “Главная”", ["Sources"]],
    ["Screens", ["What it is for", "Title"]],
  ]);
});
