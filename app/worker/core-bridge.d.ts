// The types of core-bridge.js for its importers (the bridge itself is left out of tsc, so the program never pulls
// tools/src in: the code design M2WORK, F9). The functions of the core are typed loosely here; their contracts
// stand in tools/src/team and tools/src/pixel-office/mask.js.

type CoreFunction = (...args: any[]) => any;

export interface Core {
  readonly createProject: CoreFunction;
  readonly createEngine: CoreFunction;
  readonly readEvents: CoreFunction;
  readonly readProject: CoreFunction;
  /** null when no form finds a secret in the text, otherwise the form that found one. */
  readonly findSecrets: (text: string) => { readonly form: string } | null;
  readonly maskSecrets: (text: string) => string;
}

export function loadCore(): Promise<Readonly<Core>>;
