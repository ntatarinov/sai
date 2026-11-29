// The page script of the request board (the code design M2PROJ, 4.9.2): GET /api/admin/requests answers the
// eleven stages with their true counts and the newest projects of each; the page shows one block per stage
// (the first stage under the name «Новые») with its count in the Kazakhstan number format and its projects
// linking to the request card. A caller who is not the platform admin sees the text of not_found.
//
// Under the board, the section «Исполнители» (the code design M2WORK, 4.9): GET /api/admin/workers lists the
// workers (name, mode, where it runs, version, last seen in the Kazakhstan format, active or revoked).
// «Создать» sends the admin's password to POST /api/auth/reauth with the purpose worker_token (a code field
// appears when the answer is totp_required), then POST /api/admin/workers with that token; the token of the
// answer is shown once in a code element, with the sentence that it is not shown again and a copy button,
// and lives only there: never in the browser storage, an address or the console, so a reload shows the list
// only. «Отозвать» on an active row takes a new re-auth token from the same password field, then
// DELETE /api/admin/workers/<id>. The list is read again after each action; the password and code fields
// are emptied after each answer except the one that asks for the code.

import { TEXTS } from "../../shared/i18n/texts.js";
import { formatDateTime, formatNumber } from "../../shared/format/kz.js";
import { call, errorKey, me, mountFrame, reauthToken } from "../api.js";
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

  // ---- the section «Исполнители» ----

  const form = /** @type {HTMLFormElement} */ (byId("worker-form"));
  const create = /** @type {HTMLButtonElement} */ (byId("worker-create"));
  const mode = /** @type {HTMLSelectElement} */ (byId("worker-mode"));
  const password = field("worker-password");
  const code = field("worker-code");
  const codeRow = byId("worker-code-row");
  const prompt = byId("worker-prompt");
  const result = byId("worker-result");
  const token = byId("worker-token");
  const copyNote = byId("worker-copy-note");

  // Six columns do not fit a phone: there each worker is one cell that holds its facts one under another,
  // each with the name of its column, and the row of the column names is hidden.
  const narrow = window.matchMedia(NARROW);
  /** @type {WorkerView[]} the list last read, drawn again when the window crosses the phone width */
  let shown = [];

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

  /** The fields of the password and the code are emptied, and the code row is closed. */
  const clearSecrets = () => {
    password.value = "";
    code.value = "";
    codeRow.hidden = true;
    frame.clear(prompt);
  };

  /**
   * A re-auth token of the purpose worker_token from the password field, or null after the page has said
   * why there is none: an empty field, a code that is needed now, or the refusal of the server.
   * @returns {Promise<string | null>}
   */
  const confirmPassword = async () => {
    if (password.value === "") {
      frame.say(err, "wrk_need_password");
      password.focus();
      return null;
    }
    const got = await reauthToken(
      password.value,
      "worker_token",
      code.value.replace(/\s+/g, "").toUpperCase(),
    );
    if (got.ok) return got.token;
    if (got.code === "totp_required") {
      // not a failure: the password was right and the form asks for the code
      codeRow.hidden = false;
      frame.say(prompt, errorKey(got.code));
      code.focus();
      return null;
    }
    clearSecrets();
    frame.say(err, errorKey(got.code));
    return null;
  };

  /** The buttons of the section, held while an action runs. */
  const busy = (/** @type {boolean} */ on) => {
    create.disabled = on;
    for (const b of doc.querySelectorAll("#workers-rows button"))
      /** @type {HTMLButtonElement} */ (b).disabled = on;
  };

  /**
   * Revokes one worker: a new re-auth token, then DELETE, then the list again.
   * @param {string} id
   * @returns {Promise<void>}
   */
  const revoke = async (id) => {
    frame.clear(err);
    busy(true);
    const reauth = await confirmPassword();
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
    clearSecrets();
    busy(false);
    if (!done.ok) {
      frame.say(err, errorKey(done.code));
      return;
    }
    await loadWorkers();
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
      button.addEventListener("click", () => revoke(w.id));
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

  /** Draws the list last read, in the form of the window's width. */
  const draw = () => {
    byId("workers-head").hidden = narrow.matches;
    byId("workers-rows").replaceChildren(...shown.map(workerRow));
    byId("workers-list").hidden = shown.length === 0;
    byId("workers-empty").hidden = shown.length > 0;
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
    const reauth = await confirmPassword();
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
    clearSecrets();
    busy(false);
    if (!created.ok) {
      frame.say(err, errorKey(created.code));
      return;
    }
    // the one time the token is shown: in the code element only
    token.textContent = String(created.body.token);
    token.hidden = false;
    frame.clear(copyNote);
    result.hidden = false;
    field("worker-name").value = "";
    await loadWorkers();
  });

  me().then(async (mine) => {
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
