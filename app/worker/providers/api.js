import { readFile } from "node:fs/promises";
import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  InternalServerError,
  RateLimitError,
} from "@anthropic-ai/sdk";
import { MODELS, PRICES_PER_MTOK } from "../../public/shared/ai/limits.js";
import {
  apiSchema,
  resultFinding,
  validatePayload,
} from "../../public/shared/ai/schemas.js";
import { WorkerError } from "../errors.js";
import { createLog } from "../log.js";
import { customerBlock } from "../text/customer-data.js";

// The provider `api` of mode api (REQ-119 criterion 5; the code design M2WORK, 4.10.6; F13, F14): one Messages API
// request per job through @anthropic-ai/sdk, with the structured answer of the kind's JSON Schema. The constant
// system prompt of the kind comes first; the customer's text stands only inside <customer_data>. The answer's
// stop_reason is read before its content, and the answer is checked by resultFinding with the job's payload (for
// spec_draft: the ТЗ body against the refs of its payload; the code design M3IV, 4.9.2); spend = usage × the price
// table. The client gets its own logger and a fixed level, so the SDK never prints a request or an answer (the start
// refuses every ANTHROPIC_* name, so ANTHROPIC_LOG never reaches the SDK's default logger either). Nothing of an
// error's message is kept. No retry here: the app requeues a retryable category. The address is the constant one; no
// other is ever called.

/** @typedef {import("./contract.js").Provider} Provider */
/** @typedef {import("./contract.js").RunOutcome} RunOutcome */
/** @typedef {import("./contract.js").SpendEntry} SpendEntry */

/** The one address of the Messages API (ANTHROPIC_BASE_URL is refused at the start). */
export const API_BASE_URL = "https://api.anthropic.com";

/** The timeout of one Messages API request, ms. */
export const API_TIMEOUT_MS = 120000;

/** The most output tokens of one answer. */
export const MAX_TOKENS = 16000;

const sdkLog = createLog((text) => {
  process.stdout.write(text);
});

/**
 * @param {"error" | "warn" | "info" | "debug"} code
 * @param {"error" | "warn" | "info"} level
 */
const sdkLine = (code, level) => () => {
  sdkLog.line({ level, event: "sdk_log", code });
};

/**
 * The logger of the SDK client: each method writes one closed line `{event: "sdk_log", code: <method>}` and
 * drops every argument (no message, no object, no stack).
 */
export const SDK_LOGGER = Object.freeze({
  error: sdkLine("error", "error"),
  warn: sdkLine("warn", "warn"),
  info: sdkLine("info", "info"),
  debug: sdkLine("debug", "info"),
});

/** The constant system prompt file of each kind the provider serves. */
const PROMPTS = Object.freeze({
  interview_turn: new URL("../prompts/interview-turn.md", import.meta.url),
  spec_draft: new URL("../prompts/spec-draft.md", import.meta.url),
});

/** The language line of each language of a payload. */
const LANGUAGE_LINES = Object.freeze({
  ru: "Language line: Russian (ru).",
  en: "Language line: English (en).",
});

/** @type {Map<string, string>} */
const prompts = new Map();

/**
 * The constant system prompt of a kind (read once).
 * @param {string} kind
 * @returns {Promise<string>}
 */
async function promptOf(kind) {
  let text = prompts.get(kind);
  if (text === undefined) {
    const file = /** @type {Record<string, URL>} */ (PROMPTS)[kind];
    text = await readFile(file, "utf8");
    prompts.set(kind, text);
  }
  return text;
}

/** @returns {never} */
const aborted = () => {
  throw new WorkerError("E_ABORTED", "the run was aborted");
};

/**
 * @param {unknown} value
 * @returns {number}
 */
const count = (value) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;

/**
 * The spend entry of an answer with usage, or none. The ref is `msg:` + the answer's id (outcomeOf has checked
 * that the id is a text that is not empty).
 * @param {any} answer
 * @param {string} model
 * @returns {SpendEntry[]}
 */
function spendOf(answer, model) {
  const usage = answer?.usage;
  if (usage === null || typeof usage !== "object") return [];
  const tokens = {
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cache_read: count(usage.cache_read_input_tokens),
    cache_write: count(usage.cache_creation_input_tokens),
  };
  const p =
    /** @type {Record<string, { input: number, output: number, cache_write: number, cache_read: number }>} */ (
      PRICES_PER_MTOK
    )[model];
  const raw =
    (tokens.input * p.input +
      tokens.output * p.output +
      tokens.cache_write * p.cache_write +
      tokens.cache_read * p.cache_read) /
    1000000;
  return [
    {
      ref: `msg:${answer.id}`,
      mode: "api",
      model,
      usd: Number(raw.toFixed(6)),
      accounted: "reported",
      tokens,
    },
  ];
}

/**
 * The outcome of a model answer: an answer without a message id (not a text, or empty) is invalid_output with no
 * spend entry (decisions/0142 Addition 7: never a ref `msg:` alone); then stop_reason, then the one text block as
 * JSON, checked by resultFinding with the job's payload.
 * @param {any} answer
 * @param {string} kind
 * @param {unknown} payload
 * @param {string} model
 * @param {import("../../public/shared/ai/schemas.js").KindRegistry | undefined} kinds
 * @returns {RunOutcome}
 */
function outcomeOf(answer, kind, payload, model, kinds) {
  if (typeof answer?.id !== "string" || answer.id === "")
    return { ok: false, category: "invalid_output", spend: [] };
  const spend = spendOf(answer, model);
  const stop = answer?.stop_reason;
  if (stop === "refusal") return { ok: false, category: "refused", spend };
  if (stop === "model_context_window_exceeded")
    return { ok: false, category: "invalid_input", spend };
  if (stop !== "end_turn")
    return { ok: false, category: "invalid_output", spend };
  const texts = Array.isArray(answer.content)
    ? answer.content.filter(
        (/** @type {any} */ b) => b !== null && b?.type === "text",
      )
    : [];
  if (texts.length !== 1 || typeof texts[0].text !== "string")
    return { ok: false, category: "invalid_output", spend };
  let result;
  try {
    result = JSON.parse(texts[0].text);
  } catch {
    return { ok: false, category: "invalid_output", spend };
  }
  if (resultFinding(kind, result, payload, kinds) !== null)
    return { ok: false, category: "invalid_output", spend };
  return { ok: true, result, demo: false, spend };
}

/**
 * The outcome of an error of the SDK, most specific first; an abort rejects E_ABORTED. Nothing of the error's
 * message is kept.
 * @param {unknown} err
 * @returns {RunOutcome}
 */
function failureOf(err) {
  if (err instanceof APIUserAbortError) aborted();
  if (err instanceof RateLimitError) {
    const seconds = err.headers?.get("retry-after") ?? null;
    /** @type {RunOutcome} */
    const out = { ok: false, category: "rate_limited", spend: [] };
    if (seconds !== null && /^[0-9]{1,6}$/.test(seconds.trim()))
      out.retryAfterMs = Number(seconds.trim()) * 1000;
    return out;
  }
  if (err instanceof APIConnectionTimeoutError)
    return { ok: false, category: "timeout", spend: [] };
  if (err instanceof APIConnectionError)
    return { ok: false, category: "network", spend: [] };
  if (err instanceof InternalServerError)
    return { ok: false, category: "network", spend: [] };
  if (err instanceof APIError) {
    if (err.status === 401 || err.status === 403)
      return { ok: false, category: "network", stopWorker: true, spend: [] };
    if (err.status === 402) return { ok: false, category: "budget", spend: [] };
    if (typeof err.status === "number" && err.status >= 400 && err.status < 500)
      return { ok: false, category: "invalid_input", spend: [] };
  }
  return { ok: false, category: "network", spend: [] };
}

/** @type {Provider} */
export const apiProvider = Object.freeze({
  code: "api",
  mode: "api",
  kinds: Object.freeze(["interview_turn", "spec_draft"]),
  capabilities: Object.freeze({
    structuredOutput: true,
    tools: false,
    build: false,
  }),
  check(/** @type {unknown} */ config) {
    const c = /** @type {Record<string, unknown>} */ (
      config !== null && typeof config === "object" ? config : {}
    );
    /** @param {string} field */
    const lacks = (field) => ({
      code: /** @type {const} */ ("E_PROVIDER_CONFIG"),
      field,
    });
    if (c.mode !== "api") return lacks("mode");
    if (typeof c.apiKey !== "string" || c.apiKey === "") return lacks("apiKey");
    if (typeof c.model !== "string" || !MODELS.api.includes(c.model))
      return lacks("model");
    return null;
  },
  async run(job, { signal, config, fetch, kinds }) {
    if (signal.aborted) aborted();
    if (
      !Object.hasOwn(PROMPTS, job.kind) ||
      validatePayload(job.kind, job.payload, kinds) !== null
    )
      return { ok: false, category: "invalid_input", spend: [] };
    const p = job.payload;
    const line = /** @type {Record<string, string>} */ (LANGUAGE_LINES)[
      /** @type {string} */ (p.language)
    ];
    if (line === undefined)
      return { ok: false, category: "invalid_input", spend: [] };
    const model = /** @type {string} */ (config.model);
    const system = await promptOf(job.kind);
    if (signal.aborted) aborted();
    const client = new Anthropic({
      apiKey: /** @type {string} */ (config.apiKey),
      baseURL: API_BASE_URL,
      maxRetries: 0,
      timeout: API_TIMEOUT_MS,
      fetch,
      logger: SDK_LOGGER,
      logLevel: "warn",
    });
    // The customer's data of the kind, only inside the block; a ТЗ draft has no question count.
    const data =
      job.kind === "spec_draft"
        ? { idea: p.idea, quick_facts: p.quick_facts, transcript: p.transcript }
        : {
            idea: p.idea,
            quick_facts: p.quick_facts,
            transcript: p.transcript,
            question_count: p.question_count,
          };
    const content = `${line}\n${customerBlock(data)}`;
    let answer;
    try {
      answer = await client.messages.create(
        {
          model,
          max_tokens: MAX_TOKENS,
          system: [{ type: "text", text: system }],
          messages: [{ role: "user", content }],
          output_config: {
            effort: "medium",
            format: { type: "json_schema", schema: apiSchema(job.kind, kinds) },
          },
        },
        { signal },
      );
    } catch (err) {
      return failureOf(err);
    }
    return outcomeOf(answer, job.kind, job.payload, model, kinds);
  },
});
