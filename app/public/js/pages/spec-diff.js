// The page script of the comparison of two versions of the ТЗ (the code design M3IV, 4.10; the look of the three
// pages, 7 and 10): ?id=&from=&to= → GET /api/projects/<id>/specs/<to>/diff/<from> answers the changes item by item
// (section, then id) and the reason of version <to>; the two versions are read too (GET …/specs/<n>), so a card of
// an added or removed item shows its main text. The page shows «Версия {from} → Версия {to}», «Почему изменено» with
// the reason, then one card per change: the item named by its section and title («Функция «Главная страница»»,
// not by its code), the mark «Добавлено», «Удалено» or «Изменено», and for a change every changed field with «было»
// and «стало», the sources («Откуда взято», which an edit changes by itself) after the fields the person changed;
// «Отличий нет» when nothing changed.
// The id comes from ?id=; anything but a uuid, or a version that is not a number, shows the text of not_found.

import { TEXTS } from "../../shared/i18n/texts.js";
import {
  ENUM_LABELS,
  enumLabelKey,
  FIELD_LABELS,
  MAIN_FIELDS,
  SECTION_KEYS,
  sourceParts,
} from "../../shared/spec/render.js";
import { call, errorKey, me, mountFrame, signedOut } from "../api.js";
import { el, fill, text } from "../dom.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A version number of the address: 1 to 10 000, digits only. */
const VERSION = /^[1-9][0-9]{0,4}$/;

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
   * their labels (the words of sourceParts of the render), «—» when the field is absent.
   * @param {string} field
   * @param {unknown} value
   * @returns {string}
   */
  const words = (field, value) => {
    if (value === undefined || value === null) return "—";
    if (field === "source_refs" && Array.isArray(value))
      return value
        .map((ref) => {
          const parts = sourceParts(String(ref));
          return parts === null
            ? String(ref)
            : fill(t(parts.key), { n: parts.n });
        })
        .join("; ");
    if (Object.hasOwn(ENUM_LABELS, field)) {
      const key = enumLabelKey(field, value);
      return key === null ? String(value) : t(key);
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
    const field = /** @type {Record<string, string>} */ (MAIN_FIELDS)[section];
    const items = Array.isArray(body?.[section]) ? body[section] : [];
    const item = items.find((/** @type {any} */ x) => x.id === itemId);
    return field === undefined || item === undefined
      ? ""
      : String(item[field] ?? "");
  };

  /**
   * The changed fields of an item in the order a person reads them: the fields he changed first (in the server's
   * order), then the sources, which an edit changes by itself.
   * @param {any[]} fields
   * @returns {any[]}
   */
  const ownFirst = (fields) => [
    ...fields.filter((f) => f.name !== "source_refs"),
    ...fields.filter((f) => f.name === "source_refs"),
  ];

  /**
   * The name of a changed item: «Кратко» for the title and the summary, the section heading for a list of texts,
   * else its section and its title («Функция «Главная страница»»; the title of the earlier version, of the newer one
   * for an added item; the section heading when the item has no title).
   * @param {any} change
   * @param {any} fromBody
   * @param {any} toBody
   * @returns {string}
   */
  const itemName = (change, fromBody, toBody) => {
    const section = String(change.section);
    const heading = t(
      section === "$" ? "spec_sec_summary" : `spec_sec_${section}`,
    );
    if (section === "$" || change.id === section) return heading;
    const title = mainText(
      change.change === "added" ? toBody : fromBody,
      section,
      String(change.id),
    )
      .replace(/\s+/g, " ")
      .trim();
    return title === ""
      ? heading
      : fill(t(`spec_item_${section}`), { n: title });
  };

  /**
   * One change card in the shape of the board card: the item's name and the mark, then for a change the changed
   * fields with «было» and «стало».
   * @param {any} change
   * @param {any} fromBody
   * @param {any} toBody
   * @returns {HTMLElement}
   */
  const card = (change, fromBody, toBody) => {
    const named = itemName(change, fromBody, toBody);
    const [markKey, markCls] = /** @type {Record<string, string[]>} */ (
      CHANGES
    )[String(change.change)] ?? ["diff_modified", "stat"];
    const li = el("li", { cls: "dcard" }, [
      el("div", { cls: "dcard-h" }, [
        el("span", { cls: "dname", text: named }),
        el("span", {
          cls: markCls,
          attrs: { "data-t": markKey },
          text: t(markKey),
        }),
      ]),
    ]);
    if (change.change !== "added" && change.change !== "removed")
      for (const f of ownFirst(
        Array.isArray(change.fields) ? change.fields : [],
      )) {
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
      if (!signedOut(mine)) {
        refuse(mine.code);
        return;
      }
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
