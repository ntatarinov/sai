// The page script of the request board (the code design M2PROJ, 4.9.2): GET /api/admin/requests answers the
// eleven stages with their true counts and the newest projects of each; the page shows one block per stage
// (the first stage under the name «Новые») with its count in the Kazakhstan number format and its projects
// linking to the request card. A caller who is not the platform admin sees the text of not_found.
//
// Under the board, the section «Программы-исполнители» (the code design M2WORK, 4.9, in the two wording
// rounds after the acceptance run): GET /api/admin/workers lists the workers (name, mode, where it runs,
// program version, last seen in the Kazakhstan format, active or switched off). «Создать» sends the admin's
// password to POST /api/auth/reauth with the purpose worker_token (a code field appears when the answer is
// totp_required), then POST /api/admin/workers with that token; the access key of the answer is shown once in
// a code element, with the sentence that it is not shown again, the line of what to do with it until the next
// step and a copy button, and lives only there: never in the browser storage, an address or the console, so a
// reload shows the list only. «Отключить» on an active row opens, directly under that row, the small form
// form#worker-off: the question with the worker's name, the warning that it cannot be undone, then its own
// password field named by the worker (and the code field); its «Отключить» takes a new re-auth token from that
// field, then DELETE /api/admin/workers/<id>; on success the form closes, the list is read again and a
// sentence under the list says that the worker is switched off. The password and code fields are emptied after
// each answer except the one that asks for the code. The note about switching off under the list is shown only
// while the list has a row and no form is open (the open form holds the same warning). When the width crosses
// the phone limit the list is drawn again and the open form keeps the focus of its field.

import { TEXTS } from "../../shared/i18n/texts.js";
import { formatDateTime, formatNumber } from "../../shared/format/kz.js";
import {
  call,
  errorKey,
  me,
  mountFrame,
  reauthToken,
  signedOut,
} from "../api.js";
import { NARROW, el, onMediaChange, text } from "../dom.js";

/** The text key of each worker mode and isolation the server answers. */
const MODE_KEYS = Object.freeze({ api: "wrk_mode_api", fake: "wrk_mode_fake" });
const ISOLATION_KEYS = Object.freeze({ host: "wrk_isolation_host" });

/**
 * @typedef {{ id: string, name: string, mode: string, isolation: string, version: string | null,
 *   last_seen_at: string | null, created_at: string, revoked_at: string | null }} WorkerView
 */

/**
 * @param {Document} doc
 * @returns {void}
 */
function start(doc) {
  const frame = mountFrame(doc);
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (doc.getElementById(id));
  const field = (/** @type {string} */ id) =>
    /** @type {HTMLInputElement} */ (doc.getElementById(id));
  const err = byId("err");

  /**
   * One project of a block.
   * @param {{ id: string, title: string, org_name: string, updated_at: string }} p
   * @returns {HTMLElement}
   */
  const row = (p) =>
    el("li", {}, [
      el("a", {
        cls: "lnk",
        attrs: { href: `/admin-request.html?id=${encodeURIComponent(p.id)}` },
        text: p.title,
      }),
      el("span", { cls: "fine", text: p.org_name }),
      el("span", {
        cls: "fine num",
        text: formatDateTime(Date.parse(p.updated_at)),
      }),
    ]);

  /**
   * One block of the board.
   * @param {{ stage: string, count: number, projects: any[] }} s
   * @returns {HTMLElement}
   */
  const block = (s) => {
    const key = s.stage === "draft" ? "board_new" : `stage_${s.stage}`;
    const heading = el("h2", {}, [
      el("span", {
        attrs: { "data-t": key },
        text: text(TEXTS, key, frame.lang()),
      }),
      el("span", { cls: "count num", text: formatNumber(s.count) }),
    ]);
    return el("section", { cls: "col", attrs: { "data-stage": s.stage } }, [
      heading,
      el("ul", { cls: "rows" }, s.projects.map(row)),
    ]);
  };

  // ---- the section «Программы-исполнители» ----

  const form = /** @type {HTMLFormElement} */ (byId("worker-form"));
  const create = /** @type {HTMLButtonElement} */ (byId("worker-create"));
  // the mode is two radio buttons, not a select: their long texts wrap on a phone instead of being cut
  const mode = /** @type {RadioNodeList} */ (
    form.elements.namedItem("worker-mode")
  );
  const result = byId("worker-result");
  const token = byId("worker-token");
  const copyNote = byId("worker-copy-note");
  const note = byId("workers-note");
  const offDone = byId("worker-off-done");
  const off = /** @type {HTMLFormElement} */ (byId("worker-off"));

  /**
   * The password and code fields of a form of the section: «Новый исполнитель» or the form under a row.
   * @typedef {{ password: HTMLInputElement, code: HTMLInputElement, codeRow: HTMLElement, prompt: HTMLElement }} Secrets
   */
  /** @type {Secrets} */
  const createSecrets = {
    password: field("worker-password"),
    code: field("worker-code"),
    codeRow: byId("worker-code-row"),
    prompt: byId("worker-prompt"),
  };
  /** @type {Secrets} */
  const offSecrets = {
    password: field("worker-off-password"),
    code: field("worker-off-code"),
    codeRow: byId("worker-off-code-row"),
    prompt: byId("worker-off-prompt"),
  };

  // Six columns do not fit a phone: there each worker is one cell that holds its facts one under another,
  // each with the name of its column, and the row of the column names is hidden.
  const narrow = window.matchMedia(NARROW);
  /** @type {WorkerView[]} the list last read, drawn again when the window crosses the phone width */
  let shown = [];
  /** @type {string | null} the worker whose row holds the form of switching off, or null */
  let pending = null;

  /** A span whose text is the key's text and follows the language. */
  const keyed = (/** @type {string} */ key) =>
    el("span", {
      attrs: { "data-t": key },
      text: text(TEXTS, key, frame.lang()),
    });

  /**
   * The text of a value by a closed table: the key's text, or the value itself when the table has no key.
   * @param {Readonly<Record<string, string>>} table
   * @param {unknown} value
   * @returns {HTMLElement}
   */
  const byTable = (table, value) =>
    typeof value === "string" && Object.hasOwn(table, value)
      ? keyed(table[value])
      : el("span", { text: String(value ?? "") });

  /**
   * The fields of the password and the code of one form are emptied, and its code row is closed.
   * @param {Secrets} f
   */
  const clearSecrets = (f) => {
    f.password.value = "";
    f.code.value = "";
    f.codeRow.hidden = true;
    frame.clear(f.prompt);
  };

  /**
   * A re-auth token of the purpose worker_token from the password field of one form, or null after the page
   * has said why there is none: an empty field, a code that is needed now, or the refusal of the server.
   * @param {Secrets} f
   * @returns {Promise<string | null>}
   */
  const confirmPassword = async (f) => {
    if (f.password.value === "") {
      frame.say(err, "wrk_need_password");
      f.password.focus();
      return null;
    }
    const got = await reauthToken(
      f.password.value,
      "worker_token",
      f.code.value.replace(/\s+/g, "").toUpperCase(),
    );
    if (got.ok) return got.token;
    if (got.code === "totp_required") {
      // not a failure: the password was right and the form asks for the code
      f.codeRow.hidden = false;
      frame.say(f.prompt, errorKey(got.code));
      f.code.focus();
      return null;
    }
    clearSecrets(f);
    frame.say(err, errorKey(got.code));
    return null;
  };

  /** The sentence under the list after a worker is switched off, or none (null). */
  const sayDone = (/** @type {string | null} */ name) => {
    if (name === null) frame.clear(offDone);
    else frame.say(offDone, "wrk_off_done", { name });
    offDone.hidden = name === null;
  };

  /** The buttons of the section, held while an action runs. */
  const busy = (/** @type {boolean} */ on) => {
    create.disabled = on;
    for (const b of doc.querySelectorAll("#workers-rows button"))
      /** @type {HTMLButtonElement} */ (b).disabled = on;
  };

  /**
   * Opens the form of switching off under the row of one worker, or closes it (null).
   * @param {string | null} id
   */
  const openOff = (id) => {
    frame.clear(err);
    clearSecrets(offSecrets);
    pending = id;
    const w = shown.find((x) => x.id === id);
    if (w !== undefined) {
      sayDone(null);
      frame.say(byId("worker-off-ask"), "wrk_off_ask", { name: w.name });
      frame.say(byId("worker-off-label"), "wrk_off_password", { name: w.name });
    }
    draw();
    if (pending !== null) offSecrets.password.focus();
  };

  /**
   * Switches one worker off: a new re-auth token from the form under its row, then DELETE, then the list
   * again and the sentence that it is done.
   * @param {string} id
   * @returns {Promise<void>}
   */
  const revoke = async (id) => {
    frame.clear(err);
    busy(true);
    const reauth = await confirmPassword(offSecrets);
    if (reauth === null) {
      busy(false);
      return;
    }
    const done = await call(
      "DELETE",
      `/api/admin/workers/${encodeURIComponent(id)}`,
      {},
      { reauth },
    );
    clearSecrets(offSecrets);
    busy(false);
    if (!done.ok) {
      frame.say(err, errorKey(done.code));
      return;
    }
    const name = shown.find((x) => x.id === id)?.name ?? "";
    // the form closes at once, before the list is read again (a failed read must not leave it open)
    pending = null;
    draw();
    await loadWorkers();
    sayDone(name);
  };

  /**
   * One worker of the list.
   * @param {WorkerView} w
   * @returns {HTMLElement}
   */
  const workerRow = (w) => {
    const active = w.revoked_at === null || w.revoked_at === undefined;
    const seen =
      typeof w.last_seen_at === "string"
        ? el("span", {
            cls: "num",
            text: formatDateTime(Date.parse(w.last_seen_at)),
          })
        : keyed("wrk_seen_never");
    /** @type {Array<Node | string>} */
    const state = [keyed(active ? "wrk_state_active" : "wrk_state_revoked")];
    if (active) {
      const button = /** @type {HTMLButtonElement} */ (
        el("button", {
          cls: "btn small ghost",
          attrs: {
            type: "button",
            "data-revoke": w.id,
            "data-t": "wrk_revoke",
          },
          text: text(TEXTS, "wrk_revoke", frame.lang()),
        })
      );
      button.addEventListener("click", () => openOff(w.id));
      state.push(" ", button);
    }
    const name = el("b", { text: w.name });
    const modeText = byTable(MODE_KEYS, w.mode);
    const place = byTable(ISOLATION_KEYS, w.isolation);
    const version = el("span", { cls: "num", text: w.version ?? "—" });
    if (narrow.matches) {
      /** A fact of the stacked cell: the name of its column, then the value. */
      const fact = (/** @type {string} */ key, /** @type {Node} */ value) =>
        el("div", { cls: "fact" }, [
          el("span", {
            cls: "fine",
            attrs: { "data-t": key },
            text: text(TEXTS, key, frame.lang()),
          }),
          value,
        ]);
      return el("tr", { attrs: { "data-worker": w.id } }, [
        el("td", { cls: "wrap-any", attrs: { colspan: "6" } }, [
          name,
          fact("wrk_col_mode", modeText),
          fact("wrk_col_isolation", place),
          fact("wrk_col_version", version),
          fact("wrk_col_seen", seen),
          fact("wrk_col_state", el("span", {}, state)),
        ]),
      ]);
    }
    return el("tr", { attrs: { "data-worker": w.id } }, [
      el("td", { cls: "wrap-any" }, [name]),
      el("td", {}, [modeText]),
      el("td", {}, [place]),
      el("td", { cls: "wrap-any" }, [version]),
      el("td", {}, [seen]),
      el("td", {}, state),
    ]);
  };

  /**
   * Draws the list last read, in the form of the window's width; the form of switching off stands under the
   * row of its worker while that worker is active, and is closed otherwise.
   */
  const draw = () => {
    if (
      !shown.some(
        (w) =>
          w.id === pending &&
          (w.revoked_at === null || w.revoked_at === undefined),
      )
    )
      pending = null;
    // the form leaves the old rows before they are replaced, so it is never lost with them; the field that had
    // the focus gets it back after the move
    const focused = off.contains(doc.activeElement) ? doc.activeElement : null;
    note.after(off);
    off.hidden = pending === null;
    const rows = shown.map(workerRow);
    const at = shown.findIndex((w) => w.id === pending);
    if (at >= 0) {
      if (narrow.matches) rows[at].firstElementChild?.append(off);
      else
        rows.splice(
          at + 1,
          0,
          el("tr", { cls: "worker-off-row" }, [
            el("td", { attrs: { colspan: "6" } }, [off]),
          ]),
        );
    }
    byId("workers-head").hidden = narrow.matches;
    byId("workers-rows").replaceChildren(...rows);
    byId("workers-list").hidden = shown.length === 0;
    byId("workers-empty").hidden = shown.length > 0;
    note.hidden = shown.length === 0 || pending !== null;
    if (pending !== null && focused instanceof HTMLElement) focused.focus();
  };
  onMediaChange(narrow, draw);

  const loadWorkers = async () => {
    const answer = await call("GET", "/api/admin/workers");
    if (!answer.ok) {
      frame.say(err, errorKey(answer.code));
      return;
    }
    shown = Array.isArray(answer.body.workers) ? answer.body.workers : [];
    draw();
  };

  /** The copy button: the clipboard of the browser, else the selected token and the copy command. */
  byId("worker-token-copy").addEventListener("click", async () => {
    frame.clear(copyNote);
    /** @type {boolean} */
    let copied;
    try {
      await navigator.clipboard.writeText(token.textContent ?? "");
      copied = true;
    } catch {
      const range = doc.createRange();
      range.selectNodeContents(token);
      const selection = doc.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      try {
        copied = doc.execCommand("copy");
      } catch {
        copied = false;
      }
    }
    frame.say(copyNote, copied ? "wrk_copied" : "wrk_copy_failed");
  });

  off.addEventListener("submit", (event) => {
    event.preventDefault();
    if (pending !== null) revoke(pending);
  });
  byId("worker-off-cancel").addEventListener("click", () => openOff(null));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    frame.clear(err);
    const name = field("worker-name").value.trim();
    if (name === "") {
      frame.say(err, "wrk_need_name");
      field("worker-name").focus();
      return;
    }
    busy(true);
    const reauth = await confirmPassword(createSecrets);
    if (reauth === null) {
      busy(false);
      return;
    }
    const created = await call(
      "POST",
      "/api/admin/workers",
      { name, mode: mode.value },
      { reauth },
    );
    clearSecrets(createSecrets);
    busy(false);
    if (!created.ok) {
      frame.say(err, errorKey(created.code));
      return;
    }
    // the one time the access key is shown: in the code element only
    sayDone(null);
    token.textContent = String(created.body.token);
    token.hidden = false;
    frame.clear(copyNote);
    result.hidden = false;
    field("worker-name").value = "";
    await loadWorkers();
  });

  me().then(async (mine) => {
    if (!mine.ok && !signedOut(mine)) {
      frame.say(err, errorKey(mine.code));
      return;
    }
    if (!mine.ok || mine.body.platform_admin !== true) {
      byId("gate").hidden = false;
      return;
    }
    byId("app").hidden = false;
    const answer = await call("GET", "/api/admin/requests");
    if (!answer.ok) frame.say(err, errorKey(answer.code));
    else {
      const stages = Array.isArray(answer.body.stages)
        ? answer.body.stages
        : [];
      byId("board").replaceChildren(...stages.map(block));
      // no request on any stage: the line that says how a client comes to send one
      byId("empty").hidden = stages.some(
        (/** @type {{ count: number }} */ s) => s.count > 0,
      );
    }
    await loadWorkers();
  });
}

start(document);
