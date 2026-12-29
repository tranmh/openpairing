/**
 * Source-text helpers for tests that assert on a route handler's code
 * (guard names, `createAutoBackup(` before `db.$transaction`, …).
 *
 * Route handlers exist in two forms while the API-route-helper sweep runs
 * (docs/plans/api-route-helpers-sweep-guide.md):
 *
 *   export async function PATCH(request: Request, { params }: …) { … }
 *   export const PATCH = route<Params>("PATCH /api/…", { ns: "common" }, async (request, { id }) => { … });
 *
 * `handlerSource` finds either form and returns the text from the handler's
 * `export` up to (not including) the next exported HTTP handler of either
 * form, or the end of the file. Use it instead of hand-rolled regexes so a
 * test keeps working when its route is converted.
 */
import { readFileSync } from "fs";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

const METHOD_ALT = HTTP_METHODS.join("|");

/** Start of an exported HTTP handler, in either form. Group 1 = the method. */
const HANDLER_START = new RegExp(
  String.raw`^export\s+(?:(?:async\s+)?function\s+(${METHOD_ALT})\b|(?:const|let)\s+(${METHOD_ALT})\s*=)`,
  "gm",
);

interface HandlerSpan {
  method: HttpMethod;
  start: number;
}

function handlerSpans(source: string): HandlerSpan[] {
  const spans: HandlerSpan[] = [];
  for (const m of source.matchAll(HANDLER_START)) {
    spans.push({ method: (m[1] ?? m[2]) as HttpMethod, start: m.index! });
  }
  return spans;
}

/** The exported HTTP methods of a route file, in source order. */
export function exportedHandlers(source: string): HttpMethod[] {
  return handlerSpans(source).map((s) => s.method);
}

/** True when the route source exports a handler for `method` (either form). */
export function hasHandler(source: string, method: HttpMethod): boolean {
  return exportedHandlers(source).includes(method);
}

/**
 * The source text of one exported handler, or `null` when the file does not
 * export it. The slice ends at the next exported HTTP handler (either form).
 */
export function handlerSource(source: string, method: HttpMethod): string | null {
  const spans = handlerSpans(source);
  const idx = spans.findIndex((s) => s.method === method);
  if (idx === -1) return null;
  const end = idx + 1 < spans.length ? spans[idx + 1].start : source.length;
  return source.slice(spans[idx].start, end);
}

/** Like `handlerSource`, but throws a readable error when the handler is missing. */
export function requireHandlerSource(source: string, method: HttpMethod, label = "route"): string {
  const text = handlerSource(source, method);
  if (text === null) throw new Error(`${method} handler not found in ${label}`);
  return text;
}

/** Read a route file and return one handler's source (throws when missing). */
export function readHandlerSource(path: string, method: HttpMethod): string {
  return requireHandlerSource(readFileSync(path, "utf-8"), method, path);
}
