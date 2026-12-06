import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { KINDS, validatePayload } from "../../public/shared/ai/schemas.js";
import { canonicalJson } from "../../public/shared/spec/canonical.js";
import { readDoneJob } from "../../server/db/job-store.js";
import {
  newestVersion,
  readApproval,
  readVersion,
  readVersionRows,
  versionsMadeByEdit,
} from "../../server/db/spec-store.js";
import { DbError, createDb } from "../../server/db/index.js";
import { withPlatform, withTenant, withWorker } from "../../server/db/tx.js";
import { authContext } from "../../server/http/auth-mw.js";
import { JOB_EFFECTS } from "../../server/services/job-effects.js";
import { complete } from "../../server/services/jobs.js";
import {
  DRAFT_MAX_JOBS,
  UUID_TEXT,
  applyDraft,
  draftKey,
  draftOfKey,
  draftPrefix,
} from "../../server/services/specs.js";
import { turnOfKey } from "../../server/services/interview.js";
import { fastHasher } from "../fixtures/auth.js";
import { failingDb } from "../fixtures/jobs.js";
import { ivWorld, spendEntry } from "../fixtures/interview.js";
import { asOwner } from "../fixtures/m23.js";
import { smallBody } from "../fixtures/spec.js";

// REQ-123 criteria 4, 5, 7, 8, 10, 11 and the draft parts of REQ-122 criteria 4-5 (the code design M3IV, 4.5.7, 4.7.2,
// 4.8, C2, C15, C18; 7.2 SPC-1…SPC-11) and the items of decisions/0146 Additions 6-9 and the fixer's list (SPC-12
// the 3-draft limit, SPC-13 the draft key read by draftOfKey in applyDraft, readDoneJob of a done job only, the key
// helpers). The real app on a migrated PGlite (fixtures/interview.js); versions are made by the scripted provider
// through a test worker over HTTP and by the edit route; the sha256 is recomputed here by node:crypto from the
// canonical JSON written by an own function, the expected answers are literals of this test, and every refusal
// compares the row counts and the sha256 of every business table before and after.

const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";

/** The canonical JSON of a value, written here (keys sorted at every level), and its sha256 by node:crypto. */
const ownSha = (/** @type {unknown} */ v) => {
  /** @param {unknown} x @returns {string} */
  const c = (x) =>
    Array.isArray(x)
      ? `[${x.map(c).join(",")}]`
      : x !== null && typeof x === "object"
        ? `{${Object.keys(x)
            .sort((p, q) => (p < q ? -1 : p > q ? 1 : 0))
            .map((k) => `${JSON.stringify(k)}:${c(/** @type {any} */ (x)[k])}`)
            .join(",")}}`
        : JSON.stringify(x);
  return crypto.createHash("sha256").update(c(v), "utf8").digest("hex");
};

/** A valid body of the project's context with every source idea:v1. @param {"ru" | "en"} [language] */
const draftBody = (language = "ru") => {
  const b = /** @type {any} */ (smallBody());
  b.language = language;
  for (const s of [
    "goals",
    "users_roles",
    "features",
    "screens",
    "constraints",
  ])
    for (const item of b[s]) item.source_refs = ["idea:v1"];
  return b;
};

/** A switch that makes the next statement a predicate picks fail once as a down database. */
function failOnce() {
  /** @type {((text: string) => boolean) | null} */
  let pick = null;
  return {
    /** @param {(text: string) => boolean} p */
    next: (p) => {
      pick = p;
    },
    /** @param {any} raw */
    wrap: (raw) => ({
      query: (/** @type {string} */ s, /** @type {unknown[]} */ p) =>
        raw.query(s, p),
      exec: (/** @type {string} */ s) => raw.exec(s),
      close: async () => {},
      transaction: (/** @type {any} */ fn) =>
        raw.transaction((/** @type {any} */ c) =>
          fn({
            query: (/** @type {string} */ s, /** @type {unknown[]} */ p) => {
              if (pick !== null && pick(s)) {
                pick = null;
                return Promise.reject(new DbError("E_DB_DOWN"));
              }
              return c.query(s, p);
            },
          }),
        ),
    }),
  };
}

/**
 * An interview of a project to its end: start, `answers` questions of the scripted provider answered «Не знаю», then
 * «Хватит»; answers the interview id. The draft job is then queued.
 * @param {import("../fixtures/interview.js").IvWorld} w
 * @param {string} p
 * @param {any} as
 * @param {{ token: string }} fake
 * @param {number} [answers]
 */
async function toDraft(w, p, as, fake, answers = 1) {
  const iv = (await w.start(p, as)).json.id;
  for (let n = 1; n <= answers; n += 1) {
    const s = await w.step(fake, ["interview_turn"]);
    assert.equal(s?.r.status, 200, s?.r.text);
    assert.equal((await w.answer(p, as, n, { kind: "dont_know" })).status, 200);
  }
  assert.equal((await w.finish(p, as)).status, 200);
  return /** @type {string} */ (iv);
}

/** An interview to version 1 by the scripted provider; answers the interview id. */
async function toSpec(
  /** @type {import("../fixtures/interview.js").IvWorld} */ w,
  /** @type {string} */ p,
  /** @type {any} */ as,
  /** @type {{ token: string }} */ fake,
) {
  const iv = await toDraft(w, p, as, fake);
  const s = await w.step(fake, ["spec_draft"]);
  assert.equal(s?.cl.kind, "spec_draft");
  assert.equal(s?.r.status, 200, s?.r.text);
  assert.equal(await w.stageOf(p), "spec");
  return iv;
}

/**
 * Runs a statement as the owner role in one transaction that first sets app.purge_org to an organisation; the
 * transaction is rolled back whatever happens, and the session goes back to the login role.
 * @param {any} w @param {string} org @param {string} statement
 */
async function ownerWithPurgeOf(w, org, statement) {
  await w.h.raw.exec("set session authorization postgres");
  try {
    await w.h.raw.exec(
      `begin; select set_config('app.purge_org', '${org}', true); ${statement};`,
    );
  } finally {
    await w.h.raw.exec("rollback");
    await w.h.raw.exec("set session authorization sai_app_login");
  }
}

/** Every version row of a project as JSON texts (the byte-equal oracle). @param {any} w @param {string} p */
const versionRows = (w, p) =>
  w.h.sql(
    "select row_to_json(x)::text as j from spec_versions x where project_id = $1 order by version",
    [p],
  );

test("SPC-1 every end of an interview (the AI's done, 15 answers, «Хватит» before the next question and while one is shown, the spend cap) makes exactly one spec_draft job whose payload validatePayload accepts with the answer numbers of the answered turns only; a second end makes none; its completion stores version 1 (ai, proposed, its sha256, demo, the test label) and moves interview → spec with one project.stage row; a failed T3 is repaired by the replay, once", async (t) => {
  const f = failOnce();
  const w = await ivWorld(t, { wrap: f.wrap });
  const fake = await w.addWorker("fake");
  const api = await w.addWorker("api");
  const q = (/** @type {number} */ n) => ({
    kind: "question",
    text: `Вопрос ${n}?`,
    options: ["Да", "Нет"],
  });
  /** @param {string} p @param {string} iv @param {number[]} turns */
  const oneDraft = async (p, iv, turns) => {
    const drafts = await w.jobsOf(p, "spec_draft");
    assert.equal(drafts.length, 1, p);
    assert.equal(drafts[0].idempotency_key, `draft:${p}:${iv}`);
    assert.equal(validatePayload("spec_draft", drafts[0].payload), null);
    assert.deepEqual(
      drafts[0].payload.transcript.map((/** @type {any} */ x) => x.turn),
      turns,
    );
    assert.equal(drafts[0].payload.build_profile, "static-web");
    assert.deepEqual(drafts[0].payload.idea, {
      version: 1,
      text: "Сайт-визитка кофейни у дома с меню и картой.",
    });
  };
  // (1) The AI's done after two answers.
  const p1 = await w.project(w.a, w.a.member);
  const iv1 = (await w.start(p1, w.a.member)).json.id;
  await w.step(fake, ["interview_turn"]);
  assert.equal(
    (await w.answer(p1, w.a.member, 1, { kind: "dont_know" })).status,
    200,
  );
  await w.step(fake, ["interview_turn"]);
  assert.equal(
    (await w.answer(p1, w.a.member, 2, { kind: "text", text: "Свой" })).status,
    200,
  );
  const cl = await w.claim(fake, ["interview_turn"]);
  assert.equal(
    (
      await w.complete(fake, cl, { kind: "done" }, true, [
        spendEntry("d:1", 0, "fake"),
      ])
    ).status,
    200,
  );
  await oneDraft(p1, iv1, [1, 2]);
  const drafts1 = await w.jobsOf(p1, "spec_draft");
  assert.equal(drafts1[0].payload.transcript[1].answer, "Свой");
  assert.equal(drafts1[0].payload.transcript[0].answer, "Не знаю");
  // A second end makes no second job.
  const before = await w.state();
  assert.equal((await w.finish(p1, w.a.member)).status, 200);
  assert.deepEqual(await w.state(), before);
  // (2) «Хватит» after one answer.
  const p2 = await w.project(w.a, w.a.member);
  const iv2 = await toDraft(w, p2, w.a.member, fake);
  await oneDraft(p2, iv2, [1]);
  // (2b) «Хватит» while question 2 is shown and not answered (step 06b V11): the transcript holds only the answered
  // turn 1 with the answer given, never the shown question.
  const p5 = await w.project(w.a, w.a.member);
  const iv5 = (await w.start(p5, w.a.member)).json.id;
  assert.equal((await w.step(fake, ["interview_turn"]))?.r.status, 200);
  assert.equal(
    (await w.answer(p5, w.a.member, 1, { kind: "text", text: "Мой ответ" }))
      .status,
    200,
  );
  assert.equal((await w.step(fake, ["interview_turn"]))?.r.status, 200);
  assert.equal((await w.read(p5, w.a.member)).open, 2);
  assert.equal((await w.finish(p5, w.a.member)).status, 200);
  await oneDraft(p5, iv5, [1]);
  assert.deepEqual(
    (await w.jobsOf(p5, "spec_draft"))[0].payload.transcript.map(
      (/** @type {any} */ x) => x.answer,
    ),
    ["Мой ответ"],
  );
  // (3) 15 answers.
  const p3 = await w.project(w.a, w.a.owner);
  const iv3 = (await w.start(p3, w.a.owner)).json.id;
  for (let n = 1; n <= 15; n += 1) {
    const c = await w.claim(fake, ["interview_turn"]);
    assert.equal(
      (await w.complete(fake, c, q(n), true, [spendEntry(`q:${n}`, 0, "fake")]))
        .status,
      200,
    );
    assert.equal(
      (await w.answer(p3, w.a.owner, n, { kind: "dont_know" })).status,
      200,
    );
  }
  await oneDraft(
    p3,
    iv3,
    Array.from({ length: 15 }, (_, i) => i + 1),
  );
  // (4) The spend cap of the questions.
  const p4 = await w.project(w.a, w.a.admin);
  const iv4 = (await w.start(p4, w.a.admin)).json.id;
  const c4 = await w.claim(api, ["interview_turn"]);
  assert.equal(
    (await w.spendPost(api, c4, [spendEntry("cap:1", 1.5)])).status,
    200,
  );
  assert.equal((await w.complete(api, c4, q(1), false, [])).status, 200);
  assert.equal(
    (await w.answer(p4, w.a.admin, 1, { kind: "dont_know" })).status,
    200,
  );
  assert.equal((await w.interviewOf(p4)).end_reason, "budget");
  await oneDraft(p4, iv4, [1]);
  // Version 1 of p2: T3 fails once (503), the job is done, no version; the replay stores it once.
  /** @type {any} */
  let draft;
  for (;;) {
    const c = await w.claim(fake, ["spec_draft"]);
    assert.ok(c);
    const out = await w.scripted(c);
    if (
      c.payload.transcript.length === 1 &&
      c.payload.idea &&
      (await w.h.sql("select project_id from jobs where id = $1", [c.id]))[0]
        .project_id === p2
    ) {
      draft = { c, out };
      break;
    }
    assert.equal(
      (await w.complete(fake, c, out.result, out.demo, out.spend)).status,
      200,
    );
  }
  f.next((s) => s.startsWith("insert into spec_versions"));
  const failed = await w.complete(
    fake,
    draft.c,
    draft.out.result,
    draft.out.demo,
    draft.out.spend,
  );
  assert.equal(failed.status, 503, failed.text);
  assert.equal(
    (await w.h.sql("select status from jobs where id = $1", [draft.c.id]))[0]
      .status,
    "done",
  );
  assert.equal(await w.count("spec_versions where project_id = $1", [p2]), 0);
  assert.equal(await w.stageOf(p2), "interview");
  const waiting = await w.read(p2, w.a.member);
  assert.equal(waiting.draft.state, "leased");
  for (let i = 0; i < 2; i += 1) {
    const replay = await w.complete(
      fake,
      draft.c,
      draft.out.result,
      draft.out.demo,
      draft.out.spend,
    );
    assert.equal(replay.status, 200, replay.text);
    assert.equal(replay.text, '{"ok":true}');
  }
  const rows = await w.h.sql(
    "select version, parent_version, author_kind, sha256, demo, reason, interview_id, job_id, body from spec_versions where project_id = $1",
    [p2],
  );
  assert.equal(rows.length, 1);
  const v1 = rows[0];
  assert.equal(v1.version, 1);
  assert.equal(v1.parent_version, null);
  assert.equal(v1.author_kind, "ai");
  assert.equal(v1.demo, true);
  assert.equal(v1.reason, null);
  assert.equal(v1.interview_id, iv2);
  assert.equal(v1.job_id, draft.c.id);
  assert.equal(v1.sha256, ownSha(v1.body));
  assert.ok(v1.body.title.startsWith("Тестовый ИИ: "), v1.body.title);
  assert.ok(
    v1.body.goals.every((/** @type {any} */ g) =>
      g.text.startsWith("Тестовый ИИ: "),
    ),
  );
  assert.deepEqual(v1.body.goals[0].source_refs, ["idea:v1", "turn:1"]);
  assert.equal(await w.count("approvals where project_id = $1", [p2]), 0);
  assert.equal(await w.stageOf(p2), "spec");
  assert.equal(
    await w.count(
      "audit_log where action = 'project.stage' and target_id = $1",
      [p2],
    ),
    2,
  );
  assert.equal(
    await w.count(
      "audit_log where action = 'spec.version' and target_id = $1 and actor_kind = 'worker' and actor_id = $2",
      [p2, fake.id],
    ),
    1,
  );
  const list = (await w.specs(p2, w.a.member)).json;
  assert.equal(list.stage, "spec");
  assert.equal(list.approved_version, null);
  assert.equal(list.draft, null);
  assert.equal(list.versions.length, 1);
  assert.equal(list.versions[0].status, "proposed");
  assert.deepEqual(list.versions[0].author, { ai: true });
  assert.equal(list.versions[0].sha256, v1.sha256);
  assert.equal((await w.read(p2, w.a.member)).spec_version, 1);
});

test("SPC-2 a draft the worker finds invalid three times (a feature without a source, a ref to a missing turn) is failed invalid_output and never completed: no version, the stage stays interview, the read says failed; the draft retry makes exactly one new job, a second retry while it is queued is 409; the server refuses an invalid draft at complete 422 with nothing written", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  const iv = await toDraft(w, p, w.a.member, fake);
  /** @param {any} job */
  const bad = (job) => {
    const b = draftBody();
    if (job.attempt === 1) b.features[0].source_refs = [];
    else b.goals[0].source_refs = ["turn:7"];
    return b;
  };
  const run = await w.runLoop({
    token: fake.token,
    provider: w.providerOf(bad),
  });
  assert.equal(run.n("complete"), 0);
  assert.equal(run.n("fail"), 3);
  assert.deepEqual(
    run.lines
      .filter((l) => l.json.event === "result_invalid")
      .map((l) => l.json.rule),
    ["source", "ref", "ref"],
  );
  const [job] = await w.jobsOf(p, "spec_draft");
  assert.equal(job.status, "failed");
  assert.equal(job.error_category, "invalid_output");
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
  assert.equal(await w.stageOf(p), "interview");
  assert.equal((await w.read(p, w.a.member)).draft.state, "failed");
  assert.equal((await w.specs(p, w.a.member)).json.draft.state, "failed");
  const r = await w.draftRetry(p, w.a.member);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.draft.state, "queued");
  assert.deepEqual(
    (await w.jobsOf(p, "spec_draft")).map(
      (/** @type {any} */ x) => x.idempotency_key,
    ),
    [`draft:${p}:${iv}`, `draft:${p}:${iv}:2`],
  );
  const before = await w.state();
  const again = await w.draftRetry(p, w.a.member);
  assert.equal(again.status, 409);
  assert.equal(again.json.error, "nothing_to_retry");
  assert.deepEqual(await w.state(), before);
  // The server's own check of the refs (the effect's check, 4.8): a body citing a missing turn is 422.
  const c = await w.claim(fake, ["spec_draft"]);
  const turn7 = draftBody();
  turn7.goals[0].source_refs = ["turn:7"];
  const mark = await w.state();
  const refused = await w.complete(fake, c, turn7, true, [
    spendEntry("x", 0, "fake"),
  ]);
  assert.equal(refused.status, 422, refused.text);
  assert.equal(refused.json.error, "invalid_output");
  assert.deepEqual((await w.state()).counts, mark.counts);
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
});

test("SPC-3 edits: a member sends v2 (a feature title changed, a screen added citing edit:v2, a constraint removed, base 1, a reason): author user, parent 1, the reason, proposed, a new sha256, version 1 byte-equal, one audit row; an org_admin and an org_owner then make v3 and v4", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await toSpec(w, p, w.a.member, fake);
  const v1 = (await w.specs(p, w.a.member, "/1")).json;
  const v1Rows = await versionRows(w, p);
  const body = structuredClone(v1.body);
  body.features[0].title = "Онлайн-запись";
  body.screens.push({
    id: "S9",
    title: "Контакты",
    purpose: "Как связаться",
    elements: [],
    source_refs: ["edit:v2"],
  });
  body.constraints = body.constraints.slice(1);
  const audit = () =>
    w.count("audit_log where action = 'spec.version' and target_id = $1", [p]);
  const a0 = await audit();
  const r = await w.edit(p, w.a.member, {
    base_version: 1,
    body,
    reason: "Уточнили запись",
  });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.json, {
    version: 2,
    sha256: ownSha(body),
    status: "proposed",
  });
  assert.notEqual(r.json.sha256, v1.version.sha256);
  assert.equal(await audit(), a0 + 1);
  assert.deepEqual((await versionRows(w, p)).slice(0, 1), v1Rows);
  const v2 = (await w.specs(p, w.a.member, "/2")).json;
  assert.equal(v2.version.author_kind, "user");
  assert.equal(v2.version.parent_version, 1);
  assert.equal(v2.version.reason, "Уточнили запись");
  assert.equal(v2.version.status, "proposed");
  assert.equal(canonicalJson(v2.body), canonicalJson(body));
  for (const [as, version] of /** @type {const} */ ([
    [w.a.admin, 3],
    [w.a.owner, 4],
  ])) {
    const next = structuredClone(body);
    next.title = `Версия ${version}`;
    const e = await w.edit(p, as, {
      base_version: version - 1,
      body: next,
      reason: `Правка ${version}`,
    });
    assert.equal(e.status, 201, e.text);
    assert.equal(e.json.version, version);
    const row = (
      await w.h.sql(
        "select author_kind, created_by, parent_version from spec_versions where project_id = $1 and version = $2",
        [p, version],
      )
    )[0];
    assert.equal(row.author_kind, "user");
    assert.equal(row.created_by, as.id);
    assert.equal(row.parent_version, version - 1);
  }
  assert.equal(await audit(), a0 + 3);
  assert.deepEqual((await versionRows(w, p)).slice(0, 1), v1Rows);
});

test("SPC-4 refused edits change nothing: no reason, 2 001, U+202E, a reason of `a` + 1 999 U+000B (11 997 bytes in JSON, C9) 400; a body the validator refuses (edit:v3 in v2, no source) 422 spec_invalid; an equal body 422 spec_unchanged; an old base 409 not_newest; a viewer 403; another stage 409 wrong_stage", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await toSpec(w, p, w.a.member, fake);
  const v1 = (await w.specs(p, w.a.member, "/1")).json.body;
  const changed = structuredClone(v1);
  changed.title = "Другое";
  /** @param {any} as @param {unknown} body @param {number} status @param {string} code */
  const refused = async (as, body, status, code, project = p) => {
    const before = await w.state();
    const r = await w.edit(project, as, body);
    assert.equal(r.status, status, `${code}: ${r.text}`);
    assert.equal(r.json.error, code);
    assert.deepEqual(await w.state(), before, code);
  };
  const m = w.a.member;
  await refused(m, { base_version: 1, body: changed }, 400, "bad_body");
  await refused(
    m,
    { base_version: 1, body: changed, reason: "" },
    400,
    "bad_body",
  );
  await refused(
    m,
    { base_version: 1, body: changed, reason: "я".repeat(2001) },
    400,
    "bad_body",
  );
  await refused(
    m,
    { base_version: 1, body: changed, reason: "a‮b" },
    400,
    "bad_body",
  );
  await refused(
    m,
    { base_version: 1, body: changed, reason: `a${"\u000b".repeat(1999)}` },
    400,
    "bad_body",
  );
  const e3 = structuredClone(changed);
  e3.goals[0].source_refs = ["edit:v3"];
  await refused(
    m,
    { base_version: 1, body: e3, reason: "r" },
    422,
    "spec_invalid",
  );
  const noSource = structuredClone(changed);
  noSource.features[0].source_refs = [];
  await refused(
    m,
    { base_version: 1, body: noSource, reason: "r" },
    422,
    "spec_invalid",
  );
  const reordered = Object.fromEntries(
    Object.entries(structuredClone(v1)).reverse(),
  );
  await refused(
    m,
    { base_version: 1, body: reordered, reason: "r" },
    422,
    "spec_unchanged",
  );
  await refused(
    w.a.viewer,
    { base_version: 1, body: changed, reason: "r" },
    403,
    "forbidden",
  );
  // The reason of 2 000 emoji (8 002 bytes) is accepted: v2.
  assert.equal(
    (
      await w.edit(p, m, {
        base_version: 1,
        body: changed,
        reason: "\u{1F600}".repeat(2000),
      })
    ).status,
    201,
  );
  const again = structuredClone(changed);
  again.summary = "Ещё";
  await refused(
    m,
    { base_version: 1, body: again, reason: "r" },
    409,
    "not_newest",
  );
  // Another stage: a project still in its interview.
  const pi = await w.project(w.a, m);
  await w.start(pi, m);
  await refused(
    m,
    { base_version: 1, body: changed, reason: "r" },
    409,
    "wrong_stage",
    pi,
  );
});

test("SPC-5 the comparison route answers diffSpecs from version 1 to version 2 and the reason of version 2; a foreign or missing version is 404", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await toSpec(w, p, w.a.member, fake);
  const v1 = (await w.specs(p, w.a.member, "/1")).json.body;
  const v2 = structuredClone(v1);
  v2.title = "Сайт кофейни — новая версия";
  v2.constraints = [];
  assert.equal(
    (
      await w.edit(p, w.a.member, {
        base_version: 1,
        body: v2,
        reason: "Убрали ограничение",
      })
    ).status,
    201,
  );
  const r = await w.specs(p, w.a.member, "/2/diff/1");
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    from: 1,
    to: 2,
    reason: "Убрали ограничение",
    items: [
      {
        section: "$",
        id: "title",
        change: "modified",
        fields: [{ name: "title", before: v1.title, after: v2.title }],
      },
      ...v1.constraints.map((/** @type {any} */ c) => ({
        section: "constraints",
        id: c.id,
        change: "removed",
      })),
    ],
  });
  for (const rest of ["/3/diff/1", "/2/diff/0", "/2/diff/x", "/01/diff/1"]) {
    const x = await w.specs(p, w.a.member, rest);
    assert.equal(x.status, 404, rest);
  }
});

test("SPC-6 the org_owner approves the newest version by its sha256: one approvals row, the status approved, every version row byte-equal, the audit rows spec.approve and project.stage, the stage approved", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await toSpec(w, p, w.a.member, fake);
  const v1 = (await w.specs(p, w.a.member, "/1")).json;
  const rows = await versionRows(w, p);
  const sha = ownSha(v1.body);
  assert.equal(v1.version.sha256, sha);
  const r = await w.approve(p, w.a.owner, 1, { sha256: sha });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { version: 1, sha256: sha, status: "approved" });
  const ap = await w.h.sql(
    "select spec_version, spec_sha256, blocking_confirmed, approved_by from approvals where project_id = $1",
    [p],
  );
  assert.deepEqual(ap, [
    {
      spec_version: 1,
      spec_sha256: sha,
      blocking_confirmed: false,
      approved_by: w.a.owner.id,
    },
  ]);
  assert.deepEqual(await versionRows(w, p), rows);
  assert.equal(await w.stageOf(p), "approved");
  assert.equal(
    await w.count(
      "audit_log where action = 'spec.approve' and target_id = $1",
      [p],
    ),
    1,
  );
  assert.equal(
    await w.count(
      "audit_log where action = 'project.stage' and target_id = $1",
      [p],
    ),
    3,
  );
  const list = (await w.specs(p, w.a.viewer)).json;
  assert.equal(list.approved_version, 1);
  assert.equal(list.versions[0].status, "approved");
  assert.equal(list.stage, "approved");
});

test("SPC-7 refused approvals change nothing: a wrong sha256 409 sha_mismatch, an older version 409 not_newest, a member, an org_admin and a viewer 403, a blocking open question without confirmation 409 confirm_needed (accepted with it, blocking_confirmed true), a second approval 409 wrong_stage", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await toSpec(w, p, w.a.member, fake);
  const v1 = (await w.specs(p, w.a.member, "/1")).json.body;
  const v2 = structuredClone(v1);
  v2.open_questions = [
    {
      id: "Q1",
      question: "Нужна оплата?",
      why_it_matters: "Меняет сайт",
      blocking: true,
      options: ["Да", "Нет"],
    },
  ];
  assert.equal(
    (
      await w.edit(p, w.a.member, {
        base_version: 1,
        body: v2,
        reason: "Вопрос",
      })
    ).status,
    201,
  );
  const sha2 = ownSha(v2);
  /** @param {any} as @param {number | string} v @param {unknown} body @param {number} status @param {string} code */
  const refused = async (as, v, body, status, code) => {
    const before = await w.state();
    const r = await w.approve(p, as, v, body);
    assert.equal(r.status, status, `${code}: ${r.text}`);
    assert.equal(r.json.error, code);
    assert.deepEqual(await w.state(), before, code);
  };
  await refused(w.a.owner, 2, { sha256: ownSha(v1) }, 409, "sha_mismatch");
  await refused(w.a.owner, 2, { sha256: "f".repeat(64) }, 409, "sha_mismatch");
  await refused(w.a.owner, 1, { sha256: ownSha(v1) }, 409, "not_newest");
  await refused(w.a.owner, 3, { sha256: sha2 }, 404, "not_found");
  for (const as of [w.a.member, w.a.admin, w.a.viewer])
    await refused(
      as,
      2,
      { sha256: sha2, confirm_blocking: true },
      403,
      "forbidden",
    );
  await refused(w.a.owner, 2, { sha256: sha2 }, 409, "confirm_needed");
  await refused(
    w.a.owner,
    2,
    { sha256: sha2, confirm_blocking: false },
    409,
    "confirm_needed",
  );
  const ok = await w.approve(p, w.a.owner, 2, {
    sha256: sha2,
    confirm_blocking: true,
  });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(
    (
      await w.h.sql(
        "select blocking_confirmed from approvals where project_id = $1",
        [p],
      )
    )[0].blocking_confirmed,
    true,
  );
  await refused(
    w.a.owner,
    2,
    { sha256: sha2, confirm_blocking: true },
    409,
    "wrong_stage",
  );
});

test("SPC-8 every version is kept and the approved one is immutable: after each ТЗ route by each write role every version row is byte-equal; an edit after the approval 409; the approved body re-read gives the sha256 of the approval; an UPDATE or DELETE of a version, an approval or a turn raises for the app role and for the owner role outside the purge", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  const iv = await toSpec(w, p, w.a.member, fake);
  let body = (await w.specs(p, w.a.member, "/1")).json.body;
  for (const [as, v] of /** @type {const} */ ([
    [w.a.member, 2],
    [w.a.admin, 3],
    [w.a.owner, 4],
  ])) {
    const before = await versionRows(w, p);
    body = structuredClone(body);
    body.summary = `Суть ${v}`;
    assert.equal(
      (await w.edit(p, as, { base_version: v - 1, body, reason: `r${v}` }))
        .status,
      201,
    );
    const after = await versionRows(w, p);
    assert.deepEqual(after.slice(0, v - 1), before);
    for (const rest of ["", "/1", `/${v}`, `/${v}/diff/1`])
      assert.equal((await w.specs(p, as, rest)).status, 200);
    assert.deepEqual(await versionRows(w, p), after);
  }
  const sha4 = ownSha(body);
  assert.equal(
    (await w.approve(p, w.a.owner, 4, { sha256: sha4 })).status,
    200,
  );
  const kept = await versionRows(w, p);
  for (const as of [w.a.member, w.a.admin, w.a.owner]) {
    const r = await w.edit(p, as, {
      base_version: 4,
      body: { ...body, title: "После" },
      reason: "r",
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "wrong_stage");
    assert.equal((await w.draftRetry(p, as)).status, 409);
    assert.equal(
      (await w.approve(p, w.a.owner, 4, { sha256: sha4 })).status,
      409,
    );
    assert.deepEqual(await versionRows(w, p), kept);
  }
  const v4 = (await w.specs(p, w.a.viewer, "/4")).json;
  assert.equal(ownSha(v4.body), sha4);
  assert.equal(v4.version.sha256, sha4);
  assert.equal(
    (
      await w.h.sql("select spec_sha256 from approvals where project_id = $1", [
        p,
      ])
    )[0].spec_sha256,
    sha4,
  );
  // The triggers: no role changes or deletes a version, an approval or a turn outside the purge.
  const statements = [
    `update spec_versions set reason = 'x' where project_id = '${p}' and version = 2`,
    `update spec_versions set body = '{}'::jsonb where project_id = '${p}' and version = 1`,
    `delete from spec_versions where project_id = '${p}' and version = 3`,
    `update approvals set blocking_confirmed = true where project_id = '${p}'`,
    `delete from approvals where project_id = '${p}'`,
    `update interview_turns set body = '{}'::jsonb where interview_id = '${iv}'`,
    `delete from interview_turns where interview_id = '${iv}'`,
  ];
  const all = await w.state();
  for (const s of statements) {
    await assert.rejects(w.h.sql(s), s);
    await assert.rejects(asOwner(w.h, s), `owner: ${s}`);
    await assert.rejects(
      ownerWithPurgeOf(w, w.b.orgId, s),
      `owner, another organisation's purge: ${s}`,
    );
  }
  assert.deepEqual(await w.state(), all);
});

test("SPC-9 a member of B gets, on every ТЗ route of A's project (an AI version 1, an edit version 2 and its approval), the status and body of an unknown project, and nothing of A changes; under withTenant(B) no version or approval of A is seen; the ТЗ reads of the store given B's organisation find nothing of A even under platform settings", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const pa = await w.project(w.a, w.a.member);
  await toSpec(w, pa, w.a.member, fake);
  const body = (await w.specs(pa, w.a.member, "/1")).json.body;
  const sha = ownSha(body);
  // A's project gets an edit (version 2) and the owner's approval of it first, so every store read below has a row
  // of A to leak (step 06b V37, V42).
  const v2 = structuredClone(body);
  v2.features[0].title = "Онлайн-меню";
  const edited = await w.edit(pa, w.a.member, {
    base_version: 1,
    body: v2,
    reason: "Уточнили",
  });
  assert.equal(edited.status, 201, edited.text);
  const sha2 = ownSha((await w.specs(pa, w.a.member, "/2")).json.body);
  const approved = await w.approve(pa, w.a.owner, 2, { sha256: sha2 });
  assert.equal(approved.status, 200, approved.text);
  const before = await w.state();
  /** @type {Array<[string, string, unknown]>} */
  const routes = [
    ["GET", "", undefined],
    ["GET", "/1", undefined],
    ["GET", "/1/diff/1", undefined],
    [
      "POST",
      "",
      { base_version: 1, body: { ...body, title: "Чужая" }, reason: "r" },
    ],
    ["POST", "/1/approve", { sha256: sha }],
    ["POST", "/retry", {}],
  ];
  for (const as of [w.b.member, w.b.owner])
    for (const [method, rest, b] of routes) {
      const call = (/** @type {string} */ id) =>
        w.h.call(method, `/api/projects/${id}/specs${rest}`, {
          as,
          body: b,
          origin: method === "GET" ? null : undefined,
        });
      const foreign = await call(pa);
      const unknown = await call(UNKNOWN);
      assert.equal(foreign.status, 404, `${method} ${rest}: ${foreign.text}`);
      assert.equal(foreign.same, unknown.same, `${method} ${rest}`);
    }
  assert.deepEqual(await w.state(), before);
  const db = createDb(/** @type {any} */ (w.h.raw));
  const seen = await withTenant(db, w.b.orgId, async (q) => ({
    versions: (await q.query("select id from spec_versions")).rows.length,
    approvals: (await q.query("select id from approvals")).rows.length,
  }));
  assert.deepEqual(seen, { versions: 0, approvals: 0 });
  const reads = (/** @type {string} */ org) =>
    withPlatform(db, async (q) => ({
      rows: (await readVersionRows(q, pa, org)).length,
      one: await readVersion(q, pa, org, 1),
      newest: await newestVersion(q, pa, org),
      approval: await readApproval(q, pa, org),
      edits: (await versionsMadeByEdit(q, pa, org)).length,
    }));
  assert.deepEqual(await reads(w.b.orgId), {
    rows: 0,
    one: null,
    newest: null,
    approval: null,
    edits: 0,
  });
  const own = await reads(w.a.orgId);
  assert.equal(own.rows, 2);
  assert.ok(own.one !== null);
  assert.deepEqual(own.newest, { version: 2, sha256: sha2 });
  assert.equal(own.approval?.spec_version, 2);
  assert.equal(own.approval?.spec_sha256, sha2);
  assert.equal(own.edits, 1);
});

test("SPC-10 with the database refusing, silent or too slow, an edit and an approval each answer 503 db_unavailable within 5 s; after the recovery every version, approval and the stage are as before, and the repeated call succeeds once", async (t) => {
  const f = await failingDb(t);
  const w = await ivWorld(t, { wrap: f.wrap });
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await toSpec(w, p, w.a.member, fake);
  const body = (await w.specs(p, w.a.member, "/1")).json.body;
  const v2 = { ...structuredClone(body), title: "Вторая" };
  /** @param {() => Promise<any>} call */
  const down = async (call) => {
    for (const mode of /** @type {const} */ (["refused", "silent", "slow"])) {
      const before = await w.state();
      f.set(mode);
      const t0 = performance.now();
      const r = await call();
      const took = performance.now() - t0;
      f.set("ok");
      assert.equal(r.status, 503, `${mode}: ${r.text}`);
      assert.equal(r.json.error, "db_unavailable");
      assert.ok(took < 5000, `${mode}: ${Math.round(took)} ms`);
      assert.deepEqual(await w.state(), before, mode);
    }
  };
  const edit = () =>
    w.edit(p, w.a.member, { base_version: 1, body: v2, reason: "r" });
  await down(edit);
  assert.equal((await edit()).status, 201);
  assert.equal((await edit()).status, 409);
  const approve = () => w.approve(p, w.a.owner, 2, { sha256: ownSha(v2) });
  await down(approve);
  assert.equal((await approve()).status, 200);
  assert.equal((await approve()).status, 409);
  assert.equal(await w.count("approvals where project_id = $1", [p]), 1);
});

test("SPC-11 a draft ended at its spend cap (C18): an api worker's complete over 1 USD answers {ok: true, budget: true}, the job is failed budget, no version, no spec.version row, the stage stays interview and the read says failed; a replay is 409 with still no version; applyDraft called on that job writes nothing; the draft retry makes exactly one new job; complete called directly on it over its cap answers exactly {ok: true, budget: true} (no after)", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const api = await w.addWorker("api");
  const p = await w.project(w.a, w.a.member);
  const iv = await toDraft(w, p, w.a.member, fake, 0);
  const c = await w.claim(api, ["spec_draft"]);
  assert.ok(c);
  const body = draftBody();
  const spend = [spendEntry("cap:1", 1.2)];
  const audit = () => w.count("audit_log where target_id = $1", [p]);
  const a0 = await audit();
  const r = await w.complete(api, c, body, false, spend);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, budget: true });
  const row = (
    await w.h.sql(
      "select status, error_category, result from jobs where id = $1",
      [c.id],
    )
  )[0];
  assert.deepEqual(row, {
    status: "failed",
    error_category: "budget",
    result: null,
  });
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
  assert.equal(await audit(), a0);
  assert.equal(await w.stageOf(p), "interview");
  assert.equal((await w.read(p, w.a.member)).draft.state, "failed");
  const replay = await w.complete(api, c, body, false, spend);
  assert.equal(replay.status, 409);
  assert.equal(replay.json.error, "lease_lost");
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
  // applyDraft on the job ended by the budget writes nothing.
  const db = createDb(/** @type {any} */ (w.h.raw));
  const ctx = authContext(
    {
      pepper: w.h.pepper,
      setupTokenHash: null,
      clock: () => w.h.now(),
      random: () => 1,
      passwords: fastHasher(),
    },
    w.h.origin,
  );
  const before = await w.state();
  await withPlatform(db, (q) =>
    applyDraft(q, ctx, { jobId: c.id, workerId: api.id, now: w.h.now() }),
  );
  assert.deepEqual(await w.state(), before);
  // The retry: exactly one new job.
  const retry = await w.draftRetry(p, w.a.member);
  assert.equal(retry.status, 200, retry.text);
  const drafts = await w.jobsOf(p, "spec_draft");
  assert.deepEqual(
    drafts.map((/** @type {any} */ x) => x.idempotency_key),
    [`draft:${p}:${iv}`, `draft:${p}:${iv}:2`],
  );
  // complete of services/jobs.js called directly on the new job, over its cap: exactly {ok, budget}.
  const c2 = await w.claim(api, ["spec_draft"]);
  assert.ok(c2);
  const mac = (/** @type {string} */ label, /** @type {string} */ text) =>
    crypto
      .createHmac("sha256", w.h.pepper)
      .update(`${label}\u0000${text}`, "utf8")
      .digest("hex");
  const answer = await withWorker(db, (q) =>
    complete(
      q,
      { id: api.id, mode: "api", isolation: "host", createdAt: 0 },
      c2.id,
      {
        leaseToken: c2.lease,
        epoch: c2.epoch,
        result: body,
        demo: false,
        spend: [spendEntry("cap:2", 1.2)],
      },
      {
        now: w.h.now(),
        mac,
        jobs: { kinds: KINDS, allowFake: true, effects: JOB_EFFECTS },
        auth: ctx,
      },
    ),
  );
  assert.deepEqual(answer, { ok: true, budget: true });
  const row2 = (
    await w.h.sql("select status, error_category from jobs where id = $1", [
      c2.id,
    ])
  )[0];
  assert.deepEqual(row2, { status: "failed", error_category: "budget" });
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
});

test("SPC-12 an interview has at most three spec_draft jobs (decisions/0146 Additions 7, 8): the first draft and two retries; the retry that would make the fourth answers 409 draft_limit and writes nothing (jobs, audit, spend, the stage)", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  const iv = await toDraft(w, p, w.a.member, fake);
  assert.equal(DRAFT_MAX_JOBS, 3);
  /** Fails the queued draft job for good (not retryable). */
  const failDraft = async () => {
    const c = await w.claim(fake, ["spec_draft"]);
    assert.ok(c);
    assert.equal(
      (await w.fail(fake, c, "refused", [spendEntry(`f:${c.id}`, 0, "fake")]))
        .status,
      200,
    );
  };
  await failDraft();
  assert.equal((await w.draftRetry(p, w.a.member)).status, 200);
  await failDraft();
  assert.equal((await w.draftRetry(p, w.a.member)).status, 200);
  await failDraft();
  assert.deepEqual(
    (await w.jobsOf(p, "spec_draft")).map((/** @type {any} */ x) => [
      x.idempotency_key,
      x.status,
    ]),
    [
      [`draft:${p}:${iv}`, "failed"],
      [`draft:${p}:${iv}:2`, "failed"],
      [`draft:${p}:${iv}:3`, "failed"],
    ],
  );
  for (let i = 0; i < 2; i += 1) {
    const before = await w.state();
    const r = await w.draftRetry(p, w.a.member);
    assert.equal(r.status, 409, r.text);
    assert.equal(r.json.error, "draft_limit");
    assert.deepEqual(await w.state(), before);
  }
  assert.equal(await w.stageOf(p), "interview");
  assert.equal((await w.specs(p, w.a.member)).json.draft.state, "failed");
});

test("SPC-13 the draft key is read in one place: draftKey, draftOfKey, draftPrefix, turnOfKey and UUID_TEXT on literal keys; applyDraft writes nothing for a done draft whose key is of another form or names another project or interview, and version 1 once for the real key; readDoneJob reads only a done job", async (t) => {
  const P = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const I = "66666666-7777-4888-9999-000000000000";
  assert.equal(
    UUID_TEXT,
    "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
  );
  assert.equal(draftPrefix(P, I), `draft:${P}:${I}`);
  assert.equal(draftKey(P, I, 1), `draft:${P}:${I}`);
  assert.equal(draftKey(P, I, 2), `draft:${P}:${I}:2`);
  assert.equal(draftKey(P, I, 12), `draft:${P}:${I}:12`);
  for (const k of [
    `draft:${P}:${I}`,
    `draft:${P}:${I}:2`,
    `draft:${P}:${I}:9`,
    `draft:${P}:${I}:10`,
    `draft:${P}:${I}:123`,
  ])
    assert.deepEqual(draftOfKey(k), { projectId: P, interviewId: I }, k);
  for (const k of [
    `draft:${P}:${I}:0`,
    `draft:${P}:${I}:1`,
    `draft:${P}:${I}:01`,
    `draft:${P}:${I}junk`,
    `draft:${P}:${I}:2x`,
    `draft:${P}`,
    `DRAFT:${P}:${I}`,
    `draft:${P.toUpperCase()}:${I}`,
    `turn:${I}:1:1`,
  ])
    assert.equal(draftOfKey(k), null, k);
  assert.deepEqual(turnOfKey(`turn:${I}:15:3`), {
    interviewId: I,
    n: 15,
    attempt: 3,
  });
  for (const k of [
    `turn:${I}:0:1`,
    `turn:${I}:1:0`,
    `turn:${I}:100:1`,
    `turn:${I}:1`,
    `turn:${P.toUpperCase()}:1:1`,
    `draft:${P}:${I}`,
  ])
    assert.equal(turnOfKey(k), null, k);
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  const iv = await toDraft(w, p, w.a.member, fake);
  const other = await w.project(w.a, w.a.member);
  const c = await w.claim(fake, ["spec_draft"]);
  assert.ok(c);
  const real = `draft:${p}:${iv}`;
  const db = createDb(/** @type {any} */ (w.h.raw));
  // readDoneJob: the leased job is not read.
  assert.equal(await withPlatform(db, (q) => readDoneJob(q, c.id)), null);
  const setKey = (/** @type {string} */ k) =>
    w.h.sql("update jobs set idempotency_key = $1 where id = $2", [k, c.id]);
  await setKey(`draft:${p}:${iv}:0`);
  const out = await w.scripted(c);
  assert.equal(
    (await w.complete(fake, c, out.result, out.demo, out.spend)).status,
    200,
  );
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
  const done = await withPlatform(db, (q) => readDoneJob(q, c.id));
  assert.equal(done?.status, "done");
  assert.equal(done?.kind, "spec_draft");
  const ctx = authContext(
    {
      pepper: w.h.pepper,
      setupTokenHash: null,
      clock: () => w.h.now(),
      random: () => 1,
      passwords: fastHasher(),
    },
    w.h.origin,
  );
  const apply = () =>
    withPlatform(db, (q) =>
      applyDraft(q, ctx, { jobId: c.id, workerId: fake.id, now: w.h.now() }),
    );
  const before = await w.state();
  for (const k of [
    `draft:${p}:${iv}:0`,
    `draft:${p}:${iv}:01`,
    `draft:${p}:${iv}junk`,
    `draft:${p}:${iv}:2x`,
    `draft:${p}:${other}`,
    `draft:${other}:${iv}`,
    real.toUpperCase(),
  ]) {
    await setKey(k);
    const mark = await w.state();
    await apply();
    assert.deepEqual((await w.state()).counts, mark.counts, k);
    assert.equal(await w.count("spec_versions"), 0, k);
    assert.equal(await w.stageOf(p), "interview", k);
  }
  await setKey(real);
  assert.deepEqual((await w.state()).counts, before.counts);
  await apply();
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 1);
  assert.equal(await w.stageOf(p), "spec");
  assert.equal(
    await w.count(
      "audit_log where action = 'spec.version' and target_id = $1",
      [p],
    ),
    1,
  );
  const once = await w.state();
  await apply();
  assert.deepEqual(await w.state(), once);
  // A failed job is not read either.
  const failedId = (
    await w.h.sql(
      "insert into jobs (org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at, finished_at, error_category) values ($1, $2, 'spec_draft', '{}'::jsonb, 'failed', 100, $3::timestamptz, 1, 3, 1, 'x:failed', $3::timestamptz, $3::timestamptz, 'refused') returning id",
      [w.a.orgId, other, w.iso(w.h.now())],
    )
  )[0].id;
  assert.equal(await withPlatform(db, (q) => readDoneJob(q, failedId)), null);
});

test("SPC-14 the repair window of a done draft without its version (C15, DRAFT_REPAIR_MS literal 60 000 ms from the job's finish): it reads leased up to 59 999 ms, where the draft retry is 409 nothing_to_retry and writes nothing, and failed from 60 000 ms; the draft retry then answers 200 with exactly one new job draft:<p>:<iv>:2, still no version, and that retried draft waits since its own creation (the clock at the retry), queued and then failed", async (t) => {
  const f = failOnce();
  const w = await ivWorld(t, { wrap: f.wrap });
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  const iv = await toDraft(w, p, w.a.member, fake);
  const c = await w.claim(fake, ["spec_draft"]);
  assert.ok(c);
  const out = await w.scripted(c);
  // The draft is written for 30 s (inside its 60 s lease), so the job's finish is not its creation: the window
  // counts from finished_at (4.6.1, C15), the wait start stays created_at (4.6.1 waiting_since).
  w.h.tick(30000);
  // T3 fails once: the job is done, version 1 is not stored.
  f.next((s) => s.startsWith("insert into spec_versions"));
  const failed = await w.complete(fake, c, out.result, out.demo, out.spend);
  assert.equal(failed.status, 503, failed.text);
  const [job] = await w.jobsOf(p, "spec_draft");
  assert.equal(job.status, "done");
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
  const [{ finished_at: finishedAt }] = await w.h.sql(
    "select finished_at from jobs where id = $1",
    [job.id],
  );
  assert.equal(new Date(finishedAt).getTime(), w.h.now());
  assert.equal(
    new Date(finishedAt).getTime() - new Date(job.created_at).getTime(),
    30000,
  );
  const since = new Date(job.created_at).toISOString();
  /** The draft state of the interview read and of the ТЗ list. */
  const states = async () => [
    (await w.read(p, w.a.member)).draft,
    (await w.specs(p, w.a.member)).json.draft,
  ];
  const leased = { state: "leased", waiting_since: since };
  /** The draft retry while the draft may still be repaired: 409 and nothing written. */
  const refusedRetry = async () => {
    const before = await w.state();
    const r = await w.draftRetry(p, w.a.member);
    assert.equal(r.status, 409, r.text);
    assert.equal(r.json.error, "nothing_to_retry");
    assert.deepEqual(await w.state(), before);
  };
  assert.deepEqual(await states(), [leased, leased]);
  await refusedRetry();
  w.h.tick(59999);
  assert.deepEqual(await states(), [leased, leased]);
  await refusedRetry();
  w.h.tick(1);
  // Failed 60 000 ms after the finish; its wait start is still the job's creation, 30 s before the finish.
  const gone = { state: "failed", waiting_since: since };
  assert.deepEqual(await states(), [gone, gone]);
  const r = await w.draftRetry(p, w.a.member);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.draft.state, "queued");
  assert.deepEqual(
    (await w.jobsOf(p, "spec_draft")).map((/** @type {any} */ x) => [
      x.idempotency_key,
      x.status,
    ]),
    [
      [`draft:${p}:${iv}`, "done"],
      [`draft:${p}:${iv}:2`, "queued"],
    ],
  );
  assert.equal(await w.count("spec_versions where project_id = $1", [p]), 0);
  assert.equal(await w.stageOf(p), "interview");
  // The retried draft waits since its own creation (the clock at the retry, 90 s after the interview's end), not
  // since the interview's end or the first draft (4.6.1 waiting_since = the newest spec_draft job's created_at).
  const second = { state: "queued", waiting_since: w.iso(w.h.now()) };
  assert.deepEqual(r.json.draft, second);
  assert.deepEqual(await states(), [second, second]);
  w.h.tick(5000);
  const c2 = await w.claim(fake, ["spec_draft"]);
  assert.ok(c2);
  assert.equal(
    (await w.fail(fake, c2, "refused", [spendEntry(`f:${c2.id}`, 0, "fake")]))
      .status,
    200,
  );
  // Failed 5 s later: the wait start is still the retry's time.
  const failed2 = { state: "failed", waiting_since: second.waiting_since };
  assert.deepEqual(await states(), [failed2, failed2]);
});
