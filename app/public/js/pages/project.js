// The page script of the project page (the code design M2PROJ, 4.9.2): GET /api/projects/<id> answers the
// title, the stage, the three quick facts and every version of the idea; the page shows the stage strip (the
// main path of nine stages, the current one marked, the earlier ones done; «returned» and «archived» appear
// only when they are the current stage, the acceptance text item T-6), the facts and the versions with their
// reason, author and time in the Kazakhstan format. A person who may write sees the form that adds a new
// version with its reason (POST /api/projects/<id>/idea); a viewer sees none. The AI interview and the ТЗ (the code
// design M3IV, 4.10): at stage draft a person who may write sees «Начать опрос» (POST /api/projects/<id>/interview/
// start, then the interview page) and the status line says to start it; at stage interview the link «Продолжить
// опрос», at spec and approved the link «Открыть ТЗ», for every reader. The id comes from ?id=; anything but a uuid
// shows the text of not_found.

import { TEXTS } from "../../shared/i18n/texts.js";
import { formatDateTime } from "../../shared/format/kz.js";
import { STAGES } from "../../shared/project/stages.js";
import { QUICK_KEYS } from "../../shared/project/quick-facts.js";
import { call, errorKey, me, mountFrame, signedOut } from "../api.js";
import { el, text } from "../dom.js";

/** The main path of a project: every stage but the two side ones. */
const MAIN = Object.freeze(
  STAGES.filter((s) => s !== "returned" && s !== "archived"),
);

/**
 * The stages the strip shows for the current one: the main path; a returned project has «returned» right
 * after «delivered»; an archived one shows only «archived» (the stage it left is not known).
 * @param {string} stage
 * @returns {readonly string[]}
 */
function stripStages(stage) {
  if (stage === "archived") return ["archived"];
  if (stage !== "returned") return MAIN;
  const at = MAIN.indexOf("delivered") + 1;
  return [...MAIN.slice(0, at), "returned", ...MAIN.slice(at)];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * @param {Document} doc
 * @param {Window} win
 * @returns {void}
 */
function start(doc, win) {
  const frame = mountFrame(doc);
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (doc.getElementById(id));
  const field = (/** @type {string} */ id) =>
    /** @type {HTMLInputElement} */ (doc.getElementById(id));
  const err = byId("err");
  const form = /** @type {HTMLFormElement} */ (byId("edit-form"));
  const submit = /** @type {HTMLButtonElement} */ (byId("edit-submit"));
  const startInterview = /** @type {HTMLButtonElement} */ (
    byId("start-interview")
  );
  /** Whether the reader may write (not a viewer). */
  let writer = false;
  const id = new URLSearchParams(win.location.search).get("id");
  if (id === null || !UUID.test(id)) {
    frame.say(err, errorKey("not_found"));
    return;
  }

  /** A span whose text is the key's text and follows the language. */
  const keyed = (/** @type {string} */ key, cls = "") =>
    el("span", {
      cls,
      attrs: { "data-t": key },
      text: text(TEXTS, key, frame.lang()),
    });

  /**
   * @param {any} project
   * @returns {void}
   */
  const render = (project) => {
    byId("title").textContent = String(project.title);
    const shown = stripStages(String(project.stage));
    const at = shown.indexOf(project.stage);
    byId("next").hidden = project.stage !== "draft";
    byId("strip").replaceChildren(
      ...shown.map((stage, i) => {
        const key = `stage_${stage}`;
        const li = el("li", {
          cls: i < at ? "done" : "",
          attrs: { "data-stage": stage, "data-t": key },
          text: text(TEXTS, key, frame.lang()),
        });
        if (i === at) li.setAttribute("aria-current", "step");
        return li;
      }),
    );
    byId("facts").replaceChildren(
      ...QUICK_KEYS.map((key) => {
        const value = String(project.quick_facts?.[key] ?? "");
        return el("div", { cls: "fact" }, [
          keyed(`prj_qf_${key}_label`, "lbl"),
          keyed(`qf_${key}_${value}`),
        ]);
      }),
    );
    byId("versions").replaceChildren(
      ...project.versions.map((/** @type {any} */ v) => {
        const label = el("b");
        frame.say(label, "prj_version", { n: String(v.version) });
        const li = el("li", {}, [
          label,
          el(
            "span",
            { cls: "fine num" },
            v.author.platform === true
              ? [
                  keyed("prj_author_platform"),
                  `, ${formatDateTime(Date.parse(v.created_at))}`,
                ]
              : [
                  `${String(v.author.name)}, ${formatDateTime(Date.parse(v.created_at))}`,
                ],
          ),
          el("p", { cls: "pre", text: String(v.text) }),
        ]);
        if (v.reason !== null)
          li.append(
            el("div", { cls: "fact grow" }, [
              keyed("prj_f_why", "lbl"),
              el("span", { text: String(v.reason) }),
            ]),
          );
        return li;
      }),
    );
    const newest = project.versions[project.versions.length - 1];
    field("edit-text").value = newest === undefined ? "" : String(newest.text);
    const ask = `?id=${encodeURIComponent(String(id))}`;
    startInterview.hidden = !(project.stage === "draft" && writer);
    // While the interview can start, the status line says what to do now.
    if (project.stage === "draft")
      frame.say(
        byId("next"),
        startInterview.hidden ? "prj_next_draft" : "prj_next_interview",
      );
    const toInterview = /** @type {HTMLAnchorElement} */ (
      byId("open-interview")
    );
    toInterview.hidden = project.stage !== "interview";
    toInterview.href = `/interview.html${ask}`;
    const toSpec = /** @type {HTMLAnchorElement} */ (byId("open-spec"));
    toSpec.hidden = project.stage !== "spec" && project.stage !== "approved";
    toSpec.href = `/spec.html${ask}`;
    byId("iv-acts").hidden =
      startInterview.hidden && toInterview.hidden && toSpec.hidden;
  };

  const load = async () => {
    const result = await call("GET", `/api/projects/${id}`);
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      return false;
    }
    render(result.body);
    return true;
  };

  me().then(async (mine) => {
    if (!mine.ok) {
      if (signedOut(mine)) byId("gate").hidden = false;
      else frame.say(err, errorKey(mine.code));
      return;
    }
    const member = Array.isArray(mine.body.memberships)
      ? mine.body.memberships[0]
      : undefined;
    form.hidden = member !== undefined && member.role === "viewer";
    writer = !form.hidden;
    if (await load()) byId("app").hidden = false;
  });

  startInterview.addEventListener("click", async () => {
    frame.clear(err);
    startInterview.disabled = true;
    const result = await call(
      "POST",
      `/api/projects/${id}/interview/start`,
      {},
    );
    startInterview.disabled = false;
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      return;
    }
    win.location.assign(`/interview.html?id=${encodeURIComponent(id)}`);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    frame.clear(err);
    submit.disabled = true;
    const result = await call("POST", `/api/projects/${id}/idea`, {
      text: field("edit-text").value,
      reason: field("edit-reason").value,
    });
    submit.disabled = false;
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      return;
    }
    field("edit-reason").value = "";
    await load();
  });
}

start(document, window);
