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
import { collector, reportedProblems } from "../fixtures/e2e-kit.js";

// REQ-118 criterion 12 (the code design M2WORK, 4.9; 7.1 c12), the test WRK-1 of the e2e job: one real Chrome, the
// server of `serveAccounts(t)` (node-main on port 0 with a fresh in-memory PGlite). The admin makes a worker token
// of mode fake in the section «Исполнители» with his password, sees it once, and the token stands in no storage
// and no address; after a reload it is gone and the worker is in the list; he revokes it with his password (a
// DELETE through js/api.js) and the row says so; the journal names both actions in plain words. The texts the
// test compares are the design's, written here.

/**
 * The reports of a page that no test allows; the one console line of the sign-in probe (a 401 of
 * `GET /api/auth/me` before anyone has signed in) is the probe of the page, not an error of it.
 * @param {{ outside: string[], violations: string[], pageErrors: string[], consoleLines: Array<{ level: string, text: string, url: string }> }} env
 * @param {string} origin
 */
const problemsOf = (env, origin) =>
  reportedProblems({
    ...env,
    consoleLines: env.consoleLines.filter(
      (l) =>
        !(
          l.level === "error" &&
          /status of 401/.test(l.text) &&
          l.url === `${origin}/api/auth/me`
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

test("WRK-1 setup and login; the section «Исполнители» makes a fake worker token with the password, shows it once with its note, keeps it in no storage and no address, shows it no more after a reload; the worker is listed, «Отозвать» with the password sends a DELETE and the row says revoked; the journal names both actions; no console error", async (t) => {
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
  assert.equal((await page.textContent("#workers-h"))?.trim(), "Исполнители");
  await shown(page, "#workers-empty");
  await lint("workers empty");

  // 3. «Создать» a fake worker with the password: the token is shown once, with its note.
  await page.fill("#worker-name", "Тестовый исполнитель");
  await page.selectOption("#worker-mode", "fake");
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
    "Скопируйте токен сейчас: больше он показан не будет.",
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
  await lint("workers listed");

  // 5. «Отозвать» with the password: a DELETE of js/api.js with the CSRF and the re-auth headers.
  await page.fill("#worker-password", ADMIN.password);
  const [revoked] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === `${srv.origin}/api/admin/workers/${id}` &&
        r.request().method() === "DELETE",
    ),
    page.click(`button[data-revoke="${id}"]`),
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
      ([k, v]) =>
        k === "adm_act_worker_create" && v === "Создан токен исполнителя",
    ),
    JSON.stringify(acts),
  );
  assert.ok(
    acts.some(
      ([k, v]) =>
        k === "adm_act_worker_revoke" && v === "Токен исполнителя отозван",
    ),
    JSON.stringify(acts),
  );
  assert.ok(!acts.some(([k]) => k === "adm_act_other"), JSON.stringify(acts));
  await lint("journal");

  assert.deepEqual(found.lines(), []);
  assert.deepEqual(problemsOf(env, srv.origin), []);
});
