import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { OPTIONS } from "../../public/shared/project/quick-facts.js";
import {
  KINDS,
  resultFinding,
  validateResult,
} from "../../public/shared/ai/schemas.js";
import { spendEntryRule } from "../../public/shared/ai/spend.js";
import { WorkerError } from "../../worker/errors.js";
import { checkOutcome } from "../../worker/providers/contract.js";
import {
  getProvider,
  PROVIDER_OF_MODE,
  PROVIDERS,
} from "../../worker/providers/registry.js";
import { APP } from "../fixtures/helpers.js";
import { apiStub } from "../fixtures/worker/api-stub.js";
import {
  JOB_ID,
  PLANTED,
  draftPayloadOf,
  payloadOf,
} from "../fixtures/worker/kit.js";

// REQ-119 criteria 4 and 6 (decisions/0127, audit R-8; the code design M2WORK, 4.10.1, 4.10.7 and 7.2): the
// provider registry of app/worker/providers/registry.js is a frozen lookup with no default; one suite of cases runs
// over every code read from the registry at test time, so a provider added later (claude-cli with R3.3) runs it
// too and needs its row in CONFIGS; the scripted provider answers demo results with zero spend and the test label.

/**
 * The configuration each provider of the registry needs, and the fields it reads (each one missing is refused).
 * A provider without a row here fails WPC-3: the suite must be extended with it.
 * @type {Record<string, { valid: Record<string, unknown>, fields: string[] }>}
 */
const CONFIGS = {
  api: {
    valid: { mode: "api", model: "claude-sonnet-5-5", apiKey: PLANTED.key },
    fields: ["mode", "apiKey", "model"],
  },
  scripted: {
    valid: { mode: "fake", model: null, apiKey: null },
    fields: ["mode"],
  },
};

/**
 * A payload of each kind, and the recorded answer of the Messages API stand-in for it (guard row G27 of the code
 * design M3IV: the recording api-spec-draft.json is an en body citing idea:v1).
 * @type {Record<string, { payload: () => any, answer: string }>}
 */
const PER_KIND = {
  interview_turn: { payload: () => payloadOf("ru"), answer: "question" },
  spec_draft: { payload: () => draftPayloadOf("en"), answer: "spec-draft" },
};

/** The labels of a test answer, the test's own literals (limits.js DEMO_LABEL). */
const LABELS = { ru: "Тестовый ИИ: ", en: "Test AI: " };

const job = (kind, payload = payloadOf("ru"), attempt = 1) => ({
  id: JOB_ID,
  kind,
  org_kind: "owner",
  attempt,
  payload,
});

test("WPC-1 the registry and the map of modes are frozen; the codes are exactly api and scripted, mode api → api and fake → scripted", () => {
  assert.ok(Object.isFrozen(PROVIDERS));
  assert.ok(Object.isFrozen(PROVIDER_OF_MODE));
  assert.deepEqual(Object.keys(PROVIDERS).sort(), ["api", "scripted"]);
  assert.deepEqual({ ...PROVIDER_OF_MODE }, { api: "api", fake: "scripted" });
  for (const [code, p] of Object.entries(PROVIDERS)) {
    assert.equal(p.code, code);
    assert.ok(Object.isFrozen(p), code);
    assert.equal(getProvider(code), p);
  }
  assert.throws(() => {
    /** @type {any} */ (PROVIDERS).extra = PROVIDERS.api;
  }, TypeError);
});

test("WPC-2 getProvider of any other code — claude-cli before R3.3, fake, an empty text, undefined and the names of Object's own members — throws E_PROVIDER, with no default and no fallback", () => {
  for (const code of [
    "claude-cli",
    "fake",
    "",
    undefined,
    null,
    "API",
    " api",
    "constructor",
    "toString",
    "__proto__",
    "hasOwnProperty",
    1,
  ]) {
    assert.throws(
      () => getProvider(code),
      (e) => e instanceof WorkerError && e.code === "E_PROVIDER",
      String(code),
    );
  }
});

test("WPC-3 one suite over every code read from the registry: its kinds are registered kinds, check() refuses a missing config with E_PROVIDER_CONFIG, run() of each kind gives a result the kind's schema accepts and spend entries of the closed shape, and an aborted signal ends run() with no result", async () => {
  const codes = Object.keys(PROVIDERS);
  assert.ok(codes.length >= 2);
  for (const code of codes) {
    const p = PROVIDERS[code];
    const c = CONFIGS[code];
    assert.ok(
      c,
      `${code}: the suite has a configuration row for this provider`,
    );
    assert.ok(p.kinds.length > 0, code);
    for (const k of p.kinds)
      assert.ok(Object.hasOwn(KINDS, k), `${code}: ${k}`);
    assert.ok(["api", "fake"].includes(p.mode), code);
    assert.deepEqual(
      Object.keys(p.capabilities).sort(),
      ["build", "structuredOutput", "tools"],
      code,
    );
    assert.equal(typeof p.capabilities.structuredOutput, "boolean");
    assert.equal(p.capabilities.tools, false);
    assert.equal(p.capabilities.build, false);
    assert.equal(
      p.check(c.valid),
      null,
      `${code}: a full configuration passes`,
    );
    for (const bad of [{}, null, undefined, "x"]) {
      const found = p.check(bad);
      assert.equal(
        found?.code,
        "E_PROVIDER_CONFIG",
        `${code}: ${JSON.stringify(bad)}`,
      );
      assert.equal(typeof found?.field, "string");
    }
    for (const field of c.fields) {
      const lacking = { ...c.valid };
      delete lacking[field];
      assert.deepEqual(
        p.check(lacking),
        { code: "E_PROVIDER_CONFIG", field },
        `${code} without ${field}`,
      );
    }
    for (const kind of p.kinds) {
      const per = PER_KIND[kind];
      assert.ok(per, `${code} ${kind}: the suite has a payload for this kind`);
      const stub = apiStub();
      stub.set(per.answer);
      const outcome = await p.run(job(kind, per.payload()), {
        signal: new AbortController().signal,
        config: /** @type {any} */ (c.valid),
        fetch: stub.fetch,
        clock: Date.now,
      });
      assert.equal(outcome.ok, true, `${code} ${kind}`);
      assert.equal(
        validateResult(kind, outcome.result),
        null,
        `${code} ${kind}: the schema accepts the result`,
      );
      assert.equal(
        resultFinding(kind, outcome.result, per.payload()),
        null,
        `${code} ${kind}: the refs of the payload accept the result`,
      );
      assert.equal(outcome.demo, p.mode === "fake");
      assert.ok(outcome.spend.length >= 1);
      for (const e of outcome.spend)
        assert.equal(
          spendEntryRule(e, p.mode),
          null,
          `${code} ${kind}: ${JSON.stringify(e)}`,
        );
      assert.equal(checkOutcome(kind, outcome, p.mode), null);
      assert.equal(
        checkOutcome(kind, outcome, p.mode, KINDS, per.payload()),
        null,
      );
      assert.equal(stub.foreign(), 0);
      const aborted = new AbortController();
      aborted.abort();
      await assert.rejects(
        p.run(job(kind, per.payload()), {
          signal: aborted.signal,
          config: /** @type {any} */ (c.valid),
          fetch: stub.fetch,
          clock: Date.now,
        }),
        (e) => e instanceof WorkerError && e.code === "E_ABORTED",
        `${code} ${kind}: aborted`,
      );
    }
  }
});

test("WPC-4 the command grep -nE 'if \\(code ===' -r app/worker prints nothing (the registry is a lookup): read over every file of app/worker, with a planted line found", () => {
  const files = fs
    .readdirSync(path.join(APP, "worker"), { recursive: true })
    .map(String)
    .filter((f) => fs.statSync(path.join(APP, "worker", f)).isFile());
  assert.ok(files.length >= 15);
  const pattern = /if \(code ===/;
  const hits = files.flatMap((f) =>
    fs
      .readFileSync(path.join(APP, "worker", f), "utf8")
      .split("\n")
      .flatMap((line, i) => (pattern.test(line) ? [`${f}:${i + 1}`] : [])),
  );
  assert.deepEqual(hits, []);
  assert.ok(
    pattern.test('  if (code === "api") return apiProvider;'),
    "the pattern finds a planted line",
  );
});

test("WPC-5 every result of scripted is marked demo with zero spend, and each of its texts starts with the test label of its language; after its list it answers done", async () => {
  const p = PROVIDERS.scripted;
  const script = JSON.parse(
    fs.readFileSync(
      path.join(
        APP,
        "worker",
        "fixtures",
        "ai",
        "scripted-interview-turn.json",
      ),
      "utf8",
    ),
  );
  assert.deepEqual([...OPTIONS.lang].sort(), Object.keys(LABELS).sort());
  for (const language of OPTIONS.lang) {
    const list = script[language];
    assert.ok(Array.isArray(list) && list.length >= 1, language);
    for (let at = 0; at <= list.length; at += 1) {
      const o = await p.run(job("interview_turn", payloadOf(language, at), 3), {
        signal: new AbortController().signal,
        config: { mode: "fake", model: null, apiKey: null },
        fetch: globalThis.fetch,
        clock: Date.now,
      });
      assert.equal(o.ok, true);
      assert.equal(o.demo, true);
      assert.deepEqual(o.spend, [
        {
          ref: "scripted:3",
          mode: "fake",
          model: "scripted",
          usd: 0,
          accounted: "reported",
          tokens: {},
        },
      ]);
      assert.equal(validateResult("interview_turn", o.result), null);
      if (at === list.length) {
        assert.deepEqual(o.result, { kind: "done" });
        continue;
      }
      assert.equal(o.result.kind, "question");
      assert.equal(o.result.text, `${LABELS[language]}${list[at].text}`);
      assert.deepEqual(
        o.result.options,
        list[at].options.map((x) => `${LABELS[language]}${x}`),
      );
      for (const t of [o.result.text, ...o.result.options])
        assert.ok(t.startsWith(LABELS[language]), t);
    }
  }
  const bad = await p.run(
    job("interview_turn", { ...payloadOf("ru"), extra: 1 }),
    {
      signal: new AbortController().signal,
      config: { mode: "fake", model: null, apiKey: null },
      fetch: globalThis.fetch,
      clock: Date.now,
    },
  );
  assert.deepEqual(bad, { ok: false, category: "invalid_input", spend: [] });
  // A ТЗ draft (the code design M3IV, 4.9.2): the prepared body of its language, every text labelled, every
  // source list idea:v<the payload's idea version> and turn:<its first turn>, demo, one zero spend entry.
  for (const language of OPTIONS.lang) {
    const payload = {
      ...draftPayloadOf(language),
      idea: { version: 3, text: "x" },
    };
    payload.transcript = [
      { turn: 2, question: "q", options: ["a", "b"], answer: "a" },
      { turn: 5, question: "q", options: ["a", "b"], answer: "b" },
    ];
    const d = await p.run(job("spec_draft", payload, 2), {
      signal: new AbortController().signal,
      config: { mode: "fake", model: null, apiKey: null },
      fetch: globalThis.fetch,
      clock: Date.now,
    });
    assert.equal(d.ok, true, language);
    assert.equal(d.demo, true);
    assert.deepEqual(d.spend, [
      {
        ref: "scripted:2",
        mode: "fake",
        model: "scripted",
        usd: 0,
        accounted: "reported",
        tokens: {},
      },
    ]);
    assert.equal(resultFinding("spec_draft", d.result, payload), null);
    assert.equal(d.result.language, language);
    /** @type {string[]} */
    const texts = [];
    /** @type {string[][]} */
    const refs = [];
    const walk = (/** @type {any} */ v, /** @type {string} */ key) => {
      if (key === "source_refs") refs.push(v);
      else if (typeof v === "string") {
        if (!["id", "language", "priority", "storage", "kind"].includes(key))
          texts.push(v);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
      else if (v !== null && typeof v === "object")
        for (const [k, x] of Object.entries(v)) walk(x, k);
    };
    walk(d.result, "");
    assert.ok(texts.length >= 10 && refs.length >= 5, language);
    for (const t of texts) assert.ok(t.startsWith(LABELS[language]), t);
    for (const r of refs) assert.deepEqual(r, ["idea:v3", "turn:2"]);
  }
  const other = await p.run(job("spec_revise"), {
    signal: new AbortController().signal,
    config: { mode: "fake", model: null, apiKey: null },
    fetch: globalThis.fetch,
    clock: Date.now,
  });
  assert.deepEqual(other, { ok: false, category: "invalid_input", spend: [] });
  assert.equal(p.check({ mode: "api" })?.code, "E_PROVIDER_CONFIG");
});

test("WPC-6 the prepared texts of scripted read as one sample (decisions/0146 Additions 14 and 15): the ТЗ of each language has the same shape (sections, ids, priorities, storage, blocking, lengths of every list, sources, build profile), keeps no data anywhere (every entity «не хранится», a static site), and its words are of its language (no Latin letter in ru but in «WhatsApp», no Cyrillic in en); the interview has as many questions in each language, each a question with three different options", () => {
  const read = (/** @type {string} */ name) =>
    JSON.parse(
      fs.readFileSync(path.join(APP, "worker", "fixtures", "ai", name), "utf8"),
    );
  const draft = read("scripted-spec-draft.json");
  const turns = read("scripted-interview-turn.json");
  assert.deepEqual(Object.keys(draft).sort(), ["en", "ru"]);
  assert.deepEqual(Object.keys(turns).sort(), ["en", "ru"]);
  /** The keys whose values are codes, not words (this test's own list). */
  const CODES = ["id", "priority", "storage", "kind", "source_refs"];
  /**
   * The shape of a value: every text replaced by "T", codes, numbers and booleans kept.
   * @param {unknown} value @param {string} key
   * @returns {unknown}
   */
  const shape = (value, key) => {
    if (typeof value === "string") return CODES.includes(key) ? value : "T";
    if (Array.isArray(value)) return value.map((x) => shape(x, key));
    if (value !== null && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, shape(v, k)]),
      );
    return value;
  };
  assert.deepEqual(shape(draft.en, ""), shape(draft.ru, ""));
  assert.deepEqual(shape(turns.en, ""), shape(turns.ru, ""));
  /**
   * Every text of a value with the key it stands under (codes and the language left out).
   * @param {unknown} value @param {string} key
   * @returns {string[]}
   */
  const texts = (value, key) => {
    if (typeof value === "string")
      return CODES.includes(key) || key === "language" ? [] : [value];
    if (Array.isArray(value)) return value.flatMap((x) => texts(x, key));
    if (value !== null && typeof value === "object")
      return Object.entries(value).flatMap(([k, v]) => texts(v, k));
    return [];
  };
  for (const lang of /** @type {const} */ (["ru", "en"])) {
    const body = draft[lang];
    assert.equal(body.language, lang);
    assert.ok(body.data.length >= 1, lang);
    for (const entity of body.data) assert.equal(entity.storage, "none", lang);
    assert.deepEqual(body.build_profile, { kind: "static-web" }, lang);
    const words = [...texts(body, ""), ...texts(turns[lang], "")];
    assert.ok(words.length >= 40, `${lang} ${words.length} texts`);
    for (const w of words)
      if (lang === "ru")
        assert.equal(/[A-Za-z]/.test(w.replaceAll("WhatsApp", "")), false, w);
      else assert.equal(/[\u0400-\u04FF]/.test(w), false, w);
    assert.ok(turns[lang].length >= 3, lang);
    for (const q of turns[lang]) {
      assert.match(q.text, /\?$/, q.text);
      assert.equal(q.options.length, 3, q.text);
      assert.equal(new Set(q.options).size, 3, q.text);
    }
  }
});
