import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { apiSchema } from "../../public/shared/ai/schemas.js";
import { APP } from "../fixtures/helpers.js";
import { apiStub, API_URL, recorded } from "../fixtures/worker/api-stub.js";
import {
  captureStdio,
  JOB_ID,
  PLANTED,
  payloadOf,
} from "../fixtures/worker/kit.js";

// REQ-119 criterion 5 (the code design M2WORK, 4.10.6; decisions/0142 Additions 1, 6 and 7): the api provider of
// app/worker/providers/api.js on recorded answers through an injected fetch (no network, no key but a planted
// test text; any other address fails the test). The prices are the test's own literals (US dollars per million
// tokens), so a changed price table is red. The SDK client is the pinned @anthropic-ai/sdk; its constructor
// options are recorded by a loader hook that hands worker/providers/api.js a subclass of the SDK's client which
// keeps the options it was built with (the subclass changes nothing else).

const SDK_URL = import.meta.resolve("@anthropic-ai/sdk");
const WRAPPER = `data:text/javascript,${encodeURIComponent(
  `import Real from ${JSON.stringify(SDK_URL)};
export * from ${JSON.stringify(SDK_URL)};
export default class Recorded extends Real {
  constructor(options) {
    (globalThis.__saiSdkOptions ??= []).push(options);
    super(options);
  }
}`,
)}`;
register(
  `data:text/javascript,${encodeURIComponent(
    `let wrapper = "";
export async function initialize(data) { wrapper = data.wrapper; }
export async function resolve(specifier, context, next) {
  if (specifier === "@anthropic-ai/sdk" && String(context.parentURL).endsWith("/worker/providers/api.js"))
    return { url: wrapper, shortCircuit: true };
  return next(specifier, context);
}`,
  )}`,
  { data: { wrapper: WRAPPER } },
);
const { apiProvider, SDK_LOGGER } =
  await import("../../worker/providers/api.js");
const { WorkerError } = await import("../../worker/errors.js");

/** The options of every SDK client the provider built. */
const built = () => /** @type {any[]} */ (globalThis.__saiSdkOptions ?? []);

const SONNET = Object.freeze({
  input: 2,
  output: 10,
  cache_write: 2.5,
  cache_read: 0.1,
});
const OPUS = Object.freeze({
  input: 4,
  output: 20,
  cache_write: 5,
  cache_read: 0.2,
});
const config = (model = "claude-sonnet-5-5") =>
  Object.freeze({ mode: "api", model, apiKey: PLANTED.key });
const job = (payload = payloadOf("ru")) => ({
  id: JOB_ID,
  kind: "interview_turn",
  org_kind: "owner",
  attempt: 1,
  payload,
});

/**
 * One run of the provider against the stand-in in `mode`. Answers the outcome, or `{ rejected: code }`.
 * @param {ReturnType<typeof apiStub>} stub
 * @param {any} mode
 * @param {{ model?: string, payload?: object, signal?: AbortSignal }} [o]
 */
async function run(stub, mode, o = {}) {
  stub.set(mode);
  try {
    return await apiProvider.run(job(o.payload), {
      signal: o.signal ?? new AbortController().signal,
      config: config(o.model),
      fetch: stub.fetch,
      clock: Date.now,
    });
  } catch (err) {
    if (err instanceof WorkerError) return { rejected: err.code };
    throw err;
  }
}

/** Captures stdout, stderr and every console method while `fn` runs; under node --test only the runner's own
 * frames to its parent are kept apart (runnerFrames of the kit), in `frames`. */
async function captured(fn) {
  const methods = ["log", "info", "warn", "error", "debug"];
  const saved = methods.map((m) => /** @type {any} */ (console)[m]);
  const consoleCalls = [];
  for (const m of methods)
    /** @type {any} */ (console)[m] = (...args) =>
      consoleCalls.push(
        args
          .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
          .join(" "),
      );
  try {
    const { value, text, frames } = await captureStdio(fn);
    return { value, text, frames, consoleCalls };
  } finally {
    methods.forEach((m, i) => /** @type {any} */ (console[m] = saved[i]));
  }
}

const price = (/** @type {any} */ p, /** @type {any} */ u) =>
  Number(
    (
      (u.input_tokens * p.input +
        u.output_tokens * p.output +
        u.cache_creation_input_tokens * p.cache_write +
        u.cache_read_input_tokens * p.cache_read) /
      1e6
    ).toFixed(6),
  );

/** The text of the customer block of a request, unescaped by the test's own rule. */
const blockOf = (/** @type {string} */ content) => {
  const m =
    /^Language line: [^\n]+\n<customer_data>([\s\S]*)<\/customer_data>$/.exec(
      content,
    );
  assert.ok(m, content.slice(0, 80));
  return JSON.parse(
    m[1]
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&"),
  );
};

test("WPA-1 the request names SAI_MODEL, puts the constant system prompt of the kind first and the customer text only inside <customer_data>, with a planted </customer_data> escaped", async () => {
  const stub = apiStub();
  await run(stub, "question");
  await run(stub, "question", {
    model: "claude-opus-5-5",
    payload: payloadOf("en", 2),
  });
  const [ru, en] = stub.seen;
  const prompt = fs.readFileSync(
    path.join(APP, "worker", "prompts", "interview-turn.md"),
    "utf8",
  );
  assert.equal(ru.body.model, "claude-sonnet-5-5");
  assert.equal(en.body.model, "claude-opus-5-5");
  assert.deepEqual(ru.body.system, [{ type: "text", text: prompt }]);
  assert.deepEqual(en.body.system, [{ type: "text", text: prompt }]);
  assert.ok(!prompt.includes("Planted") && !prompt.includes(PLANTED.email));
  assert.equal(ru.body.messages.length, 1);
  assert.equal(ru.body.messages[0].role, "user");
  const content = ru.body.messages[0].content;
  assert.equal(typeof content, "string");
  assert.ok(
    content.startsWith("Language line: Russian (ru).\n<customer_data>"),
  );
  assert.ok(
    en.body.messages[0].content.startsWith(
      "Language line: English (en).\n<customer_data>",
    ),
  );
  assert.ok(content.endsWith("</customer_data>"));
  assert.equal(
    content.split("</customer_data>").length,
    2,
    "one closing tag: the planted one is escaped",
  );
  assert.equal(content.split("<customer_data>").length, 2);
  assert.ok(content.includes("&lt;/customer_data&gt;"));
  assert.ok(content.includes("&lt;b&gt;&amp;&lt;/b&gt;"));
  const p = payloadOf("ru");
  assert.deepEqual(blockOf(content), {
    idea: p.idea,
    quick_facts: p.quick_facts,
    transcript: p.transcript,
    question_count: p.question_count,
  });
  assert.equal(blockOf(en.body.messages[0].content).question_count, 2);
  const outside = content.replace(
    /<customer_data>[\s\S]*<\/customer_data>/,
    "",
  );
  assert.ok(!outside.includes("Planted") && !outside.includes(PLANTED.email));
  assert.equal(stub.foreign(), 0);
});

test("WPA-2 a recorded answer gives the expected result and spend = usage × the price table, exact on the fixture", async () => {
  const stub = apiStub();
  const q = await run(stub, "question");
  const fixture = recorded("api-interview-turn-question.json");
  assert.deepEqual(q, {
    ok: true,
    result: JSON.parse(fixture.content[0].text),
    demo: false,
    spend: [
      {
        ref: "msg:msg_fixture_question_0001",
        mode: "api",
        model: "claude-sonnet-5-5",
        usd: 0.004,
        accounted: "reported",
        tokens: { input: 1000, output: 200, cache_read: 0, cache_write: 0 },
      },
    ],
  });
  assert.equal(price(SONNET, fixture.usage), 0.004);
  const d = await run(stub, "done");
  assert.deepEqual(d.result, { kind: "done" });
  assert.equal(d.spend[0].usd, 0.0026);
  const opus = await run(stub, "question", { model: "claude-opus-5-5" });
  assert.equal(opus.spend[0].model, "claude-opus-5-5");
  assert.equal(opus.spend[0].usd, price(OPUS, fixture.usage));
  assert.equal(opus.spend[0].usd, 0.008);
  const usage = {
    input_tokens: 1234,
    output_tokens: 567,
    cache_creation_input_tokens: 2000,
    cache_read_input_tokens: 30000,
  };
  const cached = await run(stub, {
    message: { ...fixture, id: "msg_cached_1", usage },
  });
  assert.equal(cached.spend[0].usd, price(SONNET, usage));
  assert.equal(cached.spend[0].usd, 0.016138);
  assert.deepEqual(cached.spend[0].tokens, {
    input: 1234,
    output: 567,
    cache_read: 30000,
    cache_write: 2000,
  });
  const opusCached = await run(
    stub,
    { message: { ...fixture, id: "msg_cached_2", usage } },
    { model: "claude-opus-5-5" },
  );
  assert.equal(opusCached.spend[0].usd, price(OPUS, usage));
  const noUsage = { ...fixture, id: "msg_no_usage" };
  delete noUsage.usage;
  const none = await run(stub, { message: noUsage });
  assert.equal(none.ok, true);
  assert.deepEqual(none.spend, [], "an answer without usage books nothing");
});

test("WPA-3 stop_reason refusal is the category refused (not retryable), with the spend of its usage", async () => {
  const stub = apiStub();
  const r = await run(stub, "refusal");
  assert.equal(r.ok, false);
  assert.equal(r.category, "refused");
  assert.ok(
    !["network", "timeout", "invalid_output", "rate_limited"].includes(
      r.category,
    ),
  );
  assert.equal(r.spend.length, 1);
  assert.equal(r.spend[0].usd, 0.001);
  assert.equal(r.stopWorker, undefined);
});

test("WPA-4 a 429 with retry-after: 7 is rate_limited with retryAfterMs 7 000 and no spend; without the header no wait is invented", async () => {
  const stub = apiStub(PLANTED.key);
  const r = await run(stub, 429);
  assert.deepEqual(r, {
    ok: false,
    category: "rate_limited",
    retryAfterMs: 7000,
    spend: [],
  });
  const bare = await run(stub, "429-no-header");
  assert.deepEqual(bare, { ok: false, category: "rate_limited", spend: [] });
  assert.equal(stub.seen.length, 2, "no retry by the SDK");
});

test("WPA-5 a 500, a 529, a dropped connection and a timeout are the retryable network, network, network and timeout; 401 and 403 stop the worker; 402 is budget; other 4xx are invalid_input; one request each", async () => {
  const stub = apiStub(PLANTED.key);
  const cases = [
    [500, { ok: false, category: "network", spend: [] }],
    [529, { ok: false, category: "network", spend: [] }],
    ["network", { ok: false, category: "network", spend: [] }],
    ["timeout", { ok: false, category: "timeout", spend: [] }],
    [401, { ok: false, category: "network", stopWorker: true, spend: [] }],
    [403, { ok: false, category: "network", stopWorker: true, spend: [] }],
    [402, { ok: false, category: "budget", spend: [] }],
    [400, { ok: false, category: "invalid_input", spend: [] }],
    [404, { ok: false, category: "invalid_input", spend: [] }],
    [413, { ok: false, category: "invalid_input", spend: [] }],
  ];
  for (const [mode, expected] of cases) {
    const before = stub.seen.length;
    assert.deepEqual(await run(stub, mode), expected, String(mode));
    assert.equal(stub.seen.length - before, 1, `${mode}: maxRetries 0`);
  }
});

test("WPA-6 an answer that does not match the schema, ends by max_tokens or another stop reason, or holds no single JSON text is invalid_output; a full context window is invalid_input", async () => {
  const stub = apiStub();
  const bad = await run(stub, "bad");
  assert.equal(bad.ok, false);
  assert.equal(bad.category, "invalid_output");
  assert.equal(bad.spend[0].usd, 0.0026);
  const base = recorded("api-interview-turn-question.json");
  const text = (t) => ({ ...base, content: [{ type: "text", text: t }] });
  const cases = [
    [{ ...base, stop_reason: "max_tokens" }, "invalid_output"],
    [{ ...base, stop_reason: "pause_turn" }, "invalid_output"],
    [
      { ...base, stop_reason: "model_context_window_exceeded" },
      "invalid_input",
    ],
    [text("not json"), "invalid_output"],
    [
      text('{"kind":"question","text":"Q?","options":["a","a"]}'),
      "invalid_output",
    ],
    [
      text('{"kind":"question","text":"Q?","options":["a","b"],"extra":1}'),
      "invalid_output",
    ],
    [text('{"kind":"done","text":"x"}'), "invalid_output"],
    [
      { ...base, content: [...base.content, ...base.content] },
      "invalid_output",
    ],
    [{ ...base, content: [] }, "invalid_output"],
  ];
  for (const [message, category] of cases) {
    const r = await run(stub, { message });
    assert.equal(r.ok, false, JSON.stringify(message).slice(0, 120));
    assert.equal(r.category, category, JSON.stringify(message).slice(0, 120));
    assert.equal(r.spend.length, 1, "the usage of the answer is still booked");
  }
  const bad2 = await run(stub, "question", {
    payload: { ...payloadOf("ru"), extra: 1 },
  });
  assert.deepEqual(bad2, { ok: false, category: "invalid_input", spend: [] });
  const kk = await run(stub, "question", { payload: payloadOf("kk") });
  assert.deepEqual(kk, { ok: false, category: "invalid_input", spend: [] });
  assert.equal(
    stub.seen.length,
    cases.length + 1,
    "a payload outside its schema sends no request",
  );
});

test("WPA-7 the planted API key appears only in the Authorization: Bearer header of the request (the pinned SDK sends no X-Api-Key), never in a body, a result, an error text, stdout, stderr or the console", async () => {
  const stub = apiStub(PLANTED.key);
  const modes = [
    "question",
    "refusal",
    "bad",
    429,
    500,
    401,
    400,
    "network",
    "timeout",
  ];
  const {
    value: results,
    text,
    frames,
    consoleCalls,
  } = await captured(async () => {
    const all = [];
    for (const m of modes) all.push(await run(stub, m));
    return all;
  });
  for (const req of stub.seen) {
    assert.equal(req.headers.authorization, `Bearer ${PLANTED.key}`);
    assert.ok(!("x-api-key" in req.headers));
    const holders = Object.entries(req.headers)
      .filter(([, v]) => v.includes(PLANTED.key))
      .map(([k]) => k);
    assert.deepEqual(holders, ["authorization"]);
    assert.ok(!req.text.includes(PLANTED.key));
    assert.ok(!req.url.includes(PLANTED.key));
  }
  // The runner's frames kept apart are searched too: no planted value may ride on them either.
  const everything =
    JSON.stringify(results) +
    text.join("") +
    JSON.stringify(frames) +
    consoleCalls.join("\n");
  assert.ok(!everything.includes(PLANTED.key));
  assert.ok(!everything.includes("plantedKey"));
  assert.ok(
    !everything.includes("Planted"),
    "no text of an error answer is kept",
  );
});

test("WPA-8 the SDK parameters of the design: maxRetries 0, the constant baseURL, a 120 s timeout, the injected fetch, logLevel warn and the logger SDK_LOGGER; the body has max_tokens 16000, output_config with effort medium and the kind's JSON schema, and no thinking, fallbacks or tools", async () => {
  const stub = apiStub();
  const from = built().length;
  await run(stub, "question");
  await run(stub, 500);
  const options = built().slice(from);
  assert.equal(options.length, 2, "one client per run");
  for (const o of options) {
    assert.deepEqual(Object.keys(o).sort(), [
      "apiKey",
      "baseURL",
      "fetch",
      "logLevel",
      "logger",
      "maxRetries",
      "timeout",
    ]);
    assert.equal(o.apiKey, PLANTED.key);
    assert.equal(o.baseURL, "https://api.anthropic.com");
    assert.equal(o.maxRetries, 0);
    assert.equal(o.timeout, 120000);
    assert.equal(o.fetch, stub.fetch);
    assert.equal(o.logLevel, "warn");
    assert.equal(o.logger, SDK_LOGGER);
  }
  const req = stub.seen[0];
  assert.equal(req.url, API_URL);
  assert.equal(req.method, "POST");
  assert.equal(req.headers["x-stainless-timeout"], "120");
  assert.equal(req.headers["x-stainless-retry-count"], "0");
  assert.deepEqual(Object.keys(req.body).sort(), [
    "max_tokens",
    "messages",
    "model",
    "output_config",
    "system",
  ]);
  assert.equal(req.body.max_tokens, 16000);
  assert.deepEqual(req.body.output_config, {
    effort: "medium",
    format: { type: "json_schema", schema: apiSchema("interview_turn") },
  });
  assert.equal(stub.seen.length, 2);
  assert.ok(Object.isFrozen(SDK_LOGGER));
  assert.deepEqual(Object.keys(SDK_LOGGER).sort(), [
    "debug",
    "error",
    "info",
    "warn",
  ]);
});

test("WPA-9 with ANTHROPIC_LOG=debug planted, runs of a recorded answer, a 500 and a timeout print nothing of the idea or the key; SDK_LOGGER writes only {ts, level, event: sdk_log, code} and drops its arguments; a client without logLevel would hand the idea to its logger (the positive control)", async (t) => {
  process.env.ANTHROPIC_LOG = "debug";
  t.after(() => {
    delete process.env.ANTHROPIC_LOG;
  });
  const stub = apiStub(PLANTED.key);
  const runs = await captured(async () => [
    await run(stub, "question"),
    await run(stub, 500),
    await run(stub, "timeout"),
  ]);
  const all =
    runs.text.join("") +
    JSON.stringify(runs.frames) +
    runs.consoleCalls.join("\n");
  for (const v of [PLANTED.idea, PLANTED.email, PLANTED.key, "Planted"])
    assert.ok(!all.includes(v), v);
  assert.equal(runs.consoleCalls.length, 0);
  assert.deepEqual(
    runs.text,
    [],
    "the fixed level warn: no info or debug line of the SDK",
  );
  assert.equal(runs.value[0].ok, true);
  const direct = await captured(async () => {
    for (const m of ["error", "warn", "info", "debug"])
      /** @type {any} */ (SDK_LOGGER)[m](
        `Planted ${PLANTED.idea}`,
        { key: PLANTED.key },
        new Error(PLANTED.email),
      );
  });
  assert.equal(direct.consoleCalls.length, 0);
  const lines = direct.text.map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map((l) => [Object.keys(l).sort().join(), l.event, l.code, l.level]),
    [
      ["code,event,level,ts", "sdk_log", "error", "error"],
      ["code,event,level,ts", "sdk_log", "warn", "warn"],
      ["code,event,level,ts", "sdk_log", "info", "info"],
      ["code,event,level,ts", "sdk_log", "debug", "info"],
    ],
  );
  assert.ok(
    !(direct.text.join("") + JSON.stringify(direct.frames)).includes("Planted"),
  );
  // The positive control (F26): the same SDK without logLevel reads ANTHROPIC_LOG and hands a logger the request.
  const got = [];
  const serialising = Object.fromEntries(
    ["debug", "info", "warn", "error"].map((m) => [
      m,
      (...a) => got.push(JSON.stringify(a)),
    ]),
  );
  stub.set("question");
  const client = new Anthropic({
    apiKey: PLANTED.key,
    baseURL: "https://api.anthropic.com",
    maxRetries: 0,
    fetch: stub.fetch,
    logger: /** @type {any} */ (serialising),
  });
  await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 10,
    messages: [{ role: "user", content: PLANTED.idea }],
  });
  assert.ok(
    got.join("").includes("Planted idea"),
    "without logLevel the idea reaches the logger",
  );
});

test("WPA-10 an answer whose id is missing, empty, a number or null is invalid_output with no spend entry (never a ref msg: alone); an answer with an id books one entry msg:<id>", async () => {
  const stub = apiStub();
  const base = recorded("api-interview-turn-question.json");
  const noId = { ...base };
  delete noId.id;
  for (const message of [
    noId,
    { ...base, id: "" },
    { ...base, id: 42 },
    { ...base, id: null },
  ]) {
    assert.deepEqual(
      await run(stub, { message }),
      { ok: false, category: "invalid_output", spend: [] },
      JSON.stringify(message.id),
    );
  }
  const ok = await run(stub, { message: { ...base, id: "msg_planted_9" } });
  assert.equal(ok.spend.length, 1);
  assert.equal(ok.spend[0].ref, "msg:msg_planted_9");
});

test("WPA-11 an aborted signal ends a run with E_ABORTED and no result: before the request, and while the request is under way", async () => {
  const stub = apiStub();
  const before = new AbortController();
  before.abort();
  assert.deepEqual(await run(stub, "question", { signal: before.signal }), {
    rejected: "E_ABORTED",
  });
  assert.equal(stub.seen.length, 0);
  const during = new AbortController();
  stub.set("hang");
  const pending = apiProvider.run(job(), {
    signal: during.signal,
    config: config(),
    fetch: stub.fetch,
    clock: Date.now,
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(stub.seen.length, 1);
  during.abort();
  await assert.rejects(
    pending,
    (e) => e instanceof WorkerError && e.code === "E_ABORTED",
  );
});
