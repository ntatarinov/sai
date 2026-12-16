import { createBuildHandler } from "./build.js";

// The job handlers of the worker (the code design M3BUILD, 4.2) and the kinds a claim names. The loop and the start
// checks have no default: they serve the handlers their caller gives them.

/** @typedef {import("./contract.js").JobHandler} JobHandler */

/** @type {Readonly<Record<string, JobHandler>>} */
export const HANDLERS = Object.freeze({ build: createBuildHandler() });

/**
 * The kinds of a claim, each once: the provider's kinds, then the handlers' kinds in the order of their keys.
 * @param {{ kinds: readonly string[] }} provider
 * @param {Readonly<Record<string, JobHandler>>} handlers
 * @returns {string[]}
 */
export function claimKinds(provider, handlers) {
  return [...new Set([...provider.kinds, ...Object.keys(handlers)])];
}
