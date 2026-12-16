import { readFileSync } from "node:fs";
import { LIMITS } from "../../public/shared/ai/build-limits.js";
import { validatePayload } from "../../public/shared/ai/schemas.js";
import { createProjector } from "../../public/shared/office/project-events.js";
import { specSha256 } from "../../public/shared/spec/canonical.js";
import { engineEnv } from "../build/env.js";
import { createRowBuffer } from "../build/events.js";
import { createSpendQueue, entryOf } from "../build/spend.js";
import {
  NODE_FS,
  prepareWorkspace,
  readSpecState,
  sameSpec,
} from "../build/workspace.js";
import { CLAUDE_VERSION } from "../config.js";
import { loadCore as bridgeLoadCore } from "../core-bridge.js";
import { WorkerError } from "../errors.js";

// The handler of the job kind build (REQ-124; the code design M3BUILD, 4.6): a job handler, not a model provider.
// Built so far: the check of the payload and of the sha256 of its body, both before anything is written on the disk;
// the workspace; the team core hosted in this process; while it runs, its office rows and its spend go up, the gate
// asks the loop and the guard before work starts, and SPEC.md is looked at after every run. Not built yet: the
// finish (checks and upload), the failures by their codes, the waits and the pause, and the rules of a request that
// the app did not take; until then a run of the engine that ends without a cause of the handler is failed
// engine_ended, and what was not taken stays queued.
//
// A spend entry is a record of money. It leaves the queue only when the post that carried it was confirmed, or once,
// at the end: at most one batch on the outcome or on the abort error, all the others to the loop.

/** @typedef {import("./contract.js").JobHandler} JobHandler */
/** @typedef {import("./contract.js").HandlerContext} HandlerContext */
/** @typedef {import("./contract.js").HandlerOutcome} HandlerOutcome */
/** @typedef {import("../build/workspace.js").FsSync} FsSync */
/** @typedef {import("../build/workspace.js").Workspace} Workspace */
/** @typedef {import("../core-bridge.js").Core} Core */

/**
 * What a test puts in place of the real parts; the worker gives none.
 * @typedef {object} BuildOptions
 * @property {() => Promise<Readonly<Core>>} [loadCore]
 * @property {FsSync} [fs]
 * @property {{ scenarioBytes: () => Uint8Array }} [fixtures] the scenario of the scripted executor (mode fake)
 */

/**
 * The bound of the gate: after this long with failing requests no new work starts. It is the CONTACT_PAUSE_MS of the
 * loop, which cannot be imported here: the loop imports this module through the registry of the handlers.
 */
const GATE_CONTACT_MS = 60000;

const FIXTURES = Object.freeze({
  scenarioBytes: () =>
    readFileSync(
      new URL("../fixtures/build/scenario-site.json", import.meta.url),
    ),
});

/**
 * A failed outcome with its closed category and reason, and no spend.
 * @param {string} category
 * @param {string} reason one of BUILD_REASONS
 * @returns {{ ok: false, category: string, reason: string, spend: import("../providers/contract.js").SpendEntry[] }}
 */
const failed = (category, reason) => ({
  ok: false,
  category,
  reason,
  spend: [],
});

/**
 * Steps 5 to 7: the engine of the core in this process, run to its end, with what it writes sent up on the way.
 * @param {Readonly<Core>} core
 * @param {Workspace} ws
 * @param {FsSync} fs
 * @param {{ run_cap_cents: number }} payload
 * @param {HandlerContext} ctx
 * @returns {Promise<HandlerOutcome>}
 */
async function hostEngine(core, ws, fs, payload, ctx) {
  const { mode } = ctx.config;
  const projector = createProjector();
  const rows = createRowBuffer({ clock: ctx.clock });
  const spend = createSpendQueue();
  /** Why the handler ends the build; the first cause stays. */
  let cause =
    /** @type {null | "guard_tampered" | "spec_tampered" | "internal"} */ (
      null
    );
  /** The gate said no: the engine starts nothing more and does not end by itself. */
  let held = false;
  let stopAsked = false;

  const stopEngine = () => {
    if (stopAsked) return;
    stopAsked = true;
    engine.requestStop("signal");
  };

  /** Asked by the engine before work starts; it answers at once. */
  const isAuthorized = () => {
    const view = ctx.view();
    let may =
      !ctx.signal.aborted &&
      cause === null &&
      !view.stopFile &&
      !view.stopping &&
      view.failingForMs < GATE_CONTACT_MS;
    if (may && ctx.verifyGuardSync() !== null) {
      cause = "guard_tampered";
      may = false;
    }
    if (!may) held = true;
    return may;
  };

  /**
   * Every event of the journal, once, in its order, called inside its write. A stop asked here is made before the
   * process of the run just started exists.
   * @param {any} event
   */
  const onEvent = (event) => {
    if (event.type === "BUDGET_SPENT")
      spend.push(entryOf(event, { mode, model: ctx.providerConfig.model }));
    rows.push(projector.push(event));
    if (event.type === "RUN_STARTED") {
      // the last moment before the process of this run starts
      if (ctx.verifyGuardSync() !== null) {
        cause ??= "guard_tampered";
        stopEngine();
      }
    } else if (event.type === "RUN_FINISHED") {
      if (!sameSpec(ws.spec, readSpecState(fs, ws.specPath))) {
        cause ??= "spec_tampered";
        stopEngine();
      }
    }
  };

  /** One post of the oldest entries; true when the app took them. What it did not take stays queued. */
  const postSpend = async () => {
    const batch = spend.take(LIMITS.spendBatch);
    if (batch.length === 0) return false;
    const answer = await ctx.spend(batch);
    if (answer.kind !== "ok") return false;
    spend.confirm(batch.length);
    return true;
  };

  /**
   * Sends the full batches of rows, and every row when `all`; a batch the app did not take stays for later.
   * @param {boolean} all
   */
  const flushRows = async (all) => {
    while (
      !ctx.signal.aborted &&
      (rows.size >= LIMITS.eventsBatch || (all && rows.size > 0))
    ) {
      const batch = rows.take(LIMITS.eventsBatch);
      const answer = await ctx.send.events({ events: batch });
      if (answer.kind !== "ok") return;
      rows.confirm(batch.length);
    }
  };

  const engine = core.createEngine(ws.projectId, {
    home: ws.projectHome,
    env: engineEnv({
      mode,
      runCapCents: payload.run_cap_cents,
      workerEnv: ctx.env,
      apiKey: ctx.providerConfig.apiKey,
      model: ctx.providerConfig.model,
      home: ctx.config.home,
      claudeVersion: CLAUDE_VERSION,
    }),
    mode: "start",
    parallel: 1,
    isAuthorized,
    onEvent,
  });
  const ended = new Promise((resolve) => resolve(engine.run())).then(
    () => ({ rejected: false }),
    () => ({ rejected: true }),
  );

  /**
   * How run() ended, once it has.
   * @type {{ rejected: boolean } | null}
   */
  let end;
  let flushedAt = ctx.clock();
  for (;;) {
    const turn = new AbortController();
    end = await Promise.race([
      ended,
      ctx.timers.sleep(LIMITS.pumpMs, turn.signal).then(() => null),
    ]);
    turn.abort();
    if (end !== null) break;
    // After an abort the handler sends no request: it stops the engine and waits for it.
    if (ctx.signal.aborted) {
      stopEngine();
      continue;
    }
    // The gate said no and no run is open: run() would never settle by itself.
    if (held && Object.keys(engine.state()?.runs.open ?? {}).length === 0)
      stopEngine();
    const due = ctx.clock() - flushedAt >= LIMITS.eventsFlushMs;
    if (due) flushedAt = ctx.clock();
    await flushRows(due);
    if (!ctx.signal.aborted) await postSpend();
  }
  if (end.rejected) cause ??= "internal";

  // The last entries and rows, while the loop has not ended the job.
  let posted = true;
  while (posted && !ctx.signal.aborted) posted = await postSpend();
  await flushRows(true);

  // Every entry still held leaves the queue here, once: a batch on the outcome or on the error, the rest to the loop.
  const left = spend.rest();
  const carried = left.slice(0, LIMITS.spendBatch);
  if (left.length > carried.length) ctx.keepSpend(left.slice(carried.length));
  // No await from here on: an abort seen now is the loop's end of the job, and no outcome is answered.
  if (ctx.signal.aborted)
    throw new WorkerError("E_ABORTED", "the loop ended the build", {
      spend: carried,
    });
  if (cause === "guard_tampered")
    return { ok: false, guardTampered: true, spend: carried };
  if (cause === "spec_tampered")
    return { ...failed("spec_tampered", "spec_changed"), spend: carried };
  const reason = cause === "internal" ? "internal" : "engine_ended";
  return { ...failed("refused", reason), spend: carried };
}

/**
 * @param {BuildOptions} [options]
 * @returns {JobHandler}
 */
export function createBuildHandler(options = {}) {
  const load = options.loadCore ?? bridgeLoadCore;
  const fs = options.fs ?? NODE_FS;
  const fixtures = options.fixtures ?? FIXTURES;
  return Object.freeze({
    kind: "build",
    async run(
      /** @type {import("./contract.js").Job} */ job,
      /** @type {HandlerContext} */ ctx,
    ) {
      // (1) the payload.
      const finding = validatePayload("build", job.payload);
      if (finding !== null)
        return failed(
          "invalid_input",
          finding.path === "$.org_id" ? "org_id" : "payload",
        );
      const payload =
        /** @type {{ org_id: string, body: unknown, sha256: string, ceiling_cents: number, run_cap_cents: number }} */ (
          job.payload
        );
      // (2) the sha256 of the body, before any write.
      if ((await specSha256(payload.body)) !== payload.sha256)
        return failed("spec_tampered", "sha_mismatch");
      // (3) the core.
      let core;
      try {
        core = await load();
      } catch {
        return failed("refused", "core_unavailable");
      }
      // (4) the workspace.
      const { mode } = ctx.config;
      let ws;
      try {
        ws = prepareWorkspace(
          {
            fs,
            core,
            mode,
            scenarioBytes:
              mode === "api" ? undefined : fixtures.scenarioBytes(),
          },
          {
            home: ctx.config.home,
            orgId: payload.org_id,
            body: payload.body,
            ceilingCents: payload.ceiling_cents,
          },
        );
      } catch {
        return failed("refused", "workspace_write");
      }
      return hostEngine(core, ws, fs, payload, ctx);
    },
  });
}
