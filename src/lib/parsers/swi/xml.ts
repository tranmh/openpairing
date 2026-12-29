import { XMLParser, XMLValidator } from "fast-xml-parser";

/**
 * Shared XML-loading core for the SWI-XML dialect (see `types.ts` for the
 * format caveat). Both `parseSwiXml` (fatal on malformed XML, matching Go's
 * `importSWI` which returns an error on decode failure) and `previewSwiXml`
 * (non-fatal, matching Go's `previewSWI` which appends to `preview.Errors`
 * and returns) build on this.
 *
 * Throws when the document isn't well-formed XML or has no `<tournament>`
 * root — the one truly fatal condition, analogous to the Go decoder's
 * `Decode` error. Everything below the root (individual `<player>`/
 * `<pairing>` records) is validated separately and is never fatal.
 */
export function parseSwiRoot(xml: string): Record<string, unknown> {
  // Reject DOCTYPE / entity declarations outright (XXE / billion-laughs
  // guard), same defensive stance as src/lib/rating-lists/fide-parser.ts.
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) {
    throw new Error("SWI XML contains DOCTYPE/ENTITY declarations — refusing to parse");
  }

  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new Error(
      `SWI XML parse error: ${validation.err.msg} (line ${validation.err.line})`,
    );
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    isArray: (name) => name === "player" || name === "pairing",
    processEntities: false,
  });
  const parsed = parser.parse(xml) as Record<string, unknown>;

  const root = parsed.tournament as Record<string, unknown> | undefined;
  if (!root) {
    throw new Error("SWI XML: missing <tournament> root element");
  }
  return root;
}

/** Flatten a fast-xml-parser node's `@_`-prefixed attributes to plain
 *  string-keyed values. SWI's `<player>`/`<pairing>` elements are always
 *  self-closing (attributes only, no text/children), so this is exactly the
 *  full record. */
export function attrsOf(node: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith("@_")) {
      out[key.slice(2)] = value == null ? "" : String(value);
    }
  }
  return out;
}

export function arrayOf(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  if (value == null) return [];
  return [value as Record<string, unknown>];
}
