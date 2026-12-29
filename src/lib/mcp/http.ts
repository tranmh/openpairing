// Path + query helpers for MCP tools (docs/plans/mcp-full-surface.md B9).
// Every dynamic segment is percent-encoded so a tool argument can never
// smuggle "/", "..", "?" or "#" into the loopback path (callApi's
// assertSafeApiPath rejects those anyway; this keeps legitimate values such as
// slugs with spaces working).

export type PathParam = string | number;
export type QueryValue = string | number | boolean | string[] | null | undefined;

function encodeSegment(value: PathParam): string {
  const s = String(value);
  if (s.length === 0) throw new Error("apiPath: empty dynamic segment");
  return encodeURIComponent(s);
}

/**
 * Join path segments. Literal segments (strings starting with "/" or the
 * first segment) are kept as-is; every other segment is a dynamic value and
 * is percent-encoded.
 *
 *   apiPath("/api/tournaments", id, "rounds", n)        // n, id encoded
 *   apiPath("/api/tournaments", id, "/rounds", n)       // "/rounds" literal
 *
 * Plain string segments after the first are encoded too, which is harmless
 * for literal words ("rounds" encodes to itself).
 */
export function apiPath(base: string, ...segments: PathParam[]): string {
  let out = base.replace(/\/+$/, "");
  for (const seg of segments) {
    if (typeof seg === "string" && seg.startsWith("/")) {
      out += seg.replace(/\/+$/, "");
    } else {
      out += "/" + encodeSegment(seg);
    }
  }
  return out;
}

/**
 * Fill a catalogue path template: `fill("/api/tournaments/{id}/rounds/{n}", { id, n })`.
 * `params` may be the tool's whole `args` object; only the placeholders are
 * read, and each must be a non-empty string or a finite number. Throws on a
 * missing value (a tool bug, not user input: the input schema requires it).
 */
export function fill(template: string, params: Readonly<Record<string, unknown>>): string {
  return template.replace(/\{(\w+)\}/g, (_m, key: string) => {
    const v = params[key];
    if (typeof v === "number" && Number.isFinite(v)) return encodeSegment(v);
    if (typeof v === "string" && v.length > 0) return encodeSegment(v);
    throw new Error(`fill: missing value for {${key}} in ${template}`);
  });
}

/**
 * Build a callApi `query` object, dropping undefined/null (and empty arrays).
 * Booleans/numbers stay typed; callApi stringifies them.
 */
export function qs(
  obj: Record<string, QueryValue>,
): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}
