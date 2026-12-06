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
import { pageWorld, settle } from "../fixtures/minidom.js";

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

test("IVW-4 the interview page waits honestly: it reads every 2 s for the first 60 s of the wait and then every 5 s, plans no read while the tab is hidden (however long), reads once, immediately, when the tab is shown again, and counts the seconds from waiting_since with the late line from 120 s", async (t) => {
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

test("IVW-5 the page waits honestly for the ТЗ draft too (decisions/0146 Addition 5): after the end of the interview it reads every 2 s for the first 60 s of the draft's wait (from the draft's waiting_since) and then every 5 s, plans no read while the tab is hidden, reads once, immediately, when it is shown again, and the line «Аналитик пишет ТЗ… N с» counts from the draft's waiting_since", async (t) => {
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

// ---- the words round of decisions/0146 Additions 10 and 11 (step 06i): IVW-6…IVW-9 run the real page scripts on the
// DOM model with the frame saying the words of the texts module (pageWorld `lang`); every expected text is this
// test's own literal, never read from the texts module.

const PID = "11111111-2222-4333-8444-555555555555";

/**
 * An interview read of the API with the fields the page reads; `over` sets the case.
 * @param {Record<string, unknown>} over
 */
const read = (over) => ({
  id: "iv",
  status: "active",
  end_reason: null,
  question_count: 0,
  max_questions: 15,
  questions: [],
  open: null,
  job: null,
  draft: null,
  spec_version: null,
  ...over,
});

/** A question of the read. @param {number} n @param {unknown} answer */
const asked = (n, answer) => ({
  n,
  text: `Вопрос ${n}?`,
  options: ["Да", "Нет"],
  demo: false,
  answer,
});

const QUEUED = Object.freeze({ state: "queued", waiting_since: SINCE });
const FAILED = Object.freeze({ state: "failed", waiting_since: SINCE });

/**
 * The real interview page with a fake clock: every GET answers `o.state()` (the test changes it between reads),
 * a POST …/interview/<name> answers `o.posts[name]()` and is recorded in `sent`.
 * @param {import("node:test").TestContext} t
 * @param {{ clock: number, state: () => any, posts?: Record<string, () => any>, lang?: string, role?: string }} o
 */
async function interviewPage(t, o) {
  /** @type {string[]} */
  const sent = [];
  const w = await pageWorld(t, "js/pages/interview.js", {
    search: `?id=${PID}`,
    clock: o.clock,
    lang: o.lang,
    role: o.role,
    api: async (method, p) => {
      if (method === "GET" && p === `/api/projects/${PID}/interview`)
        return { ok: true, status: 200, body: { interview: o.state() } };
      const prefix = `/api/projects/${PID}/interview/`;
      if (method === "POST" && p.startsWith(prefix)) {
        const name = p.slice(prefix.length);
        sent.push(name);
        const answer = o.posts?.[name];
        if (answer !== undefined)
          return { ok: true, status: 200, body: answer() };
      }
      return { ok: false, status: 404, code: "not_found" };
    },
  });
  return {
    ...w,
    sent,
    /** @param {string} id */
    byId: (id) => w.doc.getElementById(id),
    /** The 50 ms timer that fills a waiting line that has just appeared. */
    fillLines: () => w.fire((x) => x.kind === "timeout" && x.ms === 50),
    /** One tick of the seconds. */
    tick: () => w.fire((x) => x.kind === "interval" && x.ms === 1000),
    /** The planned next read. */
    reread: () => w.fire((x) => x.kind === "timeout" && x.ms !== 50),
  };
}

test("IVW-6 the waiting lines count in minutes and seconds over 60 s (decisions/0146 Additions 10 and 11): 0, 59 and 60 s in seconds, 61 s «1 мин 1 с», 119 s «1 мин 59 с», 120 s «2 мин», 126 s «2 мин 6 с», 3 601 s «60 мин 1 с», in ru, kk and en, on the question's line #iv-wait and the draft's line #iv-draft-wait, both when the line is filled and on every tick, the count in its own .num node", async (t) => {
  /** @type {Array<[number, string, string, string]>} the seconds, then the count in ru, kk and en */
  const COUNTS = [
    [0, "0 с", "0 с", "0 s"],
    [59, "59 с", "59 с", "59 s"],
    [60, "60 с", "60 с", "60 s"],
    [61, "1 мин 1 с", "1 мин 1 с", "1 min 1 s"],
    [119, "1 мин 59 с", "1 мин 59 с", "1 min 59 s"],
    [120, "2 мин", "2 мин", "2 min"],
    [126, "2 мин 6 с", "2 мин 6 с", "2 min 6 s"],
    [3601, "60 мин 1 с", "60 мин 1 с", "60 min 1 s"],
  ];
  const LANGS = /** @type {const} */ (["ru", "kk", "en"]);
  /** The words before the count of each line, in ru, kk and en. */
  const LINES = {
    "iv-wait": [
      "Аналитик думает… ",
      "Талдаушы ойлануда… ",
      "The analyst is thinking… ",
    ],
    "iv-draft-wait": [
      "Аналитик пишет ТЗ… ",
      "Талдаушы ТТ жазуда… ",
      "The analyst is writing the specification… ",
    ],
  };
  /**
   * The reads in which each line appears: first one with no job queued yet (no line), then the wait, so the line
   * appears as on the page, empty and filled 50 ms later.
   */
  const appearing = (/** @type {() => any} */ waiting) => {
    let first = true;
    return () => {
      if (!first) return waiting();
      first = false;
      return read({});
    };
  };
  /** The read in which each line shows. */
  const STATES = {
    "iv-wait": () => read({ job: QUEUED }),
    "iv-draft-wait": () =>
      read({
        status: "done",
        end_reason: "user",
        question_count: 1,
        questions: [asked(1, { kind: "dont_know" })],
        draft: QUEUED,
      }),
  };
  for (const [k, lang] of LANGS.entries())
    for (const line of /** @type {const} */ (["iv-wait", "iv-draft-wait"])) {
      const words = LINES[line][k];
      const other = line === "iv-wait" ? "iv-draft-wait" : "iv-wait";
      // Filled at 0 s, then every tick.
      const w = await interviewPage(t, {
        clock: T,
        lang,
        state: appearing(STATES[line]),
      });
      const node = w.byId(line);
      assert.equal(node.hidden, true, `${lang} ${line} before`);
      assert.equal(await w.reread(), true);
      assert.equal(node.hidden, false, `${lang} ${line}`);
      assert.equal(node.textContent, "", `${lang} ${line} empty first`);
      assert.equal(await w.fillLines(), true, `${lang} ${line} filled`);
      assert.equal(w.byId(other).hidden, true, `${lang} ${line}`);
      assert.equal(node.textContent, `${words}${COUNTS[0][k + 1]}`);
      for (const row of COUNTS.slice(1)) {
        w.setClock(T + row[0] * 1000);
        assert.equal(await w.tick(), true);
        const shown = `${lang} ${line} ${row[0]} s`;
        assert.equal(node.textContent, `${words}${row[k + 1]}`, shown);
        assert.equal(node.querySelector(".num").textContent, row[k + 1], shown);
      }
      // Filled when the wait is already over a minute (a reload 2 min 6 s into the wait).
      const late = await interviewPage(t, {
        clock: T + 126000,
        lang,
        state: appearing(STATES[line]),
      });
      assert.equal(await late.reread(), true);
      assert.equal(await late.fillLines(), true);
      assert.equal(
        late.byId(line).textContent,
        `${words}${COUNTS.find((row) => row[0] === 126)?.[k + 1]}`,
        `${lang} ${line} filled at 126 s`,
      );
    }
});

test("IVW-7 the late line names what is late, and the line under «Аналитик» says what he does now (decisions/0146 Additions 10 and 21): on the question's wait iv_late_first «Первый вопрос задерживается…» with no answer (an open question with no answer yet counts none) and iv_late «Следующий вопрос задерживается…» from the first answer on; on the ТЗ's wait iv_draft_late «ТЗ пишется дольше обычного…» with no answer and with one, never a question line and never saved answers; «Задаёт вопросы…» while the interview runs and «Составляет техническое задание…» after «Хватит»; in ru, kk and en and after a language switch", async (t) => {
  const LATE_FIRST = {
    ru: "Первый вопрос задерживается. Можно подождать или зайти позже — ничего не потеряется.",
    kk: "Бірінші сұрақ кешігіп жатыр. Күтуге немесе кейінірек кіруге болады — ештеңе жоғалмайды.",
    en: "The first question is late. You can wait or come back later — nothing will be lost.",
  };
  const LATE = {
    ru: "Следующий вопрос задерживается. Можно подождать или зайти позже — ничего не потеряется.",
    kk: "Келесі сұрақ кешігіп жатыр. Күтуге немесе кейінірек кіруге болады — ештеңе жоғалмайды.",
    en: "The next question is late. You can wait or come back later — nothing will be lost.",
  };
  const DRAFT_LATE = {
    ru: "ТЗ пишется дольше обычного. Можно подождать или зайти позже — ТЗ появится в проекте.",
    kk: "ТТ әдеттегіден ұзағырақ жазылып жатыр. Күтуге немесе кейінірек кіруге болады — ТТ жобада пайда болады.",
    en: "The specification is taking longer than usual. You can wait or come back later — it will appear in the project.",
  };
  const ASKING = {
    ru: "Задаёт вопросы, чтобы составить техническое задание (ТЗ)",
    kk: "Техникалық тапсырма (ТТ) жасау үшін сұрақтар қояды",
    en: "Asks questions to write the specification",
  };
  const WRITING = {
    ru: "Составляет техническое задание (ТЗ) по вашим ответам",
    kk: "Жауаптарыңыз бойынша техникалық тапсырма (ТТ) жасап жатыр",
    en: "Writes the specification from your answers",
  };
  // Late (130 s) with no answer, in each language.
  for (const lang of /** @type {const} */ (["ru", "kk", "en"])) {
    const w = await interviewPage(t, {
      clock: T + 130000,
      lang,
      state: () => read({ job: QUEUED }),
    });
    assert.equal(w.byId("iv-late").hidden, false, lang);
    assert.equal(w.byId("iv-late").textContent, LATE_FIRST[lang], lang);
    assert.equal(w.byId("iv-now").textContent, ASKING[lang], lang);
  }
  // Late (130 s) on the question's wait after one answer, and on the ТЗ's wait with no answer and with one, in each
  // language: the question's wait names the next question, the ТЗ's wait the ТЗ alike with or without an answer.
  const answeredOne = [asked(1, { kind: "dont_know" })];
  /** @type {Array<[string, () => any, Record<string, string>]>} */
  const LATE_WAITS = [
    [
      "question, one answer",
      () => read({ question_count: 1, questions: answeredOne, job: QUEUED }),
      LATE,
    ],
    [
      "ТЗ, no answer",
      () => read({ status: "done", end_reason: "user", draft: QUEUED }),
      DRAFT_LATE,
    ],
    [
      "ТЗ, one answer",
      () =>
        read({
          status: "done",
          end_reason: "user",
          question_count: 1,
          questions: answeredOne,
          draft: QUEUED,
        }),
      DRAFT_LATE,
    ],
  ];
  for (const lang of /** @type {const} */ (["ru", "kk", "en"]))
    for (const [name, state, want] of LATE_WAITS) {
      const w = await interviewPage(t, { clock: T + 130000, lang, state });
      const line = w.byId("iv-late");
      assert.deepEqual(
        [line.hidden, line.textContent],
        [false, want[lang]],
        `${lang} ${name}`,
      );
      if (want === DRAFT_LATE) {
        assert.equal(w.byId("iv-draft-wait").hidden, false, `${lang} ${name}`);
        assert.equal(w.byId("iv-now").textContent, WRITING[lang], lang);
      }
    }
  // One interview in ru: waiting with no answer, the first question open, its answer, then «Хватит».
  let state = read({ job: QUEUED });
  const one = [asked(1, { kind: "dont_know" })];
  const w = await interviewPage(t, {
    clock: T + 130000,
    lang: "ru",
    state: () => state,
    posts: {
      answer: () => read({ question_count: 1, questions: one, job: QUEUED }),
      finish: () =>
        read({
          status: "done",
          end_reason: "user",
          question_count: 1,
          questions: one,
          draft: QUEUED,
        }),
    },
  });
  const late = w.byId("iv-late");
  const now = w.byId("iv-now");
  assert.deepEqual(
    [late.textContent, now.textContent],
    [LATE_FIRST.ru, ASKING.ru],
  );
  state = read({ question_count: 1, questions: [asked(1, null)], open: 1 });
  assert.equal(await w.reread(), true);
  assert.equal(w.byId("iv-question").hidden, false);
  assert.equal(late.hidden, true);
  assert.deepEqual(
    [late.textContent, now.textContent],
    [LATE_FIRST.ru, ASKING.ru],
  );
  await w.byId("iv-dont-know").click();
  await settle();
  assert.deepEqual(w.sent, ["answer"]);
  assert.equal(late.hidden, false);
  assert.deepEqual([late.textContent, now.textContent], [LATE.ru, ASKING.ru]);
  await w.byId("iv-finish").click();
  await settle();
  assert.deepEqual(w.sent, ["answer", "finish"]);
  assert.equal(w.byId("iv-draft-wait").hidden, false);
  assert.equal(late.hidden, false);
  assert.deepEqual(
    [late.textContent, now.textContent],
    [DRAFT_LATE.ru, WRITING.ru],
  );
  // The language buttons: both lines follow.
  for (const lang of /** @type {const} */ (["en", "kk", "ru"])) {
    await w.switchLang(lang);
    assert.deepEqual(
      [late.textContent, now.textContent],
      [DRAFT_LATE[lang], WRITING[lang]],
      lang,
    );
  }
});

test("IVW-8 «Хватит — составьте ТЗ» stands in the bar at any time while the interview runs, before the first question too (REQ-122; decisions/0146 Addition 11), and is the quieter control (class quiet) only while the error of the AI shows: on the error with no question yet and after an answer, not before it, not once «Повторить» queued the job again and not beside a question; a viewer and a finished interview have no bar", async (t) => {
  let state = read({ job: QUEUED });
  const one = [asked(1, { kind: "dont_know" })];
  const w = await interviewPage(t, {
    clock: T + 5000,
    lang: "ru",
    state: () => state,
    posts: {
      retry: () => read({ job: QUEUED }),
      answer: () => read({ question_count: 1, questions: one, job: FAILED }),
      finish: () =>
        read({
          status: "done",
          end_reason: "user",
          question_count: 2,
          questions: [...one, asked(2, null)],
          draft: QUEUED,
        }),
    },
  });
  const bar = w.byId("ticket");
  const finish = w.byId("iv-finish");
  const error = w.byId("iv-error");
  /** What the bar shows now: [bar shown, «Хватит» quiet, error shown]. */
  const seen = () => [
    !bar.hidden,
    finish.classList.contains("quiet"),
    !error.hidden,
  ];
  // Before the first question: the bar and «Хватит» in its full weight.
  assert.deepEqual(seen(), [true, false, false], "before the first question");
  assert.equal(finish.hidden, false);
  // The AI failed before any question: the error, «Повторить», and «Хватит» quiet.
  state = read({ job: FAILED });
  assert.equal(await w.reread(), true);
  assert.deepEqual(seen(), [true, true, true], "error, no question yet");
  assert.equal(w.byId("iv-retry").hidden, false);
  // «Повторить» queues the job again: «Хватит» in its full weight again.
  await w.byId("iv-retry").click();
  await settle();
  assert.deepEqual(w.sent, ["retry"]);
  assert.deepEqual(seen(), [true, false, false], "after «Повторить»");
  // The first question comes: no quiet beside a question.
  state = read({ question_count: 1, questions: [asked(1, null)], open: 1 });
  assert.equal(await w.reread(), true);
  assert.deepEqual(seen(), [true, false, false], "a question");
  // Its answer, then the AI fails: quiet again beside the error.
  await w.byId("iv-dont-know").click();
  await settle();
  assert.deepEqual(seen(), [true, true, true], "error after an answer");
  // «Хватит» ends the interview: no bar.
  await finish.click();
  await settle();
  assert.deepEqual(w.sent, ["retry", "answer", "finish"]);
  assert.deepEqual(seen(), [false, false, false], "done");
  // A viewer has no bar, neither waiting nor on the error.
  for (const job of [QUEUED, FAILED]) {
    const v = await interviewPage(t, {
      clock: T + 5000,
      lang: "ru",
      role: "viewer",
      state: () => read({ job }),
    });
    assert.equal(v.byId("ticket").hidden, true, job.state);
    assert.equal(v.byId("iv-retry").hidden, true, job.state);
  }
});

test("IVW-9 the project page before the interview (decisions/0146 Addition 10): at stage draft the status line tells a person who may write (org_owner, org_admin, member) to start the interview, beside «Начать опрос», and keeps the line of the Sai team for a viewer, who has no «Начать опрос»; in ru, kk and en; at stage interview the line is gone and «Продолжить опрос» shows", async (t) => {
  const START = {
    ru: "Начните опрос: ИИ-аналитик задаст несколько вопросов по вашей идее и составит техническое задание (ТЗ).",
    kk: "Сауалнаманы бастаңыз: ЖИ-талдаушы идеяңыз бойынша бірнеше сұрақ қойып, техникалық тапсырма (ТТ) жасайды.",
    en: "Start the interview: the AI analyst will ask a few questions about your idea and write the specification.",
  };
  const TEAM = {
    ru: "Сейчас заявка у команды Sai: она изучит идею и свяжется с вами.",
    kk: "Қазір өтінім Sai командасында: ол идеяны зерттеп, сізбен хабарласады.",
    en: "Your request is with the Sai team now: they will study the idea and get back to you.",
  };
  /** @param {string} role @param {string} lang @param {string} stage */
  const open = (role, lang, stage) =>
    pageWorld(t, "js/pages/project.js", {
      search: `?id=${PID}`,
      role,
      lang,
      api: async (method, p) =>
        method === "GET" && p === `/api/projects/${PID}`
          ? {
              ok: true,
              status: 200,
              body: {
                id: PID,
                title: "Кофейня",
                stage,
                quick_facts: { what: "site", whom: "customers", lang: "ru" },
                versions: [
                  {
                    version: 1,
                    text: "Сайт кофейни",
                    reason: null,
                    author: { name: "U" },
                    created_at: SINCE,
                  },
                ],
              },
            }
          : { ok: false, status: 404, code: "not_found" },
    });
  /** @type {Array<[string, string, boolean]>} the role, the language, whether it may start */
  const table = [
    ["org_owner", "ru", true],
    ["org_owner", "kk", true],
    ["org_owner", "en", true],
    ["org_admin", "ru", true],
    ["member", "en", true],
    ["viewer", "ru", false],
    ["viewer", "kk", false],
    ["viewer", "en", false],
  ];
  for (const [role, lang, starts] of table) {
    const w = await open(role, lang, "draft");
    const next = w.doc.getElementById("next");
    assert.equal(w.doc.getElementById("app").hidden, false);
    assert.equal(next.hidden, false, `${role} ${lang}`);
    assert.equal(
      next.textContent,
      starts ? START[lang] : TEAM[lang],
      `${role} ${lang}`,
    );
    assert.equal(
      w.doc.getElementById("start-interview").hidden,
      !starts,
      `${role} ${lang}`,
    );
  }
  for (const role of ["org_owner", "viewer"]) {
    const w = await open(role, "ru", "interview");
    assert.equal(w.doc.getElementById("next").hidden, true, role);
    assert.equal(w.doc.getElementById("start-interview").hidden, true, role);
    assert.equal(w.doc.getElementById("open-interview").hidden, false, role);
  }
});

// ---- the third words round (decisions/0146 Additions 14 and 16; step 06k): what to expect under a waiting line and
// the question counter. Every expected text is this test's own literal.

test("IVW-10 under a waiting line the page says what to expect (decisions/0146 Additions 14 and 16): #iv-expect says the question hint while a question is awaited, the ТЗ hint with «ответы сохранены» while the ТЗ is awaited after at least one answer and the hint without it while the ТЗ is awaited with no answer (an asked question not answered counts none), in ru, kk and en and after a language switch; hidden beside an open question, an error of the AI or of the ТЗ and with nothing awaited; a world with no language asked writes the keys again after one with a language", async (t) => {
  const WAIT = {
    ru: "Обычно вопрос готов быстро. Страницу можно закрыть — ничего не потеряется.",
    kk: "Әдетте сұрақ тез дайын болады. Бетті жабуға болады — ештеңе жоғалмайды.",
    en: "A question is usually ready quickly. You can close the page — nothing will be lost.",
  };
  const DRAFT = {
    ru: "ТЗ обычно пишется дольше, чем вопрос. Страницу можно закрыть — ответы сохранены, а ТЗ появится в проекте.",
    kk: "ТТ әдетте сұрақтан ұзағырақ жазылады. Бетті жабуға болады — жауаптарыңыз сақталды, ал ТТ жобада пайда болады.",
    en: "The specification usually takes longer than a question. You can close the page — your answers are saved and the specification will appear in the project.",
  };
  const DRAFT_FIRST = {
    ru: "ТЗ обычно пишется дольше, чем вопрос. Страницу можно закрыть — ТЗ появится в проекте.",
    kk: "ТТ әдетте сұрақтан ұзағырақ жазылады. Бетті жабуға болады — ТТ жобада пайда болады.",
    en: "The specification usually takes longer than a question. You can close the page — the specification will appear in the project.",
  };
  /** The interview ended by «Хватит» with these questions, the ТЗ awaited. @param {any[]} questions */
  const writing = (questions) =>
    read({
      status: "done",
      end_reason: "user",
      question_count: questions.length,
      questions,
      draft: QUEUED,
    });
  const option = { kind: "option", option: "Да" };
  /** @type {Array<[string, any, null | Record<string, string>]>} the case, the read, the hint or null */
  const table = [
    ["a question awaited, none asked yet", read({ job: QUEUED }), WAIT],
    [
      "the next question awaited after an answer",
      read({ question_count: 1, questions: [asked(1, option)], job: QUEUED }),
      WAIT,
    ],
    ["the ТЗ awaited, no question asked", writing([]), DRAFT_FIRST],
    [
      "the ТЗ awaited, one question asked and not answered",
      writing([asked(1, null)]),
      DRAFT_FIRST,
    ],
    [
      "the ТЗ awaited after one answer «Не знаю»",
      writing([asked(1, { kind: "dont_know" })]),
      DRAFT,
    ],
    [
      "the ТЗ awaited, an answer and a question not answered",
      writing([asked(1, option), asked(2, null)]),
      DRAFT,
    ],
    [
      "an open question",
      read({ question_count: 1, questions: [asked(1, null)], open: 1 }),
      null,
    ],
    ["the AI failed on a question", read({ job: FAILED }), null],
    [
      "the AI failed on the ТЗ",
      read({
        status: "done",
        end_reason: "user",
        question_count: 1,
        questions: [asked(1, option)],
        draft: FAILED,
      }),
      null,
    ],
    ["nothing awaited", read({}), null],
  ];
  for (const lang of /** @type {const} */ (["ru", "kk", "en"]))
    for (const [name, state, hint] of table) {
      const w = await interviewPage(t, {
        clock: T + 5000,
        lang,
        state: () => state,
      });
      const expect = w.byId("iv-expect");
      const shown = `${lang} ${name}`;
      assert.equal(expect.hidden, hint === null, shown);
      if (hint !== null) assert.equal(expect.textContent, hint[lang], shown);
    }
  // One interview in ru: the question awaited, the language buttons, the question, its answer, «Хватит».
  let state = read({ job: QUEUED });
  const one = [asked(1, { kind: "dont_know" })];
  const w = await interviewPage(t, {
    clock: T + 5000,
    lang: "ru",
    state: () => state,
    posts: {
      answer: () => read({ question_count: 1, questions: one, job: QUEUED }),
      finish: () => writing(one),
    },
  });
  const expect = w.byId("iv-expect");
  assert.equal(expect.textContent, WAIT.ru);
  await w.switchLang("en");
  assert.equal(expect.textContent, WAIT.en);
  await w.switchLang("ru");
  state = read({ question_count: 1, questions: [asked(1, null)], open: 1 });
  assert.equal(await w.reread(), true);
  assert.equal(expect.hidden, true, "beside the question");
  await w.byId("iv-dont-know").click();
  await settle();
  assert.deepEqual([expect.hidden, expect.textContent], [false, WAIT.ru]);
  await w.byId("iv-finish").click();
  await settle();
  assert.deepEqual(w.sent, ["answer", "finish"]);
  assert.deepEqual([expect.hidden, expect.textContent], [false, DRAFT.ru]);
  await w.switchLang("kk");
  assert.equal(expect.textContent, DRAFT.kk);
  // «Хватит» before any answer: the ТЗ hint without the saved answers, also after a switch.
  const e = await interviewPage(t, {
    clock: T + 5000,
    lang: "en",
    state: () => read({ job: QUEUED }),
    posts: { finish: () => writing([]) },
  });
  await e.byId("iv-finish").click();
  await settle();
  assert.equal(e.byId("iv-expect").textContent, DRAFT_FIRST.en);
  await e.switchLang("ru");
  assert.equal(e.byId("iv-expect").textContent, DRAFT_FIRST.ru);
  // The fixture: a world with no language asked, after worlds with one in the same test, writes the keys.
  const keys = await interviewPage(t, {
    clock: T + 5000,
    state: () => writing([]),
  });
  assert.equal(keys.byId("iv-expect").textContent, "iv_draft_hint_first");
});

test("IVW-11 the counter «Вопрос N. Всего будет не больше 15» shows only while a question is on screen (decisions/0146 Addition 14, N-3): hidden before the first question, while the next question or the ТЗ is awaited, after an error of the AI and once the interview ended with a question still open; N is the open question's number, never more than max_questions; in ru, kk and en and after a language switch", async (t) => {
  /** The counter of question n in each language. @param {number} n */
  const COUNTER = (n) => ({
    ru: `Вопрос ${n}. Всего будет не больше 15`,
    kk: `${n}-сұрақ. Барлығы 15-тен аспайды`,
    en: `Question ${n}. There will be no more than 15`,
  });
  /** The first n questions, the last one open and not answered. @param {number} n */
  const upTo = (n) =>
    Array.from({ length: n }, (_, i) =>
      asked(i + 1, i + 1 === n ? null : { kind: "dont_know" }),
    );
  const answered = [asked(1, { kind: "dont_know" })];
  /** @type {Array<[string, any, number | null]>} the case, the read, the number shown or null */
  const table = [
    ["before the first question", read({ job: QUEUED }), null],
    [
      "the first question open",
      read({ question_count: 1, questions: upTo(1), open: 1 }),
      1,
    ],
    [
      "the seventh question open",
      read({ question_count: 7, questions: upTo(7), open: 7 }),
      7,
    ],
    [
      "question 15 of max 15",
      read({ question_count: 15, questions: upTo(15), open: 15 }),
      15,
    ],
    [
      "question 16 over max 15",
      read({ question_count: 16, questions: upTo(16), open: 16 }),
      15,
    ],
    [
      "question 12 over max 10",
      read({
        question_count: 12,
        max_questions: 10,
        questions: upTo(12),
        open: 12,
      }),
      10,
    ],
    [
      "question 3 under max 10",
      read({
        question_count: 3,
        max_questions: 10,
        questions: upTo(3),
        open: 3,
      }),
      3,
    ],
    [
      "the next question awaited after an answer",
      read({ question_count: 1, questions: answered, job: QUEUED }),
      null,
    ],
    [
      "the AI failed after an answer",
      read({ question_count: 1, questions: answered, job: FAILED }),
      null,
    ],
    [
      "the ТЗ awaited",
      read({
        status: "done",
        end_reason: "user",
        question_count: 1,
        questions: answered,
        draft: QUEUED,
      }),
      null,
    ],
    [
      "ended with a question still open",
      read({
        status: "done",
        end_reason: "user",
        question_count: 2,
        questions: upTo(2),
        open: 2,
        draft: QUEUED,
      }),
      null,
    ],
  ];
  for (const lang of /** @type {const} */ (["ru", "kk", "en"]))
    for (const [name, state, n] of table) {
      const w = await interviewPage(t, {
        clock: T + 5000,
        lang,
        state: () => state,
      });
      const progress = w.byId("iv-progress");
      const shown = `${lang} ${name}`;
      assert.equal(progress.hidden, n === null, shown);
      if (n !== null)
        assert.equal(progress.textContent, COUNTER(n)[lang], shown);
    }
  // A switch of the language: the counter follows; then the answer hides it while the next question is awaited.
  let state = read({ question_count: 3, questions: upTo(3), open: 3 });
  const w = await interviewPage(t, {
    clock: T + 5000,
    lang: "ru",
    state: () => state,
    posts: {
      answer: () =>
        read({
          question_count: 3,
          questions: upTo(4).slice(0, 3),
          job: QUEUED,
        }),
    },
  });
  const progress = w.byId("iv-progress");
  assert.equal(progress.textContent, COUNTER(3).ru);
  await w.switchLang("en");
  assert.equal(progress.textContent, COUNTER(3).en);
  await w.byId("iv-dont-know").click();
  await settle();
  assert.deepEqual(w.sent, ["answer"]);
  assert.equal(progress.hidden, true);
  state = read({ question_count: 4, questions: upTo(4), open: 4 });
  assert.equal(await w.reread(), true);
  assert.deepEqual(
    [progress.hidden, progress.textContent],
    [false, COUNTER(4).en],
  );
});

test("IVW-12 the usual-time hint and the late line are never shown together (decisions/0146 Addition 19, 08f M-1): on the question's wait and on the ТЗ's wait (with an answer and with none) #iv-expect shows at 119 s and is hidden from the tick at 120 s that shows #iv-late (the first question's line on the question's wait, the ТЗ's line on the ТЗ's wait), also after the next read and on a page opened late (130 s); once the question came and a new wait began, the hint shows again and the late line is hidden; in ru, kk and en and after a language switch", async (t) => {
  const HINT = {
    question: {
      ru: "Обычно вопрос готов быстро. Страницу можно закрыть — ничего не потеряется.",
      kk: "Әдетте сұрақ тез дайын болады. Бетті жабуға болады — ештеңе жоғалмайды.",
      en: "A question is usually ready quickly. You can close the page — nothing will be lost.",
    },
    draft: {
      ru: "ТЗ обычно пишется дольше, чем вопрос. Страницу можно закрыть — ответы сохранены, а ТЗ появится в проекте.",
      kk: "ТТ әдетте сұрақтан ұзағырақ жазылады. Бетті жабуға болады — жауаптарыңыз сақталды, ал ТТ жобада пайда болады.",
      en: "The specification usually takes longer than a question. You can close the page — your answers are saved and the specification will appear in the project.",
    },
    draftFirst: {
      ru: "ТЗ обычно пишется дольше, чем вопрос. Страницу можно закрыть — ТЗ появится в проекте.",
      kk: "ТТ әдетте сұрақтан ұзағырақ жазылады. Бетті жабуға болады — ТТ жобада пайда болады.",
      en: "The specification usually takes longer than a question. You can close the page — the specification will appear in the project.",
    },
  };
  const DRAFT_LATE = {
    ru: "ТЗ пишется дольше обычного. Можно подождать или зайти позже — ТЗ появится в проекте.",
    kk: "ТТ әдеттегіден ұзағырақ жазылып жатыр. Күтуге немесе кейінірек кіруге болады — ТТ жобада пайда болады.",
    en: "The specification is taking longer than usual. You can wait or come back later — it will appear in the project.",
  };
  /** The late line of each wait. */
  const LATE = {
    question: {
      ru: "Первый вопрос задерживается. Можно подождать или зайти позже — ничего не потеряется.",
      kk: "Бірінші сұрақ кешігіп жатыр. Күтуге немесе кейінірек кіруге болады — ештеңе жоғалмайды.",
      en: "The first question is late. You can wait or come back later — nothing will be lost.",
    },
    draft: DRAFT_LATE,
    draftFirst: DRAFT_LATE,
  };
  const one = [asked(1, { kind: "dont_know" })];
  /** @type {Array<[keyof typeof HINT, () => any]>} the hint, the read of the wait */
  const WAITS = [
    ["question", () => read({ job: QUEUED })],
    [
      "draft",
      () =>
        read({
          status: "done",
          end_reason: "user",
          question_count: 1,
          questions: one,
          draft: QUEUED,
        }),
    ],
    [
      "draftFirst",
      () => read({ status: "done", end_reason: "user", draft: QUEUED }),
    ],
  ];
  for (const lang of /** @type {const} */ (["ru", "kk", "en"]))
    for (const [hint, state] of WAITS) {
      const name = `${lang} ${hint}`;
      // At 119 s: the hint, no late line.
      const w = await interviewPage(t, { clock: T + 119000, lang, state });
      const expect = w.byId("iv-expect");
      const late = w.byId("iv-late");
      assert.deepEqual(
        [expect.hidden, expect.textContent, late.hidden],
        [false, HINT[hint][lang], true],
        `${name} 119 s`,
      );
      // The tick at 120 s shows the late line and hides the hint.
      w.setClock(T + 120000);
      assert.equal(await w.tick(), true);
      assert.deepEqual(
        [expect.hidden, late.hidden, late.textContent],
        [true, false, LATE[hint][lang]],
        name,
      );
      // The next read draws the page again: still only the late line.
      w.setClock(T + 125000);
      assert.equal(await w.reread(), true);
      assert.deepEqual([expect.hidden, late.hidden], [true, false], name);
      // A page opened late shows the late line alone at once.
      const opened = await interviewPage(t, { clock: T + 130000, lang, state });
      assert.deepEqual(
        [opened.byId("iv-expect").hidden, opened.byId("iv-late").hidden],
        [true, false],
        `${name} opened at 130 s`,
      );
    }
  // One interview in ru: late on the first question, the question comes, its answer starts a new wait.
  const AGAIN = new Date(T + 200000).toISOString();
  let state = read({ job: QUEUED });
  const w = await interviewPage(t, {
    clock: T + 130000,
    lang: "ru",
    state: () => state,
    posts: {
      answer: () =>
        read({
          question_count: 1,
          questions: one,
          job: { state: "queued", waiting_since: AGAIN },
        }),
    },
  });
  const expect = w.byId("iv-expect");
  const late = w.byId("iv-late");
  assert.deepEqual([expect.hidden, late.hidden], [true, false]);
  await w.switchLang("en");
  assert.deepEqual([expect.hidden, late.hidden], [true, false], "en");
  await w.switchLang("ru");
  state = read({ question_count: 1, questions: [asked(1, null)], open: 1 });
  w.setClock(T + 199000);
  assert.equal(await w.reread(), true);
  assert.deepEqual([expect.hidden, late.hidden], [true, true], "the question");
  w.setClock(T + 205000);
  await w.byId("iv-dont-know").click();
  await settle();
  assert.deepEqual(w.sent, ["answer"]);
  assert.deepEqual(
    [expect.hidden, expect.textContent, late.hidden],
    [false, HINT.question.ru, true],
    "a new wait",
  );
});
