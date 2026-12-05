// The closed lists of the AI work (the code design M2WORK, 4.7): the worker modes, the models of each mode and
// their prices, the two sets of failure categories, the names of the job kinds, the length limits of the
// texts and the label of a test answer. Plain data, pure and safe in a browser: the server, the worker and
// the pages import the same lists, so no side keeps a second copy.

/** The worker modes: a real model through the Messages API, or prepared answers of a test (no model). */
export const MODES = Object.freeze(["api", "fake"]);

/** The models each mode may name; a spend entry names one of its own mode. */
export const MODELS = Object.freeze({
  api: Object.freeze(["claude-sonnet-5-5", "claude-opus-5-5"]),
  fake: Object.freeze(["scripted"]),
});

/**
 * The price of each model in US dollars per million tokens (the published prices, read again before the
 * first paid run): input, output, a cache write and a cache read.
 */
export const PRICES_PER_MTOK = Object.freeze({
  "claude-sonnet-5-5": Object.freeze({
    input: 2,
    output: 10,
    cache_write: 2.5,
    cache_read: 0.1,
  }),
  "claude-opus-5-5": Object.freeze({
    input: 4,
    output: 20,
    cache_write: 5,
    cache_read: 0.2,
  }),
});

/** The failure categories after which a job is tried again (ARCH §8.5). */
export const RETRYABLE = Object.freeze([
  "network",
  "timeout",
  "invalid_output",
  "rate_limited",
]);

/** The failure categories after which a job is not tried again (ARCH §8.5). */
export const NOT_RETRYABLE = Object.freeze([
  "refused",
  "budget",
  "mode_forbidden",
  "invalid_input",
  "version_mismatch",
  "spec_tampered",
]);

/** The names of every job kind; only the kinds of the registry of schemas.js are enqueued and claimed. */
export const KIND_NAMES = Object.freeze([
  "interview_turn",
  "spec_draft",
  "spec_revise",
  "build",
]);

/** The longest text of each field of the interview, in code points (ARCH §14.2). */
export const TEXT = Object.freeze({
  question: 300,
  option: 80,
  idea: 8000,
  answer: 2000,
});

/** The words before every text of a test answer, by the language of the job (kk is a draft). */
export const DEMO_LABEL = Object.freeze({
  ru: "Тестовый ИИ: ",
  kk: "Тест ЖИ: ",
  en: "Test AI: ",
});

/**
 * The limits of one interview (the code design M3IV, 4.5.7): 15 questions at most, and the turns of one interview
 * book 1.5 USD at most.
 */
export const INTERVIEW = Object.freeze({ maxQuestions: 15, capUsd: 1.5 });

/**
 * Every rule a finding may carry (the code design M3IV, 4.5.7): the findings of the shape walker of shape.js, of
 * validatePayload, validateResult and resultFinding of schemas.js and of validateSpec of ../spec/schema.js. A closed,
 * frozen list: the worker's log takes only these names as its `rule` (app/worker/log.js).
 */
export const FINDING_RULES = Object.freeze([
  "type",
  "unknown_key",
  "missing_key",
  "sign",
  "length",
  "value",
  "range",
  "count",
  "distinct",
  "form",
  "kind",
  "size",
  "duplicate_id",
  "language",
  "source",
  "ref",
  "total",
  "render",
]);
