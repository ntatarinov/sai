// The answer to one question of the AI interview (the code design M3IV, 4.5.6, C17): the page checks an answer with
// answerFinding before it sends it, and the server checks it again (422 bad_answer). An answer is exactly one of
// {kind: "option", option} with an option of the question (the exact text), {kind: "dont_know"}, or {kind: "text",
// text} with 1 to TEXT.answer (2 000) code points, not blank, no forbidden sign, and its JSON text at most
// JSON_TEXT_BYTES bytes in UTF-8 (so every job payload of the interview stays under the byte bound of the jobs
// table). answerText is the text of an answer in the transcript. jsonTextFits is the one byte rule of a free text
// that a request carries: an own answer (C17) and the reason of a ТЗ edit (C9). Pure and safe in a browser.

import { TEXT } from "../ai/limits.js";
import { forbiddenSign } from "../text-rules.js";

/** The fixed transcript text of «Не знаю» (the code design M3IV, 4.5.6). */
export const DONT_KNOW = Object.freeze({ ru: "Не знаю", en: "I don't know" });

/**
 * The most bytes of the UTF-8 text of JSON.stringify of a free text, the quotes included: an own answer (C17) and
 * the reason of a ТЗ edit (C9).
 */
export const JSON_TEXT_BYTES = 8002;

/** The keys of each kind of answer. */
const KEYS = Object.freeze({
  option: "kind,option",
  dont_know: "kind",
  text: "kind,text",
});

const encoder = new TextEncoder();

/**
 * Whether the UTF-8 text of JSON.stringify(text), the quotes included, is at most JSON_TEXT_BYTES bytes.
 * @param {string} text
 * @returns {boolean}
 */
export function jsonTextFits(text) {
  return encoder.encode(JSON.stringify(text)).length <= JSON_TEXT_BYTES;
}

/**
 * The first rule an answer breaks, or null: "type" (not an object, or a text that is no string), "kind" (not
 * one of option, dont_know, text), "keys" (other keys than those of its kind), "option" (not an option of the
 * question), "length" (an own text outside 1 to TEXT.answer code points), "empty" (only spaces), "sign" (a forbidden
 * sign) or "bytes" (its JSON text over JSON_TEXT_BYTES bytes), checked in this order.
 * @param {unknown} answer
 * @param {{ options: readonly string[] }} question
 * @returns {null | { rule: string }}
 */
export function answerFinding(answer, question) {
  if (answer === null || typeof answer !== "object" || Array.isArray(answer))
    return { rule: "type" };
  const a = /** @type {Record<string, unknown>} */ (answer);
  const kind = a.kind;
  if (typeof kind !== "string" || !Object.hasOwn(KEYS, kind))
    return { rule: "kind" };
  if (
    Object.keys(a).sort().join() !==
    /** @type {Record<string, string>} */ (KEYS)[kind]
  )
    return { rule: "keys" };
  if (kind === "option")
    return typeof a.option === "string" && question.options.includes(a.option)
      ? null
      : { rule: "option" };
  if (kind === "dont_know") return null;
  const text = a.text;
  if (typeof text !== "string") return { rule: "type" };
  const length = [...text].length;
  if (length < 1 || length > TEXT.answer) return { rule: "length" };
  if (text.trim() === "") return { rule: "empty" };
  if (forbiddenSign(text) !== null) return { rule: "sign" };
  if (!jsonTextFits(text)) return { rule: "bytes" };
  return null;
}

/**
 * The text of an answer in the transcript: the option, the fixed «Не знаю» of the language, or the own text. The
 * answer is one answerFinding accepts.
 * @param {any} answer
 * @param {"ru" | "en"} language
 * @returns {string}
 */
export function answerText(answer, language) {
  if (answer.kind === "option") return answer.option;
  if (answer.kind === "dont_know") return DONT_KNOW[language];
  return answer.text;
}
