import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DONT_KNOW,
  JSON_TEXT_BYTES,
  answerFinding,
  answerText,
  jsonTextFits,
} from "../../public/shared/interview/answer.js";
import {
  FAST_FOR_S,
  LATE_AFTER_S,
  POLL_MS,
  SLOW_POLL_MS,
  pollDelay,
  waitingState,
} from "../../public/shared/interview/waiting.js";
import { pageWorld } from "../fixtures/minidom.js";

// REQ-122 criteria 3 and 7 (the code design M3IV, 4.5.6, C17, F33; 7.1 c3 IVW-2 and c7 IVW-1) and the waiting page of
// decisions/0146 Addition 7 I4 and Addition 8 (pollDelay; no read while the tab is hidden). The pure functions of
// the interview page on literal inputs with an injected clock: the expected seconds, rules and byte counts are the
// test's own literals (the byte counts also measured here with Buffer.byteLength, an oracle that is not the code's
// TextEncoder), never read from the code. IVW-4 runs the real page script js/pages/interview.js on the DOM model of
// fixtures/minidom.js with a fake clock and fake timers.

const SINCE = "2026-12-04T09:00:00.000Z";
const T = Date.parse(SINCE);
const VT = "\u000b";
const EMOJI = "\u{1F600}";
const HAN = "中";
const QUESTION = Object.freeze({ options: Object.freeze(["Да", "Нет"]) });

test("IVW-1 waitingState counts the whole seconds from waiting_since with the clock it is given (0, 12, 119 not late; 120 and later late), independent of when the page was opened; a time it cannot read or a clock behind the start is 0", () => {
  /** @type {Array<[number, number, boolean]>} the ms after the start, the seconds, late */
  const table = [
    [0, 0, false],
    [999, 0, false],
    [12000, 12, false],
    [12999, 12, false],
    [119000, 119, false],
    [119999, 119, false],
    [120000, 120, true],
    [121000, 121, true],
    [3600000, 3600, true],
  ];
  for (const [ms, seconds, late] of table)
    assert.deepEqual(waitingState(SINCE, T + ms), { seconds, late }, `${ms}`);
  assert.equal(LATE_AFTER_S, 120);
  // A page opened later (a reload) reads the same count: only waiting_since and the clock decide.
  const openedAt = [T, T + 2000, T + 50000];
  for (const opened of openedAt) {
    void opened;
    assert.deepEqual(waitingState(SINCE, T + 3000), {
      seconds: 3,
      late: false,
    });
  }
  // The same moment written in another time zone is the same wait.
  assert.deepEqual(waitingState("2026-12-04T14:00:00+05:00", T + 12000), {
    seconds: 12,
    late: false,
  });
  assert.deepEqual(waitingState("not a time", T), { seconds: 0, late: false });
  assert.deepEqual(waitingState(SINCE, T - 5000), { seconds: 0, late: false });
  assert.deepEqual(waitingState(SINCE, Number.NaN), {
    seconds: 0,
    late: false,
  });
});

test("IVW-2 answerFinding: each rule on literal answers in its order; the free text of 1 to 2 000 code points whose JSON text is at most 8 002 bytes (8 001 and 8 002 accepted; 8 003 and 8 007 refused by `bytes`, also where the UTF-8 bytes and the UTF-16 units differ: 8 012 bytes in 7 992 units refused); answerText and the fixed «Не знаю»", () => {
  const bytes = (/** @type {string} */ s) =>
    Buffer.byteLength(JSON.stringify(s), "utf8");
  // The byte classes of C17, measured here (F33): VT takes six bytes in JSON, U+1F600 four.
  const b8001 = `a${VT.repeat(1333)}`;
  const b8002 = `aa${VT.repeat(1333)}`;
  const b8003 = `aaa${VT.repeat(1333)}`;
  const b8007 = `a${VT.repeat(1334)}`;
  const e8002 = EMOJI.repeat(2000);
  // Mixed classes where the UTF-8 bytes and the UTF-16 units of the JSON text part (step 06b, V07): VT is six bytes
  // and six units in JSON, U+4E2D three bytes and one unit; 1 330 VT and 10 U+4E2D are 8 012 bytes but 7 992 units.
  const m8002 = `a${VT.repeat(1328)}${HAN.repeat(10)}a`;
  const m8003 = `aa${VT.repeat(1328)}${HAN.repeat(10)}a`;
  const m8012 = `${VT.repeat(1330)}${HAN.repeat(10)}`;
  assert.deepEqual(
    [b8001, b8002, b8003, b8007, e8002, m8002, m8003, m8012].map(bytes),
    [8001, 8002, 8003, 8007, 8002, 8002, 8003, 8012],
  );
  assert.deepEqual(
    [m8002, m8003, m8012].map((s) => JSON.stringify(s).length),
    [7982, 7983, 7992],
  );
  assert.equal(JSON_TEXT_BYTES, 8002);
  const text = (/** @type {string} */ s) => ({ kind: "text", text: s });
  /** @type {Array<[string, unknown, string | null]>} the label, the answer, the rule or null */
  const table = [
    ["an option of the question", { kind: "option", option: "Да" }, null],
    ["the other option", { kind: "option", option: "Нет" }, null],
    ["dont_know", { kind: "dont_know" }, null],
    ["a text of one code point", text("a"), null],
    ["2 000 code points", text("я".repeat(2000)), null],
    [
      "1 999 letters and one emoji (2 001 UTF-16 units)",
      text(`${"a".repeat(1999)}${EMOJI}`),
      null,
    ],
    ["2 000 emoji (8 002 bytes)", text(e8002), null],
    ["a + 1 333 VT (8 001 bytes)", text(b8001), null],
    ["aa + 1 333 VT (8 002 bytes)", text(b8002), null],
    ["a + 1 328 VT + 10 U+4E2D + a (8 002 bytes)", text(m8002), null],
    ["a line break and a tab", text("две\nстроки\tи всё"), null],
    ["null", null, "type"],
    ["a text, not an object", "Да", "type"],
    ["an array", [{ kind: "dont_know" }], "type"],
    ["no kind", {}, "kind"],
    ["an unknown kind", { kind: "maybe" }, "kind"],
    ["a kind that is no text", { kind: 1 }, "kind"],
    ["a kind of the prototype", { kind: "toString" }, "kind"],
    [
      "an option with a second key",
      { kind: "option", option: "Да", x: 1 },
      "keys",
    ],
    ["dont_know with a text", { kind: "dont_know", text: "x" }, "keys"],
    ["a text answer without its text", { kind: "text" }, "keys"],
    ["an option without its option", { kind: "option" }, "keys"],
    [
      "an option not of the question",
      { kind: "option", option: "Может быть" },
      "option",
    ],
    ["an option in another case", { kind: "option", option: "да" }, "option"],
    ["an option with a space", { kind: "option", option: "Да " }, "option"],
    ["an option that is no text", { kind: "option", option: 1 }, "option"],
    ["a text that is no string", { kind: "text", text: 5 }, "type"],
    ["an empty text", text(""), "length"],
    ["2 001 code points", text("я".repeat(2001)), "length"],
    ["2 001 emoji", text(EMOJI.repeat(2001)), "length"],
    ["spaces only", text("   "), "empty"],
    ["line breaks only", text("\n\n"), "empty"],
    ["U+0007", text("a\u0007b"), "sign"],
    ["U+200B", text("a​b"), "sign"],
    ["U+202E", text("a‮b"), "sign"],
    ["aaa + 1 333 VT (8 003 bytes)", text(b8003), "bytes"],
    ["a + 1 334 VT (8 007 bytes)", text(b8007), "bytes"],
    ["aa + 1 328 VT + 10 U+4E2D + a (8 003 bytes)", text(m8003), "bytes"],
    [
      "1 330 VT + 10 U+4E2D (8 012 bytes, 7 992 UTF-16 units)",
      text(m8012),
      "bytes",
    ],
  ];
  for (const [label, answer, rule] of table)
    assert.deepEqual(
      answerFinding(answer, QUESTION),
      rule === null ? null : { rule },
      label,
    );
  // The one byte rule of a free text (the answer and the reason of an edit).
  assert.equal(jsonTextFits(b8002), true);
  assert.equal(jsonTextFits(e8002), true);
  assert.equal(jsonTextFits(b8003), false);
  assert.equal(jsonTextFits(b8007), false);
  assert.equal(jsonTextFits(m8002), true);
  assert.equal(jsonTextFits(m8003), false);
  assert.equal(jsonTextFits(m8012), false);
  // The text of an answer in the transcript.
  assert.deepEqual({ ...DONT_KNOW }, { ru: "Не знаю", en: "I don't know" });
  assert.ok(Object.isFrozen(DONT_KNOW));
  assert.equal(answerText({ kind: "option", option: "Нет" }, "ru"), "Нет");
  assert.equal(answerText({ kind: "dont_know" }, "ru"), "Не знаю");
  assert.equal(answerText({ kind: "dont_know" }, "en"), "I don't know");
  assert.equal(answerText(text("свой ответ"), "en"), "свой ответ");
});

test("IVW-3 pollDelay: 2 s for the first 60 s of a wait (and with no start or one it cannot read), then 5 s", () => {
  assert.deepEqual([POLL_MS, FAST_FOR_S, SLOW_POLL_MS], [2000, 60, 5000]);
  /** @type {Array<[string | null, number, number]>} */
  const table = [
    [SINCE, T, 2000],
    [SINCE, T + 1000, 2000],
    [SINCE, T + 59999, 2000],
    [SINCE, T + 60000, 5000],
    [SINCE, T + 120000, 5000],
    [SINCE, T + 600000, 5000],
    [null, T + 600000, 2000],
    ["not a time", T + 600000, 2000],
  ];
  for (const [since, now, ms] of table)
    assert.equal(pollDelay(since, now), ms, `${since} ${now - T}`);
});

test("IVW-4 the interview page waits honestly: it reads every 2 s for the first 60 s of the wait and then every 5 s, plans no read while the tab is hidden (however long), reads once at once when the tab is shown again, and counts the seconds from waiting_since with the late line from 120 s", async (t) => {
  const PID = "11111111-2222-4333-8444-555555555555";
  /** @type {number[]} the seconds of the wait at each read */
  const reads = [];
  let clock = T + 1000;
  /** @type {Promise<void> | null} a read held open until the test lets it answer */
  let hold = null;
  const w = await pageWorld(t, "js/pages/interview.js", {
    search: `?id=${PID}`,
    clock,
    api: async (method, p) => {
      if (method === "GET" && p === `/api/projects/${PID}/interview`) {
        reads.push(Math.round((clock - T) / 1000));
        if (hold !== null) await hold;
        return {
          ok: true,
          status: 200,
          body: {
            interview: {
              id: "iv",
              status: "active",
              end_reason: null,
              question_count: 0,
              max_questions: 15,
              questions: [],
              open: null,
              job: { state: "queued", waiting_since: SINCE },
              draft: null,
              spec_version: null,
            },
          },
        };
      }
      return { ok: false, status: 404, code: "not_found" };
    },
  });
  const at = async (/** @type {number} */ ms) => {
    clock = T + ms;
    w.setClock(clock);
  };
  /** The pauses of the planned reads (the 50 ms timer of the waiting line left out). */
  const planned = () =>
    [...w.timers.values()]
      .filter((x) => x.kind === "timeout" && x.ms !== 50)
      .map((x) => x.ms);
  const fireRead = () => w.fire((x) => x.kind === "timeout" && x.ms !== 50);
  await w.fire((x) => x.kind === "timeout" && x.ms === 50);
  assert.deepEqual(reads, [1]);
  assert.deepEqual(planned(), [2000]);
  await at(30000);
  assert.equal(await fireRead(), true);
  assert.deepEqual(planned(), [2000]);
  await at(61000);
  assert.equal(await fireRead(), true);
  assert.deepEqual(reads, [1, 30, 61]);
  assert.deepEqual(planned(), [5000]);
  // Hidden: the planned read is dropped and nothing is read while hidden.
  w.doc.hidden = true;
  await w.doc.fire("visibilitychange");
  assert.deepEqual(planned(), []);
  await at(300000);
  assert.equal(await fireRead(), false);
  assert.deepEqual(reads, [1, 30, 61]);
  // Shown again: one read at once, then the slow pace.
  await at(301000);
  w.doc.hidden = false;
  await w.doc.fire("visibilitychange");
  assert.deepEqual(reads, [1, 30, 61, 301]);
  assert.deepEqual(planned(), [5000]);
  // A read that answers while the tab is hidden plans no next read either; showing the tab reads once at once.
  /** @type {() => void} */
  let release = () => {};
  hold = new Promise((resolve) => {
    release = () => resolve();
  });
  await at(306000);
  const pending = fireRead();
  w.doc.hidden = true;
  await w.doc.fire("visibilitychange");
  hold = null;
  release();
  assert.equal(await pending, true);
  assert.deepEqual(reads, [1, 30, 61, 301, 306]);
  assert.deepEqual(planned(), []);
  await at(400000);
  w.doc.hidden = false;
  await w.doc.fire("visibilitychange");
  assert.deepEqual(reads, [1, 30, 61, 301, 306, 400]);
  assert.deepEqual(planned(), [5000]);
  // The seconds of the line and the late line, by the page's one-second ticker.
  await w.fire((x) => x.kind === "interval" && x.ms === 1000);
  const wait = w.doc.getElementById("iv-wait");
  assert.equal(wait.hidden, false);
  assert.equal(wait.textContent, "Аналитик думает… 6 мин 40 с");
  assert.equal(w.doc.getElementById("iv-late").hidden, false);
});

test("IVW-5 the page waits honestly for the ТЗ draft too (decisions/0146 Addition 5): after the end of the interview it reads every 2 s for the first 60 s of the draft's wait (from the draft's waiting_since) and then every 5 s, plans no read while the tab is hidden, reads once at once when it is shown again, and the line «Аналитик пишет ТЗ… N с» counts from the draft's waiting_since", async (t) => {
  const PID = "11111111-2222-4333-8444-555555555555";
  /** @type {number[]} the seconds of the draft's wait at each read */
  const reads = [];
  let clock = T + 1000;
  const w = await pageWorld(t, "js/pages/interview.js", {
    search: `?id=${PID}`,
    clock,
    api: async (method, p) => {
      if (method === "GET" && p === `/api/projects/${PID}/interview`) {
        reads.push(Math.round((clock - T) / 1000));
        return {
          ok: true,
          status: 200,
          body: {
            interview: {
              id: "iv",
              status: "done",
              end_reason: "user",
              question_count: 1,
              max_questions: 15,
              questions: [
                {
                  n: 1,
                  text: "Вопрос 1?",
                  options: ["Да", "Нет"],
                  demo: false,
                  answer: { kind: "dont_know" },
                },
              ],
              open: null,
              // The question job ended long ago; only the draft's own start may set the pace.
              job: null,
              draft: { state: "queued", waiting_since: SINCE },
              spec_version: null,
            },
          },
        };
      }
      return { ok: false, status: 404, code: "not_found" };
    },
  });
  const at = async (/** @type {number} */ ms) => {
    clock = T + ms;
    w.setClock(clock);
  };
  /** The pauses of the planned reads (the 50 ms timer of the waiting line left out). */
  const planned = () =>
    [...w.timers.values()]
      .filter((x) => x.kind === "timeout" && x.ms !== 50)
      .map((x) => x.ms);
  const fireRead = () => w.fire((x) => x.kind === "timeout" && x.ms !== 50);
  await w.fire((x) => x.kind === "timeout" && x.ms === 50);
  assert.deepEqual(reads, [1]);
  assert.equal(w.doc.getElementById("iv-wait").hidden, true);
  assert.equal(
    w.doc.getElementById("iv-draft-wait").textContent,
    "Аналитик пишет ТЗ… 1 с",
  );
  assert.deepEqual(planned(), [2000]);
  await at(59000);
  assert.equal(await fireRead(), true);
  assert.deepEqual(planned(), [2000]);
  await at(60000);
  assert.equal(await fireRead(), true);
  assert.deepEqual(reads, [1, 59, 60]);
  assert.deepEqual(planned(), [5000]);
  // Hidden: the planned read is dropped and nothing is read while hidden.
  w.doc.hidden = true;
  await w.doc.fire("visibilitychange");
  assert.deepEqual(planned(), []);
  await at(200000);
  assert.equal(await fireRead(), false);
  assert.deepEqual(reads, [1, 59, 60]);
  // Shown again: one read at once, then the slow pace.
  w.doc.hidden = false;
  await w.doc.fire("visibilitychange");
  assert.deepEqual(reads, [1, 59, 60, 200]);
  assert.deepEqual(planned(), [5000]);
  await w.fire((x) => x.kind === "interval" && x.ms === 1000);
  assert.equal(
    w.doc.getElementById("iv-draft-wait").textContent,
    "Аналитик пишет ТЗ… 3 мин 20 с",
  );
  assert.equal(w.doc.getElementById("iv-late").hidden, false);
});
