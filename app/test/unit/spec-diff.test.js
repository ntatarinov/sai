import assert from "node:assert/strict";
import { test } from "node:test";
import { diffSpecs } from "../../public/shared/spec/diff.js";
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
