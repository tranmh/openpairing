/**
 * The one definition of a "raw fetch call" in client code, shared by the
 * client-api/no-raw-fetch ESLint rule (eslint.config.mjs, ESTree scopes) and
 * the raw-fetch test (src/lib/client/__tests__/raw-fetch-sweep.test.ts,
 * TypeScript AST), so the two cannot disagree. Plain JavaScript because
 * eslint.config.mjs loads it without a TypeScript step.
 *
 * Reported: a call of the global fetch, `fetch(…)` or
 * `window|globalThis|self.fetch(…)`. Not reported: a member call on any other
 * object (`args.fetch(…)`), `fetch` passed as a value, and a bare `fetch(…)`
 * whose name is bound — in the nearest enclosing scope that binds it — by a
 * function PARAMETER, plain (`(fetch) => …`, `(fetch = globalThis.fetch) =>
 * …`) or destructured (`({ fetch }) => …`, `({ fetchImpl: fetch }) => …`):
 * that is an injected seam. Any other binding of the name — a module- or
 * block-level `const fetch = …`, an import named fetch, a function or class
 * named fetch, a catch parameter — does not silence the rule. (`fetchImpl(…)`
 * is never reported: only the name `fetch` is checked.)
 *
 * @typedef {"parameter" | "destructured-parameter" | "variable" | "import" | "function" | "class" | "catch" | "global"} FetchBindingKind
 *   How the nearest binding of the name `fetch` is declared; "global" when
 *   nothing in the file binds it.
 */

/** Binding kinds that make a bare `fetch(…)` an injected seam. */
export const SEAM_BINDING_KINDS = Object.freeze(["parameter", "destructured-parameter"]);

/** Objects whose `.fetch(…)` is the global fetch. */
export const GLOBAL_FETCH_OBJECTS = Object.freeze(["window", "globalThis", "self"]);

/**
 * True when a bare `fetch(…)` call whose name resolves to a binding of this
 * kind is an injected seam (not a raw call).
 *
 * @param {FetchBindingKind} kind
 * @returns {boolean}
 */
export function isInjectedFetchSeam(kind) {
  return SEAM_BINDING_KINDS.includes(kind);
}
