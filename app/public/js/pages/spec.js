// The page script of the ТЗ (the code design M3IV, 4.10; the look of the three pages, 5, 6 and 10): GET
// /api/projects/<id>/specs answers the stage, the approved version and every version with its status, author, reason
// and time; GET /api/projects/<id>/specs/<v> answers one version with its body. The page shows the version asked by
// ?v= (the newest without it): the title, the status line («Черновик» with its plain hint on the newest version not
// approved, «Прежняя версия» on an older one, «Утверждено»; the newest marked «последняя»), the «Кратко» receipt, the
// ten other sections with every item's texts (the item codes stay in the data and in the anchors, not on screen) and
// plain sources («из ответа на вопрос 3»; an assumption is a link to its item, named by its own text cut short), the
// list of versions with «Сравнить с предыдущей версией», and by the reader's role on the newest version at stage
// spec: «Утвердить эту версию» with the line that an approved version can no longer be changed (the org owner; POST
// …/specs/<v>/approve with the version's sha256, after the box about the blocking open questions when one is) and «Редактировать» (a role that writes);
// after the approval what comes next. The edit form has one fieldset per item (named by its section and title for a
// screen reader), a list as one entry per line, «Убрать эту <what>» (its accessible name with the item's title) and
// «Добавить <what>», the required reason with its own
// message when it is empty; a short field (a title, a name) is as many rows high as it has lines, Enter adds none,
// a pasted line break is kept; «Сохранить новую версию» checks the body with the shared validator and sends POST
// …/specs. The test-AI mark stands on every version that still holds a text of the test AI. With no version yet the
// page goes to the interview page. The id comes from ?id=; anything but a uuid, or a version that is not a number,
// shows the text of not_found.

import { TEXTS } from "../../shared/i18n/texts.js";
import { DEMO_LABEL } from "../../shared/ai/limits.js";
import { formatDate, formatDateTime } from "../../shared/format/kz.js";
import { jsonTextFits } from "../../shared/interview/answer.js";
import {
  controlText,
  controlValue,
  itemSources,
  readItem,
  REASON_MAX,
} from "../../shared/spec/edit.js";
import {
  ENUM_LABELS,
  enumLabelKey,
  FIELD_LABELS,
  MAIN_FIELDS,
  SECTION_KEYS,
  sourceParts,
} from "../../shared/spec/render.js";
import { SPEC_LIMITS, validateSpec } from "../../shared/spec/schema.js";
import { call, errorKey, me, mountFrame, signedOut } from "../api.js";
import { el, fill, text } from "../dom.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A version number of the address: 1 to 10 000, digits only. */
const VERSION = /^[1-9][0-9]{0,4}$/;

/** The most code points of an assumption's own text in a source line, before «…». */
const SOURCE_TEXT_MAX = 60;

/**
 * The sections with ids, in body order: the letter of their ids, the fields of an item (a short text, a long
 * text, an entry per line, or one of a closed set), whether its items carry sources, and the fields shown under
 * the item's main text (MAIN_FIELDS of the render).
 * @typedef {"short" | "long" | "lines" | "enum"} FieldKind
 * @typedef {{ prefix: string, fields: ReadonlyArray<readonly [string, FieldKind]>, sources: boolean, second?: string, sub?: string }} SectionSpec
 * @type {Readonly<Record<string, SectionSpec>>}
 */
const ITEM_SECTIONS = Object.freeze({
  goals: {
    prefix: "G",
    fields: [["text", "long"]],
    sources: true,
  },
  users_roles: {
    prefix: "R",
    fields: [
      ["name", "short"],
      ["needs", "long"],
    ],
    sources: true,
    second: "needs",
  },
  features: {
    prefix: "F",
    fields: [
      ["title", "short"],
      ["description", "long"],
      ["priority", "enum"],
      ["acceptance", "lines"],
    ],
    sources: true,
    second: "description",
    sub: "acceptance",
  },
  screens: {
    prefix: "S",
    fields: [
      ["title", "short"],
      ["purpose", "long"],
      ["elements", "lines"],
    ],
    sources: true,
    second: "purpose",
    sub: "elements",
  },
  data: {
    prefix: "D",
    fields: [
      ["entity", "short"],
      ["fields", "lines"],
      ["storage", "enum"],
    ],
    sources: false,
    sub: "fields",
  },
  constraints: {
    prefix: "C",
    fields: [["text", "long"]],
    sources: true,
  },
  assumptions: {
    prefix: "A",
    fields: [
      ["text", "long"],
      ["why", "long"],
    ],
    sources: false,
  },
  open_questions: {
    prefix: "Q",
    fields: [
      ["question", "long"],
      ["why_it_matters", "long"],
      ["blocking", "enum"],
      ["options", "lines"],
    ],
    sources: false,
    sub: "options",
  },
});

/**
 * Whether a ТЗ body still holds a text of the test AI: a string anywhere in it that begins with the test AI's label
 * of one of the languages (DEMO_LABEL, the words the fake provider puts before every text it writes).
 * @param {unknown} value
 * @returns {boolean}
 */
const holdsDemoText = (value) => {
  if (typeof value === "string")
    return Object.values(DEMO_LABEL).some((label) =>
      value.trimStart().startsWith(label),
    );
  if (Array.isArray(value)) return value.some(holdsDemoText);
  if (value !== null && typeof value === "object")
    return Object.values(value).some(holdsDemoText);
  return false;
};

/**
 * The number of rows of a short field: one per line of its text, at least one.
 * @param {string} value
 * @returns {number}
 */
const linesOf = (value) => value.split(/\r\n|\r|\n/).length;

/** The two sections that are lists of texts, and the letter of their ids in the render. */
const LIST_SECTIONS = Object.freeze({
  out_of_scope: "N",
  acceptance_criteria: "K",
});

/**
 * @param {Document} doc
 * @param {Window} win
 * @returns {void}
 */
function start(doc, win) {
  /** @type {{ list: any, version: any, body: any } | null} what the page shows */
  let shown = null;
  const frame = mountFrame(doc, () => {
    if (shown !== null) render(shown);
    // The source lines and the item names of the open form follow the language too.
    for (const line of form.querySelectorAll("p.spec-src[data-refs]"))
      line.replaceWith(
        sourcesLine(JSON.parse(String(line.getAttribute("data-refs")))),
      );
    for (const set of form.querySelectorAll("fieldset.spec-item"))
      nameItem(set);
  });
  const t = (/** @type {string} */ key) => text(TEXTS, key, frame.lang());
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (doc.getElementById(id));
  const err = byId("err");
  const form = /** @type {HTMLFormElement} */ (byId("spec-form"));
  const approve = /** @type {HTMLButtonElement} */ (byId("spec-approve"));
  const edit = /** @type {HTMLButtonElement} */ (byId("spec-edit"));
  const confirm = /** @type {HTMLInputElement} */ (
    byId("spec-confirm-blocking")
  );

  const params = new URLSearchParams(win.location.search);
  const id = params.get("id");
  const asked = params.get("v");

  /** Shows the not-found message and nothing else of the page. */
  const missing = () => {
    byId("spec-app").hidden = true;
    byId("frame-msg").hidden = false;
    byId("missing").hidden = false;
  };

  if (
    id === null ||
    !UUID.test(id) ||
    (asked !== null && (!VERSION.test(asked) || Number(asked) > 10000))
  ) {
    missing();
    return;
  }
  const base = `/api/projects/${id}`;
  const pageOf = (/** @type {number} */ v) =>
    `/spec.html?id=${encodeURIComponent(id)}&v=${v}`;

  /** The role of the reader in the organisation, or null. */
  let role = /** @type {string | null} */ (null);
  /** Whether the edit form is open (the action card and the sections stay hidden). */
  let editing = false;

  /** A span whose text is the key's text and follows the language. */
  const keyed = (/** @type {string} */ key, cls = "") =>
    el("span", {
      cls,
      attrs: { "data-t": key },
      text: t(key),
    });

  /**
   * The text of an assumption of the version shown, cut short for a source line (white space collapsed; over
   * SOURCE_TEXT_MAX code points cut at the last space in the last third, else at the limit, and «…» added); null
   * when the version holds no such assumption or its text is empty.
   * @param {string} aid
   * @returns {string | null}
   */
  const assumptionText = (aid) => {
    const items = shown?.body?.assumptions;
    const item = Array.isArray(items)
      ? items.find((/** @type {any} */ a) => a?.id === aid)
      : undefined;
    const flat = String(item?.text ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (flat === "") return null;
    const chars = [...flat];
    if (chars.length <= SOURCE_TEXT_MAX) return flat;
    const cut = chars.slice(0, SOURCE_TEXT_MAX);
    // The place of the last space as a code point, so it is compared with a count of code points.
    const space = cut.lastIndexOf(" ");
    const kept = (
      space >= Math.floor((SOURCE_TEXT_MAX * 2) / 3) ? cut.slice(0, space) : cut
    ).join("");
    return `${kept.trimEnd()}…`;
  };

  /**
   * The label of one source ref (the words of sourceParts of the render); an assumption is a link to its item, named
   * by its own text cut short, not by its code.
   * @param {string} ref
   * @returns {Node}
   */
  const sourceLabel = (ref) => {
    const parts = sourceParts(ref);
    if (parts === null) return doc.createTextNode(ref);
    if (parts.kind === "assumption") {
      const own = assumptionText(parts.n);
      return el("a", {
        cls: "lnk",
        attrs: { href: `#spec-${parts.n}` },
        text:
          own === null
            ? fill(t(parts.key), { n: parts.n })
            : fill(t("spec_src_assumption_text"), { n: own }),
      });
    }
    return doc.createTextNode(fill(t(parts.key), { n: parts.n }));
  };

  /**
   * The line of the sources of an item: «Источники:» and the labels joined by «; ».
   * @param {readonly string[]} refs
   * @returns {HTMLElement}
   */
  const sourcesLine = (refs) => {
    const labels = el("span");
    refs.forEach((ref, i) => {
      if (i > 0) labels.append("; ");
      labels.append(sourceLabel(ref));
    });
    return el(
      "p",
      { cls: "fact spec-src", attrs: { "data-refs": JSON.stringify(refs) } },
      [keyed("spec_md_sources", "lbl"), labels],
    );
  };

  /** The author and the time of a version: «Аналитик» for the AI, else the person's name. @param {any} v */
  const byline = (v) =>
    `${v.author?.ai === true ? t("role_2") : String(v.author?.name ?? "")}, ${formatDateTime(Date.parse(v.created_at))}`;

  /**
   * The status mark of a version: «Утверждено», «Черновик» on the newest version not approved, «Прежняя версия» on
   * an older one.
   * @param {any} v
   * @param {number} newest the number of the newest version
   */
  const statusMark = (v, newest) =>
    v.status === "approved"
      ? keyed("spec_status_approved", "stat on")
      : keyed(
          v.version === newest ? "spec_status_proposed" : "spec_status_earlier",
          "stat",
        );

  /**
   * The name of a version, the newest marked as the latest: «Версия 2, последняя».
   * @param {any} v
   * @param {number} newest the number of the newest version
   * @returns {string}
   */
  const versionName = (v, newest) => {
    const name = fill(t("prj_version"), { n: v.version });
    return v.version === newest ? `${name}, ${t("spec_latest")}` : name;
  };

  /**
   * One item of a section with ids, in the look of the result lists.
   * @param {string} section
   * @param {any} item
   * @returns {HTMLElement}
   */
  const itemRow = (section, item) => {
    const spec = /** @type {SectionSpec} */ (
      /** @type {Record<string, SectionSpec>} */ (ITEM_SECTIONS)[section]
    );
    // The main text keeps its line breaks, as the comparison shows them; the item's code is not shown.
    const bold = el("b", {}, [
      el("span", {
        cls: "pre",
        text: String(
          item[/** @type {Record<string, string>} */ (MAIN_FIELDS)[section]] ??
            "",
        ),
      }),
    ]);
    const mark =
      section === "features"
        ? enumLabelKey("priority", item.priority)
        : section === "data"
          ? enumLabelKey("storage", item.storage)
          : null;
    if (mark !== null) bold.append(keyed(mark, "stat"));
    if (section === "open_questions" && item.blocking === true)
      bold.append(keyed("spec_blocking", "stat warn"));
    const li = el("li", { cls: "si", id: `spec-${item.id}` }, [
      el("span", { cls: "rn" }, [bold]),
    ]);
    if (spec.second !== undefined)
      li.append(
        el("small", { cls: "pre", text: String(item[spec.second] ?? "") }),
      );
    if (
      spec.sub !== undefined &&
      Array.isArray(item[spec.sub]) &&
      item[spec.sub].length > 0
    )
      li.append(
        el(
          "ol",
          { cls: "si-sub" },
          item[spec.sub].map((/** @type {unknown} */ entry) =>
            el("li", { text: String(entry) }),
          ),
        ),
      );
    if (section === "assumptions")
      li.append(
        el("p", { cls: "fact" }, [
          keyed("spec_md_why", "lbl"),
          el("span", { text: String(item.why ?? "") }),
        ]),
      );
    if (section === "open_questions")
      li.append(
        el("p", { cls: "fact" }, [
          keyed("spec_md_matters", "lbl"),
          el("span", { text: String(item.why_it_matters ?? "") }),
        ]),
      );
    if (spec.sources) li.append(sourcesLine(item.source_refs ?? []));
    return li;
  };

  /**
   * One section of the body: its heading and its items, or one row «—» when it has none.
   * @param {string} section
   * @param {any} body
   * @returns {HTMLElement}
   */
  const sectionBlock = (section, body) => {
    const items = Array.isArray(body[section]) ? body[section] : [];
    const letter = /** @type {Record<string, string>} */ (LIST_SECTIONS)[
      section
    ];
    const rows =
      items.length === 0
        ? [el("li", { cls: "si none", text: "—" })]
        : letter !== undefined
          ? items.map((/** @type {unknown} */ entry, /** @type {number} */ k) =>
              el("li", { cls: "si", id: `spec-${letter}${k + 1}` }, [
                el("span", { cls: "rn" }, [el("b", { text: String(entry) })]),
              ]),
            )
          : items.map((/** @type {any} */ item) => itemRow(section, item));
    return el("section", { id: `spec-sec-${section}` }, [
      el("h3", {
        attrs: { "data-t": `spec_sec_${section}` },
        text: t(`spec_sec_${section}`),
      }),
      el("ul", { cls: "rl" }, rows),
    ]);
  };

  /**
   * Draws the version shown, its list of versions and the actions the reader may take.
   * @param {{ list: any, version: any, body: any }} data
   * @returns {void}
   */
  function render(data) {
    shown = data;
    const { list, version, body } = data;
    const versions = /** @type {any[]} */ (list.versions);
    const newest = versions[versions.length - 1];
    const newestNo = Number(newest?.version ?? 0);
    const isNewest = newest !== undefined && newest.version === version.version;
    const atSpec = list.stage === "spec";
    const owner = role === "org_owner";
    const writer = role !== null && role !== "viewer";
    const approved = version.status === "approved";

    byId("frame-msg").hidden = true;
    byId("spec-app").hidden = false;
    byId("spec-h").textContent = String(body.title ?? "");
    const label = el("span");
    label.textContent = versionName(version, newestNo);
    byId("spec-status").replaceChildren(
      statusMark(version, newestNo),
      " · ",
      label,
      " · ",
      byline(version),
    );
    // «Черновик» says plainly what it means on the version it marks; «можно изменить» only to a person who can edit.
    const draftHint = byId("spec-draft-hint");
    draftHint.hidden = !(isNewest && !approved);
    if (!draftHint.hidden)
      frame.say(
        draftHint,
        writer && atSpec ? "spec_draft_hint" : "spec_draft_hint_view",
      );
    // The test-AI mark: on a version the test AI wrote, and on every later version that still holds one of its texts.
    byId("spec-test-ai").hidden = !(
      version.demo === true ||
      (versions.some((v) => v.demo === true && v.version < version.version) &&
        holdsDemoText(body))
    );
    byId("spec-sec-summary").hidden = false;
    byId("spec-date").textContent = formatDate(Date.parse(version.created_at));
    byId("spec-summary").textContent = String(body.summary ?? "");

    // The action card: the box and «Утвердить эту версию» for the owner, «Редактировать» for a role that writes,
    // both only on the newest version at stage spec; the stamp and the sentence once the version is approved.
    const blocking =
      Array.isArray(body.open_questions) &&
      body.open_questions.some((/** @type {any} */ q) => q.blocking === true);
    const canApprove = owner && isNewest && atSpec && !approved;
    byId("spec-confirm-row").hidden = !(canApprove && blocking);
    approve.hidden = !canApprove;
    byId("spec-approve-hint").hidden = !canApprove;
    edit.hidden = !(writer && isNewest && atSpec && !approved);
    byId("spec-stamp").hidden = !approved;
    byId("spec-approved").hidden = !approved;
    byId("spec-next").hidden = !approved;
    byId("spec-actions").hidden =
      editing || (approve.hidden && edit.hidden && !approved);
    byId("spec-side").hidden = false;

    // The versions, oldest first; the one shown is marked, every other one is a link.
    byId("spec-versions").replaceChildren(
      ...versions.map((v) => {
        const name = versionName(v, newestNo);
        const current = v.version === version.version;
        const li = el(
          "li",
          current ? { attrs: { "aria-current": "true" } } : {},
          [
            current
              ? el("b", { text: name })
              : el("b", {}, [
                  el("a", {
                    cls: "lnk",
                    attrs: { href: pageOf(v.version) },
                    text: name,
                  }),
                ]),
            statusMark(v, newestNo),
            el("span", { cls: "fine num", text: byline(v) }),
          ],
        );
        if (v.reason !== null && v.reason !== undefined)
          li.append(
            el("div", { cls: "fact grow" }, [
              keyed("spec_reason", "lbl"),
              el("span", { text: String(v.reason) }),
            ]),
          );
        if (v.version >= 2)
          li.append(
            el("a", {
              cls: "lnk",
              attrs: {
                href: `/spec-diff.html?id=${encodeURIComponent(id ?? "")}&from=${v.version - 1}&to=${v.version}`,
              },
              text: t("spec_compare"),
            }),
          );
        return li;
      }),
    );

    // The ten sections after the summary.
    byId("spec-body").hidden = editing;
    byId("spec-body").replaceChildren(
      ...SECTION_KEYS.filter((s) => s !== "summary").map((s) =>
        sectionBlock(s, body),
      ),
    );
  }

  // ---- reading ----

  /**
   * Reads the list of versions and the version shown, then draws them.
   * @param {boolean} [keepError] whether the error line stays (after a refused write)
   * @returns {Promise<boolean>}
   */
  async function load(keepError = false) {
    const listed = await call("GET", `${base}/specs`);
    if (!listed.ok) {
      if (listed.code === "not_found") missing();
      else showError(listed.code);
      return false;
    }
    const versions = /** @type {any[]} */ (listed.body.versions ?? []);
    if (versions.length === 0) {
      win.location.replace(
        `/interview.html?id=${encodeURIComponent(id ?? "")}`,
      );
      return false;
    }
    const v =
      asked === null ? versions[versions.length - 1].version : Number(asked);
    const row = versions.find((x) => x.version === v);
    if (row === undefined) {
      missing();
      return false;
    }
    const read = await call("GET", `${base}/specs/${v}`);
    if (!read.ok) {
      if (read.code === "not_found") missing();
      else showError(read.code);
      return false;
    }
    if (!keepError) frame.clear(err);
    render({
      list: listed.body,
      version: read.body.version ?? row,
      body: read.body.body,
    });
    return true;
  }

  /**
   * Shows a refusal in the error line; with nothing drawn yet the page shows only the title and the line.
   * @param {string} code
   * @returns {void}
   */
  function showError(code) {
    byId("frame-msg").hidden = true;
    byId("spec-app").hidden = false;
    frame.say(err, errorKey(code));
  }

  // ---- the approval ----

  approve.addEventListener("click", async () => {
    if (shown === null) return;
    frame.clear(err);
    if (!byId("spec-confirm-row").hidden && !confirm.checked) {
      frame.say(err, "auth_err_confirm_needed");
      confirm.focus();
      return;
    }
    approve.disabled = true;
    /** @type {{ sha256: string, confirm_blocking?: boolean }} */
    const sent = { sha256: String(shown.version.sha256) };
    if (!byId("spec-confirm-row").hidden) sent.confirm_blocking = true;
    const result = await call(
      "POST",
      `${base}/specs/${shown.version.version}/approve`,
      sent,
    );
    approve.disabled = false;
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      await load(true);
      err.focus();
      return;
    }
    if (await load()) byId("spec-approved").focus();
  });

  // ---- the edit form ----

  /** A serial number for the ids of the form fields. */
  let serial = 0;
  /** @type {Map<string, any>} the items of the version edited, by section and id */
  const baseItems = new Map();
  /** @type {Set<string>} every id the form has used, so «Добавить» never takes one again */
  const usedIds = new Set();
  /**
   * For every control of the form (a text field or a tap group): the kind of its field, the text it held right after
   * it was filled (read back from it, so what the browser changed on filling is no edit) and the version's value.
   * @type {WeakMap<Element, { kind: FieldKind, filled: string, stored: unknown }>}
   */
  const filledOf = new WeakMap();

  /**
   * One labelled field: a text area of one row for a short text (a title or a name may hold a line feed, a carriage
   * return or a tab, which an input would drop), a text area for a long text or a list (with its hint), or a tap
   * group for a closed set.
   * @param {string} labelKey
   * @param {FieldKind} kind
   * @param {unknown} value
   * @param {string} field the name of the body field
   * @param {string} enumField the closed set of a tap group
   * @returns {HTMLElement}
   */
  const fieldBlock = (labelKey, kind, value, field, enumField = field) => {
    serial += 1;
    const fid = `spec-f${serial}`;
    const label = el("label", {
      attrs: { for: fid, "data-t": labelKey },
      text: t(labelKey),
    });
    const box = el("div", { cls: "spec-fld" }, [label]);
    box.setAttribute("data-field", field);
    if (kind === "enum") {
      label.removeAttribute("for");
      label.id = `${fid}-l`;
      const group = el("div", {
        cls: "opts",
        id: fid,
        attrs: { role: "radiogroup", "aria-labelledby": `${fid}-l` },
      });
      group.setAttribute("data-value", controlText("enum", value));
      filledOf.set(group, {
        kind,
        filled: String(group.getAttribute("data-value")),
        stored: value,
      });
      const set = Object.hasOwn(ENUM_LABELS, enumField)
        ? ENUM_LABELS[enumField]
        : [];
      for (const [v, key] of set) {
        const option = el("button", {
          cls: "opt",
          attrs: {
            type: "button",
            role: "radio",
            "aria-checked": String(v === value),
            "data-t": key,
          },
          text: t(key),
        });
        option.addEventListener("click", () => {
          group.setAttribute("data-value", JSON.stringify(v));
          group.removeAttribute("aria-invalid");
          for (const b of group.children)
            b.setAttribute("aria-checked", String(b === option));
        });
        group.append(option);
      }
      box.append(group);
      return box;
    }
    if (kind === "lines") {
      const hint = el("p", {
        cls: "fine",
        id: `${fid}-h`,
        attrs: { "data-t": "spec_hint_lines" },
        text: t("spec_hint_lines"),
      });
      box.append(hint);
    }
    const input = el("textarea", {
      cls: kind === "short" ? "fld short" : "fld",
      id: fid,
      attrs: { rows: kind === "short" ? "1" : "3" },
    });
    if (kind === "lines") input.setAttribute("aria-describedby", `${fid}-h`);
    const control = /** @type {HTMLTextAreaElement} */ (input);
    control.value = controlText(kind, value);
    filledOf.set(input, { kind, filled: control.value, stored: value });
    // A short field is as many rows high as its text has lines, so a stored or pasted line break is never cut; Enter
    // in it adds no line (only «Сохранить новую версию» sends the form).
    const fit = () => {
      if (kind === "short")
        control.setAttribute("rows", String(linesOf(control.value)));
    };
    fit();
    if (kind === "short")
      input.addEventListener("keydown", (event) => {
        const key = /** @type {KeyboardEvent} */ (event);
        if (key.key === "Enter" && !key.isComposing) key.preventDefault();
      });
    input.addEventListener("input", () => {
      input.removeAttribute("aria-invalid");
      fit();
    });
    box.append(input);
    return box;
  };

  /**
   * The next free id of a section: one more than the highest id the version or the form has used.
   * @param {string} section
   * @returns {string}
   */
  const nextId = (section) => {
    const spec = /** @type {SectionSpec} */ (
      /** @type {Record<string, SectionSpec>} */ (ITEM_SECTIONS)[section]
    );
    let top = 0;
    for (const used of usedIds)
      if (used.startsWith(`${section}:`))
        top = Math.max(top, Number(used.slice(section.length + 2)));
    return `${spec.prefix}${top + 1}`;
  };

  /**
   * The fieldset of one item: its id, «Убрать», a field per text and its sources (read only).
   * @param {string} section
   * @param {any} item
   * @param {HTMLElement} add the «Добавить» button of the section
   * @returns {HTMLElement}
   */
  const itemFieldset = (section, item, add) => {
    const spec = /** @type {SectionSpec} */ (
      /** @type {Record<string, SectionSpec>} */ (ITEM_SECTIONS)[section]
    );
    usedIds.add(`${section}:${item.id}`);
    // «Убрать» names what it removes without the item's code: «Убрать эту функцию» (nameItem adds the title to its
    // accessible name).
    const remove = el("button", {
      cls: "lnk",
      attrs: { type: "button", "data-t": `spec_remove_${section}` },
      text: t(`spec_remove_${section}`),
    });
    const set = el(
      "fieldset",
      {
        cls: "spec-item",
        attrs: { "data-section": section, "data-id": item.id },
      },
      [
        el("legend", { cls: "sr" }),
        el("div", { cls: "spec-item-h" }, [remove]),
        ...spec.fields.map(([field, kind]) =>
          fieldBlock(
            /** @type {Record<string, string>} */ (FIELD_LABELS)[field],
            kind,
            item[field],
            field,
          ),
        ),
      ],
    );
    if (
      spec.sources &&
      Array.isArray(item.source_refs) &&
      item.source_refs.length > 0
    )
      set.append(sourcesLine(item.source_refs));
    remove.addEventListener("click", () => {
      set.remove();
      if (section === "assumptions") refreshCiting();
      updateAdd(section, add);
      add.focus();
    });
    // The names follow the text of the item's main field as it is typed.
    mainControl(set)?.addEventListener("input", () => nameItem(set));
    nameItem(set);
    return set;
  };

  /**
   * The text area of the main field of an item of the form (the title, the name, the text), or null.
   * @param {Element} set
   * @returns {HTMLTextAreaElement | null}
   */
  const mainControl = (set) => {
    const main = /** @type {Record<string, string>} */ (MAIN_FIELDS)[
      String(set.getAttribute("data-section"))
    ];
    for (const box of set.querySelectorAll(".spec-fld"))
      if (box.getAttribute("data-field") === main)
        return /** @type {HTMLTextAreaElement | null} */ (
          box.querySelector("textarea")
        );
    return null;
  };

  /**
   * Names an item of the form without its code, from the text its main field holds now: the hidden legend
   * («Функция «Главная страница»»; the section heading while the text is empty) and the accessible name of its
   * «Убрать эту функцию» («Убрать эту функцию: Главная страница»; the visible words alone while the text is empty).
   * @param {Element} set
   * @returns {void}
   */
  const nameItem = (set) => {
    const section = String(set.getAttribute("data-section"));
    const title = (mainControl(set)?.value ?? "").replace(/\s+/g, " ").trim();
    const legend = set.querySelector("legend");
    if (legend !== null)
      legend.textContent =
        title === ""
          ? t(`spec_sec_${section}`)
          : fill(t(`spec_item_${section}`), { n: title });
    const remove = set.querySelector(".spec-item-h button");
    if (remove === null) return;
    if (title === "") remove.removeAttribute("aria-label");
    else
      remove.setAttribute(
        "aria-label",
        `${t(`spec_remove_${section}`)}: ${title}`,
      );
  };

  /**
   * Shows «Добавить» of a section only while one more item fits.
   * @param {string} section
   * @param {HTMLElement} add
   * @returns {void}
   */
  const updateAdd = (section, add) => {
    const count = form.querySelectorAll(
      `fieldset.spec-item[data-section="${section}"]`,
    ).length;
    add.hidden =
      count >=
      /** @type {Record<string, readonly number[]>} */ (SPEC_LIMITS.counts)[
        section
      ][1];
  };

  /** @returns {Set<string>} the ids of the assumptions the form still holds */
  const formAssumptions = () =>
    new Set(
      [
        ...form.querySelectorAll(
          'fieldset.spec-item[data-section="assumptions"]',
        ),
      ].map((set) => String(set.getAttribute("data-id"))),
    );

  /** The source of this edit: the newest version's number + 1; the one computation of the source lines and the body. */
  const editRefOf = () => {
    const versions = /** @type {any[]} */ (shown?.list.versions ?? []);
    return `edit:v${Number(versions[versions.length - 1]?.version ?? 0) + 1}`;
  };

  /**
   * After «Убрать» on an assumption: the read-only source line of every item that cites an assumption no longer in
   * the form shows at once the sources it will be saved with (itemSources: the ref dropped, the edit's source added).
   * @returns {void}
   */
  const refreshCiting = () => {
    const assumptions = formAssumptions();
    const editRef = editRefOf();
    for (const set of form.querySelectorAll("fieldset.spec-item")) {
      const section = String(set.getAttribute("data-section"));
      const spec = /** @type {Record<string, SectionSpec>} */ (ITEM_SECTIONS)[
        section
      ];
      const stored = baseItems.get(
        `${section}:${String(set.getAttribute("data-id"))}`,
      );
      if (!spec.sources || stored === undefined) continue;
      const next = itemSources(stored.source_refs ?? [], {
        changed: false,
        editRef,
        assumptions,
      });
      if (!next.changed) continue;
      const line = set.querySelector("p.spec-src");
      if (line === null) set.append(sourcesLine(next.refs));
      else line.replaceWith(sourcesLine(next.refs));
    }
  };

  /**
   * Shows or clears the own message of an empty reason under its field.
   * @param {boolean} shown
   * @returns {void}
   */
  const reasonError = (shown) => {
    const line = doc.getElementById("spec-reason-err");
    if (line === null) return;
    if (shown) frame.say(line, "spec_reason_empty");
    else frame.clear(line);
    line.hidden = !shown;
  };

  /** The count of the reason under its field. */
  const countReason = () => {
    const reason = /** @type {HTMLTextAreaElement} */ (byId("spec-reason"));
    const count = byId("spec-reason-count");
    const used = [...reason.value].length;
    count.textContent = fill(t("fld_limit"), { n: used });
    count.classList.toggle("over", used > REASON_MAX);
  };

  /**
   * Builds the form from the version shown: «Кратко» (title and summary), one fieldset per section, the reason
   * and «Сохранить новую версию».
   * @param {any} body
   * @returns {void}
   */
  const buildForm = (body) => {
    baseItems.clear();
    usedIds.clear();
    const parts = [
      el("fieldset", { cls: "spec-fs", attrs: { "data-section": "$" } }, [
        el("legend", {
          attrs: { "data-t": "spec_sec_summary" },
          text: t("spec_sec_summary"),
        }),
        fieldBlock("spec_f_title", "short", body.title, "title"),
        fieldBlock("spec_f_summary", "long", body.summary, "summary"),
      ]),
    ];
    for (const section of SECTION_KEYS) {
      if (section === "summary") continue;
      const heading = el("legend", {
        attrs: { "data-t": `spec_sec_${section}` },
        text: t(`spec_sec_${section}`),
      });
      const fs = el(
        "fieldset",
        { cls: "spec-fs", attrs: { "data-section": section } },
        [heading],
      );
      if (Object.hasOwn(LIST_SECTIONS, section)) {
        // The section heading stands once: the field's own label is kept for a screen reader only.
        const box = fieldBlock(
          `spec_sec_${section}`,
          "lines",
          body[section],
          section,
        );
        box.querySelector("label")?.classList.add("sr");
        fs.append(box);
        parts.push(fs);
        continue;
      }
      // «Добавить» names what it adds: «Добавить функцию».
      const add = el("button", {
        cls: "btn small ghost",
        attrs: { type: "button", "data-t": `spec_add_${section}` },
        text: t(`spec_add_${section}`),
      });
      const items = Array.isArray(body[section]) ? body[section] : [];
      for (const item of items) {
        baseItems.set(`${section}:${item.id}`, item);
        fs.append(itemFieldset(section, item, add));
      }
      add.addEventListener("click", () => {
        const fresh = { id: nextId(section) };
        const set = itemFieldset(section, fresh, add);
        add.parentElement?.before(set);
        updateAdd(section, add);
        /** @type {HTMLElement | null} */ (
          set.querySelector(
            ".spec-fld input, .spec-fld textarea, .spec-fld button",
          )
        )?.focus();
      });
      fs.append(el("div", { cls: "msg-acts" }, [add]));
      updateAdd(section, add);
      parts.push(fs);
    }
    const reason = el("textarea", {
      cls: "fld",
      id: "spec-reason",
      attrs: {
        rows: "3",
        required: "",
        "aria-describedby": "spec-reason-err spec-reason-count",
      },
    });
    // The own message of an empty reason, under its field.
    const reasonErr = el("p", { cls: "fld-err", id: "spec-reason-err" });
    reasonErr.hidden = true;
    reason.addEventListener("input", () => {
      reason.removeAttribute("aria-invalid");
      reasonError(false);
      countReason();
    });
    parts.push(
      el("div", { cls: "spec-fld" }, [
        el("label", {
          attrs: { for: "spec-reason", "data-t": "spec_reason" },
          text: t("spec_reason"),
        }),
        reason,
        reasonErr,
        el("span", { cls: "fine num", id: "spec-reason-count" }),
      ]),
      el("div", { cls: "msg-acts" }, [
        el("button", {
          cls: "btn",
          id: "spec-save",
          attrs: { type: "submit", "data-t": "spec_save" },
          text: t("spec_save"),
        }),
      ]),
    );
    form.replaceChildren(...parts);
    countReason();
  };

  edit.addEventListener("click", () => {
    if (shown === null) return;
    frame.clear(err);
    buildForm(shown.body);
    editing = true;
    byId("spec-actions").hidden = true;
    byId("spec-body").hidden = true;
    form.hidden = false;
    /** @type {HTMLElement | null} */ (
      form.querySelector("input, textarea")
    )?.focus();
  });

  /**
   * The control of one field block of the form as the read rules of shared/spec/edit.js take it: the kind of its
   * field, the text it was filled with, the text it holds now and the version's value; null for a block with none.
   * @param {Element} box
   * @returns {import("../../shared/spec/edit.js").Control | null}
   */
  const controlOf = (box) => {
    const group = box.querySelector(".opts");
    const node = group ?? box.querySelector("input, textarea");
    const kept = node === null ? undefined : filledOf.get(node);
    if (node === null || kept === undefined) return null;
    const now =
      group !== null
        ? String(group.getAttribute("data-value"))
        : /** @type {HTMLInputElement} */ (node).value;
    return { kind: kept.kind, filled: kept.filled, now, stored: kept.stored };
  };

  /**
   * The value of one field block of the form (controlValue of the shared read rules), or null.
   * @param {Element} box
   * @returns {unknown}
   */
  const valueOf = (box) => {
    const control = controlOf(box);
    return control === null ? null : controlValue(control);
  };

  /**
   * Reads the form into a body: the version's body with every section taken from the form, by the shared read rules
   * (an untouched control keeps the version's value byte for byte; an item added or changed, or one that cited an
   * assumption removed in the form, gets the source of this edit and loses that ref). Every field gets the path the
   * validator names, so a finding marks it.
   * @param {any} body the version edited
   * @returns {any}
   */
  const readForm = (body) => {
    const editRef = editRefOf();
    const assumptions = formAssumptions();
    /** @type {any} */
    const out = { ...body };
    const top = /** @type {Element} */ (
      form.querySelector('fieldset[data-section="$"]')
    );
    for (const box of top.querySelectorAll(".spec-fld")) {
      const field = String(box.getAttribute("data-field"));
      out[field] = valueOf(box);
      box.setAttribute("data-path", `$.${field}`);
    }
    for (const section of SECTION_KEYS) {
      if (section === "summary") continue;
      const fs = /** @type {Element} */ (
        form.querySelector(`fieldset.spec-fs[data-section="${section}"]`)
      );
      fs.setAttribute("data-path", `$.${section}`);
      if (Object.hasOwn(LIST_SECTIONS, section)) {
        const box = /** @type {Element} */ (fs.querySelector(".spec-fld"));
        out[section] = valueOf(box);
        box.setAttribute("data-path", `$.${section}`);
        continue;
      }
      const spec = /** @type {SectionSpec} */ (
        /** @type {Record<string, SectionSpec>} */ (ITEM_SECTIONS)[section]
      );
      out[section] = [...fs.querySelectorAll("fieldset.spec-item")].map(
        (set, i) => {
          const itemId = String(set.getAttribute("data-id"));
          set.setAttribute("data-path", `$.${section}[${i}]`);
          /** @type {Array<[string, import("../../shared/spec/edit.js").Control]>} */
          const controls = [];
          for (const box of set.querySelectorAll(".spec-fld")) {
            const field = String(box.getAttribute("data-field"));
            box.setAttribute("data-path", `$.${section}[${i}].${field}`);
            const control = controlOf(box);
            if (control !== null) controls.push([field, control]);
          }
          return readItem(
            itemId,
            controls,
            baseItems.get(`${section}:${itemId}`),
            { sources: spec.sources, editRef, assumptions },
          ).item;
        },
      );
    }
    return out;
  };

  /**
   * Marks the field a finding names (the longest path of the form that the finding's path starts with), puts the
   * focus on it and shows the text of a key. Only a field control is marked (an item's or a section's first one for a
   * finding on the item or the section), never «Убрать» or «Добавить»; with none the focus goes to the error line.
   * @param {string | null} path
   * @param {string} key
   * @returns {void}
   */
  const markField = (path, key) => {
    frame.say(err, key);
    /** @type {Element | null} */
    let best = null;
    let length = -1;
    if (path !== null)
      for (const node of form.querySelectorAll("[data-path]")) {
        const p = String(node.getAttribute("data-path"));
        const fits =
          path === p || path.startsWith(`${p}.`) || path.startsWith(`${p}[`);
        if (fits && p.length > length) {
          best = node;
          length = p.length;
        }
      }
    if (best === null) {
      err.scrollIntoView({ block: "center" });
      err.focus();
      return;
    }
    const target = /** @type {HTMLElement | null} */ (
      best.matches(".spec-fld")
        ? best.querySelector(".opts, input, textarea")
        : best.querySelector(
            ".spec-fld .opts, .spec-fld input, .spec-fld textarea",
          )
    );
    if (target === null) {
      err.focus();
      return;
    }
    target.setAttribute("aria-invalid", "true");
    if (target.matches(".opts"))
      /** @type {HTMLElement | null} */ (
        target.querySelector("button")
      )?.focus();
    else target.focus();
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (shown === null) return;
    frame.clear(err);
    for (const node of form.querySelectorAll('[aria-invalid="true"]'))
      node.removeAttribute("aria-invalid");
    const versions = /** @type {any[]} */ (shown.list.versions);
    const newest = versions[versions.length - 1].version;
    const body = readForm(shown.body);
    const finding = validateSpec(body, null);
    if (finding !== null) {
      markField(finding.path, "auth_err_spec_invalid");
      return;
    }
    const reason = /** @type {HTMLTextAreaElement} */ (byId("spec-reason"));
    const length = [...reason.value].length;
    reasonError(false);
    if (reason.value.trim() === "") {
      // An empty reason: its own message under the field, not the general line.
      reasonError(true);
      reason.setAttribute("aria-invalid", "true");
      reason.focus();
      return;
    }
    if (length > REASON_MAX || !jsonTextFits(reason.value)) {
      frame.say(err, errorKey("bad_body"));
      reason.setAttribute("aria-invalid", "true");
      reason.focus();
      return;
    }
    const save = /** @type {HTMLButtonElement} */ (byId("spec-save"));
    save.disabled = true;
    const result = await call("POST", `${base}/specs`, {
      base_version: newest,
      body,
      reason: reason.value,
    });
    save.disabled = false;
    if (!result.ok) {
      if (result.code === "bad_body") {
        frame.say(err, errorKey(result.code));
        reason.setAttribute("aria-invalid", "true");
        reason.focus();
      } else markField(null, errorKey(result.code));
      return;
    }
    win.location.assign(pageOf(Number(result.body.version)));
  });

  me().then(async (mine) => {
    if (!mine.ok) {
      if (!signedOut(mine)) {
        showError(mine.code);
        return;
      }
      byId("frame-msg").hidden = false;
      byId("gate").hidden = false;
      return;
    }
    const member = Array.isArray(mine.body.memberships)
      ? mine.body.memberships[0]
      : undefined;
    role = member === undefined ? null : String(member.role);
    await load();
  });
}

start(document, window);
