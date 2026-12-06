import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SPEC_BODY,
  SPEC_LIMITS,
  draftContext,
  textsOf,
  validateSpec,
} from "../../public/shared/spec/schema.js";
import {
  addSigns,
  baseBody,
  baseContext,
  ownBytes,
  smallBody,
  smallContext,
  textSlots,
  textTotal,
} from "../fixtures/spec.js";

// REQ-123 criterion 2 (the code design M3IV, 4.5.3; 7.2 c2 SS-1, SS-2) and decisions/0146 Addition 4: the one
// validator of a ТЗ body on a literal table of good and bad bodies, each bad one refused by its own rule and its path
// (both literals of this test), with a reference context (the project's) and without one (the build payload's mode).
// Every bad body has a fixed twin that is accepted. The bodies are built in fixtures/spec.js; the expected answers are
// written here.

const EMOJI = "\u{1F600}";

/**
 * The table of SS-1: the label, a change of smallBody, the finding with the context, the fixed twin.
 * @type {Array<[string, (b: any) => void, { path: string, rule: string }, (b: any) => void]>}
 */
const TABLE = [
  [
    "a goal with no source",
    (b) => (b.goals[0].source_refs = []),
    { path: "$.goals[0].source_refs", rule: "source" },
    (b) => (b.goals[0].source_refs = ["assumption:A1"]),
  ],
  [
    "a role with no source",
    (b) => (b.users_roles[0].source_refs = []),
    { path: "$.users_roles[0].source_refs", rule: "source" },
    (b) => (b.users_roles[0].source_refs = ["turn:3"]),
  ],
  [
    "a feature with no source",
    (b) => (b.features[1].source_refs = []),
    { path: "$.features[1].source_refs", rule: "source" },
    (b) => (b.features[1].source_refs = ["idea:v2"]),
  ],
  [
    "a screen with no source",
    (b) => (b.screens[0].source_refs = []),
    { path: "$.screens[0].source_refs", rule: "source" },
    (b) => (b.screens[0].source_refs = ["assumption:A1"]),
  ],
  [
    "a constraint with no source",
    (b) => (b.constraints[1].source_refs = []),
    { path: "$.constraints[1].source_refs", rule: "source" },
    (b) => (b.constraints[1].source_refs = ["idea:v1"]),
  ],
  [
    "turn:9 while the answer turns are 1-3",
    (b) => (b.features[0].source_refs = ["idea:v1", "turn:9"]),
    { path: "$.features[0].source_refs[1]", rule: "ref" },
    (b) => (b.features[0].source_refs = ["idea:v1", "turn:3"]),
  ],
  [
    "idea:v4 while the newest idea version is 2",
    (b) => (b.goals[0].source_refs = ["idea:v4"]),
    { path: "$.goals[0].source_refs[0]", rule: "ref" },
    (b) => (b.goals[0].source_refs = ["idea:v2"]),
  ],
  [
    "edit:v3 in the edit that makes version 2",
    (b) => (b.screens[0].source_refs = ["edit:v3"]),
    { path: "$.screens[0].source_refs[0]", rule: "ref" },
    (b) => (b.screens[0].source_refs = ["edit:v2"]),
  ],
  [
    "assumption:A7 with no item A7",
    (b) => (b.constraints[0].source_refs = ["idea:v1", "assumption:A7"]),
    { path: "$.constraints[0].source_refs[1]", rule: "ref" },
    (b) => {
      b.constraints[0].source_refs = ["idea:v1", "assumption:A7"];
      b.assumptions.push({ id: "A7", text: "Седьмое", why: "Нужно" });
    },
  ],
  [
    "two features with the id F1",
    (b) => (b.features[1].id = "F1"),
    { path: "$.features[1].id", rule: "duplicate_id" },
    (b) => (b.features[1].id = "F3"),
  ],
  [
    "an unknown key",
    (b) => (b.colour = "red"),
    { path: "$.colour", rule: "unknown_key" },
    () => {},
  ],
  [
    "a text holding U+200B",
    (b) => (b.users_roles[0].needs = "Видеть​меню"),
    { path: "$.users_roles[0].needs", rule: "sign" },
    (b) => (b.users_roles[0].needs = "Видеть меню"),
  ],
  [
    "a build profile server",
    (b) => (b.build_profile.kind = "server"),
    { path: "$.build_profile.kind", rule: "value" },
    () => {},
  ],
  [
    "a feature description of 801 code points",
    (b) => (b.features[0].description = "я".repeat(801)),
    { path: "$.features[0].description", rule: "length" },
    (b) => (b.features[0].description = "я".repeat(800)),
  ],
  [
    "26 features",
    (b) => {
      for (let i = 3; i <= 26; i += 1)
        b.features.push({ ...b.features[1], id: `F${i}` });
    },
    { path: "$.features", rule: "count" },
    (b) => {
      for (let i = 3; i <= 25; i += 1)
        b.features.push({ ...b.features[1], id: `F${i}` });
    },
  ],
  [
    "a body of another language than the project's",
    (b) => (b.language = "en"),
    { path: "$.language", rule: "language" },
    () => {},
  ],
  [
    "no goal at all",
    (b) => (b.goals = []),
    { path: "$.goals", rule: "count" },
    (b) => (b.goals = [b.goals[0]]),
  ],
  [
    "a data item with no field",
    (b) => (b.data[0].fields = []),
    { path: "$.data[0].fields", rule: "count" },
    (b) => (b.data[0].fields = ["Название"]),
  ],
  [
    "a ref of a wrong form",
    (b) => (b.goals[0].source_refs = ["turn:x"]),
    { path: "$.goals[0].source_refs[0]", rule: "form" },
    (b) => (b.goals[0].source_refs = ["turn:1"]),
  ],
  [
    "the same ref twice in one item",
    (b) => (b.goals[0].source_refs = ["idea:v1", "idea:v1"]),
    { path: "$.goals[0].source_refs", rule: "distinct" },
    (b) => (b.goals[0].source_refs = ["idea:v1", "idea:v2"]),
  ],
  [
    "an id of a wrong form",
    (b) => (b.screens[0].id = "S0"),
    { path: "$.screens[0].id", rule: "form" },
    (b) => (b.screens[0].id = "S9"),
  ],
];

/**
 * The base body (every list at its largest count) whose texts are filled with U+1F600 in the order of the sections
 * and then a few letters `a`, to exactly 56 001 canonical bytes (refused by the size rule, which runs first; cut
 * back by one letter it is 56 000 bytes and renders far below the bound).
 */
function oversize() {
  const b = baseBody("ru");
  let room = 56001 - ownBytes(b);
  for (const s of textSlots(b)) {
    const k = Math.min(s.max - [...s.get()].length, Math.floor((room - 1) / 4));
    if (k <= 0) break;
    s.set(s.get() + EMOJI.repeat(k));
    room -= 4 * k;
  }
  addSigns(b, room);
  return b;
}

test("SS-1 validateSpec with the project's context: every bad body of the literal table is refused by its own rule and path, and its fixed twin is accepted (edit:v2 in the edit that makes version 2 included); 56 001 bytes by size first; 40 001 total by total", () => {
  const ctx = smallContext();
  assert.equal(validateSpec(smallBody(), ctx), null);
  for (const [label, breakIt, finding, fixIt] of TABLE) {
    const bad = smallBody();
    breakIt(bad);
    assert.deepEqual(validateSpec(bad, ctx), finding, label);
    const twin = smallBody();
    fixIt(twin);
    assert.equal(validateSpec(twin, ctx), null, `${label} (fixed)`);
  }
  // The size rule runs first: 56 001 canonical bytes, also with an unknown key beside it.
  const bctx = baseContext("ru");
  const big = oversize();
  assert.equal(ownBytes(big), 56001);
  assert.deepEqual(validateSpec(big, bctx), { path: "$", rule: "size" });
  const bigAndUnknown = { ...big, colour: "r" };
  assert.deepEqual(validateSpec(bigAndUnknown, bctx), {
    path: "$",
    rule: "size",
  });
  // Cut back to 56 000 bytes (one letter less) it is accepted.
  const cut = oversize();
  const slot = textSlots(cut).findLast(
    (s) => s.get().endsWith("a") && s.get().length > 1,
  );
  assert.ok(slot);
  slot.set(slot.get().slice(0, -1));
  assert.equal(ownBytes(cut), 56000);
  assert.equal(validateSpec(cut, bctx), null);
  // The total: every text, count and the canonical size within its limit, the texts 40 001 code points.
  const base = baseBody("ru");
  assert.equal(validateSpec(base, bctx), null);
  const total = addSigns(baseBody("ru"), 40001 - textTotal(base));
  assert.equal(textTotal(total), 40001);
  assert.ok(ownBytes(total) <= 56000, `${ownBytes(total)}`);
  assert.deepEqual(validateSpec(total, bctx), { path: "$", rule: "total" });
  // Cut back to 40 000 code points the total rule passes (the render rule then decides, SR-2).
  const fits = addSigns(baseBody("ru"), 40000 - textTotal(base));
  assert.notEqual(validateSpec(fits, bctx)?.rule, "total");
  // Plain wrong types.
  for (const v of [null, [], "body", 5])
    assert.deepEqual(validateSpec(v, ctx), { path: "$", rule: "type" });
});

test("SS-2 validateSpec without a context (the build payload's mode) accepts turn:9 and idea:v4 and still refuses a ref of a wrong form, assumption:A7 with no item A7 and every other bad body of the table", () => {
  const free = (/** @type {(b: any) => void} */ f) => {
    const b = smallBody();
    f(b);
    return validateSpec(b, null);
  };
  assert.equal(
    free(() => {}),
    null,
  );
  assert.equal(
    free((b) => (b.features[0].source_refs = ["idea:v1", "turn:9"])),
    null,
  );
  assert.equal(
    free((b) => (b.goals[0].source_refs = ["idea:v4"])),
    null,
  );
  assert.equal(
    free((b) => (b.screens[0].source_refs = ["edit:v3"])),
    null,
  );
  assert.equal(
    free((b) => (b.language = "en")),
    null,
  );
  for (const [label, breakIt, finding] of TABLE) {
    if (
      [
        "turn:9 while the answer turns are 1-3",
        "idea:v4 while the newest idea version is 2",
        "edit:v3 in the edit that makes version 2",
        "a body of another language than the project's",
      ].includes(label)
    )
      continue;
    assert.deepEqual(free(breakIt), finding, label);
  }
  assert.deepEqual(validateSpec(oversize(), null), { path: "$", rule: "size" });
});

test("SS-3 SPEC_BODY, draftContext, textsOf and the limits: the registry's shape runs the whole validator with no context under the caller's path; the context of a spec_draft payload is its language, its idea version and its answer turns, version 1 by the AI; a body with no canonical form is a wrong type (decisions/0146 Addition 4)", () => {
  assert.equal(SPEC_BODY.type, "custom");
  const check = /** @type {any} */ (SPEC_BODY).check;
  const bad = smallBody();
  bad.goals[0].source_refs = [];
  assert.deepEqual(check(bad, "$"), {
    path: "$.goals[0].source_refs",
    rule: "source",
  });
  assert.deepEqual(check(bad, "$.result"), {
    path: "$.result.goals[0].source_refs",
    rule: "source",
  });
  assert.equal(check(smallBody(), "$"), null);
  assert.deepEqual(
    draftContext({
      language: "en",
      idea: { version: 3, text: "x" },
      quick_facts: { what: "site", whom: "customers", lang: "en" },
      transcript: [
        { turn: 1, question: "q", options: ["a", "b"], answer: "a" },
        { turn: 2, question: "q", options: ["a", "b"], answer: "b" },
      ],
      build_profile: "static-web",
    }),
    {
      language: "en",
      ideaVersions: [3],
      answerTurns: [1, 2],
      editVersions: [],
      making: { version: 1, byEdit: false },
    },
  );
  // The texts in the order of the sections (the same order as the slots of the fixture).
  const b = baseBody("en");
  assert.equal(textsOf(b).length, 532);
  textSlots(b).forEach((s, i) => s.set(`t${i}`));
  assert.deepEqual(
    textsOf(b),
    textSlots(b).map((s) => s.get()),
  );
  // The limits of the code design, literal.
  assert.equal(SPEC_LIMITS.canonicalBytes, 56000);
  assert.equal(SPEC_LIMITS.totalText, 40000);
  assert.equal(SPEC_LIMITS.render, 40000);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(SPEC_LIMITS.counts).map(([k, v]) => [k, [...v]]),
    ),
    {
      goals: [1, 8],
      users_roles: [1, 6],
      features: [1, 25],
      screens: [1, 12],
      data: [0, 8],
      constraints: [0, 12],
      out_of_scope: [0, 12],
      assumptions: [0, 12],
      open_questions: [0, 8],
      acceptance_criteria: [0, 15],
    },
  );
  assert.ok(Object.isFrozen(SPEC_LIMITS));
  // A value JSON cannot write gives the body no canonical form: a wrong type at $.
  for (const v of [undefined, () => 1, Symbol("s"), Number.NaN, 1n]) {
    const x = /** @type {any} */ (smallBody());
    x.summary = v;
    assert.deepEqual(validateSpec(x, smallContext()), {
      path: "$",
      rule: "type",
    });
  }
});
