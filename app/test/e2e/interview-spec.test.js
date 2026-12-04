/* global document, location */
import assert from "node:assert/strict";
import { test } from "node:test";
import { KINDS } from "../../public/shared/ai/schemas.js";
import { scriptedProvider } from "../../worker/providers/scripted.js";
import { ADMIN } from "../fixtures/auth.js";
import { newPage, openBrowser, serveAccounts } from "../fixtures/browser.js";
import { WINDOWS, norm, reportedProblems } from "../fixtures/e2e-kit.js";
import { layoutFindings } from "../fixtures/page-checks.js";

// REQ-122 criteria 7, 8, 12 and REQ-123 criterion 12 (the code design M3IV, 4.10; 7.1 IVS-1…IVS-3, 7.2 IVS-4), the
// named tests of the e2e job: one real Chrome, the server of `serveAccounts(t)` (node-main on port 0 with a fresh
// in-memory PGlite). The platform admin works in the owner organisation (AI allowed from the setup); a worker of mode
// fake made through the admin route runs here, in the test, as the scripted provider over the worker routes (claim,
// run, complete), only when the test lets it. The texts the test compares are the design's (4.11), written here.

const DISCLOSURE = {
  ru: "Вопросы задаёт ИИ-аналитик Sai (искусственный интеллект). Ответы ИИ могут быть неточными — проверяйте ТЗ.",
  en: "Questions are asked by the Sai AI analyst (artificial intelligence). AI answers may be inaccurate — check the specification.",
};
const LABEL = { ru: "Тестовый ИИ: ", en: "Test AI: " };

/** The one console line of the sign-in probe of a page before anyone signed in is the probe, not an error. */
const problemsOf = (/** @type {any} */ env, /** @type {string} */ origin) =>
  reportedProblems({
    ...env,
    consoleLines: env.consoleLines.filter(
      (/** @type {any} */ l) =>
        !(
          l.level === "error" &&
          /status of 401/.test(l.text) &&
          l.url === `${origin}/api/auth/me`
        ),
    ),
  });

/** @param {import("playwright-core").Page} page @param {string} selector */
const shown = (page, selector, timeout = 20000) =>
  page.locator(selector).first().waitFor({ state: "visible", timeout });

/**
 * The world of a test: the server, setup and the admin's sign-in in a page, a worker token of mode fake made by the
 * admin route, and the helpers: a project of the owner organisation made through the route, one step of the worker.
 * @param {import("node:test").TestContext} t
 * @param {{ width: number, height: number }} [viewport]
 */
async function world(t, viewport) {
  const srv = await serveAccounts(t);
  const browser = await openBrowser(t);
  const env = await newPage(browser, t, { port: srv.port, viewport });
  const page = env.page;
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
  /** A request of the signed-in page with its CSRF token (and a re-auth token when given). */
  const api = (
    /** @type {string} */ method,
    /** @type {string} */ path,
    /** @type {unknown} */ body,
    reauth = "",
  ) =>
    page.evaluate(
      async ([m, p, b, r]) => {
        const me = await (await fetch("/api/auth/me")).json();
        /** @type {Record<string, string>} */
        const headers = {
          "Content-Type": "application/json",
          "x-sai-csrf": me.csrf,
        };
        if (r) headers["x-sai-reauth"] = r;
        const res = await fetch(p, {
          method: m,
          headers,
          body: JSON.stringify(b),
        });
        return { status: res.status, json: await res.json().catch(() => null) };
      },
      [method, path, body, reauth],
    );
  const reauth = await api("POST", "/api/auth/reauth", {
    password: ADMIN.password,
    purpose: "worker_token",
  });
  assert.equal(reauth.status, 200);
  const made = await api(
    "POST",
    "/api/admin/workers",
    { name: "e2e worker", mode: "fake" },
    reauth.json.token,
  );
  assert.equal(made.status, 201);
  const token = /** @type {string} */ (made.json.token);
  /** @param {string} path @param {unknown} body */
  const wpost = async (path, body) => {
    const res = await fetch(`${srv.origin}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  /** One job of the queue by the worker and the scripted provider: true when a job was done. */
  const step = async () => {
    const c = await wpost("/api/worker/claim", {
      version: "e2e",
      kinds: ["interview_turn", "spec_draft"],
    });
    if (c.status === 204) return false;
    assert.equal(c.status, 200);
    const job = c.json.job;
    const out = await scriptedProvider.run(
      {
        id: job.id,
        kind: job.kind,
        payload: job.payload,
        attempt: job.attempt,
      },
      { signal: new AbortController().signal, kinds: KINDS },
    );
    assert.equal(out.ok, true);
    const r = await wpost(`/api/worker/jobs/${job.id}/complete`, {
      lease_token: c.json.lease_token,
      epoch: c.json.epoch,
      result: out.result,
      demo: out.demo,
      spend: out.spend,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return true;
  };
  /** A project of the admin's own organisation (the owner organisation) through the route. @param {string} lang */
  const project = async (lang = "ru") => {
    const r = await api("POST", "/api/projects", {
      title: "Сайт кофейни",
      idea: "Сайт-визитка кофейни у дома: меню, цены и карта.",
      what: "site",
      whom: "customers",
      lang,
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return /** @type {string} */ (r.json.id);
  };
  return { srv, browser, env, page, api, step, project };
}

test("IVS-1 before the first question the interview page shows the disclosure of 4.11 in ru and the en value of the same key in en, at 1470×784, 390×844 and 320×568, and every question of the fake provider with its label «Тестовый ИИ»", async (t) => {
  const w = await world(t);
  const p = await w.project();
  const start = await w.api("POST", `/api/projects/${p}/interview/start`, {});
  assert.equal(start.status, 201);
  for (const win of WINDOWS) {
    await w.page.setViewportSize({ width: win.width, height: win.height });
    for (const lang of /** @type {const} */ (["ru", "en"])) {
      await w.page.goto(`${w.srv.origin}/interview.html?id=${p}&lang=${lang}`);
      await shown(w.page, "#iv-disclosure");
      assert.equal(
        norm((await w.page.textContent("#iv-disclosure")) ?? ""),
        DISCLOSURE[lang],
        `${win.name} ${lang}`,
      );
    }
  }
  await w.page.setViewportSize({ width: 1470, height: 784 });
  assert.equal(await w.step(), true);
  await w.page.goto(`${w.srv.origin}/interview.html?id=${p}`);
  await shown(w.page, "#iv-question");
  await shown(w.page, "#iv-test-ai");
  assert.ok(
    norm((await w.page.textContent("#iv-question")) ?? "").startsWith(LABEL.ru),
  );
  const options = await w.page.locator("#iv-options button").allTextContents();
  assert.ok(options.length >= 2);
  for (const o of options) assert.ok(norm(o).startsWith(LABEL.ru), o);
  assert.deepEqual(problemsOf(w.env, w.srv.origin), []);
});

test("IVS-2 with no worker running the waiting line counts the seconds from the job's creation, and a reload 3 s later shows at least 3", async (t) => {
  const w = await world(t);
  const p = await w.project();
  assert.equal(
    (await w.api("POST", `/api/projects/${p}/interview/start`, {})).status,
    201,
  );
  await w.page.goto(`${w.srv.origin}/interview.html?id=${p}`);
  await shown(w.page, "#iv-wait");
  assert.match(
    norm((await w.page.textContent("#iv-wait")) ?? ""),
    /^Аналитик думает… \d+ с$/,
  );
  await new Promise((r) => setTimeout(r, 3200));
  await w.page.reload();
  await shown(w.page, "#iv-wait");
  await w.page.waitForFunction(
    () => /\d/.test(document.querySelector("#iv-wait")?.textContent ?? ""),
    null,
    { timeout: 5000 },
  );
  const n = Number(
    /(\d+)/.exec((await w.page.textContent("#iv-wait")) ?? "")?.[1],
  );
  assert.ok(n >= 3, `${n}`);
  assert.deepEqual(problemsOf(w.env, w.srv.origin), []);
});

test("IVS-3 the owner presses «Начать опрос», sees the disclosure and the first question; one tap on an option sends it and the next question comes with no other button; one answer «Не знаю», one own text; «Хватит — составьте ТЗ» ends the interview and the page shows the ТЗ draft state; no element wider than any of the three windows; once at 1470×784 the same by keyboard only; no console error", async (t) => {
  for (const [i, win] of WINDOWS.entries()) {
    const w = await world(t, { width: win.width, height: win.height });
    const p = await w.project();
    await w.page.goto(`${w.srv.origin}/project.html?id=${p}`);
    await shown(w.page, "#start-interview");
    await Promise.all([
      w.page.waitForURL(/\/interview\.html\?id=/),
      w.page.click("#start-interview"),
    ]);
    await shown(w.page, "#iv-disclosure");
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} start`);
    const keyboard = i === 0;
    for (let n = 1; n <= 3; n += 1) {
      assert.equal(await w.step(), true);
      await shown(w.page, "#iv-options button");
      assert.deepEqual(
        await layoutFindings(w.page),
        [],
        `${win.name} question ${n}`,
      );
      assert.equal(await w.page.locator("text=Далее").count(), 0);
      if (n === 1) {
        if (keyboard) {
          // Tab to the first option and press Enter: no mouse.
          for (let k = 0; k < 40; k += 1) {
            await w.page.keyboard.press("Tab");
            const on = await w.page.evaluate(
              () => document.activeElement?.closest("#iv-options") !== null,
            );
            if (on) break;
          }
          await w.page.keyboard.press("Enter");
        } else await w.page.locator("#iv-options button").first().click();
      } else if (n === 2) {
        if (keyboard) {
          await w.page.focus("#iv-dont-know");
          await w.page.keyboard.press("Space");
        } else await w.page.click("#iv-dont-know");
      } else {
        await w.page.click("#iv-own");
        await w.page.fill("#iv-own-text", "Нужна карта проезда и часы работы");
        if (keyboard) {
          await w.page.focus("#iv-own-send");
          await w.page.keyboard.press("Enter");
        } else await w.page.click("#iv-own-send");
      }
      await w.page.waitForFunction(
        (k) => (document.querySelectorAll("#iv-list li").length ?? 0) >= k,
        n,
        { timeout: 15000 },
      );
    }
    await w.page.click("#iv-finish");
    await shown(w.page, "#iv-draft-wait");
    assert.match(
      norm((await w.page.textContent("#iv-draft-wait")) ?? ""),
      /^Аналитик пишет ТЗ… \d+ с$/,
    );
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} draft`);
    assert.deepEqual(problemsOf(w.env, w.srv.origin), [], win.name);
  }
});

test("IVS-4 the draft becomes version 1 (the eleven section headings, the label «Тестовый ИИ», the sources); one feature edited with a reason makes version 2; the comparison of 1 and 2 shows exactly that change and the reason; the approval of 2 shows «Утверждено» and no edit control; at the three windows; no console error", async (t) => {
  const w = await world(t);
  const p = await w.project();
  assert.equal(
    (await w.api("POST", `/api/projects/${p}/interview/start`, {})).status,
    201,
  );
  assert.equal(await w.step(), true);
  assert.equal(
    (await w.api("POST", `/api/projects/${p}/interview/finish`, {})).status,
    200,
  );
  await w.page.goto(`${w.srv.origin}/interview.html?id=${p}`);
  await shown(w.page, "#iv-draft-wait");
  assert.equal(await w.step(), true);
  await w.page.waitForURL(/\/spec\.html\?id=/, { timeout: 20000 });
  await shown(w.page, "#spec-test-ai");
  // The eleven sections, each under its heading of texts.js.
  const sections = {
    summary: "Кратко",
    goals: "Цели",
    users_roles: "Роли",
    features: "Функции",
    screens: "Экраны",
    data: "Данные",
    constraints: "Ограничения",
    out_of_scope: "Не входит",
    assumptions: "Допущения",
    open_questions: "Открытые вопросы",
    acceptance_criteria: "Критерии приёмки",
  };
  for (const [section, heading] of Object.entries(sections))
    assert.equal(
      norm(
        (await w.page
          .locator(`#spec-sec-${section} [data-t="spec_sec_${section}"]`)
          .first()
          .textContent()) ?? "",
      ),
      heading,
      section,
    );
  assert.ok((await w.page.locator(".spec-src").count()) > 0);
  for (const win of WINDOWS) {
    await w.page.setViewportSize({ width: win.width, height: win.height });
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} v1`);
  }
  await w.page.setViewportSize({ width: 1470, height: 784 });
  // Edit one feature with a reason: version 2.
  await w.page.click("#spec-edit");
  await shown(w.page, "#spec-form");
  const title = w.page.locator(
    'fieldset.spec-item[data-section="features"][data-id="F1"] .spec-fld[data-field="title"] textarea',
  );
  await title.fill("Онлайн-меню с ценами");
  await w.page.fill("#spec-reason", "Уточнили название");
  const [saved] = await Promise.all([
    w.page.waitForResponse(
      (r) =>
        r.url() === `${w.srv.origin}/api/projects/${p}/specs` &&
        r.request().method() === "POST",
    ),
    w.page.click("#spec-save"),
  ]);
  assert.equal(saved.status(), 201);
  assert.equal((await saved.json()).version, 2);
  // The comparison of 1 and 2: exactly the change of F1 and the reason.
  await w.page.goto(`${w.srv.origin}/spec-diff.html?id=${p}&from=1&to=2`);
  await shown(w.page, "#diff-list");
  assert.ok(
    norm((await w.page.textContent("#diff-reason")) ?? "").includes(
      "Уточнили название",
    ),
  );
  const items = w.page.locator("#diff-list > *");
  assert.equal(await items.count(), 1);
  const card = norm((await items.first().textContent()) ?? "");
  assert.ok(
    card.includes("Изменено") &&
      card.includes("F1") &&
      card.includes("Онлайн-меню с ценами"),
    card,
  );
  // The approval of version 2.
  await w.page.goto(`${w.srv.origin}/spec.html?id=${p}`);
  await shown(w.page, "#spec-approve");
  await w.page.click("#spec-approve");
  await shown(w.page, "#spec-approved");
  assert.equal(await w.page.locator("#spec-edit").isVisible(), false);
  assert.ok(
    norm((await w.page.textContent("#spec-status")) ?? "").includes(
      "Утверждено",
    ),
  );
  for (const win of WINDOWS) {
    await w.page.setViewportSize({ width: win.width, height: win.height });
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} approved`);
  }
  assert.deepEqual(problemsOf(w.env, w.srv.origin), []);
  assert.equal(await w.page.evaluate(() => location.pathname), "/spec.html");
});
