// The core bridge (REQ-119 criterion 11; ARCH §2.2; the code designs M2WORK, 4.10.1, and M3BUILD, 4.13): the only
// module of app/worker that reaches tools/. It loads the barrel of the team core, the one entry for a host process,
// by a dynamic import of a literal path, only when loadCore() is called (nothing at module load), so the engine can
// be hosted in the worker's process. The image keeps the relative path ../../tools/src/… (app/Dockerfile.worker).
// The file is left out of tsc (jsconfig.json); core-bridge.d.ts types it for its importers.

/**
 * The functions of the core the worker hosts.
 * @returns {Promise<Readonly<{ createProject: Function, createEngine: Function, readEvents: Function, readProject: Function, findSecrets: Function, maskSecrets: Function }>>}
 */
export async function loadCore() {
  const core = await import("../../tools/src/team/index.js");
  return Object.freeze({
    createProject: core.createProject,
    createEngine: core.createEngine,
    readEvents: core.readEvents,
    readProject: core.readProject,
    findSecrets: core.findSecrets,
    maskSecrets: core.maskSecrets,
  });
}
