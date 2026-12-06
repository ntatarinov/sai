import assert from "node:assert/strict";
import { test } from "node:test";
import { validatePayload } from "../../public/shared/ai/schemas.js";
import { createDb } from "../../server/db/index.js";
import {
  countJobsOfInterview,
  lockInterviewForJob,
  lockInterviewOfProject,
  newestIdeaVersion,
  newestJobOfInterview,
  readInterviewOfProject,
  readTurns,
} from "../../server/db/interview-store.js";
import { withPlatform, withTenant } from "../../server/db/tx.js";
import { failingDb } from "../fixtures/jobs.js";
import { ivWorld, spendEntry } from "../fixtures/interview.js";

// REQ-122 criteria 2-7, 10, 11 (the code design M3IV, 4.6-4.8, 4.7.4, C17; 7.1 IV-1…IV-16) and the job effects of
// 4.8 / C6 (IV-15). The real app on a migrated PGlite (fixtures/interview.js): the tenant routes of the interview,
// a test worker that claims and completes over the worker routes (the real scripted provider or a result of the
// test), and the real worker loop in-process for the invalid outputs (IV-10). Every refusal compares the row counts
// and the sha256 of the rows of every business table before and after (IV_TABLES). The expected answers, the
// literal 15, the spend cap and the byte bounds are literals of this test.

const VT = "\u000b";
const EMOJI = "\u{1F600}";
/** 1 330 VT and 10 U+4E2D: 8 012 bytes of JSON text in UTF-8, 7 992 UTF-16 units. */
const MIXED_8012 = `${VT.repeat(1330)}${"中".repeat(10)}`;
const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";
/** A question result of the test worker. @param {number} n */
const question = (n, options = ["Да", "Нет", "Не уверен"]) => ({
  kind: "question",
  text: `Вопрос номер ${n}?`,
  options,
});

/**
 * Lets a fake worker complete the next queued question job of the world with `result`; answers the claim.
 * @param {import("../fixtures/interview.js").IvWorld} w
 * @param {{ token: string }} worker
 * @param {unknown} result
 */
async function completeNext(w, worker, result) {
  const cl = await w.claim(worker, ["interview_turn"]);
  assert.ok(cl, "a job to claim");
  const r = await w.complete(worker, cl, result, true, [
    spendEntry(`t:${cl.id}`, 0, "fake"),
  ]);
  assert.equal(r.status, 200, r.text);
  return cl;
}

test("IV-1 an org_owner, an org_admin and a member each start an interview on a draft project of their organisation: 201, one active interview, one queued interview_turn job turn:<iv>:1:1 whose payload validatePayload accepts (the project's language, the newest idea, its quick facts, no transcript, count 0), the stage interview with one project.stage row; a second start answers 200 with the same interview and adds nothing", async (t) => {
  const w = await ivWorld(t);
  for (const [as, language] of /** @type {const} */ ([
    [w.a.owner, "ru"],
    [w.a.admin, "en"],
    [w.a.member, "ru"],
  ])) {
    const p = await w.project(w.a, as, {
      language,
      versions: [
        { text: "Первая идея" },
        { text: "Новая идея", reason: "Уточнил" },
      ],
    });
    const r = await w.start(p, as);
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.status, "active");
    assert.equal(r.json.max_questions, 15);
    assert.deepEqual(r.json.questions, []);
    assert.equal(r.json.job.state, "queued");
    const ivs = await w.h.sql(
      "select id, status, question_count from interviews where project_id = $1",
      [p],
    );
    assert.equal(ivs.length, 1);
    assert.equal(ivs[0].status, "active");
    assert.equal(ivs[0].id, r.json.id);
    const jobs = await w.jobsOf(p);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].kind, "interview_turn");
    assert.equal(jobs[0].status, "queued");
    assert.equal(jobs[0].idempotency_key, `turn:${r.json.id}:1:1`);
    assert.equal(validatePayload("interview_turn", jobs[0].payload), null);
    assert.deepEqual(jobs[0].payload, {
      language,
      idea: "Новая идея",
      quick_facts: { what: "site", whom: "customers", lang: language },
      transcript: [],
      question_count: 0,
    });
    assert.equal(await w.stageOf(p), "interview");
    const stageRows = () =>
      w.count("audit_log where action = 'project.stage' and target_id = $1", [
        p,
      ]);
    assert.equal(await stageRows(), 1);
    const before = await w.state();
    const again = await w.start(p, w.a.owner);
    assert.equal(again.status, 200, again.text);
    assert.equal(again.json.id, r.json.id);
    assert.deepEqual(await w.state(), before);
    assert.equal(await stageRows(), 1);
  }
});

test("IV-2 refused starts change nothing: a viewer 403; after the interview is done 409 interview_closed; a project with no interview at another stage than draft 409 wrong_stage; a member of another organisation 404 byte-equal to an unknown project; an organisation without ai_allowed 403 ai_not_enabled with no interview and no job", async (t) => {
  const w = await ivWorld(t);
  const p = await w.project(w.a, w.a.member);
  /** @param {any} r @param {number} status @param {string} code */
  const refused = async (r, status, code) => {
    assert.equal(r.status, status, r.text);
    assert.equal(r.json.error, code);
  };
  let before = await w.state();
  await refused(await w.start(p, w.a.viewer), 403, "forbidden");
  assert.deepEqual(await w.state(), before);
  const foreign = await w.start(p, w.b.member);
  const unknown = await w.start(UNKNOWN, w.b.member);
  await refused(foreign, 404, "not_found");
  assert.equal(foreign.same, unknown.same);
  assert.deepEqual(await w.state(), before);
  // Not at draft and no interview.
  const atSpec = await w.project(w.a, w.a.member, { stage: "spec" });
  before = await w.state();
  await refused(await w.start(atSpec, w.a.member), 409, "wrong_stage");
  assert.deepEqual(await w.state(), before);
  // ai_allowed false.
  const pc = await w.project(w.c, w.c.owner);
  before = await w.state();
  await refused(await w.start(pc, w.c.owner), 403, "ai_not_enabled");
  assert.deepEqual(await w.state(), before);
  assert.equal(await w.stageOf(pc), "draft");
  assert.equal(await w.count("interviews where project_id = $1", [pc]), 0);
  assert.equal(await w.count("jobs where project_id = $1", [pc]), 0);
  // After the interview is done.
  assert.equal((await w.start(p, w.a.member)).status, 201);
  assert.equal((await w.finish(p, w.a.member)).status, 200);
  before = await w.state();
  await refused(await w.start(p, w.a.owner), 409, "interview_closed");
  assert.deepEqual(await w.state(), before);
});

test("IV-3 after a test worker completes a question, GET lists it (n, text, 2-4 options) with no pending job; an option, «Не знаю», free texts of 1 and 2 000 code points, 1 999 letters and an emoji, 2 000 emoji (8 002 bytes) are each stored once and make exactly one next job whose transcript holds every earlier question with its answer and whose question_count is one more", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  const iv = (await w.start(p, w.a.member)).json.id;
  const answers = [
    { kind: "option", option: "Нет" },
    { kind: "dont_know" },
    { kind: "text", text: "a" },
    { kind: "text", text: "я".repeat(2000) },
    { kind: "text", text: `${"a".repeat(1999)}${EMOJI}` },
    { kind: "text", text: EMOJI.repeat(2000) },
  ];
  const texts = [
    "Нет",
    "Не знаю",
    "a",
    "я".repeat(2000),
    `${"a".repeat(1999)}${EMOJI}`,
    EMOJI.repeat(2000),
  ];
  for (let n = 1; n <= answers.length; n += 1) {
    await completeNext(
      w,
      fake,
      question(
        n,
        n === 2
          ? ["А", "Б"]
          : ["Да", "Нет", "Не уверен", "Позже"].slice(0, n % 2 === 0 ? 2 : 4),
      ),
    );
    const read = await w.read(p, w.a.member);
    assert.equal(read.open, n);
    assert.equal(read.job, null);
    assert.equal(read.question_count, n);
    const q = read.questions[n - 1];
    assert.equal(q.n, n);
    assert.equal(q.text, `Вопрос номер ${n}?`);
    assert.ok(q.options.length >= 2 && q.options.length <= 4);
    assert.equal(q.answer, null);
    if (n === 1) answers[0] = { kind: "option", option: q.options[1] };
    const r = await w.answer(p, w.a.member, n, answers[n - 1]);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.questions[n - 1].answer, answers[n - 1]);
    // Stored once, at seq 2n, the next job made once.
    assert.equal(
      await w.count(
        "interview_turns where interview_id = $1 and seq = $2 and kind = 'answer'",
        [iv, 2 * n],
      ),
      1,
    );
    const next = await w.h.sql(
      "select payload from jobs where idempotency_key = $1",
      [`turn:${iv}:${n + 1}:1`],
    );
    assert.equal(next.length, 1);
    assert.equal(
      await w.count(
        "jobs where project_id = $1 and kind = 'interview_turn' and status = 'queued'",
        [p],
      ),
      1,
    );
    const payload = next[0].payload;
    assert.equal(validatePayload("interview_turn", payload), null);
    assert.equal(payload.question_count, n);
    assert.equal(payload.transcript.length, n);
    payload.transcript.forEach(
      (/** @type {any} */ x, /** @type {number} */ i) => {
        assert.equal(x.question, `Вопрос номер ${i + 1}?`);
        assert.equal(x.answer, i === 0 ? answers[0].option : texts[i]);
      },
    );
  }
  assert.equal((await w.interviewOf(p)).question_count, answers.length);
});

test("IV-4 refused answers change nothing (422 bad_answer: 2 001, empty, spaces, U+0007, U+200B, U+202E, an option not of the question, 8 007 and 8 003 bytes, 8 012 bytes in 7 992 UTF-16 units; 409 question_closed: an answered question and one not open; the twin of 8 002 bytes is accepted)", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await w.start(p, w.a.member);
  /** @param {number} q @param {unknown} a @param {number} status @param {string} code */
  const refused = async (q, a, status, code) => {
    const before = await w.state();
    const r = await w.answer(p, w.a.member, q, a);
    assert.equal(
      r.status,
      status,
      `${JSON.stringify(a).slice(0, 60)}: ${r.text}`,
    );
    assert.equal(r.json.error, code);
    assert.deepEqual(await w.state(), before);
  };
  // No question open while the job of question 1 is queued.
  await refused(1, { kind: "dont_know" }, 409, "question_closed");
  await completeNext(w, fake, question(1));
  const text = (/** @type {string} */ s) => ({ kind: "text", text: s });
  assert.deepEqual(
    [
      Buffer.byteLength(JSON.stringify(MIXED_8012), "utf8"),
      JSON.stringify(MIXED_8012).length,
    ],
    [8012, 7992],
  );
  for (const a of [
    text("я".repeat(2001)),
    text(""),
    text("   "),
    text("a\u0007b"),
    text("a​b"),
    text("a‮b"),
    { kind: "option", option: "Может быть" },
    text(`a${VT.repeat(1334)}`),
    text(`aaa${VT.repeat(1333)}`),
    // 8 012 bytes in 7 992 UTF-16 units of JSON (step 06b V07): the bytes count, not the units.
    text(MIXED_8012),
  ])
    await refused(1, a, 422, "bad_answer");
  // The question that is not the open one.
  await refused(2, { kind: "dont_know" }, 409, "question_closed");
  // The twin of 8 002 bytes is accepted, once.
  const ok = await w.answer(p, w.a.member, 1, text(`aa${VT.repeat(1333)}`));
  assert.equal(ok.status, 200, ok.text);
  await refused(1, { kind: "dont_know" }, 409, "question_closed");
  await refused(2, { kind: "dont_know" }, 409, "question_closed");
});

test("IV-5 with an injected clock the 61st answer of one user within an hour answers 429 with Retry-After and changes nothing; refused answers are not counted; the next hour accepts it", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const as = w.a.member;
  /** @type {string[]} */
  const projects = [];
  for (let i = 0; i < 5; i += 1) projects.push(await w.project(w.a, as));
  let answered = 0;
  for (const p of projects) {
    assert.equal((await w.start(p, as)).status, 201);
    for (let n = 1; n <= 15 && answered < 60; n += 1) {
      await completeNext(w, fake, question(n));
      // A refused answer is not counted.
      assert.equal(
        (await w.answer(p, as, n, { kind: "option", option: "Чужой" })).status,
        422,
      );
      w.h.tick(1000);
      assert.equal(
        (await w.answer(p, as, n, { kind: "dont_know" })).status,
        200,
      );
      answered += 1;
    }
    if (answered === 60) break;
  }
  const last = projects[4];
  assert.equal((await w.start(last, as)).status, 201);
  await completeNext(w, fake, question(1));
  const before = await w.state();
  const r = await w.answer(last, as, 1, { kind: "dont_know" });
  assert.equal(r.status, 429, r.text);
  assert.equal(r.json.error, "rate_limited");
  const retryAfter = Number(r.headers.get("retry-after"));
  assert.ok(retryAfter >= 1 && retryAfter <= 3600, String(retryAfter));
  assert.deepEqual(await w.state(), before);
  w.h.tick(retryAfter * 1000);
  assert.equal(
    (await w.answer(last, as, 1, { kind: "dont_know" })).status,
    200,
  );
});

test("IV-6 with a test worker that always answers a question, the 15th answer (the literal 15) makes no interview_turn job: the interview is done (limit) with question_count 15, no 16th question exists, and one spec_draft job is made", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.owner);
  const iv = (await w.start(p, w.a.owner)).json.id;
  for (let n = 1; n <= 15; n += 1) {
    await completeNext(w, fake, question(n));
    const r = await w.answer(p, w.a.owner, n, { kind: "dont_know" });
    assert.equal(r.status, 200, r.text);
  }
  const row = await w.interviewOf(p);
  assert.equal(row.status, "done");
  assert.equal(row.end_reason, "limit");
  assert.equal(row.question_count, 15);
  assert.equal(
    await w.count("interview_turns where interview_id = $1", [iv]),
    30,
  );
  assert.equal(
    await w.count("interview_turns where interview_id = $1 and seq > 30", [iv]),
    0,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'interview_turn'", [
      p,
    ]),
    15,
  );
  assert.equal(
    await w.count("jobs where idempotency_key = $1", [`turn:${iv}:16:1`]),
    0,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'spec_draft'", [p]),
    1,
  );
  assert.equal(await w.claim(fake, ["interview_turn"]), null);
});

test("IV-7 with a test worker whose third result is done, the interview is done (ai_done) after two answers and no further interview_turn job is made", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await w.start(p, w.a.member);
  for (let n = 1; n <= 2; n += 1) {
    await completeNext(w, fake, question(n));
    assert.equal(
      (await w.answer(p, w.a.member, n, { kind: "dont_know" })).status,
      200,
    );
  }
  await completeNext(w, fake, { kind: "done" });
  const row = await w.interviewOf(p);
  assert.equal(row.status, "done");
  assert.equal(row.end_reason, "ai_done");
  assert.equal(row.question_count, 2);
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'interview_turn'", [
      p,
    ]),
    3,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'spec_draft'", [p]),
    1,
  );
  const read = await w.read(p, w.a.member);
  assert.equal(read.open, null);
  assert.equal(read.job, null);
  assert.equal(read.draft.state, "queued");
});

test("IV-8 when the booked spend of the interview's jobs reaches 1.5 USD (entries booked by a test worker of mode api through the spend route), the next answer makes no interview_turn job and the interview is done (budget); below the cap the interview goes on", async (t) => {
  const w = await ivWorld(t);
  const api = await w.addWorker("api");
  const p = await w.project(w.a, w.a.member);
  await w.start(p, w.a.member);
  /** @param {number} n @param {number} usd */
  const paid = async (n, usd) => {
    const cl = await w.claim(api);
    assert.ok(cl);
    const s = await w.spendPost(api, cl, [spendEntry(`api:${n}`, usd)]);
    assert.equal(s.status, 200, s.text);
    const r = await w.complete(api, cl, question(n), false, []);
    assert.equal(r.status, 200, r.text);
  };
  await paid(1, 0.75);
  assert.equal(
    (await w.answer(p, w.a.member, 1, { kind: "dont_know" })).status,
    200,
  );
  assert.equal((await w.interviewOf(p)).status, "active");
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'interview_turn'", [
      p,
    ]),
    2,
  );
  await paid(2, 0.75);
  const r = await w.answer(p, w.a.member, 2, { kind: "dont_know" });
  assert.equal(r.status, 200, r.text);
  const row = await w.interviewOf(p);
  assert.equal(row.status, "done");
  assert.equal(row.end_reason, "budget");
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'interview_turn'", [
      p,
    ]),
    2,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'spec_draft'", [p]),
    1,
  );
  const booked = await w.h.sql(
    "select sum(l.usd)::text as s from spend_ledger l join jobs j on j.id = l.job_id where j.project_id = $1",
    [p],
  );
  assert.equal(Number(booked[0].s), 1.5);
});

test("IV-9 «Хватит» ends the interview before the first question (job queued), while the job is leased and while a question is shown: the pending job is cancelled, its later complete stores no turn, no further question job is made; a second finish answers the same and changes nothing; an answer after it is 409; a viewer's finish is refused", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  // (a) queued.
  const pa = await w.project(w.a, w.a.member);
  const ivA = (await w.start(pa, w.a.member)).json.id;
  let before = await w.state();
  const viewer = await w.finish(pa, w.a.viewer);
  assert.equal(viewer.status, 403);
  assert.deepEqual(await w.state(), before);
  const fa = await w.finish(pa, w.a.member);
  assert.equal(fa.status, 200, fa.text);
  assert.equal(fa.json.status, "done");
  assert.equal(fa.json.end_reason, "user");
  assert.equal((await w.jobsOf(pa, "interview_turn"))[0].status, "cancelled");
  assert.equal((await w.jobsOf(pa, "spec_draft")).length, 1);
  assert.equal(
    (await w.jobsOf(pa, "spec_draft"))[0].idempotency_key,
    `draft:${pa}:${ivA}`,
  );
  // A second finish: the same answer, nothing changes.
  before = await w.state();
  const again = await w.finish(pa, w.a.member);
  assert.equal(again.status, 200);
  assert.equal(again.text, fa.text);
  assert.deepEqual(await w.state(), before);
  const late = await w.answer(pa, w.a.member, 1, { kind: "dont_know" });
  assert.equal(late.status, 409);
  assert.equal(late.json.error, "interview_closed");
  assert.deepEqual(await w.state(), before);
  // (b) leased: the worker's late complete stores nothing.
  const pb = await w.project(w.a, w.a.member);
  const ivB = (await w.start(pb, w.a.member)).json.id;
  const cl = await w.claim(fake, ["interview_turn"]);
  assert.ok(cl);
  assert.equal((await w.finish(pb, w.a.member)).status, 200);
  assert.equal((await w.jobsOf(pb, "interview_turn"))[0].status, "cancelled");
  const r = await w.complete(fake, cl, question(1), true, [
    spendEntry("t:b", 0, "fake"),
  ]);
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json.error, "lease_lost");
  assert.equal(
    await w.count("interview_turns where interview_id = $1", [ivB]),
    0,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'interview_turn'", [
      pb,
    ]),
    1,
  );
  // (c) shown and not answered.
  const pc = await w.project(w.a, w.a.member);
  const ivC = (await w.start(pc, w.a.member)).json.id;
  await completeNext(w, fake, question(1));
  const fc = await w.finish(pc, w.a.member);
  assert.equal(fc.status, 200);
  assert.equal(fc.json.open, null);
  assert.equal(
    await w.count("interview_turns where interview_id = $1", [ivC]),
    1,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'interview_turn'", [
      pc,
    ]),
    1,
  );
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'spec_draft'", [pc]),
    1,
  );
  for (const p of [pa, pb, pc]) assert.equal(await w.stageOf(p), "interview");
});

test("IV-10 invalid AI output (the loop in-process): each of six results that break the interview_turn schema is failed invalid_output and never completed, tried exactly three times, then failed; no question turn; GET gives the failed state; retry makes exactly one new job; invalid twice then valid gives the question at the third try of one job", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const bad = [
    { ...question(1), extra: "x" },
    question(1, ["Одна"]),
    question(1, ["1", "2", "3", "4", "5"]),
    { kind: "question", text: "я".repeat(301), options: ["Да", "Нет"] },
    { kind: "question", text: "a\u0007b", options: ["Да", "Нет"] },
    question(1, ["Да", "Да"]),
  ];
  for (const result of bad) {
    const p = await w.project(w.a, w.a.member);
    const iv = (await w.start(p, w.a.member)).json.id;
    const provider = w.providerOf(() => result);
    const run = await w.runLoop({ token: fake.token, provider });
    assert.equal(run.n("complete"), 0, JSON.stringify(result).slice(0, 80));
    assert.equal(run.n("fail"), 3);
    const [job] = await w.jobsOf(p, "interview_turn");
    assert.equal(job.status, "failed");
    assert.equal(job.attempts, 3);
    assert.equal(job.error_category, "invalid_output");
    assert.equal(
      await w.count("interview_turns where interview_id = $1", [iv]),
      0,
    );
    const read = await w.read(p, w.a.member);
    assert.equal(read.job.state, "failed");
    assert.deepEqual(read.questions, []);
    assert.equal(read.open, null);
    // The retry: exactly one new job, the next try of question 1.
    const r = await w.retry(p, w.a.member);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.job.state, "queued");
    const jobs = await w.jobsOf(p, "interview_turn");
    assert.deepEqual(
      jobs.map((/** @type {any} */ j) => j.idempotency_key),
      [`turn:${iv}:1:1`, `turn:${iv}:1:2`],
    );
    const twice = await w.retry(p, w.a.member);
    assert.equal(twice.status, 409);
    assert.equal(twice.json.error, "nothing_to_retry");
    assert.equal((await w.jobsOf(p, "interview_turn")).length, 2);
    // Invalid twice, then valid at the third try of that one job.
    const mixed = w.providerOf((job) =>
      job.attempt < 3 ? result : question(1),
    );
    const run2 = await w.runLoop({ token: fake.token, provider: mixed });
    assert.equal(run2.n("complete"), 1);
    const after = await w.jobsOf(p, "interview_turn");
    assert.equal(after.length, 2);
    assert.equal(after[1].status, "done");
    assert.equal(after[1].attempts, 3);
    const shown = await w.read(p, w.a.member);
    assert.equal(shown.open, 1);
    assert.equal(shown.questions[0].text, "Вопрос номер 1?");
  }
});

test("IV-11 while a question job is queued or leased, GET gives its state and waiting_since equal to the job row's created_at (not the claim time)", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  await w.start(p, w.a.member);
  const created = (await w.jobsOf(p))[0].created_at;
  const since = new Date(created).toISOString();
  let read = await w.read(p, w.a.member);
  assert.deepEqual(read.job, { state: "queued", waiting_since: since });
  w.h.tick(7000);
  assert.ok(await w.claim(fake));
  w.h.tick(5000);
  read = await w.read(p, w.a.member);
  assert.deepEqual(read.job, { state: "leased", waiting_since: since });
  assert.equal(
    since,
    new Date(w.iso(Date.UTC(2026, 11, 4, 9, 0, 0))).toISOString(),
  );
});

test("IV-12 the question turns stored from a fake worker are marked demo (and carry the test label of the scripted provider); those of an api worker are not", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const api = await w.addWorker("api");
  const p = await w.project(w.a, w.a.member);
  const iv = (await w.start(p, w.a.member)).json.id;
  const s = await w.step(fake);
  assert.equal(s?.r.status, 200);
  let read = await w.read(p, w.a.member);
  assert.equal(read.questions[0].demo, true);
  assert.ok(
    read.questions[0].text.startsWith("Тестовый ИИ: "),
    read.questions[0].text,
  );
  assert.equal(
    (await w.answer(p, w.a.member, 1, { kind: "dont_know" })).status,
    200,
  );
  const cl = await w.claim(api);
  assert.equal((await w.complete(api, cl, question(2), false, [])).status, 200);
  read = await w.read(p, w.a.member);
  assert.equal(read.questions[1].demo, false);
  const rows = await w.h.sql(
    "select seq, demo from interview_turns where interview_id = $1 and kind = 'question' order by seq",
    [iv],
  );
  assert.deepEqual(
    rows.map((/** @type {any} */ x) => [Number(x.seq), x.demo]),
    [
      [1, true],
      [3, false],
    ],
  );
});

test("IV-13 a member of B gets, on every interview route of A's project, the status and body of an unknown project, and nothing of A changes; GET of B's own interview holds no turn of A; under withTenant(B) a select of interviews and interview_turns returns no row of A; every interview read of the store given B's organisation finds nothing of A even under platform settings", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const pa = await w.project(w.a, w.a.member);
  const ivA = (await w.start(pa, w.a.member)).json.id;
  await completeNext(w, fake, question(1, ["Секрет А", "Тайна А"]));
  const pb = await w.project(w.b, w.b.member);
  assert.equal((await w.start(pb, w.b.member)).status, 201);
  const before = await w.state();
  /** @type {Array<[string, string, unknown]>} */
  const routes = [
    ["GET", "", undefined],
    ["POST", "/start", {}],
    ["POST", "/answer", { question: 1, answer: { kind: "dont_know" } }],
    ["POST", "/finish", {}],
    ["POST", "/retry", {}],
  ];
  for (const [method, rest, body] of routes) {
    const call = (/** @type {string} */ id) =>
      w.h.call(method, `/api/projects/${id}/interview${rest}`, {
        as: w.b.member,
        body,
        origin: method === "GET" ? null : undefined,
      });
    const foreign = await call(pa);
    const unknown = await call(UNKNOWN);
    assert.equal(foreign.status, 404, `${method} ${rest}: ${foreign.text}`);
    assert.equal(foreign.same, unknown.same, `${method} ${rest}`);
  }
  assert.deepEqual(await w.state(), before);
  const ownB = await w.read(pb, w.b.member);
  assert.ok(!JSON.stringify(ownB).includes("Секрет А"));
  assert.ok(!JSON.stringify(ownB).includes(ivA));
  const db = createDb(/** @type {any} */ (w.h.raw));
  const seen = await withTenant(db, w.b.orgId, async (q) => ({
    interviews: (await q.query("select id, org_id from interviews")).rows,
    turns: (await q.query("select id, org_id from interview_turns")).rows,
  }));
  assert.ok(seen.interviews.length >= 1);
  for (const r of [...seen.interviews, ...seen.turns])
    assert.equal(r.org_id, w.b.orgId);
  assert.ok(!seen.interviews.some((/** @type {any} */ r) => r.id === ivA));
  const all = await w.count("interview_turns where interview_id = $1", [ivA]);
  assert.equal(all, 1);
  // Every statement carries the organisation (Q8: org_id in every statement besides the row security): under
  // platform settings, which see every row, the reads given B's organisation find nothing of A; given A's, they do.
  const B = w.b.orgId;
  const A = w.a.orgId;
  const prefix = `turn:${ivA}:`;
  const reads = (/** @type {string} */ org) =>
    withPlatform(db, async (q) => ({
      lock: await lockInterviewOfProject(q, pa, org),
      read: await readInterviewOfProject(q, pa, org),
      forJob: await lockInterviewForJob(q, {
        id: ivA,
        orgId: org,
        projectId: pa,
      }),
      turns: (await readTurns(q, ivA, org)).length,
      newest: await newestJobOfInterview(q, org, prefix, "interview_turn"),
      jobs: await countJobsOfInterview(q, org, prefix, "interview_turn"),
      idea: await newestIdeaVersion(q, pa, org),
    }));
  assert.deepEqual(await reads(B), {
    lock: null,
    read: null,
    forJob: null,
    turns: 0,
    newest: null,
    jobs: 0,
    idea: null,
  });
  const own = await reads(A);
  assert.equal(own.lock?.id, ivA);
  assert.equal(own.read?.id, ivA);
  assert.equal(own.forJob?.id, ivA);
  assert.equal(own.turns, 1);
  assert.ok(own.newest !== null && own.jobs === 1 && own.idea !== null);
});

test("IV-14 with the database refusing, silent or too slow, the start, an answer and the finish each answer 503 db_unavailable within 5 s; after the recovery the interview, its turns, the jobs and the stage are as before, and the repeated call succeeds once", async (t) => {
  const f = await failingDb(t);
  const w = await ivWorld(t, { wrap: f.wrap });
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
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
  await down(() => w.start(p, w.a.member));
  assert.equal((await w.start(p, w.a.member)).status, 201);
  assert.equal(await w.count("interviews where project_id = $1", [p]), 1);
  await completeNext(w, fake, question(1));
  await down(() => w.answer(p, w.a.member, 1, { kind: "dont_know" }));
  assert.equal(
    (await w.answer(p, w.a.member, 1, { kind: "dont_know" })).status,
    200,
  );
  assert.equal(
    (await w.answer(p, w.a.member, 1, { kind: "dont_know" })).status,
    409,
  );
  await down(() => w.finish(p, w.a.member));
  assert.equal((await w.finish(p, w.a.member)).status, 200);
  assert.equal(
    await w.count("jobs where project_id = $1 and kind = 'spec_draft'", [p]),
    1,
  );
});

test("IV-15 the effect of a completed interview_turn acts only on an interview of the job's own organisation and project: a job whose key names an interview of another organisation, or of another project of the same organisation, completes and stores nothing in that interview; A's own job then stores its question", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const pa = await w.project(w.a, w.a.member);
  const ivA = (await w.start(pa, w.a.member)).json.id;
  const pa2 = await w.project(w.a, w.a.member, { stage: "interview" });
  const pb = await w.project(w.b, w.b.member, { stage: "interview" });
  /** A queued interview_turn job planted by SQL, claimed before A's own (priority 0). */
  const plant = (
    /** @type {string} */ orgId,
    /** @type {string} */ projectId,
    /** @type {string} */ key,
  ) =>
    w.h.sql(
      "insert into jobs (org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at) values ($1, $2, 'interview_turn', $3::jsonb, 'queued', 0, $4::timestamptz, 0, 3, 1.5, $5, $4::timestamptz)",
      [
        orgId,
        projectId,
        JSON.stringify({
          language: "ru",
          idea: "x",
          quick_facts: { what: "site", whom: "customers", lang: "ru" },
          transcript: [],
          question_count: 0,
        }),
        w.iso(w.h.now()),
        key,
      ],
    );
  await plant(w.b.orgId, pb, `turn:${ivA}:2:1`);
  await plant(w.a.orgId, pa2, `turn:${ivA}:3:1`);
  const rowOf = () =>
    w.h.sql(
      "select row_to_json(x)::text as j from interviews x where id = $1",
      [ivA],
    );
  const before = await rowOf();
  for (const key of [`turn:${ivA}:2:1`, `turn:${ivA}:3:1`]) {
    const cl = await w.claim(fake);
    assert.ok(cl);
    const row = (
      await w.h.sql("select idempotency_key from jobs where id = $1", [cl.id])
    )[0];
    assert.ok(
      [`turn:${ivA}:2:1`, `turn:${ivA}:3:1`].includes(row.idempotency_key),
      key,
    );
    const r = await w.complete(
      fake,
      cl,
      question(9, ["Чужой", "Вопрос"]),
      true,
      [spendEntry(`t:${cl.id}`, 0, "fake")],
    );
    assert.equal(r.status, 200, r.text);
    assert.equal(
      (await w.h.sql("select status from jobs where id = $1", [cl.id]))[0]
        .status,
      "done",
    );
    assert.equal(
      await w.count("interview_turns where interview_id = $1", [ivA]),
      0,
    );
    assert.deepEqual(await rowOf(), before);
  }
  assert.equal(await w.count("interview_turns"), 0);
  // The control: A's own job stores its question.
  await completeNext(w, fake, question(1));
  assert.equal(
    await w.count("interview_turns where interview_id = $1", [ivA]),
    1,
  );
  assert.equal((await w.interviewOf(pa)).question_count, 1);
});

test("IV-16 the payload bound on the real routes: a test worker asks 14 questions whose text and four options are at their limits in U+000B, each answered `a` + 1 333 U+000B (8 001 bytes), on an idea of `a` + 7 999 U+000B: the job of question 15 and, after the 15th answer, the spec_draft job are stored, with octet_length(payload::text) at most 213 073 and 225 062", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member, { idea: `a${VT.repeat(7999)}` });
  const iv = (await w.start(p, w.a.member)).json.id;
  const answer = `a${VT.repeat(1333)}`;
  for (let n = 1; n <= 15; n += 1) {
    await completeNext(w, fake, {
      kind: "question",
      text: `a${VT.repeat(299)}`,
      options: ["a", "b", "c", "d"].map((x) => `${x}${VT.repeat(79)}`),
    });
    const r = await w.answer(p, w.a.member, n, { kind: "text", text: answer });
    assert.equal(r.status, 200, `${n}: ${r.text.slice(0, 200)}`);
  }
  const sizes = await w.h.sql(
    "select idempotency_key, octet_length(payload::text) as n from jobs where project_id = $1 order by created_at",
    [p],
  );
  const of = (/** @type {string} */ key) =>
    Number(sizes.find((/** @type {any} */ x) => x.idempotency_key === key)?.n);
  const q15 = of(`turn:${iv}:15:1`);
  const draft = of(`draft:${p}:${iv}`);
  t.diagnostic(`payload bytes: question 15 ${q15}, spec_draft ${draft}`);
  assert.ok(q15 > 200000 && q15 <= 213073, String(q15));
  assert.ok(draft > 210000 && draft <= 225062, String(draft));
  assert.equal((await w.interviewOf(p)).end_reason, "limit");
});

test("IV-17 the items of decisions/0146 Addition 6: with ai_allowed switched off after the start, an answer and a retry answer 403 ai_not_enabled and change nothing; the start's project.stage row names the actor kind of the session (admin for the platform admin, user otherwise)", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  const p = await w.project(w.a, w.a.member);
  assert.equal((await w.start(p, w.a.member)).status, 201);
  await completeNext(w, fake, question(1));
  const q = await w.project(w.a, w.a.member);
  assert.equal((await w.start(q, w.a.member)).status, 201);
  const cl = await w.claim(fake, ["interview_turn"]);
  assert.ok(cl);
  assert.equal(
    (await w.fail(fake, cl, "refused", [spendEntry("r:1", 0, "fake")])).status,
    200,
  );
  await w.setAi(w.a.orgId, false);
  for (const [
    label,
    call,
  ] of /** @type {Array<[string, () => Promise<any>]>} */ ([
    ["answer", () => w.answer(p, w.a.member, 1, { kind: "dont_know" })],
    ["retry", () => w.retry(q, w.a.member)],
  ])) {
    const before = await w.state();
    const r = await call();
    assert.equal(r.status, 403, `${label}: ${r.text}`);
    assert.equal(r.json.error, "ai_not_enabled");
    assert.deepEqual(await w.state(), before, label);
  }
  await w.setAi(w.a.orgId, true);
  assert.equal(
    (await w.answer(p, w.a.member, 1, { kind: "dont_know" })).status,
    200,
  );
  // The actor kind of the stage move of the start.
  const actorOf = async (/** @type {string} */ project) =>
    (
      await w.h.sql(
        "select actor_kind, actor_id from audit_log where action = 'project.stage' and target_id = $1",
        [project],
      )
    )[0];
  assert.deepEqual(await actorOf(p), {
    actor_kind: "user",
    actor_id: w.a.member.id,
  });
  const own = await w.project(
    { orgId: /** @type {string} */ (w.admin.orgId) },
    w.admin,
  );
  assert.equal((await w.start(own, w.admin)).status, 201);
  assert.deepEqual(await actorOf(own), {
    actor_kind: "admin",
    actor_id: w.admin.id,
  });
});

test("IV-18 the try of a question job is read past 99 (LOGIC-APP-01): after try 99 of question 1 failed, the retry makes try 100, whose completed question is stored and open; when try 100 fails, the retry makes try 101 and no other job", async (t) => {
  const w = await ivWorld(t);
  const fake = await w.addWorker("fake");
  /** Starts the interview of a new project and plants its first job as try 99, failed. @returns {Promise<[string, string]>} */
  const atTry99 = async () => {
    const p = await w.project(w.a, w.a.member);
    const iv = (await w.start(p, w.a.member)).json.id;
    const [first] = await w.jobsOf(p, "interview_turn");
    await w.h.sql(
      "update jobs set status = 'failed', attempts = 3, error_category = 'refused', finished_at = created_at, idempotency_key = $1 where id = $2",
      [`turn:${iv}:1:99`, first.id],
    );
    return [p, iv];
  };
  /** @param {string} p */
  const keysOf = async (p) =>
    (await w.jobsOf(p, "interview_turn"))
      .map((/** @type {any} */ j) => j.idempotency_key)
      .sort();
  // Try 100 completes: its question is stored and open.
  const [p, iv] = await atTry99();
  const r = await w.retry(p, w.a.member);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.job.state, "queued");
  assert.deepEqual(await keysOf(p), [`turn:${iv}:1:100`, `turn:${iv}:1:99`]);
  await completeNext(w, fake, question(1));
  assert.equal(
    await w.count("interview_turns where interview_id = $1", [iv]),
    1,
  );
  assert.equal((await w.interviewOf(p)).question_count, 1);
  const shown = await w.read(p, w.a.member);
  assert.equal(shown.open, 1);
  assert.equal(shown.questions[0].text, "Вопрос номер 1?");
  // Try 100 fails: the next retry is try 101, queued, and no other job is made.
  const [q, iq] = await atTry99();
  assert.equal((await w.retry(q, w.a.member)).status, 200);
  const cl = await w.claim(fake, ["interview_turn"]);
  assert.ok(cl);
  assert.equal(
    (await w.fail(fake, cl, "refused", [spendEntry("r:100", 0, "fake")]))
      .status,
    200,
  );
  const again = await w.retry(q, w.a.member);
  assert.equal(again.status, 200, again.text);
  assert.equal(again.json.job.state, "queued");
  assert.deepEqual(await keysOf(q), [
    `turn:${iq}:1:100`,
    `turn:${iq}:1:101`,
    `turn:${iq}:1:99`,
  ]);
  const jobs = await w.jobsOf(q, "interview_turn");
  assert.deepEqual(
    jobs
      .filter((/** @type {any} */ j) => j.status === "queued")
      .map((/** @type {any} */ j) => j.idempotency_key),
    [`turn:${iq}:1:101`],
  );
});
