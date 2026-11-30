/* global document, location */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN } from "../fixtures/auth.js";
import {
  newPage,
  openBrowser,
  serveAccounts,
  shownTextFindings,
} from "../fixtures/browser.js";
import {
  clearReports,
  collector,
  norm,
  reportedProblems,
} from "../fixtures/e2e-kit.js";

// REQ-118 criterion 12 (the code design M2WORK, 4.9; 7.1 c12), the test WRK-1 of the e2e job: one real Chrome, the
// server of `serveAccounts(t)` (node-main on port 0 with a fresh in-memory PGlite). The admin makes a worker token
// of mode fake in the section «Программы-исполнители» with his password, sees it once, and the token stands in no
// storage and no address; after a reload it is gone and the worker is in the list; he switches it off with his
// password in the form under its row (a DELETE through js/api.js), the row says so and one sentence under the
// list names the worker; the note about switching off stands only while the list has a row; the journal names
// both actions in plain words and the worker by its name, and keeps the kind and eight signs of the id when the
// list of the workers cannot be read. The texts the test compares are the design's in the wording of decisions/0142
// Addition 14, written here.

/**
 * The reports of a page that no test allows; the one console line of the sign-in probe (a 401 of
 * `GET /api/auth/me` before anyone has signed in) is the probe of the page, not an error of it. With `forced`,
 * the 500 lines of that path are the answers the test itself made fail, not errors of the page either.
 * @param {{ outside: string[], violations: string[], pageErrors: string[], consoleLines: Array<{ level: string, text: string, url: string }> }} env
 * @param {string} origin
 * @param {string} [forced] the path whose answer the test turned into a 500
 */
const problemsOf = (env, origin, forced) =>
  reportedProblems({
    ...env,
    consoleLines: env.consoleLines.filter(
      (l) =>
        !(
          l.level === "error" &&
          /status of 401/.test(l.text) &&
          l.url === `${origin}/api/auth/me`
        ) &&
        !(
          forced !== undefined &&
          l.level === "error" &&
          /status of 500/.test(l.text) &&
          l.url === `${origin}${forced}`
        ),
    ),
  });

/** @param {import("playwright-core").Page} page @param {string} selector */
const shown = (page, selector) =>
  page.locator(selector).first().waitFor({ state: "visible", timeout: 15000 });

/**
 * Every form of the token a page could keep: in localStorage, sessionStorage, the address and the document's
 * text outside the code element.
 * @param {import("playwright-core").Page} page
 */
const kept = (page) =>
  page.evaluate(() => {
    /** @param {Storage} s */
    const all = (s) => {
      const out = [];
      for (let i = 0; i < s.length; i += 1) {
        const k = s.key(i) ?? "";
        out.push(k, s.getItem(k) ?? "");
      }
      return out.join("\n");
    };
    const code = document.querySelector("#worker-token");
    return {
      local: all(localStorage),
      session: all(sessionStorage),
      href: location.href,
      code: code ? (code.textContent ?? "") : "",
      codeHidden: code ? code.hasAttribute("hidden") : true,
    };
  });

test("WRK-1 setup and login; the section «Программы-исполнители» makes a fake worker token with the password, shows it once with its note, keeps it in no storage and no address, shows it no more after a reload; the switch-off note only with a row in the list; the worker is listed, «Отключить» opens the password form under its row, which sends a DELETE, the row says «Отключён» without its button and a sentence names the worker; the journal names both actions and the worker by its name, and «Исполнитель <8 signs>» when the list of the workers fails; no console error", async (t) => {
  const srv = await serveAccounts(t);
  const browser = await openBrowser(t);
  const env = await newPage(browser, t, { port: srv.port });
  const page = env.page;
  const found = collector();
  const lint = async (/** @type {string} */ where) =>
    found.add(where, await shownTextFindings(page, "ru"));

  // 1. Setup and login.
  await page.goto(`${srv.origin}/setup.html`);
  await page.fill("#token", srv.setupToken);
  await page.fill("#email", ADMIN.email);
  await page.fill("#name", ADMIN.name);
  await page.fill("#password", ADMIN.password);
  await page.click("#submit");
  await shown(page, "#done");
  await page.goto(`${srv.origin}/login.html`);
  await page.fill("#email", ADMIN.email);
  await page.fill("#password", ADMIN.password);
  await page.click("#submit");
  await shown(page, "#session");

  // 2. The section: empty at first.
  await page.goto(`${srv.origin}/admin.html`);
  await shown(page, "#workers");
  assert.equal(
    (await page.textContent("#workers-h"))?.trim(),
    "Программы-исполнители",
  );
  await shown(page, "#workers-empty");
  // While the list is empty the note about switching off is hidden, and so is the form of switching off.
  assert.equal(await page.locator("#workers-note").isHidden(), true);
  assert.equal(await page.locator("#worker-off").isHidden(), true);
  await lint("workers empty");

  // 3. «Создать» a fake worker with the password: the token is shown once, with its note.
  await page.fill("#worker-name", "Тестовый исполнитель");
  // the mode is two radio buttons (decisions/0142 Addition 15: its texts wrap on a phone, never cut)
  await page.check("#worker-mode-fake");
  await page.fill("#worker-password", ADMIN.password);
  const [created] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === `${srv.origin}/api/admin/workers` &&
        r.request().method() === "POST",
    ),
    page.click("#worker-create"),
  ]);
  assert.equal(created.status(), 201);
  const token = /** @type {string} */ ((await created.json()).token);
  assert.match(token, /^swk_[A-Za-z0-9_-]{43}$/);
  await shown(page, "#worker-token");
  assert.equal((await page.textContent("#worker-token"))?.trim(), token);
  assert.equal(
    (await page.textContent("#worker-token-note"))?.trim(),
    "Скопируйте ключ сейчас: больше он показан не будет.",
  );
  assert.equal(await page.inputValue("#worker-password"), "");
  const once = await kept(page);
  for (const where of ["local", "session", "href"])
    assert.ok(
      !once /** @type {any} */[where]
        .includes(token.slice(4)),
      `the token is in ${where}`,
    );
  await lint("token shown once");

  // 4. A reload: no token on the page and none in either storage; the worker is in the list, active.
  await page.reload();
  await shown(page, "#workers-list");
  const again = await kept(page);
  assert.equal(again.code, "");
  assert.equal(again.codeHidden, true);
  for (const where of ["local", "session", "href"])
    assert.ok(
      !again /** @type {any} */[where]
        .includes(token.slice(4)),
      `after the reload the token is in ${where}`,
    );
  assert.ok(!((await page.content()) ?? "").includes(token.slice(4)));
  const rows = page.locator("#workers-rows [data-worker]");
  assert.equal(await rows.count(), 1);
  const id = /** @type {string} */ (
    await rows.first().getAttribute("data-worker")
  );
  assert.match(id, /^[0-9a-f-]{36}$/);
  const rowText = (await rows.first().textContent()) ?? "";
  assert.ok(rowText.includes("Тестовый исполнитель"), rowText);
  assert.equal(
    await page
      .locator(
        `#workers-rows [data-worker="${id}"] [data-t="wrk_state_active"]`,
      )
      .count(),
    1,
  );
  // With a row in the list the note about switching off is shown.
  await shown(page, "#workers-note");
  assert.equal(
    norm((await page.textContent("#workers-note")) ?? ""),
    "Отключённый исполнитель сразу теряет доступ. Включить его снова нельзя: программе понадобится новый ключ.",
  );
  await lint("workers listed");

  // 5. «Отключить» on the row opens the form under it; the password there: a DELETE of js/api.js with the CSRF
  // and the re-auth headers.
  await page.click(`button[data-revoke="${id}"]`);
  await shown(page, "#worker-off-password");
  // The password is asked in the form under that row: the form stands in the list right after the row (or in
  // its stacked cell at the phone width), holds its own password field and asks about this worker by name.
  const place = await page.evaluate((w) => {
    const f = document.getElementById("worker-off");
    const row = document.querySelector(`#workers-rows [data-worker="${w}"]`);
    const own = f?.closest("tr") ?? null;
    return {
      inList:
        f !== null &&
        (document.getElementById("workers-rows")?.contains(f) ?? false),
      underRow:
        own !== null &&
        row !== null &&
        (own === row || own.previousElementSibling === row),
      password:
        f?.contains(document.getElementById("worker-off-password")) ?? false,
    };
  }, id);
  assert.deepEqual(place, { inList: true, underRow: true, password: true });
  assert.equal(
    norm((await page.textContent("#worker-off-ask")) ?? ""),
    "Отключить «Тестовый исполнитель»?",
  );
  await page.fill("#worker-off-password", ADMIN.password);
  const [revoked] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === `${srv.origin}/api/admin/workers/${id}` &&
        r.request().method() === "DELETE",
    ),
    page.click("#worker-off-submit"),
  ]);
  assert.equal(revoked.status(), 200);
  const headers = revoked.request().headers();
  assert.ok(headers["x-sai-csrf"], "the CSRF header");
  assert.ok(headers["x-sai-reauth"], "the re-auth header");
  assert.equal(headers["content-type"], "application/json");
  await page.waitForFunction(
    (w) =>
      document.querySelector(
        `#workers-rows [data-worker="${w}"] [data-t="wrk_state_revoked"]`,
      ) !== null,
    id,
    { timeout: 15000 },
  );
  assert.equal(await page.locator(`button[data-revoke="${id}"]`).count(), 0);
  assert.equal(
    norm(
      (await page.textContent(
        `#workers-rows [data-worker="${id}"] [data-t="wrk_state_revoked"]`,
      )) ?? "",
    ),
    "Отключён",
  );
  // One sentence under the list names the worker; the form of switching off is closed.
  await shown(page, "#worker-off-done");
  assert.equal(
    norm((await page.textContent("#worker-off-done")) ?? ""),
    "Исполнитель «Тестовый исполнитель» отключён: его ключ больше не работает.",
  );
  assert.equal(await page.locator("#worker-off").isHidden(), true);
  await lint("worker revoked");

  // 6. The journal lists both actions in plain words, not «Другое действие».
  await page.goto(`${srv.origin}/admin-audit.html`);
  await shown(page, "#rows li");
  const journal = await page.$$eval("#rows li", (items) =>
    items.map((li) =>
      [...li.querySelectorAll("[data-t^='adm_act_']")].map((n) => [
        n.getAttribute("data-t"),
        (n.textContent ?? "").trim(),
      ]),
    ),
  );
  const acts = journal.flat();
  assert.ok(
    acts.some(
      ([k, v]) => k === "adm_act_worker_create" && v === "Создан ключ доступа",
    ),
    JSON.stringify(acts),
  );
  assert.ok(
    acts.some(
      ([k, v]) => k === "adm_act_worker_revoke" && v === "Исполнитель отключён",
    ),
    JSON.stringify(acts),
  );
  assert.ok(!acts.some(([k]) => k === "adm_act_other"), JSON.stringify(acts));
  // The target of each worker row (the last element of the row) names the worker by its name.
  const workerTargets = () =>
    page.$$eval("#rows li", (items) =>
      items
        .filter(
          (li) =>
            li.querySelector(
              "[data-t='adm_act_worker_create'], [data-t='adm_act_worker_revoke']",
            ) !== null,
        )
        .map((li) =>
          (li.lastElementChild?.textContent ?? "").replace(/\s+/g, " ").trim(),
        ),
    );
  assert.deepEqual(await workerTargets(), [
    "Исполнитель «Тестовый исполнитель»",
    "Исполнитель «Тестовый исполнитель»",
  ]);
  await lint("journal");
  assert.deepEqual(problemsOf(env, srv.origin), []);
  clearReports(env);

  // 7. The list of the workers cannot be read (the test makes its answer a 500): the journal still shows its
  // rows, a worker row keeps the kind and the first eight signs of the id, and no error line is shown.
  await page.route(
    (u) => u.pathname === "/api/admin/workers",
    (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "server_error" }),
      }),
  );
  await page.reload();
  await shown(page, "#rows li");
  assert.deepEqual(await workerTargets(), [
    `Исполнитель ${id.slice(0, 8)}`,
    `Исполнитель ${id.slice(0, 8)}`,
  ]);
  assert.equal(norm((await page.textContent("#err")) ?? ""), "");
  await lint("journal without the names");

  assert.deepEqual(found.lines(), []);
  assert.deepEqual(problemsOf(env, srv.origin, "/api/admin/workers"), []);
});
