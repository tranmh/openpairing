import sanitizeHtml from "sanitize-html";

export const MAX_DESCRIPTION_BYTES = 2_000_000;

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "h2",
    "h3",
    "h4",
    "p",
    "ul",
    "ol",
    "li",
    "strong",
    "em",
    "u",
    "s",
    "a",
    "blockquote",
    "pre",
    "code",
    "br",
    "hr",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    th: ["colspan", "rowspan"],
    td: ["colspan", "rowspan"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => {
      const next: Record<string, string> = { ...attribs };
      if (next.target) {
        next.rel = "noopener noreferrer";
      }
      return { tagName, attribs: next };
    },
  },
  selfClosing: ["br", "hr"],
  disallowedTagsMode: "discard",
};

export function sanitize(html: string): string {
  if (!html) return "";
  const cleaned = sanitizeHtml(html, OPTIONS);
  if (Buffer.byteLength(cleaned, "utf8") <= MAX_DESCRIPTION_BYTES) return cleaned;
  let truncated = cleaned;
  while (Buffer.byteLength(truncated, "utf8") > MAX_DESCRIPTION_BYTES) {
    const next = Math.max(0, Math.floor(truncated.length * 0.95) - 1);
    if (next === 0) {
      truncated = "";
      break;
    }
    truncated = truncated.slice(0, next);
  }
  return sanitizeHtml(truncated, OPTIONS);
}
