// The environment the worker hands to the engine of a build (REQ-124; the code design M3BUILD, 4.5): a new object
// with a closed list of names. The environment of the worker is never copied: only the names of ENV_PASS are taken
// from it, by name. The key and the model of the mode api are handed in by the caller, which has them from the
// secret files and the configuration; in the mode fake there is neither, and nothing that would start a real run.

import path from "node:path";

/** The names passed through from the environment of the worker when set: what a process needs to run at all. */
export const ENV_PASS = Object.freeze([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TMPDIR",
  "TZ",
]);

/**
 * @param {object} o
 * @param {"api" | "fake"} o.mode every other value than api gets what fake gets
 * @param {number} o.runCapCents the cap of one run
 * @param {Record<string, string | undefined>} o.workerEnv the environment of the worker
 * @param {string | null} o.apiKey used in the mode api only; a missing one is refused by the core
 * @param {string | null} o.model used in the mode api only; a missing one is refused by the core
 * @param {string} o.home the home of the worker, where the guard script stands
 * @param {string} o.claudeVersion used in the mode api only
 * @returns {Record<string, string>}
 */
export function engineEnv({
  mode,
  runCapCents,
  workerEnv,
  apiKey,
  model,
  home,
  claudeVersion,
}) {
  /** @type {Record<string, string>} */
  const out = {
    SAI_TEAM_ROLE_PROFILE: "software",
    SAI_TEAM_WEB: "0",
    SAI_TEAM_RUN_CAP_USD: (runCapCents / 100).toFixed(2),
  };
  if (mode === "api")
    Object.assign(out, {
      SAI_TEAM_BARE: "1",
      SAI_TEAM_AUTH: "api-key",
      SAI_TEAM_ANTHROPIC_API_KEY: apiKey ?? "",
      SAI_TEAM_MODEL: model ?? "",
      SAI_TEAM_CLAUDE_VERSION: claudeVersion,
      SAI_TEAM_CLAUDE_BIN: path.posix.join(home, "bin", "claude-guard"),
      SAI_TEAM_REAL_RUNS: "1",
    });
  for (const name of ENV_PASS) {
    const value = workerEnv[name];
    if (typeof value === "string") out[name] = value;
  }
  return out;
}
