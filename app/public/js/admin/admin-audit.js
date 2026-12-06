// The page script of the audit log (the code design M2PROJ, 4.9.2): GET /api/admin/audit?after=<id> answers
// up to 50 rows after that id in id order and the id to ask next (or null). Each row shows its id, its time in
// the Kazakhstan format, who acted, what was done and to what, in plain words (the acceptance text item T-1):
// the action code and the actor kind are looked up in the closed tables below, whose texts are in the texts
// module; the target is its kind and the first eight signs of its id, which link to the card for a project.
// A worker is named by its name instead (the wording rounds after the acceptance run): together with the first
// page the script reads the list of the workers once from GET /api/admin/workers, which the platform admin
// already reaches. The journal is drawn without waiting for that list; when it comes within NAMES_WAIT_MS,
// the worker rows already drawn take their names and later pages use them. A worker not on the list, a failed
// read or a list later than the limit keeps the kind and the eight signs. «Ещё» loads the next page. The rows
// hold no e-mail, name or address, so the page shows none but the worker's name. A caller who is not the
// platform admin sees the text of not_found.

import { TEXTS } from "../../shared/i18n/texts.js";
import { formatDateTime } from "../../shared/format/kz.js";
import { call, errorKey, me, mountFrame, signedOut } from "../api.js";
import { el, text } from "../dom.js";

/** The text key of each action code the server writes; a code not listed reads as «Другое действие». */
const ACTIONS = Object.freeze({
  "auth.setup": "adm_act_auth_setup",
  "auth.login": "adm_act_auth_login",
  "auth.login_failed": "adm_act_auth_login_failed",
  "auth.logout": "adm_act_auth_logout",
  "auth.password_change": "adm_act_auth_password_change",
  "auth.reset_link_issued": "adm_act_auth_reset_link_issued",
  "auth.reset_used": "adm_act_auth_reset_used",
  "auth.reset_failed": "adm_act_auth_reset_failed",
  "auth.reauth": "adm_act_auth_reauth",
  "auth.reauth_failed": "adm_act_auth_reauth_failed",
  "auth.totp_enrol": "adm_act_auth_totp_enrol",
  "auth.totp_confirm": "adm_act_auth_totp_confirm",
  "auth.totp_off": "adm_act_auth_totp_off",
  "auth.totp_recovery_used": "adm_act_auth_totp_recovery_used",
  "invite.create": "adm_act_invite_create",
  "invite.accept": "adm_act_invite_accept",
  "project.create": "adm_act_project_create",
  "project.idea_version": "adm_act_project_idea_version",
  "project.stage": "adm_act_project_stage",
  admin_read: "adm_act_admin_read",
  "account.deletion_request": "adm_act_account_deletion_request",
  "account.delete": "adm_act_account_delete",
  "worker.create": "adm_act_worker_create",
  "worker.revoke": "adm_act_worker_revoke",
  "spec.version": "adm_act_spec_version",
  "spec.approve": "adm_act_spec_approve",
});

/** The text key of each actor kind (the four of the audit table). */
const ACTORS = Object.freeze({
  admin: "adm_actor_admin",
  user: "adm_actor_user",
  system: "adm_actor_system",
  worker: "adm_actor_worker",
});

/** The text key of each target kind. */
const TARGETS = Object.freeze({
  user: "adm_target_user",
  project: "adm_target_project",
  invite: "adm_target_invite",
  worker: "adm_target_worker",
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** How long the journal waits for the names of the workers before it keeps the short ids, in milliseconds. */
const NAMES_WAIT_MS = 5000;

/**
 * The key a closed table gives a value, or the fallback key.
 * @param {Readonly<Record<string, string>>} table
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
const keyOf = (table, value, fallback) =>
  typeof value === "string" && Object.hasOwn(table, value)
    ? table[value]
    : fallback;

/**
 * @param {Document} doc
 * @returns {void}
 */
function start(doc) {
  const frame = mountFrame(doc);
  const byId = (/** @type {string} */ id) =>
    /** @type {HTMLElement} */ (doc.getElementById(id));
  const rows = byId("rows");
  const more = /** @type {HTMLButtonElement} */ (byId("more"));
  const err = byId("err");
  /**
   * the id to ask next, or null when there is no more
   * @type {number | string | null}
   */
  let next = null;
  let shown = 0;
  /** @type {Map<string, string>} the name of each worker by its id, read once */
  const workerNames = new Map();

  /** The target of a worker row named by the worker's name; it follows the language. */
  const namedWorker = (/** @type {string} */ name) => {
    const named = el("span", { cls: "fine" });
    frame.say(named, "adm_target_worker_named", { name });
    return named;
  };

  /**
   * Reads the names of the workers within NAMES_WAIT_MS and names the worker rows already drawn; a failed or
   * late read leaves the map empty and the rows keep the short id.
   * @returns {Promise<void>}
   */
  const readWorkerNames = async () => {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    /** @type {Promise<null>} */
    const late = new Promise((done) => {
      timer = setTimeout(() => done(null), NAMES_WAIT_MS);
    });
    const answer = await Promise.race([
      call("GET", "/api/admin/workers"),
      late,
    ]);
    clearTimeout(timer);
    if (answer === null || !answer.ok || !Array.isArray(answer.body.workers))
      return;
    for (const w of answer.body.workers)
      if (typeof w?.id === "string" && typeof w?.name === "string")
        workerNames.set(w.id, w.name);
    for (const node of rows.querySelectorAll("[data-worker-target]")) {
      const name = workerNames.get(
        node.getAttribute("data-worker-target") ?? "",
      );
      if (name !== undefined) node.replaceWith(namedWorker(name));
    }
  };

  /** A span whose text is the key's text and follows the language. */
  const keyed = (/** @type {string} */ key, cls = "") =>
    el("span", {
      cls,
      attrs: { "data-t": key },
      text: text(TEXTS, key, frame.lang()),
    });

  /**
   * @param {any} r
   * @returns {HTMLElement}
   */
  const row = (r) => {
    /** @type {HTMLElement[]} */
    const target = [];
    const workerName =
      r.target_kind === "worker"
        ? workerNames.get(String(r.target_id ?? ""))
        : undefined;
    if (workerName !== undefined) target.push(namedWorker(workerName));
    else if (r.target_kind !== null && r.target_kind !== undefined) {
      const id = String(r.target_id ?? "");
      const kind = keyed(keyOf(TARGETS, r.target_kind, "adm_target_other"));
      const short = id.slice(0, 8);
      target.push(
        el(
          "span",
          {
            cls: "fine",
            attrs:
              r.target_kind === "worker" ? { "data-worker-target": id } : {},
          },
          [
            kind,
            " ",
            r.target_kind === "project" && UUID.test(id)
              ? el("a", {
                  cls: "lnk",
                  attrs: {
                    href: `/admin-request.html?id=${encodeURIComponent(id)}`,
                  },
                  text: short,
                })
              : short,
          ],
        ),
      );
    }
    return el("li", {}, [
      el("span", { cls: "fine num", text: `#${String(r.id)}` }),
      el("span", {
        cls: "fine num",
        text: formatDateTime(Date.parse(r.created_at)),
      }),
      keyed(keyOf(ACTORS, r.actor_kind, "adm_actor_other"), "fine"),
      keyed(keyOf(ACTIONS, r.action, "adm_act_other"), "grow"),
      ...target,
    ]);
  };

  const load = async () => {
    more.disabled = true;
    const result = await call("GET", `/api/admin/audit?after=${next ?? 0}`);
    more.disabled = false;
    if (!result.ok) {
      frame.say(err, errorKey(result.code));
      return;
    }
    const page = Array.isArray(result.body.rows) ? result.body.rows : [];
    rows.append(...page.map(row));
    shown += page.length;
    next = result.body.next ?? null;
    more.hidden = next === null;
    byId("empty").hidden = shown > 0;
  };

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
    // the journal does not wait for the names: they fill the worker rows when they come
    await Promise.all([readWorkerNames(), load()]);
  });

  more.addEventListener("click", load);
}

start(document);
