import { readFile } from "node:fs/promises";
import { DEMO_LABEL } from "../../public/shared/ai/limits.js";
import { validatePayload } from "../../public/shared/ai/schemas.js";
import { WorkerError } from "../errors.js";

// The provider `scripted` of mode fake (REQ-119 criterion 6; the code design M2WORK, 4.10.7): no model at all. An
// interview turn is answered from the prepared list of app/worker/fixtures/ai/scripted-interview-turn.json (per
// language a list of questions with three options, then done), picked by the payload's question_count. Every text
// starts with the test label of its language, the result is marked demo and the one spend entry is zero.

/** @typedef {import("./contract.js").Provider} Provider */
/** @typedef {import("./contract.js").RunOutcome} RunOutcome */

const SCRIPT = new URL(
  "../fixtures/ai/scripted-interview-turn.json",
  import.meta.url,
);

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

/** @type {Provider} */
export const scriptedProvider = Object.freeze({
  code: "scripted",
  mode: "fake",
  kinds: Object.freeze(["interview_turn"]),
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
      job.kind !== "interview_turn" ||
      validatePayload(job.kind, job.payload, kinds) !== null
    )
      return { ok: false, category: "invalid_input", spend: [] };
    const language = /** @type {string} */ (job.payload.language);
    const label = /** @type {Record<string, string>} */ (DEMO_LABEL)[language];
    const questions = await questionsOf(language);
    if (signal.aborted) aborted();
    const at = /** @type {number} */ (job.payload.question_count);
    const next = questions[at];
    const result =
      next === undefined
        ? { kind: "done" }
        : {
            kind: "question",
            text: `${label}${next.text}`,
            options: next.options.map((o) => `${label}${o}`),
          };
    return {
      ok: true,
      result,
      demo: true,
      spend: [
        {
          ref: `scripted:${job.attempt}`,
          mode: "fake",
          model: "scripted",
          usd: 0,
          accounted: "reported",
          tokens: {},
        },
      ],
    };
  },
});
