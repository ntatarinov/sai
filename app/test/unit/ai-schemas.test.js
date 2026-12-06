import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND_NAMES } from "../../public/shared/ai/limits.js";
import {
  KINDS,
  apiSchema,
  resultFinding,
  isKind,
  validatePayload,
  validateResult,
} from "../../public/shared/ai/schemas.js";
import { spendEntryRule } from "../../public/shared/ai/spend.js";
import { smallBody } from "../fixtures/spec.js";

// REQ-118 criterion 8 (the code design M2WORK, 4.7, F14; 7.1 c8 AIS-1…AIS-3) and the one spend-entry rule of
// public/shared/ai/spend.js (the row REVIEWER 5 of «Changes after the reviews (step 05a)» and the row «the storable
// value of an entry» of «Changes after the re-checks (step 05b)»): the registry of the kinds, the validators on a
// literal table of good and bad values written here (the expected answer is the test's own: accepted or not, and
// the name of the broken rule where the design names it), the JSON Schema of the structured answer, and the
// spend entry.

const good = () => ({
  language: "ru",
  idea: "A delivery service of flowers",
  quick_facts: { what: "site", whom: "customers", lang: "ru" },
  transcript: [
    {
      question: "Who orders?",
      options: ["Shops", "Families"],
      answer: "Families",
    },
  ],
  question_count: 1,
});

test("AIS-1 KINDS holds exactly interview_turn and spec_draft, frozen, interview_turn with a lease of 60 s, 3 attempts and a cap of 1.5 and spec_draft with a lease of 60 s, 3 attempts and a cap of 1; every kind name is one of KIND_NAMES", () => {
  assert.deepEqual(Object.keys(KINDS), ["interview_turn", "spec_draft"]);
  assert.ok(Object.isFrozen(KINDS));
  assert.ok(Object.isFrozen(KINDS.interview_turn));
  assert.ok(Object.isFrozen(KINDS.spec_draft));
  assert.equal(KINDS.interview_turn.leaseMs, 60000);
  assert.equal(KINDS.interview_turn.maxAttempts, 3);
  assert.equal(KINDS.interview_turn.capUsd, 1.5);
  assert.equal(KINDS.spec_draft.leaseMs, 60000);
  assert.equal(KINDS.spec_draft.maxAttempts, 3);
  assert.equal(KINDS.spec_draft.capUsd, 1);
  for (const k of Object.keys(KINDS)) assert.ok(KIND_NAMES.includes(k), k);
  assert.deepEqual(
    [...KIND_NAMES],
    ["interview_turn", "spec_draft", "spec_revise", "build"],
  );
  for (const k of ["spec_revise", "build", "", "toString", "__proto__"])
    assert.equal(isKind(k), false, k);
  assert.equal(isKind("interview_turn"), true);
  assert.equal(isKind("spec_draft"), true);
  // A kind outside the registry is refused by both validators as a kind.
  assert.deepEqual(validatePayload("build", {}), { path: "$", rule: "kind" });
  assert.deepEqual(validatePayload("spec_revise", {}), {
    path: "$",
    rule: "kind",
  });
  assert.deepEqual(validateResult("toString", {}), { path: "$", rule: "kind" });
});

test("AIS-2 validatePayload and validateResult on a literal table of good and bad values", () => {
  const p = good();
  /** @type {Array<[string, unknown, string | null]>} the label, the payload, the broken rule or null */
  const payloads = [
    ["good", p, null],
    [
      "no transcript, count 0",
      { ...p, transcript: [], question_count: 0 },
      null,
    ],
    [
      "language en",
      { ...p, language: "en", quick_facts: { ...p.quick_facts, lang: "en" } },
      null,
    ],
    ["idea of 8000 code points", { ...p, idea: "я".repeat(8000) }, null],
    [
      "20 turns",
      { ...p, transcript: Array(20).fill(p.transcript[0]), question_count: 20 },
      null,
    ],
    [
      "4 options",
      {
        ...p,
        transcript: [{ ...p.transcript[0], options: ["a", "b", "c", "d"] }],
      },
      null,
    ],
    ["language kk", { ...p, language: "kk" }, "value"],
    ["idea of 8001 code points", { ...p, idea: "я".repeat(8001) }, "length"],
    ["an empty idea", { ...p, idea: "" }, "length"],
    ["an idea of spaces", { ...p, idea: "   " }, "length"],
    ["an idea with a control sign", { ...p, idea: "a\u0007b" }, "sign"],
    ["an idea with an invisible sign", { ...p, idea: "a​b" }, "sign"],
    ["an unknown key", { ...p, extra: 1 }, "unknown_key"],
    ["a missing key", { ...p, question_count: undefined }, "missing_key"],
    [
      "21 turns",
      { ...p, transcript: Array(21).fill(p.transcript[0]) },
      "count",
    ],
    [
      "1 option",
      { ...p, transcript: [{ ...p.transcript[0], options: ["a"] }] },
      "count",
    ],
    [
      "5 options",
      {
        ...p,
        transcript: [
          { ...p.transcript[0], options: ["a", "b", "c", "d", "e"] },
        ],
      },
      "count",
    ],
    [
      "a question of 301",
      { ...p, transcript: [{ ...p.transcript[0], question: "я".repeat(301) }] },
      "length",
    ],
    [
      "an option of 81",
      {
        ...p,
        transcript: [{ ...p.transcript[0], options: ["я".repeat(81), "b"] }],
      },
      "length",
    ],
    [
      "an answer of 2001",
      { ...p, transcript: [{ ...p.transcript[0], answer: "я".repeat(2001) }] },
      "length",
    ],
    ["count 21", { ...p, question_count: 21 }, "range"],
    ["count -1", { ...p, question_count: -1 }, "range"],
    ["count 1.5", { ...p, question_count: 1.5 }, "type"],
    ["count as a text", { ...p, question_count: "1" }, "type"],
    [
      "an unknown what",
      { ...p, quick_facts: { ...p.quick_facts, what: "rocket" } },
      "value",
    ],
    [
      "an unknown whom",
      { ...p, quick_facts: { ...p.quick_facts, whom: "aliens" } },
      "value",
    ],
    [
      "quick facts with a key more",
      { ...p, quick_facts: { ...p.quick_facts, when: "now" } },
      "unknown_key",
    ],
    ["a transcript that is an object", { ...p, transcript: {} }, "type"],
    ["an array", [p], "type"],
    ["null", null, "type"],
  ];
  for (const [label, value, rule] of payloads) {
    const v = JSON.parse(JSON.stringify(value));
    const f = validatePayload("interview_turn", v);
    if (rule === null) assert.equal(f, null, label);
    else assert.equal(f?.rule, rule, `${label}: ${JSON.stringify(f)}`);
  }
  /** @type {Array<[string, unknown, string | null]>} */
  const results = [
    [
      "a question with 2 options",
      { kind: "question", text: "Who?", options: ["a", "b"] },
      null,
    ],
    [
      "a question with 4 options",
      { kind: "question", text: "Who?", options: ["a", "b", "c", "d"] },
      null,
    ],
    [
      "a text of 300",
      { kind: "question", text: "я".repeat(300), options: ["a", "b"] },
      null,
    ],
    [
      "an option of 80",
      { kind: "question", text: "Who?", options: ["я".repeat(80), "b"] },
      null,
    ],
    ["done", { kind: "done" }, null],
    ["1 option", { kind: "question", text: "Who?", options: ["a"] }, "count"],
    [
      "5 options",
      { kind: "question", text: "Who?", options: ["a", "b", "c", "d", "e"] },
      "count",
    ],
    [
      "two equal options",
      { kind: "question", text: "Who?", options: ["a", "a"] },
      "distinct",
    ],
    [
      "a text of 301",
      { kind: "question", text: "я".repeat(301), options: ["a", "b"] },
      "length",
    ],
    [
      "an option of 81",
      { kind: "question", text: "Who?", options: ["я".repeat(81), "b"] },
      "length",
    ],
    [
      "a control sign",
      { kind: "question", text: "Who\u0007?", options: ["a", "b"] },
      "sign",
    ],
    [
      "an invisible sign",
      { kind: "question", text: "Who?", options: ["a​", "b"] },
      "sign",
    ],
    ["no text", { kind: "question", options: ["a", "b"] }, "missing_key"],
    [
      "a key more",
      { kind: "question", text: "Who?", options: ["a", "b"], why: "x" },
      "unknown_key",
    ],
    ["done with a text", { kind: "done", text: "x" }, "unknown_key"],
    ["no kind", { text: "Who?", options: ["a", "b"] }, "missing_key"],
    ["an unknown kind", { kind: "maybe" }, "value"],
    ["a kind that is a number", { kind: 1 }, "type"],
    ["an array", [], "type"],
    ["a text", "done", "type"],
  ];
  for (const [label, value, rule] of results) {
    const f = validateResult("interview_turn", value);
    if (rule === null) assert.equal(f, null, label);
    else assert.equal(f?.rule, rule, `${label}: ${JSON.stringify(f)}`);
  }
});

test("AIS-3 apiSchema has additionalProperties false on every object, requires every key, and uses no keyword outside the supported subset; an unknown kind throws", () => {
  const schema = apiSchema("interview_turn");
  const allowed = new Set([
    "type",
    "enum",
    "properties",
    "required",
    "items",
    "anyOf",
    "additionalProperties",
  ]);
  let objects = 0;
  /** @param {any} s @param {string} at */
  const walk = (s, at) => {
    assert.ok(s !== null && typeof s === "object" && !Array.isArray(s), at);
    for (const k of Object.keys(s)) assert.ok(allowed.has(k), `${at}: ${k}`);
    if (s.type === "object") {
      objects += 1;
      assert.equal(s.additionalProperties, false, at);
      assert.deepEqual(
        [...s.required].sort(),
        Object.keys(s.properties).sort(),
        at,
      );
      for (const [k, v] of Object.entries(s.properties)) walk(v, `${at}.${k}`);
    }
    if (s.items) walk(s.items, `${at}[]`);
    if (s.anyOf)
      s.anyOf.forEach((/** @type {any} */ x, /** @type {number} */ i) =>
        walk(x, `${at}|${i}`),
      );
  };
  walk(schema, "$");
  assert.ok(objects >= 2, `${objects} objects`);
  // The ТЗ body of spec_draft is walked by the same rules (its bool is a JSON boolean).
  const before = objects;
  const spec = apiSchema("spec_draft");
  walk(spec, "spec_draft");
  assert.ok(objects - before >= 10, `${objects - before} objects`);
  assert.deepEqual(spec.properties.open_questions.items.properties.blocking, {
    type: "boolean",
  });
  assert.deepEqual(Object.keys(spec.properties), [
    "title",
    "summary",
    "language",
    "goals",
    "users_roles",
    "features",
    "screens",
    "data",
    "constraints",
    "out_of_scope",
    "assumptions",
    "open_questions",
    "acceptance_criteria",
    "build_profile",
  ]);
  assert.ok(!/https?:|\$schema|\$id/.test(JSON.stringify(spec)));
  // The two variants of the result: a question and done, each naming its kind.
  assert.deepEqual(
    schema.anyOf.map((/** @type {any} */ v) => v.properties.kind.enum),
    [["question"], ["done"]],
  );
  // No address and no schema identifier in the schema (check-public reads the served file).
  assert.ok(!/https?:|\$schema|\$id/.test(JSON.stringify(schema)));
  for (const k of ["build", "spec_revise", "nonsense"])
    assert.throws(() => apiSchema(k), RangeError, k);
});

test("AIS-4 spendEntryRule on a literal table of good and bad entries: the rule each bad entry breaks", () => {
  const api = {
    ref: "msg:abc_1.2-3",
    mode: "api",
    model: "claude-sonnet-5-5",
    usd: 0.012345,
    accounted: "reported",
    tokens: { input: 10, output: 5, cache_read: 0, cache_write: 1000000000 },
  };
  const fake = { ...api, mode: "fake", model: "scripted", usd: 0, tokens: {} };
  /** @type {Array<[string, unknown, string, string | null]>} the label, the entry, the worker's mode, the rule */
  const table = [
    ["an api entry", api, "api", null],
    ["the other api model", { ...api, model: "claude-opus-5-5" }, "api", null],
    ["usd 0", { ...api, usd: 0 }, "api", null],
    ["the largest usd", { ...api, usd: 999999.999999 }, "api", null],
    ["assumed", { ...api, accounted: "assumed" }, "api", null],
    ["no tokens counted", { ...api, tokens: {} }, "api", null],
    ["a ref of 80 signs", { ...api, ref: "r".repeat(80) }, "api", null],
    ["a fake entry", fake, "fake", null],
    ["null", null, "api", "entry"],
    ["an array", [api], "api", "entry"],
    ["a text", "entry", "api", "entry"],
    ["a key more", { ...api, note: "x" }, "api", "keys"],
    ["a key less", { ...api, tokens: undefined }, "api", "keys"],
    ["an empty ref", { ...api, ref: "" }, "api", "ref"],
    ["a ref of 81 signs", { ...api, ref: "r".repeat(81) }, "api", "ref"],
    ["a ref with a space", { ...api, ref: "msg 1" }, "api", "ref"],
    ["a ref with a slash", { ...api, ref: "msg/1" }, "api", "ref"],
    ["a ref that is a number", { ...api, ref: 1 }, "api", "ref"],
    ["the mode of another worker", api, "fake", "mode"],
    [
      "a mode outside the two",
      { ...api, mode: "owner-local" },
      "owner-local",
      "model",
    ],
    [
      "a model of the other mode",
      { ...api, model: "scripted" },
      "api",
      "model",
    ],
    ["an unknown model", { ...api, model: "claude-x" }, "api", "model"],
    ["usd -1", { ...api, usd: -1 }, "api", "usd"],
    ["usd as a text", { ...api, usd: "0.1" }, "api", "usd"],
    ["usd with 7 decimals", { ...api, usd: 0.0000001 }, "api", "usd"],
    ["usd 1000000", { ...api, usd: 1000000 }, "api", "usd"],
    ["usd 999999.9999995", { ...api, usd: 999999.9999995 }, "api", "usd"],
    ["usd 1e21", { ...api, usd: 1e21 }, "api", "usd"],
    ["usd Infinity", { ...api, usd: Infinity }, "api", "usd"],
    ["usd NaN", { ...api, usd: NaN }, "api", "usd"],
    ["usd above 0 in mode fake", { ...fake, usd: 0.01 }, "fake", "usd"],
    ["accounted unknown", { ...api, accounted: "guessed" }, "api", "accounted"],
    ["tokens as an array", { ...api, tokens: [1] }, "api", "tokens"],
    ["tokens null", { ...api, tokens: null }, "api", "tokens"],
    [
      "a token key outside the four",
      { ...api, tokens: { reasoning: 1 } },
      "api",
      "tokens",
    ],
    [
      "a token count of a fraction",
      { ...api, tokens: { input: 1.5 } },
      "api",
      "tokens",
    ],
    [
      "a negative token count",
      { ...api, tokens: { input: -1 } },
      "api",
      "tokens",
    ],
    [
      "a token count over the limit",
      { ...api, tokens: { input: 1000000001 } },
      "api",
      "tokens",
    ],
    [
      "a token count as a text",
      { ...api, tokens: { input: "1" } },
      "api",
      "tokens",
    ],
  ];
  for (const [label, value, mode, rule] of table) {
    const v =
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).filter(([, x]) => x !== undefined),
          )
        : value;
    assert.equal(spendEntryRule(v, mode), rule, label);
  }
});

test("AIS-5 resultFinding (the code design M3IV, 4.5.7; decisions/0146 Addition 4): interview_turn by validateResult only; spec_draft by the shape, then the payload's own finding for a payload the registry refuses, then validateSpec with the refs of its payload", () => {
  const draftPayload = {
    language: "ru",
    idea: { version: 1, text: "Сайт кофейни" },
    quick_facts: { what: "site", whom: "customers", lang: "ru" },
    transcript: [
      {
        turn: 1,
        question: "Кто гости?",
        options: ["Соседи", "Туристы"],
        answer: "Соседи",
      },
      {
        turn: 2,
        question: "Нужна карта?",
        options: ["Да", "Нет"],
        answer: "Не знаю",
      },
      { turn: 3, question: "Цены?", options: ["Да", "Нет"], answer: "Да" },
    ],
    build_profile: "static-web",
  };
  const body = smallBody();
  assert.equal(validatePayload("spec_draft", draftPayload), null);
  assert.equal(resultFinding("spec_draft", body, draftPayload), null);
  // The refs of the payload: idea:v2 is not in it (only idea version 1).
  const v2 = smallBody();
  v2.goals[0].source_refs = ["idea:v2"];
  assert.deepEqual(resultFinding("spec_draft", v2, draftPayload), {
    path: "$.goals[0].source_refs[0]",
    rule: "ref",
  });
  // ...while the registry's shape alone (no context) accepts it.
  assert.equal(validateResult("spec_draft", v2), null);
  const t4 = smallBody();
  t4.features[1].source_refs = ["turn:4"];
  assert.deepEqual(resultFinding("spec_draft", t4, draftPayload), {
    path: "$.features[1].source_refs[0]",
    rule: "ref",
  });
  const noSource = smallBody();
  noSource.features[0].source_refs = [];
  assert.deepEqual(resultFinding("spec_draft", noSource, draftPayload), {
    path: "$.features[0].source_refs",
    rule: "source",
  });
  // The shape first: an unknown key under the result's path.
  assert.deepEqual(
    resultFinding("spec_draft", { ...body, colour: 1 }, draftPayload),
    { path: "$.colour", rule: "unknown_key" },
  );
  // A payload the registry refuses: its own finding, no throw.
  assert.deepEqual(
    resultFinding("spec_draft", body, { ...draftPayload, language: "kk" }),
    { path: "$.language", rule: "value" },
  );
  assert.deepEqual(resultFinding("spec_draft", body, null), {
    path: "$",
    rule: "type",
  });
  // interview_turn: the payload plays no part.
  const question = { kind: "question", text: "Кто?", options: ["А", "Б"] };
  assert.equal(resultFinding("interview_turn", question, null), null);
  assert.deepEqual(
    resultFinding("interview_turn", { ...question, options: ["А"] }, null),
    validateResult("interview_turn", { ...question, options: ["А"] }),
  );
  assert.deepEqual(resultFinding("spec_revise", body, draftPayload), {
    path: "$",
    rule: "kind",
  });
});
