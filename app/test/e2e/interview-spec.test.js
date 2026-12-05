/* global document, getComputedStyle, innerHeight, location */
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
 * Waits (at most 5 s) until a waiting line holds its number: the page shows the line empty and fills its words 50 ms
 * later on purpose (interview.js showBubble), so a screen reader announces it once.
 * @param {import("playwright-core").Page} page @param {string} selector
 */
const filled = (page, selector) =>
  page.waitForFunction(
    (s) => /\d/.test(document.querySelector(s)?.textContent ?? ""),
    selector,
    { timeout: 5000 },
  );

/** Whether the focused element matches a selector. @param {import("playwright-core").Page} page @param {string} selector */
const focusedOn = (page, selector) =>
  page.evaluate((s) => document.activeElement?.matches(s) === true, selector);

/**
 * Where «Отправить ответ» stands after «Свой ответ» opened the field (decisions/0146 Addition 10, the look): its box,
 * the top of the sticky bar #ticket, the window height and whether the point in its middle hits the button; `ok`
 * when it stands whole in the window, above the bar, with nothing over it. Self-contained, run in the page.
 */
function sendPlaceIn() {
  const send = /** @type {HTMLElement} */ (
    document.getElementById("iv-own-send")
  );
  const bar = /** @type {HTMLElement} */ (document.getElementById("ticket"));
  const s = send.getBoundingClientRect();
  const barTop = bar.hidden ? null : bar.getBoundingClientRect().top;
  const at = document.elementFromPoint(
    s.left + s.width / 2,
    s.top + s.height / 2,
  );
  const hit = at !== null && (at === send || send.contains(at));
  const ok =
    s.height > 0 &&
    s.top >= 0 &&
    s.bottom <= innerHeight &&
    (barTop === null || s.bottom <= barTop) &&
    hit;
  return { top: s.top, bottom: s.bottom, barTop, height: innerHeight, hit, ok };
}

/**
 * The focus ring of «Хватит — составьте ТЗ» as the page draws it (decisions/0146 Addition 10): whether the button
 * matches :focus-visible, the outline style, width and colour, the button's background and the bar's. Run in the
 * page.
 */
function finishRingIn() {
  const finish = /** @type {HTMLElement} */ (
    document.getElementById("iv-finish")
  );
  const style = getComputedStyle(finish);
  return {
    visible: finish.matches(":focus-visible"),
    style: style.outlineStyle,
    width: parseFloat(style.outlineWidth),
    ring: style.outlineColor,
    button: style.backgroundColor,
    bar: getComputedStyle(
      /** @type {HTMLElement} */ (document.getElementById("ticket")),
    ).backgroundColor,
  };
}

/**
 * A computed colour («rgb(…)», «rgba(…)» or «color(srgb …)») as red, green, blue (0-255) and alpha.
 * @param {string} css
 * @returns {number[]}
 */
function rgba(css) {
  let m = /^rgba?\(([^)]+)\)$/.exec(css);
  if (m !== null) {
    const p = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  m = /^color\(srgb ([^)]+)\)$/.exec(css);
  if (m !== null) {
    const p = m[1].split(/[ /]+/).filter(Boolean).map(Number);
    return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1];
  }
  throw new Error(`a colour this test cannot read: ${css}`);
}

/**
 * The contrast ratio of WCAG 2 between a colour and an opaque colour under it (the first composited over the second).
 * @param {string} top
 * @param {string} under
 * @returns {number}
 */
function contrastOver(top, under) {
  const u = rgba(under);
  assert.equal(u[3], 1, `${under} is opaque`);
  const t = rgba(top);
  const mixed = [0, 1, 2].map((k) => t[k] * t[3] + u[k] * (1 - t[3]));
  const lum = (/** @type {number[]} */ c) => {
    const [r, g, b] = c.map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(mixed), lum(u)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Moves the focus by the keyboard only, pressing Tab until the focused element matches the selector; at most 60
 * presses. True when it got there.
 * @param {import("playwright-core").Page} page @param {string} selector
 */
async function tabTo(page, selector) {
  for (let k = 0; k < 60; k += 1) {
    if (await focusedOn(page, selector)) return true;
    await page.keyboard.press("Tab");
  }
  return focusedOn(page, selector);
}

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
  // The cards of the AI's options only (drawCards gives them the class iv-option); «Свой ответ» and «Не знаю» are
  // the page's own controls of the same group, not texts of the AI.
  const options = (
    await w.page.locator("#iv-options button.iv-option").allTextContents()
  ).map(norm);
  const read = await w.api("GET", `/api/projects/${p}/interview`, undefined);
  assert.equal(read.status, 200);
  const open = read.json.interview.questions.find(
    (/** @type {any} */ x) => x.n === read.json.interview.open,
  );
  assert.deepEqual(options, open.options.map(norm));
  assert.ok(options.length >= 2);
  for (const o of options) assert.ok(o.startsWith(LABEL.ru), o);
  for (const [id, words] of [
    ["#iv-own", "Свой ответ"],
    ["#iv-dont-know", "Не знаю"],
  ]) {
    assert.equal(await w.page.locator(id).isVisible(), true, id);
    assert.equal(norm((await w.page.textContent(id)) ?? ""), words);
  }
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
  await filled(w.page, "#iv-wait");
  assert.match(
    norm((await w.page.textContent("#iv-wait")) ?? ""),
    /^Аналитик думает… \d+ с$/,
  );
  await new Promise((r) => setTimeout(r, 3200));
  await w.page.reload();
  await shown(w.page, "#iv-wait");
  await filled(w.page, "#iv-wait");
  const n = Number(
    /(\d+)/.exec((await w.page.textContent("#iv-wait")) ?? "")?.[1],
  );
  assert.ok(n >= 3, `${n}`);
  assert.deepEqual(problemsOf(w.env, w.srv.origin), []);
});

test("IVS-3 the owner presses «Начать опрос», sees the disclosure and the first question; one tap on an option sends it and the next question comes with no other button; one answer «Не знаю», one own text; «Хватит — составьте ТЗ» ends the interview and the page shows the ТЗ draft state; no element wider than any of the three windows; at 390×844 and 320×568 «Отправить ответ» stands whole above the sticky bar once «Свой ответ» opened the field; once at 1470×784 the same by keyboard only (Tab, Shift+Tab, Enter, Space and typing into the focused field; no click, fill or programmatic focus), the focus ring of «Хватит» at least 3:1 with the bar and with the button; no console error", async (t) => {
  for (const [i, win] of WINDOWS.entries()) {
    const w = await world(t, { width: win.width, height: win.height });
    const p = await w.project();
    const keyboard = i === 0;
    await w.page.goto(`${w.srv.origin}/project.html?id=${p}`);
    await shown(w.page, "#start-interview");
    if (keyboard) {
      assert.ok(
        await tabTo(w.page, "#start-interview"),
        "Tab to «Начать опрос»",
      );
      await Promise.all([
        w.page.waitForURL(/\/interview\.html\?id=/),
        w.page.keyboard.press("Enter"),
      ]);
    } else
      await Promise.all([
        w.page.waitForURL(/\/interview\.html\?id=/),
        w.page.click("#start-interview"),
      ]);
    await shown(w.page, "#iv-disclosure");
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} start`);
    for (let n = 1; n <= 3; n += 1) {
      assert.equal(await w.step(), true);
      await shown(w.page, "#iv-options button.iv-option");
      assert.deepEqual(
        await layoutFindings(w.page),
        [],
        `${win.name} question ${n}`,
      );
      assert.equal(await w.page.locator("text=Далее").count(), 0);
      if (n === 1) {
        if (keyboard) {
          // Tab to the first option card and press Enter.
          assert.ok(
            await tabTo(w.page, "#iv-options button.iv-option"),
            "Tab to an option",
          );
          await w.page.keyboard.press("Enter");
        } else
          await w.page.locator("#iv-options button.iv-option").first().click();
      } else if (n === 2) {
        if (keyboard) {
          assert.ok(await tabTo(w.page, "#iv-dont-know"), "Tab to «Не знаю»");
          await w.page.keyboard.press("Space");
        } else await w.page.click("#iv-dont-know");
      } else if (keyboard) {
        // Past «Свой ответ» to «Не знаю», then Shift+Tab back to «Свой ответ»; Enter opens the field and the page
        // puts the focus in it; the text is typed, Tab reaches «Отправить ответ», Enter sends.
        assert.ok(await tabTo(w.page, "#iv-dont-know"), "Tab to «Не знаю»");
        await w.page.keyboard.press("Shift+Tab");
        assert.ok(
          await focusedOn(w.page, "#iv-own"),
          "Shift+Tab to «Свой ответ»",
        );
        await w.page.keyboard.press("Enter");
        assert.ok(
          await focusedOn(w.page, "#iv-own-text"),
          "the own text field",
        );
        await w.page.keyboard.type("Нужна карта проезда и часы работы");
        assert.ok(
          await tabTo(w.page, "#iv-own-send"),
          "Tab to «Отправить ответ»",
        );
        await w.page.keyboard.press("Enter");
      } else {
        await w.page.click("#iv-own");
        // At 390 and 320 the send button is brought above the sticky bar, not left under it.
        const placed = await w.page
          .waitForFunction(`(${sendPlaceIn})().ok`, null, { timeout: 3000 })
          .then(
            () => true,
            () => false,
          );
        const place = await w.page.evaluate(sendPlaceIn);
        assert.ok(
          placed && place.ok,
          `${win.name} «Отправить ответ» above the bar: ${JSON.stringify(place)}`,
        );
        await w.page.fill("#iv-own-text", "Нужна карта проезда и часы работы");
        await w.page.click("#iv-own-send");
      }
      await w.page.waitForFunction(
        (k) => (document.querySelectorAll("#iv-list li").length ?? 0) >= k,
        n,
        { timeout: 15000 },
      );
    }
    assert.ok(
      norm((await w.page.textContent("#iv-list")) ?? "").includes(
        "Нужна карта проезда и часы работы",
      ),
    );
    if (keyboard) {
      assert.ok(await tabTo(w.page, "#iv-finish"), "Tab to «Хватит»");
      // Its focus ring stands out from the cream bar and from the orange button (at least 3:1 with each).
      const ring = await w.page.evaluate(finishRingIn);
      assert.equal(ring.visible, true, JSON.stringify(ring));
      assert.notEqual(ring.style, "none", JSON.stringify(ring));
      assert.ok(ring.width >= 2, JSON.stringify(ring));
      const withBar = contrastOver(ring.ring, ring.bar);
      const withButton = contrastOver(ring.ring, ring.button);
      assert.ok(
        withBar >= 3,
        `ring/bar ${withBar.toFixed(2)} ${JSON.stringify(ring)}`,
      );
      assert.ok(
        withButton >= 3,
        `ring/button ${withButton.toFixed(2)} ${JSON.stringify(ring)}`,
      );
      await w.page.keyboard.press("Enter");
    } else await w.page.click("#iv-finish");
    await shown(w.page, "#iv-draft-wait");
    await filled(w.page, "#iv-draft-wait");
    assert.match(
      norm((await w.page.textContent("#iv-draft-wait")) ?? ""),
      /^Аналитик пишет ТЗ… \d+ с$/,
    );
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} draft`);
    assert.deepEqual(problemsOf(w.env, w.srv.origin), [], win.name);
  }
});

test("IVS-4 the draft becomes version 1 (the eleven section headings, the label «Тестовый ИИ», a plain source next to every goal, role, feature, screen and limit, the title and the item texts pre-wrap, the versions card a region named «Версии ТЗ»); one feature edited with a reason makes version 2 (read through the API after the page went to it); «Сравнить» opens the comparison of 1 and 2, which shows exactly that change and the reason; the approval of 2 shows «Утверждено» and no edit control; version 1, the edit form, the comparison and the approved page at the three windows; no console error", async (t) => {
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
  // The title, an item's main text and its second text keep their line breaks (decisions/0146 Addition 10).
  assert.deepEqual(
    await w.page.evaluate(() =>
      [
        document.getElementById("spec-h"),
        document.querySelector("#spec-sec-features li.si b > span.pre"),
        document.querySelector("#spec-sec-features li.si > small.pre"),
      ].map((e) => (e === null ? null : getComputedStyle(e).whiteSpace)),
    ),
    ["pre-wrap", "pre-wrap", "pre-wrap"],
  );
  // The versions card is a region named by its own heading «Версии ТЗ».
  assert.deepEqual(
    await w.page.evaluate(() => {
      const card = document.getElementById("spec-versions")?.closest("section");
      const h = card
        ? document.getElementById(card.getAttribute("aria-labelledby") ?? "")
        : null;
      return {
        tag: h?.tagName ?? null,
        text: (h?.textContent ?? "").trim(),
        inside:
          card !== null && card !== undefined && h !== null && card.contains(h),
        shown: h !== null && h.checkVisibility(),
      };
    }),
    { tag: "H3", text: "Версии ТЗ", inside: true, shown: true },
  );
  assert.equal(
    await w.page
      .getByRole("region", { name: "Версии ТЗ" })
      .locator("#spec-versions")
      .count(),
    1,
  );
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
    assumptions: "Что мы предположили",
    open_questions: "Открытые вопросы",
    acceptance_criteria: "Как проверить, что всё готово",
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
  // A plain source next to each goal, role, feature, screen and limit: every item row of these sections has its
  // source line, and each label is one of the plain words of texts.js (never a raw ref such as idea:v1).
  const v1 = await w.api("GET", `/api/projects/${p}/specs/1`, undefined);
  assert.equal(v1.status, 200);
  const PLAIN =
    /^(из вашей идеи, версия \d+|из ответа на вопрос \d+|из вашей правки, версия \d+|предположение \w+)$/;
  for (const section of [
    "goals",
    "users_roles",
    "features",
    "screens",
    "constraints",
  ]) {
    const lines = await w.page.$$eval(
      `#spec-sec-${section} li.si:not(.none)`,
      (rows) =>
        rows.map(
          (row) =>
            row.querySelector(":scope > p.spec-src > span:not(.lbl)")
              ?.textContent ?? null,
        ),
    );
    assert.equal(lines.length, v1.json.body[section].length, section);
    assert.ok(lines.length >= 1, section);
    for (const line of lines) {
      assert.notEqual(line, null, section);
      for (const label of String(line).split("; "))
        assert.match(norm(label), PLAIN, section);
    }
  }
  for (const win of WINDOWS) {
    await w.page.setViewportSize({ width: win.width, height: win.height });
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} v1`);
  }
  await w.page.setViewportSize({ width: 1470, height: 784 });
  // Edit one feature with a reason: version 2.
  await w.page.click("#spec-edit");
  await shown(w.page, "#spec-form");
  for (const win of WINDOWS) {
    await w.page.setViewportSize({ width: win.width, height: win.height });
    assert.deepEqual(await layoutFindings(w.page), [], `${win.name} edit form`);
  }
  await w.page.setViewportSize({ width: 1470, height: 784 });
  const title = w.page.locator(
    'fieldset.spec-item[data-section="features"][data-id="F1"] .spec-fld[data-field="title"] textarea',
  );
  await title.fill("Онлайн-меню с ценами");
  await w.page.fill("#spec-reason", "Уточнили название");
  // On a 201 the page leaves at once for the new version (spec.js: location.assign), so the body of the answer is
  // not read here; the versions are read through the API on the page of version 2.
  const [saved] = await Promise.all([
    w.page.waitForResponse(
      (r) =>
        r.url() === `${w.srv.origin}/api/projects/${p}/specs` &&
        r.request().method() === "POST",
    ),
    w.page.waitForURL(
      (u) =>
        u.pathname === "/spec.html" &&
        u.searchParams.get("id") === p &&
        u.searchParams.get("v") === "2",
      { timeout: 20000 },
    ),
    w.page.click("#spec-save"),
  ]);
  assert.equal(saved.status(), 201);
  const list = await w.api("GET", `/api/projects/${p}/specs`, undefined);
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.json.versions.map((/** @type {any} */ v) => [
      v.version,
      v.author_kind,
      v.reason,
    ]),
    [
      [1, "ai", null],
      [2, "user", "Уточнили название"],
    ],
  );
  const v2 = await w.api("GET", `/api/projects/${p}/specs/2`, undefined);
  assert.equal(
    v2.json.body.features.find((/** @type {any} */ f) => f.id === "F1").title,
    "Онлайн-меню с ценами",
  );
  // The comparison of 1 and 2, reached by the page's «Сравнить»: exactly the change of F1 and the reason.
  const compare = w.page.locator("#spec-versions a", {
    hasText: "Сравнить с предыдущей версией",
  });
  await compare.first().waitFor({ state: "visible", timeout: 20000 });
  assert.equal(await compare.count(), 1);
  await Promise.all([
    w.page.waitForURL(
      (u) =>
        u.pathname === "/spec-diff.html" &&
        u.searchParams.get("id") === p &&
        u.searchParams.get("from") === "1" &&
        u.searchParams.get("to") === "2",
      { timeout: 20000 },
    ),
    compare.click(),
  ]);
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
      card.includes("Функция «Тестовый ИИ: Главная страница»") &&
      card.includes("Онлайн-меню с ценами"),
    card,
  );
  for (const win of WINDOWS) {
    await w.page.setViewportSize({ width: win.width, height: win.height });
    assert.deepEqual(
      await layoutFindings(w.page),
      [],
      `${win.name} comparison`,
    );
  }
  await w.page.setViewportSize({ width: 1470, height: 784 });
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
