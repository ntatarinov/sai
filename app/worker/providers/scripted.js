import { readFile } from "node:fs/promises";
import { DEMO_LABEL } from "../../public/shared/ai/limits.js";
import {
  resultFinding,
  validatePayload,
} from "../../public/shared/ai/schemas.js";
import { WorkerError } from "../errors.js";

// The provider `scripted` of mode fake (REQ-119 criterion 6; the code design M2WORK, 4.10.7; M3IV, 4.9.2): no model
// at all. An interview turn is answered from the prepared list of app/worker/fixtures/ai/scripted-interview-turn.json
// (per language a list of questions with three options, then done), picked by the payload's question_count. A ТЗ
// draft is the prepared body of app/worker/fixtures/ai/scripted-spec-draft.json for the payload's language, its
// language the payload's, every source of an item idea:v<the payload's idea version> and, when the transcript is
// not empty, turn:<its first turn>; it is checked by resultFinding before it is answered. Every text starts with
// the test label of its language, the result is marked demo and the one spend entry is zero.

/** @typedef {import("./contract.js").Provider} Provider */
/** @typedef {import("./contract.js").RunOutcome} RunOutcome */

const SCRIPT = new URL(
  "../fixtures/ai/scripted-interview-turn.json",
  import.meta.url,
);

const SPEC_SCRIPT = new URL(
  "../fixtures/ai/scripted-spec-draft.json",
  import.meta.url,
);

/** The keys whose string values are no texts of a ТЗ body (they get no label). */
const NOT_TEXT = Object.freeze([
  "id",
  "language",
  "priority",
  "storage",
  "kind",
]);

/** @returns {never} */
const aborted = () => {
  throw new WorkerError("E_ABORTED", "the run was aborted");
};

/**
 * The prepared questions of one language.
 * @param {string} language
 * @returns {Promise<Array<{ text: string, options: string[] }>>}
 */
async function questionsOf(language) {
  const script = JSON.parse(await readFile(SCRIPT, "utf8"));
  const list = Object.hasOwn(script, language) ? script[language] : null;
  if (!Array.isArray(list))
    throw new WorkerError("E_PROVIDER", "the script has no such language");
  return list;
}

/**
 * The prepared ТЗ body of one language.
 * @param {string} language
 * @returns {Promise<Record<string, unknown>>}
 */
async function specOf(language) {
  const script = JSON.parse(await readFile(SPEC_SCRIPT, "utf8"));
  const body = Object.hasOwn(script, language) ? script[language] : null;
  if (body === null || typeof body !== "object")
    throw new WorkerError("E_PROVIDER", "the script has no such language");
  return body;
}

/**
 * A copy of a value of the prepared body with the label before every text and `refs` as every list of sources.
 * @param {unknown} value
 * @param {string} key the key the value stands under (an item of a list: the key of the list)
 * @param {string} label
 * @param {string[]} refs
 * @returns {unknown}
 */
function labelled(value, key, label, refs) {
  if (key === "source_refs") return [...refs];
  if (typeof value === "string")
    return NOT_TEXT.includes(key) ? value : `${label}${value}`;
  if (Array.isArray(value))
    return value.map((item) => labelled(item, key, label, refs));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, labelled(v, k, label, refs)]),
    );
  return value;
}

/**
 * The result of an interview turn: the next prepared question, or done after the list.
 * @param {Record<string, unknown>} payload
 * @param {string} label
 * @param {AbortSignal} signal
 * @returns {Promise<Record<string, unknown>>}
 */
async function turnOf(payload, label, signal) {
  const questions = await questionsOf(/** @type {string} */ (payload.language));
  if (signal.aborted) aborted();
  const next = questions[/** @type {number} */ (payload.question_count)];
  return next === undefined
    ? { kind: "done" }
    : {
        kind: "question",
        text: `${label}${next.text}`,
        options: next.options.map((o) => `${label}${o}`),
      };
}

/**
 * The result of a ТЗ draft: the prepared body with the payload's language, its sources and the label.
 * @param {Record<string, unknown>} payload
 * @param {string} label
 * @param {AbortSignal} signal
 * @returns {Promise<Record<string, unknown>>}
 */
async function draftOf(payload, label, signal) {
  const language = /** @type {string} */ (payload.language);
  const body = await specOf(language);
  if (signal.aborted) aborted();
  const idea = /** @type {{ version: number }} */ (payload.idea);
  const transcript = /** @type {Array<{ turn: number }>} */ (
    payload.transcript
  );
  const refs = [`idea:v${idea.version}`];
  if (transcript.length > 0) refs.push(`turn:${transcript[0].turn}`);
  const result = /** @type {Record<string, unknown>} */ (
    labelled(body, "", label, refs)
  );
  result.language = language;
  return result;
}

/** @type {Provider} */
export const scriptedProvider = Object.freeze({
  code: "scripted",
  mode: "fake",
  kinds: Object.freeze(["interview_turn", "spec_draft"]),
  capabilities: Object.freeze({
    structuredOutput: false,
    tools: false,
    build: false,
  }),
  check(/** @type {unknown} */ config) {
    const mode =
      config !== null && typeof config === "object" && "mode" in config
        ? config.mode
        : undefined;
    return mode === "fake"
      ? null
      : { code: /** @type {const} */ ("E_PROVIDER_CONFIG"), field: "mode" };
  },
  async run(job, { signal, kinds }) {
    if (signal.aborted) aborted();
    if (
      (job.kind !== "interview_turn" && job.kind !== "spec_draft") ||
      validatePayload(job.kind, job.payload, kinds) !== null
    )
      return { ok: false, category: "invalid_input", spend: [] };
    const language = /** @type {string} */ (job.payload.language);
    const label = /** @type {Record<string, string>} */ (DEMO_LABEL)[language];
    const result =
      job.kind === "spec_draft"
        ? await draftOf(job.payload, label, signal)
        : await turnOf(job.payload, label, signal);
    const spend = [
      {
        ref: `scripted:${job.attempt}`,
        mode: /** @type {const} */ ("fake"),
        model: "scripted",
        usd: 0,
        accounted: /** @type {const} */ ("reported"),
        tokens: {},
      },
    ];
    if (
      job.kind === "spec_draft" &&
      resultFinding(job.kind, result, job.payload, kinds) !== null
    )
      return { ok: false, category: "invalid_output", spend };
    return { ok: true, result, demo: true, spend };
  },
});
