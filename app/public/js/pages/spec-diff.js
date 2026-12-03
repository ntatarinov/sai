// The page script of the comparison of two versions of the ТЗ (the code design M3IV, 4.10; the look of the three
// pages, 7 and 10): ?id=&from=&to= → GET /api/projects/<id>/specs/<to>/diff/<from> answers the changes item by item
// (section, then id) and the reason of version <to>; the two versions are read too (GET …/specs/<n>), so a card of
// an added or removed item shows its main text. The page shows «Версия {from} → Версия {to}», «Почему изменено» with
// the reason, then one card per change: the id and the section heading, the mark «Добавлено», «Удалено» or
// «Изменено», and for a change every changed field with «было» and «стало»; «Отличий нет» when nothing changed.
// The id comes from ?id=; anything but a uuid, or a version that is not a number, shows the text of not_found.

import { TEXTS } from "../../shared/i18n/texts.js";
import { SECTION_KEYS } from "../../shared/spec/render.js";
import { call, errorKey, me, mountFrame } from "../api.js";
import { el, fill, text } from "../dom.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A version number of the address: 1 to 10 000, digits only. */
const VERSION = /^[1-9][0-9]{0,4}$/;

/** The field that is the main text of an item of each section with ids. */
const MAIN = Object.freeze({
  goals: "text",
  users_roles: "name",
  features: "title",
  screens: "title",
  data: "entity",
  constraints: "text",
  assumptions: "text",
  open_questions: "question",
});

/** The label key of each field name a change can carry. */
const FIELD_LABELS = Object.freeze({
  title: "spec_f_title",
  summary: "spec_f_summary",
  text: "spec_f_text",
  name: "spec_f_name",
  needs: "spec_f_needs",
  description: "spec_f_description",
  priority: "spec_f_priority",
  acceptance: "spec_f_acceptance",
  purpose: "spec_f_purpose",
  elements: "spec_f_elements",
  entity: "spec_f_entity",
  fields: "spec_f_fields",
  storage: "spec_f_storage",
  why: "spec_md_why",
  question: "spec_f_question",
  why_it_matters: "spec_md_matters",
  blocking: "spec_f_blocking",
  options: "spec_f_options",
  source_refs: "spec_f_source_refs",
});

/** The key of the label of each value of the three closed sets. */
const ENUM_LABELS = Object.freeze({
  priority: {
    must: "spec_prio_must",
    should: "spec_prio_should",
    could: "spec_prio_could",
  },
  storage: { none: "spec_store_none", browser: "spec_store_browser" },
  blocking: { true: "spec_blocking", false: "spec_not_blocking" },
});

/** The key of the label of each kind of source ref. */
const SOURCE_KEYS = Object.freeze({
  idea: "spec_src_idea",
  turn: "spec_src_turn",
  edit: "spec_src_edit",
  assumption: "spec_src_assumption",
});

/** The key of each change mark and the class of its mark. */
const CHANGES = Object.freeze({
  added: ["diff_added", "stat on"],
  removed: ["diff_removed", "stat warn"],
  modified: ["diff_modified", "stat"],
});

/**
 * @param {Document} doc
 * @param {Window} win
 * @returns {void}
 */
function start(doc, win) {
  /** @type {{ diff: any, from: any, to: any } | null} what the page shows */
  let shown = null;
  const frame = mountFrame(doc, () => {
    if (shown !== null) render(shown);
  });
  const t = (/** @type {string} */ key) => text(TEXTS, key, frame.lang());
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (doc.getElementById(id));
  const err = byId("err");

  const params = new URLSearchParams(win.location.search);
  const id = params.get("id");
  const fromRaw = params.get("from");
  const toRaw = params.get("to");

  /** Shows the not-found message and nothing else of the page. */
  const missing = () => {
    byId("diff-app").hidden = true;
    byId("frame-msg").hidden = false;
    byId("missing").hidden = false;
  };

  const number = (/** @type {string | null} */ raw) =>
    raw !== null && VERSION.test(raw) && Number(raw) <= 10000
      ? Number(raw)
      : null;
  const from = number(fromRaw);
  const to = number(toRaw);
  if (id === null || !UUID.test(id) || from === null || to === null) {
    missing();
    return;
  }
  const base = `/api/projects/${id}/specs`;
  /** @type {HTMLAnchorElement} */ (byId("diff-to-spec")).href =
    `/spec.html?id=${encodeURIComponent(id)}&v=${to}`;

  /**
   * The words of one value of a field: a list one entry per line, a closed set by its label, the sources by
   * their labels, «—» when the field is absent.
   * @param {string} field
   * @param {unknown} value
   * @returns {string}
   */
  const words = (field, value) => {
    if (value === undefined || value === null) return "—";
    if (field === "source_refs" && Array.isArray(value))
      return value
        .map((ref) => {
          const [kind, rest = ""] = String(ref).split(":");
          const key = /** @type {Record<string, string>} */ (SOURCE_KEYS)[kind];
          if (key === undefined) return String(ref);
          return fill(t(key), {
            n: kind === "assumption" ? rest : rest.replace(/^v/, ""),
          });
        })
        .join("; ");
    const set = /** @type {Record<string, Record<string, string>>} */ (
      ENUM_LABELS
    )[field];
    if (set !== undefined) {
      const key = set[String(value)];
      return key === undefined ? String(value) : t(key);
    }
    if (Array.isArray(value))
      return value.length === 0 ? "—" : value.map(String).join("\n");
    return String(value);
  };

  /**
   * The name of a changed field: the section heading for the two lists of texts, else its label.
   * @param {string} name
   * @returns {string}
   */
  const fieldName = (name) => {
    if (SECTION_KEYS.includes(name) && name !== "summary")
      return t(`spec_sec_${name}`);
    const key = /** @type {Record<string, string>} */ (FIELD_LABELS)[name];
    return key === undefined ? name : t(key);
  };

  /**
   * The main text of an item of a version, or "" when the version has no such item.
   * @param {any} body
   * @param {string} section
   * @param {string} itemId
   * @returns {string}
   */
  const mainText = (body, section, itemId) => {
    const field = /** @type {Record<string, string>} */ (MAIN)[section];
    const items = Array.isArray(body?.[section]) ? body[section] : [];
    const item = items.find((/** @type {any} */ x) => x.id === itemId);
    return field === undefined || item === undefined
      ? ""
      : String(item[field] ?? "");
  };

  /**
   * One change card in the shape of the board card: the code line and the mark, then the item's text or the
   * changed fields with «было» and «стало».
   * @param {any} change
   * @param {any} fromBody
   * @param {any} toBody
   * @returns {HTMLElement}
   */
  const card = (change, fromBody, toBody) => {
    const section = String(change.section);
    const heading = t(
      section === "$" ? "spec_sec_summary" : `spec_sec_${section}`,
    );
    const code =
      section === "$" || change.id === section
        ? heading
        : `${String(change.id)} · ${heading}`;
    const [markKey, markCls] = /** @type {Record<string, string[]>} */ (
      CHANGES
    )[String(change.change)] ?? ["diff_modified", "stat"];
    const li = el("li", { cls: "dcard" }, [
      el("div", { cls: "dcard-h" }, [
        el("span", { cls: "sid", text: code }),
        el("span", {
          cls: markCls,
          attrs: { "data-t": markKey },
          text: t(markKey),
        }),
      ]),
    ]);
    if (change.change === "added")
      li.append(
        el("p", {}, [
          el("b", { text: mainText(toBody, section, String(change.id)) }),
        ]),
      );
    else if (change.change === "removed")
      li.append(
        el("p", {
          cls: "gone",
          text: mainText(fromBody, section, String(change.id)),
        }),
      );
    else
      for (const f of Array.isArray(change.fields) ? change.fields : []) {
        const name = String(f.name);
        li.append(
          el("div", { cls: "dba" }, [
            el("b", { text: fieldName(name) }),
            el("div", { cls: "dba-old" }, [
              el("span", {
                cls: "lbl",
                attrs: { "data-t": "diff_before" },
                text: t("diff_before"),
              }),
              el("p", { cls: "pre", text: words(name, f.before) }),
            ]),
            el("div", { cls: "dba-new" }, [
              el("span", {
                cls: "lbl",
                attrs: { "data-t": "diff_after" },
                text: t("diff_after"),
              }),
              el("p", { cls: "pre", text: words(name, f.after) }),
            ]),
          ]),
        );
      }
    return li;
  };

  /**
   * Draws the comparison.
   * @param {{ diff: any, from: any, to: any }} data
   * @returns {void}
   */
  function render(data) {
    shown = data;
    byId("frame-msg").hidden = true;
    byId("diff-app").hidden = false;
    byId("diff-h").textContent =
      `${fill(t("prj_version"), { n: from ?? "" })} → ${fill(t("prj_version"), { n: to ?? "" })}`;
    const reason = data.diff.reason;
    byId("diff-reason").hidden = reason === null || reason === undefined;
    byId("diff-reason-text").textContent =
      reason === null || reason === undefined ? "" : String(reason);
    const items = Array.isArray(data.diff.items) ? data.diff.items : [];
    byId("diff-empty").hidden = items.length > 0;
    const list = byId("diff-list");
    list.hidden = items.length === 0;
    list.replaceChildren(
      ...items.map((/** @type {any} */ change) =>
        card(change, data.from, data.to),
      ),
    );
  }

  /**
   * Shows a refusal: not_found as the not-found message, any other in the error line.
   * @param {string} code
   * @returns {void}
   */
  const refuse = (code) => {
    if (code === "not_found") {
      missing();
      return;
    }
    byId("frame-msg").hidden = true;
    byId("diff-app").hidden = false;
    frame.say(err, errorKey(code));
  };

  me().then(async (mine) => {
    if (!mine.ok) {
      byId("frame-msg").hidden = false;
      byId("gate").hidden = false;
      return;
    }
    const [diff, older, newer] = await Promise.all([
      call("GET", `${base}/${to}/diff/${from}`),
      call("GET", `${base}/${from}`),
      call("GET", `${base}/${to}`),
    ]);
    for (const result of [diff, older, newer])
      if (!result.ok) {
        refuse(result.code);
        return;
      }
    render({
      diff: /** @type {any} */ (diff).body,
      from: /** @type {any} */ (older).body.body,
      to: /** @type {any} */ (newer).body.body,
    });
  });
}

start(document, window);
