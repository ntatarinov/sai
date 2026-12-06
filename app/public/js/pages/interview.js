// The page script of the AI interview (the code design M3IV, 4.10; the look of the three pages, 4 and 10): GET
// /api/projects/<id>/interview answers the questions asked so far with their answers, the open question, the state
// of the job that prepares the next question and, after the end, the state of the job that writes the ТЗ. The page
// shows the AI disclosure above everything, the open question with one card per option, «Свой ответ» and «Не знаю»
// (one tap sends the answer, POST …/interview/answer, no «Далее»), the honest waiting line with the seconds since
// the job was really queued (so a reload does not restart the count; over 60 s in minutes and seconds) and the late
// line from 120 s on (on the question's wait it names the first or the next question, on the ТЗ's wait the ТЗ, and it
// never claims saved answers), under the waiting line what to expect (the usual time and that the page can be closed;
// hidden once the late line shows), the counter «Вопрос N. Всего будет не больше 15» only while a question is on
// screen, the error of a failed job with «Повторить», «Хватит — составьте ТЗ» while the interview runs (quieter
// than «Повторить» beside an error), the answers given and, under «Аналитик», a plain line of what he does now. While a
// job is queued or running the page reads the interview again after pollDelay (2 s, after the first 60 s of the
// wait 5 s), never while the tab is hidden, and once at once when it is shown again. With no interview it goes to the
// project page; once version 1 of the ТЗ exists it goes to the ТЗ page. A viewer reads and presses nothing. The id
// comes from ?id=; anything but a uuid shows the text of not_found.

import { TEXTS } from "../../shared/i18n/texts.js";
import { TEXT } from "../../shared/ai/limits.js";
import { answerFinding } from "../../shared/interview/answer.js";
import { pollDelay, waitingState } from "../../shared/interview/waiting.js";
import { call, errorKey, me, mountFrame, signedOut } from "../api.js";
import {
  SYSTEM_DARK,
  drawAvatars,
  el,
  fill,
  onMediaChange,
  text,
} from "../dom.js";
import { drawnTheme } from "../theme.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The codes after which a new read of the interview cannot help: the page stops reading. */
const FINAL_CODES = Object.freeze(["not_found", "auth_required", "forbidden"]);

/**
 * @typedef {{ n: number, text: string, options: string[], demo: boolean, answer: null | { kind: string, option?: string, text?: string } }} Question
 * @typedef {{ state: string, waiting_since: string }} JobState
 * @typedef {{ id: string, status: string, end_reason: string | null, question_count: number, max_questions: number, questions: Question[], open: number | null, job: JobState | null, draft: JobState | null, spec_version: number | null }} InterviewRead
 */

/**
 * Whether the work of a job is still to come: queued or running (any state but failed, so a state this page does
 * not know is waited for, never shown as an error).
 * @param {JobState | null | undefined} job
 * @returns {job is JobState}
 */
const pending = (job) =>
  job !== null && job !== undefined && job.state !== "failed";

/**
 * @param {Document} doc
 * @param {Window} win
 * @returns {void}
 */
function start(doc, win) {
  /** @type {InterviewRead | null} the last answer of the server */
  let state = null;
  const frame = mountFrame(doc, () => {
    if (state !== null) render(state, false);
  });
  const t = (/** @type {string} */ key) => text(TEXTS, key, frame.lang());
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (doc.getElementById(id));
  const button = (/** @type {string} */ id) =>
    /** @type {HTMLButtonElement} */ (doc.getElementById(id));
  const err = byId("err");
  const head = byId("iv-head");
  const doing = byId("iv-now");
  const question = byId("iv-question");
  const wait = byId("iv-wait");
  const draftWait = byId("iv-draft-wait");
  const progress = byId("iv-progress");
  const expect = byId("iv-expect");
  const late = byId("iv-late");
  const cards = byId("iv-options");
  const own = button("iv-own");
  const ownForm = /** @type {HTMLFormElement} */ (byId("iv-own-form"));
  const ownText = /** @type {HTMLTextAreaElement} */ (byId("iv-own-text"));
  const ownErr = byId("iv-own-err");
  const ownCount = byId("iv-own-count");
  const ownSend = button("iv-own-send");
  const dontKnow = button("iv-dont-know");
  const finish = button("iv-finish");
  const retry = button("iv-retry");
  const draftRetry = button("iv-draft-retry");
  const bar = byId("ticket");
  const toAnswers = /** @type {HTMLAnchorElement} */ (byId("iv-to-answers"));
  const history = byId("iv-history");
  const list = byId("iv-list");

  const id = new URLSearchParams(win.location.search).get("id");
  if (id === null || !UUID.test(id)) {
    byId("missing").hidden = false;
    return;
  }
  const pid = id;
  const base = `/api/projects/${pid}`;

  /** Whether the reader may only read (a viewer, or no membership). */
  let readOnly = true;
  /** @type {number | null} the number of the question whose cards are drawn */
  let drawn = null;
  /** Whether an answer is being sent. */
  let sending = false;
  /** Whether the error line shows a failed read (cleared by the next good read). */
  let readFailed = false;
  /** @type {number | null} the timer of the next read */
  let timer = null;
  /** Whether a read came due while the tab was hidden (it runs once when the tab is shown again). */
  let due = false;
  /** @type {number | null} the timer of the seconds */
  let ticker = null;

  // ---- the avatar of the analyst: drawn now and again when the theme changes ----
  const redraw = () =>
    drawAvatars(doc, /** @type {any} */ (win), drawnTheme(doc, win));
  redraw();
  doc.getElementById("theme")?.addEventListener("click", redraw);
  onMediaChange(win.matchMedia(SYSTEM_DARK), redraw);

  // ---- the waiting line ----

  /**
   * The time waited in words: up to 60 s the seconds («45 с»), over 60 s the minutes and the seconds («2 мин 6 с»;
   * «2 мин» on a whole minute).
   * @param {number} seconds
   * @returns {string}
   */
  const clock = (seconds) => {
    if (seconds <= 60) return fill(t("iv_sec"), { n: seconds });
    const minutes = fill(t("iv_min"), { n: Math.floor(seconds / 60) });
    const rest = seconds % 60;
    return rest === 0
      ? minutes
      : `${minutes} ${fill(t("iv_sec"), { n: rest })}`;
  };

  /**
   * Fills a waiting line: the words of its key around the number, the number in its own text node, so the
   * live region announces the line when it appears and not every second (its aria-relevant is "additions").
   * @param {HTMLElement} node
   * @param {string} key
   * @param {string} since
   * @returns {void}
   */
  const fillBubble = (node, key, since) => {
    const [before, after = ""] = t(key).split("{n}");
    const count = el("span", { cls: "num" });
    count.append(
      doc.createTextNode(clock(waitingState(since, Date.now()).seconds)),
    );
    node.replaceChildren(before, count, after);
    node.setAttribute("data-key", key);
    node.setAttribute("data-since", since);
  };

  /**
   * Shows or hides a waiting line. A line that appears gets its words a moment after it is shown, so a screen
   * reader hears it once.
   * @param {HTMLElement} node
   * @param {string} key
   * @param {string | null} since null hides it
   * @returns {void}
   */
  const showBubble = (node, key, since) => {
    if (since === null) {
      node.hidden = true;
      node.replaceChildren();
      node.removeAttribute("data-since");
      return;
    }
    const same =
      !node.hidden &&
      node.getAttribute("data-since") === since &&
      node.getAttribute("data-key") === key &&
      node.getAttribute("data-in") === frame.lang();
    if (same) return;
    node.setAttribute("data-in", frame.lang());
    if (node.hidden) {
      node.hidden = false;
      node.replaceChildren();
      node.setAttribute("data-since", since);
      win.setTimeout(() => {
        if (!node.hidden && node.getAttribute("data-since") === since)
          fillBubble(node, key, since);
      }, 50);
      return;
    }
    fillBubble(node, key, since);
  };

  /**
   * Counts the seconds of the line shown and shows the late line from 120 s on; the usual-time hint under the line is
   * hidden while the late line shows, so «быстро» never stands beside «задерживается».
   */
  const tick = () => {
    let isLate = false;
    let shown = false;
    for (const node of [wait, draftWait]) {
      const since = node.getAttribute("data-since");
      if (node.hidden || since === null) continue;
      shown = true;
      const now = waitingState(since, Date.now());
      isLate = now.late;
      const count = node.querySelector(".num");
      const value = clock(now.seconds);
      if (count !== null && count.firstChild !== null) {
        const textNode = /** @type {Text} */ (count.firstChild);
        if (textNode.data !== value) textNode.data = value;
      }
    }
    late.hidden = !isLate;
    if (isLate) expect.hidden = true;
    if (!shown && ticker !== null) {
      win.clearInterval(ticker);
      ticker = null;
    }
    if (shown && ticker === null) ticker = win.setInterval(tick, 1000);
  };

  // ---- the answer controls ----

  /** @returns {HTMLButtonElement[]} every option card drawn now */
  const optionCards = () =>
    /** @type {HTMLButtonElement[]} */ ([
      ...cards.querySelectorAll("button.iv-option"),
    ]);

  /**
   * Enables or disables every answer control of the panel.
   * @param {boolean} off
   * @returns {void}
   */
  const lockAnswers = (off) => {
    for (const b of [...optionCards(), own, ownSend, dontKnow])
      b.disabled = off;
    ownText.readOnly = off;
  };

  /** The count of the own answer: code points used of 2 000, in the error colour above the limit. */
  const countOwn = () => {
    const used = [...ownText.value].length;
    ownCount.textContent = fill(t("fld_limit"), { n: used });
    ownCount.classList.toggle("over", used > TEXT.answer);
  };

  /**
   * Shows or clears the error of the own answer field.
   * @param {boolean} shown
   * @returns {void}
   */
  const ownError = (shown) => {
    if (shown) {
      ownText.setAttribute("aria-invalid", "true");
      frame.say(ownErr, "auth_err_bad_answer");
      ownErr.hidden = false;
    } else {
      ownText.removeAttribute("aria-invalid");
      frame.clear(ownErr);
      ownErr.hidden = true;
    }
  };

  /** Closes the own answer form and shows «Свой ответ» again. */
  const closeOwn = () => {
    ownForm.hidden = true;
    own.hidden = false;
    ownText.value = "";
    ownError(false);
    countOwn();
  };

  /**
   * Draws the cards of a question: one per option in the AI's order, then «Свой ответ», then «Не знаю».
   * @param {Question} q
   * @returns {void}
   */
  const drawCards = (q) => {
    for (const old of optionCards()) old.remove();
    cards.setAttribute("aria-label", q.text);
    const made = q.options.map((option) => {
      const card = el(
        "button",
        { cls: "card iv-option", attrs: { type: "button" } },
        [el("span", { cls: "cl", text: option })],
      );
      card.addEventListener("click", () =>
        send(
          { kind: "option", option },
          /** @type {HTMLButtonElement} */ (card),
        ),
      );
      return card;
    });
    cards.prepend(...made);
    dontKnow.removeAttribute("aria-pressed");
    closeOwn();
    drawn = q.n;
  };

  // ---- the view ----

  /**
   * Draws the page from an answer of the server.
   * @param {InterviewRead} iv
   * @param {boolean} fresh whether this answer is new (not a redraw for another language)
   * @returns {void}
   */
  function render(iv, fresh) {
    const before = state;
    state = iv;
    const active = iv.status === "active";
    const q =
      iv.open === null ? undefined : iv.questions.find((x) => x.n === iv.open);
    const answered = iv.questions.filter((x) => x.answer !== null);

    byId("iv-disclosure").hidden = false;
    byId("iv-test-ai").hidden = !iv.questions.some((x) => x.demo === true);
    head.hidden = false;
    frame.say(doing, active ? "iv_now_asking" : "iv_now_writing");

    // The question, or the waiting line in its place.
    question.hidden = q === undefined;
    if (q !== undefined) question.textContent = q.text;
    showBubble(
      wait,
      "iv_wait",
      active && q === undefined && pending(iv.job)
        ? iv.job.waiting_since
        : null,
    );
    showBubble(
      draftWait,
      "iv_draft_wait",
      !active && pending(iv.draft) ? iv.draft.waiting_since : null,
    );
    // The late line names what is late: the ТЗ on the ТЗ's wait (with an answer or with none), else the first
    // question before any answer and the next question after one.
    frame.say(
      late,
      !draftWait.hidden
        ? "iv_draft_late"
        : answered.length > 0
          ? "iv_late"
          : "iv_late_first",
    );
    // What to expect while a line waits: the usual time and that nothing is lost when the page is closed;
    // the ТЗ wait says the answers are saved only once there is one (tick hides it once late).
    const hint = !wait.hidden
      ? "iv_wait_hint"
      : !draftWait.hidden
        ? answered.length > 0
          ? "iv_draft_hint"
          : "iv_draft_hint_first"
        : null;
    expect.hidden = hint === null;
    if (hint !== null) frame.say(expect, hint);
    // The counter only while a question is on screen (none before the first question came).
    progress.hidden = !(active && q !== undefined);
    if (active && q !== undefined)
      frame.say(progress, "iv_progress", {
        n: String(Math.min(iv.max_questions, q.n)),
      });
    tick();

    // The errors of the AI, each with «Повторить» for a person who may write.
    const failed =
      active && q === undefined && iv.job !== null && iv.job.state === "failed";
    byId("iv-error").hidden = !failed;
    retry.hidden = readOnly;
    byId("iv-draft-error").hidden = !(
      !active &&
      iv.draft !== null &&
      iv.draft.state === "failed"
    );
    draftRetry.hidden = readOnly;

    // The cards of the open question.
    const asking = active && q !== undefined && !readOnly;
    cards.hidden = !asking;
    if (asking && (drawn !== q.n || optionCards().length === 0)) drawCards(q);
    if (!asking) drawn = null;
    if (asking && !sending) lockAnswers(false);

    // The bar: the way to the answers and «Хватит — составьте ТЗ», at any time while the interview runs; beside the
    // error of the AI it is a quieter control than «Повторить».
    bar.hidden = !active || readOnly;
    finish.classList.toggle("quiet", failed);
    toAnswers.hidden = answered.length === 0;
    toAnswers.textContent = `${t("iv_answers")} · ${answered.length}`;

    // The answers given, in question order.
    history.hidden = answered.length === 0;
    list.replaceChildren(
      ...answered.map((x) => {
        const a = /** @type {NonNullable<Question["answer"]>} */ (x.answer);
        const shown =
          a.kind === "option"
            ? String(a.option)
            : a.kind === "dont_know"
              ? t("iv_dont_know")
              : String(a.text);
        return el("li", {}, [
          el("span", { cls: "rn" }, [
            el("small", { text: `${x.n}. ${x.text}` }),
            el("span", { cls: "pre", text: shown }),
          ]),
        ]);
      }),
    );

    // The focus: on a new question, so the next Tab reaches its first card.
    if (fresh && before !== null && q !== undefined && before.open !== q.n)
      question.focus();
  }

  // ---- reading ----

  /**
   * The pause before the next read: pollDelay of the moment the job waited on was queued (the question job while the
   * interview runs, else the draft job; none known while the next job is not queued yet).
   * @returns {number}
   */
  const nextDelay = () => {
    const job =
      state === null
        ? null
        : state.status === "active"
          ? state.job
          : state.draft;
    return pollDelay(job?.waiting_since ?? null, Date.now());
  };

  /**
   * Plans the next read of the interview; while the tab is hidden none is planned, the read only comes due.
   * @param {number} [ms]
   */
  const later = (ms = nextDelay()) => {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
    if (doc.hidden) {
      due = true;
      return;
    }
    timer = win.setTimeout(() => {
      timer = null;
      if (doc.hidden) due = true;
      else load();
    }, ms);
  };

  // No read while the tab is hidden; one read at once when it is shown again, if one came due.
  doc.addEventListener("visibilitychange", () => {
    if (doc.hidden) {
      if (timer !== null) {
        win.clearTimeout(timer);
        timer = null;
        due = true;
      }
      return;
    }
    if (due) {
      due = false;
      load();
    }
  });

  /** Whether the state waits for a job (or for the next one to be queued), so the page reads again. */
  const waiting = () =>
    state !== null &&
    (state.status === "active"
      ? state.open === null && (state.job === null || pending(state.job))
      : pending(state.draft));

  /**
   * Reads the interview and draws it; goes to the project page with no interview and to the ТЗ page once
   * version 1 exists.
   * @returns {Promise<void>}
   */
  async function load() {
    const result = await call("GET", `${base}/interview`);
    if (!result.ok) {
      if (result.code === "not_found") {
        for (const node of byId("missing").parentElement?.children ?? [])
          if (node instanceof HTMLElement) node.hidden = node.id !== "missing";
        bar.hidden = true;
        history.hidden = true;
        return;
      }
      frame.say(err, errorKey(result.code));
      readFailed = true;
      if (!FINAL_CODES.includes(result.code))
        later(
          result.retryAfter === undefined
            ? nextDelay()
            : Math.max(nextDelay(), result.retryAfter * 1000),
        );
      return;
    }
    if (readFailed) {
      frame.clear(err);
      readFailed = false;
    }
    const iv = /** @type {InterviewRead | null} */ (result.body.interview);
    if (iv === null) {
      win.location.replace(`/project.html?id=${encodeURIComponent(pid)}`);
      return;
    }
    if (iv.spec_version !== null && iv.spec_version !== undefined) {
      win.location.replace(`/spec.html?id=${encodeURIComponent(pid)}`);
      return;
    }
    render(iv, true);
    if (waiting()) later();
  }

  /**
   * Draws the answer of a write that returns the interview and reads again while a job is pending; a
   * question_closed or interview_closed refusal shows its text and reads the interview again.
   * @param {import("../api.js").CallResult} result
   * @returns {boolean} whether the write was accepted
   */
  const after = (result) => {
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      if (
        result.code === "question_closed" ||
        result.code === "interview_closed"
      )
        load();
      return false;
    }
    render(/** @type {InterviewRead} */ (result.body), true);
    if (waiting()) later();
    return true;
  };

  /**
   * Sends one answer to the open question: checked here first with the rule of the server, then sent at once.
   * The tapped card shows it is pressed and every answer control waits for the answer of the server.
   * @param {{ kind: string, option?: string, text?: string }} answer
   * @param {HTMLButtonElement | null} card the card tapped, or null for the own answer
   * @returns {Promise<void>}
   */
  async function send(answer, card) {
    if (sending || state === null || state.open === null) return;
    const q = state.questions.find((x) => x.n === state?.open);
    if (q === undefined) return;
    frame.clear(err);
    if (answerFinding(answer, { options: q.options }) !== null) {
      if (answer.kind === "text") {
        ownError(true);
        ownText.focus();
      } else frame.say(err, "auth_err_bad_answer");
      return;
    }
    sending = true;
    if (card !== null) card.setAttribute("aria-pressed", "true");
    lockAnswers(true);
    const result = await call("POST", `${base}/interview/answer`, {
      question: q.n,
      answer,
    });
    sending = false;
    if (card !== null) card.removeAttribute("aria-pressed");
    if (!result.ok && result.code === "bad_answer" && answer.kind === "text") {
      lockAnswers(false);
      ownError(true);
      ownText.focus();
      return;
    }
    if (!after(result)) {
      lockAnswers(false);
      err.focus();
      return;
    }
    if (!wait.hidden) wait.focus();
  }

  // ---- the controls ----

  dontKnow.addEventListener("click", () =>
    send({ kind: "dont_know" }, dontKnow),
  );

  own.addEventListener("click", () => {
    own.hidden = true;
    ownForm.hidden = false;
    countOwn();
    ownText.focus();
    // On a phone the send button under the field is brought above the sticky bar (its scroll padding), not left under it.
    ownSend.scrollIntoView({ block: "nearest" });
  });

  ownText.addEventListener("input", () => {
    countOwn();
    if (ownText.hasAttribute("aria-invalid")) ownError(false);
  });

  ownForm.addEventListener("submit", (event) => {
    event.preventDefault();
    send({ kind: "text", text: ownText.value }, null);
  });

  finish.addEventListener("click", async () => {
    frame.clear(err);
    finish.disabled = true;
    const result = await call("POST", `${base}/interview/finish`, {});
    finish.disabled = false;
    if (after(result) && !draftWait.hidden) draftWait.focus();
    else if (!result.ok) err.focus();
  });

  retry.addEventListener("click", async () => {
    frame.clear(err);
    retry.disabled = true;
    const result = await call("POST", `${base}/interview/retry`, {});
    retry.disabled = false;
    if (after(result) && !wait.hidden) wait.focus();
    else if (!result.ok) err.focus();
  });

  draftRetry.addEventListener("click", async () => {
    frame.clear(err);
    draftRetry.disabled = true;
    const result = await call("POST", `${base}/specs/retry`, {});
    draftRetry.disabled = false;
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      err.focus();
      return;
    }
    await load();
    if (!draftWait.hidden) draftWait.focus();
  });

  me().then((mine) => {
    if (!mine.ok) {
      if (signedOut(mine)) byId("gate").hidden = false;
      else frame.say(err, errorKey(mine.code));
      return;
    }
    const member = Array.isArray(mine.body.memberships)
      ? mine.body.memberships[0]
      : undefined;
    readOnly = member === undefined || member.role === "viewer";
    load();
  });
}

start(document, window);
