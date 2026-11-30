// The core bridge (REQ-119 criterion 11; ARCH §2.2; the code design M2WORK, 4.10.1): the only module of app/worker
// that reaches tools/. It loads the named modules of the team core and the mask of Pixel Office by dynamic import
// of literal paths, only when loadCore() is called (nothing at module load), so R3.3 can host the engine in the
// worker's process. The image keeps the relative path ../../tools/src/… (app/Dockerfile.worker). The file is left
// out of tsc (jsconfig.json); core-bridge.d.ts types it for its importers.

/**
 * The functions of the core the worker hosts.
 * @returns {Promise<Readonly<{ createProject: Function, readProject: Function, readEvents: Function, createEngine: Function, maskSecrets: Function }>>}
 */
export async function loadCore() {
  const [store, engine, mask] = await Promise.all([
    import("../../tools/src/team/store.js"),
    import("../../tools/src/team/engine/engine.js"),
    import("../../tools/src/pixel-office/mask.js"),
  ]);
  return Object.freeze({
    createProject: store.createProject,
    readProject: store.readProject,
    readEvents: store.readEvents,
    createEngine: engine.createEngine,
    maskSecrets: mask.maskSecrets,
  });
}
