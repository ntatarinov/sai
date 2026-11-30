import { WorkerError } from "../errors.js";
import { apiProvider } from "./api.js";
import { scriptedProvider } from "./scripted.js";

// The provider registry (REQ-119 criterion 4; decisions/0127, audit R-8; the code design M2WORK, 4.10.1): a frozen
// map from a code to its provider, and from a worker mode to the code of its provider. A lookup only: there is
// no default and no fallback, so any other code (claude-cli before R3.3, fake, an empty text, undefined) throws
// E_PROVIDER.

/** @typedef {import("./contract.js").Provider} Provider */

/** @type {Readonly<Record<string, Provider>>} */
export const PROVIDERS = Object.freeze({
  api: apiProvider,
  scripted: scriptedProvider,
});

/** The provider of each worker mode. */
export const PROVIDER_OF_MODE = Object.freeze({
  api: "api",
  fake: "scripted",
});

/**
 * The provider of a code.
 * @param {unknown} code
 * @returns {Provider}
 */
export function getProvider(code) {
  if (typeof code !== "string" || !Object.hasOwn(PROVIDERS, code))
    throw new WorkerError("E_PROVIDER", "no provider has this code");
  return PROVIDERS[code];
}
