import { parsePlayerProfileKey } from "@/lib/profile/key";
import type { RatingListType } from "@/generated/prisma/client";

/**
 * shields.io-style embeddable rating badge — a pure SVG string builder.
 *
 * Clubs paste the resulting `<img>` into their own website or a forum
 * signature, which means the output must be:
 *   - **self-contained** — no external fonts, CSS or images (an `<img src>`
 *     document loads nothing else, and hotlink-blocking CSPs would kill it);
 *   - **safe** — every piece of player-controlled text (names carry umlauts,
 *     apostrophes, `&`, and occasionally injected markup) is XML-escaped, and
 *     control / bidi-override characters are stripped;
 *   - **correctly sized without a text-measuring engine** — SVG has no layout
 *     pass we can query server-side, so segment widths come from a per-glyph
 *     advance-width table for Verdana (the same trick shields.io uses).
 *
 * Layout: `[ player name ][ DWZ 1874 ][ ▲12 ]` — dark / brand green / trend.
 * The trend segment is dropped when the 12-month delta is unknown.
 */

export type BadgeStyle = "flat" | "flat-square";

export interface PlayerBadgeInput {
  /** Player display name — untrusted, escaped and truncated by this builder. */
  name: string;
  /** Short rating-type label, e.g. "DWZ" / "Elo" / "Rapid" / "Blitz". */
  ratingLabel: string;
  /** Current rating; null (or 0, the imported placeholder) renders as "–". */
  rating: number | null;
  /** Change vs. ~12 months ago. null/undefined → no trend segment. */
  delta?: number | null;
  /** Visual style. Default "flat" (rounded + gloss), like shields.io. */
  style?: BadgeStyle;
}

/** Badge height in px — fixed, so embedders can hardcode `height="20"`. */
export const BADGE_HEIGHT = 20;

/** Rendered-text width budget for the name segment before truncation kicks in. */
export const MAX_NAME_TEXT_WIDTH = 130;

const FONT_SIZE = 11;
const FONT_FAMILY = "Verdana,DejaVu Sans,Geneva,sans-serif";
/** Horizontal padding on each side of every text run. */
const H_PADDING = 6;
const TEXT_BASELINE = 14;
const ELLIPSIS = "…";
/** En dash — "this player has no rating of that type". */
const MISSING_RATING = "–";
const ARROW_UP = "▲";
const ARROW_DOWN = "▼";
const PLUS_MINUS = "±";

/**
 * Segment colours. The value segment uses the site's board-green brand accent
 * (`--bg-accent` in globals.css). All four backgrounds clear WCAG AA (≥ 4.5:1)
 * against white text: label 10.2:1, value 8.0:1, up 5.1:1, down 5.6:1.
 */
export const BADGE_COLORS = {
  label: "#414141",
  value: "#2e5a3a",
  trendUp: "#2e7d32",
  trendDown: "#c62828",
  trendFlat: "#5b6472",
  text: "#ffffff",
  shadow: "#010101",
} as const;

/** Query-param values the badge route accepts for `type`. */
export type BadgeRatingParam = "dwz" | "elo" | "rapid" | "blitz";

/** `type` param → rating-list type to read + the label printed on the badge. */
export const BADGE_RATING_TYPES: Record<
  BadgeRatingParam,
  { listType: RatingListType; label: string }
> = {
  dwz: { listType: "DWZ", label: "DWZ" },
  elo: { listType: "FIDE_STANDARD", label: "Elo" },
  rapid: { listType: "FIDE_RAPID", label: "Rapid" },
  blitz: { listType: "FIDE_BLITZ", label: "Blitz" },
};

/**
 * Verdana advance widths in 1/1000 em, i.e. the same units a font file uses.
 * Only the glyphs that actually show up in names + our own labels are listed;
 * everything else falls back through {@link glyphUnits}.
 */
const GLYPH_UNITS: Record<string, number> = {
  " ": 353,
  "!": 411,
  '"': 468,
  "#": 818,
  $: 636,
  "%": 1000,
  "&": 800,
  "'": 275,
  "(": 454,
  ")": 454,
  "*": 500,
  "+": 818,
  ",": 318,
  "-": 415,
  ".": 318,
  "/": 454,
  "0": 636,
  "1": 636,
  "2": 636,
  "3": 636,
  "4": 636,
  "5": 636,
  "6": 636,
  "7": 636,
  "8": 636,
  "9": 636,
  ":": 337,
  ";": 337,
  "<": 818,
  "=": 818,
  ">": 818,
  "?": 545,
  "@": 1000,
  A: 684,
  B: 686,
  C: 698,
  D: 770,
  E: 632,
  F: 575,
  G: 775,
  H: 751,
  I: 421,
  J: 455,
  K: 693,
  L: 557,
  M: 843,
  N: 748,
  O: 787,
  P: 603,
  Q: 787,
  R: 695,
  S: 635,
  T: 611,
  U: 732,
  V: 684,
  W: 989,
  X: 685,
  Y: 611,
  Z: 685,
  "[": 454,
  "\\": 454,
  "]": 454,
  "^": 818,
  _: 500,
  "`": 500,
  a: 601,
  b: 623,
  c: 521,
  d: 623,
  e: 596,
  f: 352,
  g: 623,
  h: 632,
  i: 274,
  j: 344,
  k: 591,
  l: 274,
  m: 972,
  n: 632,
  o: 606,
  p: 623,
  q: 623,
  r: 427,
  s: 521,
  t: 394,
  u: 632,
  v: 591,
  w: 818,
  x: 591,
  y: 591,
  z: 525,
  "{": 454,
  "|": 454,
  "}": 454,
  "~": 818,
  [ELLIPSIS]: 1000,
  [MISSING_RATING]: 636,
  [ARROW_UP]: 1000,
  [ARROW_DOWN]: 1000,
  [PLUS_MINUS]: 838,
  "—": 1000, // em dash — common in our own alt text
};

/** Average advance for an unlisted Latin-ish letter (≈ lowercase mean). */
const DEFAULT_LATIN_UNITS = 620;
/** Ideographs / full-width forms are ~1 em, and often more. */
const FULL_WIDTH_UNITS = 1100;

function isFullWidth(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) || // Hangul Jamo
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf) || // CJK radicals … Yi
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) || // Hangul syllables
    (codePoint >= 0xf900 && codePoint <= 0xfaff) || // CJK compatibility
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) || // CJK punctuation forms
    (codePoint >= 0xff00 && codePoint <= 0xff60) || // full-width forms
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd) // CJK extensions B+
  );
}

/**
 * Advance width of one code point in 1/1000 em. Accented Latin letters are
 * charged like their unaccented base (NFD strips the combining mark), which
 * keeps "Müller" the same width as "Muller" instead of over-reserving.
 */
function glyphUnits(char: string): number {
  const direct = GLYPH_UNITS[char];
  if (direct !== undefined) return direct;

  const codePoint = char.codePointAt(0) ?? 0;
  if (isFullWidth(codePoint)) return FULL_WIDTH_UNITS;

  const base = char.normalize("NFD").replace(/\p{M}/gu, "");
  const baseUnits = base.length === 1 ? GLYPH_UNITS[base] : undefined;
  return baseUnits ?? DEFAULT_LATIN_UNITS;
}

/**
 * Approximate the rendered width (px) of `text` at `fontSize` in Verdana.
 * Additive per code point, so it is strictly monotonic in the text length —
 * appending characters can never shrink a segment.
 */
export function approximateTextWidth(text: string, fontSize = FONT_SIZE): number {
  let units = 0;
  for (const char of text) units += glyphUnits(char);
  return (units * fontSize) / 1000;
}

/**
 * Shorten `text` so it fits `maxWidth` px, appending an ellipsis when it had to
 * cut. Splits on code points, so surrogate pairs (and therefore the XML) stay
 * intact. Degrades to a lone ellipsis when not even one character fits.
 */
export function truncateToWidth(
  text: string,
  maxWidth: number,
  fontSize = FONT_SIZE,
): string {
  if (approximateTextWidth(text, fontSize) <= maxWidth) return text;

  const ellipsisWidth = approximateTextWidth(ELLIPSIS, fontSize);
  let kept = "";
  let width = 0;
  for (const char of text) {
    const charWidth = (glyphUnits(char) * fontSize) / 1000;
    if (width + charWidth + ellipsisWidth > maxWidth) break;
    kept += char;
    width += charWidth;
  }
  return `${kept.trimEnd()}${ELLIPSIS}`;
}

/** XML-escape every character that could terminate a text node or attribute. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Normalise untrusted text for a single-line SVG label: drop characters XML
 * forbids (C0/C1 controls) plus zero-width and bidi-override characters (which
 * could visually reorder the badge), then collapse whitespace.
 */
function sanitizeText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

interface Trend {
  text: string;
  color: string;
  /** Sign-carrying form for the accessible name. */
  accessible: string;
}

/**
 * Trend chip for a 12-month delta: "▲12" green / "▼8" red / "±0" grey.
 * Returns null when the delta is unknown or not a finite number — the badge
 * then has no third segment at all.
 */
export function formatTrend(delta: number | null | undefined): Trend | null {
  if (delta == null || !Number.isFinite(delta)) return null;
  const rounded = Math.round(delta);
  if (rounded > 0) {
    return {
      text: `${ARROW_UP}${rounded}`,
      color: BADGE_COLORS.trendUp,
      accessible: `+${rounded}`,
    };
  }
  if (rounded < 0) {
    return {
      text: `${ARROW_DOWN}${Math.abs(rounded)}`,
      color: BADGE_COLORS.trendDown,
      accessible: `${rounded}`,
    };
  }
  return {
    text: `${PLUS_MINUS}0`,
    color: BADGE_COLORS.trendFlat,
    accessible: `${PLUS_MINUS}0`,
  };
}

interface Segment {
  /** Escaped, render-ready text. */
  text: string;
  x: number;
  width: number;
  color: string;
}

/**
 * One text run. `textLength` pins the run to the width we reserved for it —
 * essential because the viewer's machine may not have Verdana: on Linux the
 * DejaVu Sans fallback is noticeably wider and the run would otherwise spill
 * out of its coloured segment. With `lengthAdjust="spacingAndGlyphs"` the
 * renderer squeezes (or, for an over-estimated glyph, spreads) the run instead.
 */
function renderSegmentText(segment: Segment, withShadow: boolean): string {
  const center = round1(segment.x + segment.width / 2);
  const textLength = round1(Math.max(segment.width - 2 * H_PADDING, 1));
  const fit = `textLength="${textLength}" lengthAdjust="spacingAndGlyphs"`;
  const shadow = withShadow
    ? `<text x="${center}" y="${TEXT_BASELINE + 1}" ${fit} fill="${BADGE_COLORS.shadow}" fill-opacity=".3">${segment.text}</text>`
    : "";
  return `${shadow}<text x="${center}" y="${TEXT_BASELINE}" ${fit}>${segment.text}</text>`;
}

/**
 * Build the badge SVG. Deterministic: identical input always yields byte-identical
 * output, so upstream caches (and the route's `s-maxage`) behave predictably.
 */
export function buildPlayerBadgeSvg(input: PlayerBadgeInput): string {
  const style: BadgeStyle = input.style ?? "flat";
  const isFlat = style === "flat";

  const fullName = sanitizeText(input.name) || "?";
  const displayName = truncateToWidth(fullName, MAX_NAME_TEXT_WIDTH);
  const label = sanitizeText(input.ratingLabel);

  // A rating of 0 is the imported placeholder for "no rating on this list".
  const hasRating = input.rating != null && Number.isFinite(input.rating) && input.rating > 0;
  const ratingText = hasRating ? String(Math.round(input.rating as number)) : MISSING_RATING;
  const valueText = label ? `${label} ${ratingText}` : ratingText;

  // Without a rating there is nothing for a delta to be relative to.
  const trend = hasRating ? formatTrend(input.delta) : null;

  const nameWidth = round1(approximateTextWidth(displayName) + 2 * H_PADDING);
  const valueWidth = round1(approximateTextWidth(valueText) + 2 * H_PADDING);
  const trendWidth = trend
    ? round1(approximateTextWidth(trend.text) + 2 * H_PADDING)
    : 0;
  const totalWidth = round1(nameWidth + valueWidth + trendWidth);

  const segments: Segment[] = [
    { text: escapeXml(displayName), x: 0, width: nameWidth, color: BADGE_COLORS.label },
    { text: escapeXml(valueText), x: nameWidth, width: valueWidth, color: BADGE_COLORS.value },
  ];
  if (trend) {
    segments.push({
      text: escapeXml(trend.text),
      x: round1(nameWidth + valueWidth),
      width: trendWidth,
      color: trend.color,
    });
  }

  // Accessible name repeats the FULL (untruncated) name — screen readers should
  // not inherit the visual ellipsis.
  const accessibleName = escapeXml(
    `${fullName}: ${valueText}${trend ? ` (${trend.accessible})` : ""}`,
  );

  const rects = segments
    .map(
      (segment) =>
        `<rect x="${segment.x}" width="${segment.width}" height="${BADGE_HEIGHT}" fill="${segment.color}"/>`,
    )
    .join("");

  const gloss = isFlat
    ? `<rect width="${totalWidth}" height="${BADGE_HEIGHT}" fill="url(#pb-gloss)"/>`
    : "";

  const defs = isFlat
    ? `<linearGradient id="pb-gloss" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>` +
      `<clipPath id="pb-clip"><rect width="${totalWidth}" height="${BADGE_HEIGHT}" rx="3" fill="#fff"/></clipPath>`
    : "";

  const texts =
    `<g fill="${BADGE_COLORS.text}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="${FONT_SIZE}">` +
    segments.map((segment) => renderSegmentText(segment, isFlat)).join("") +
    `</g>`;

  // The clip path covers the text too, so nothing can ever paint outside the
  // badge's rounded box — however wrong a font fallback makes our estimates.
  const body = isFlat
    ? `<g clip-path="url(#pb-clip)">${rects}${gloss}${texts}</g>`
    : `<g>${rects}${texts}</g>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${BADGE_HEIGHT}" ` +
    `viewBox="0 0 ${totalWidth} ${BADGE_HEIGHT}" role="img" aria-label="${accessibleName}">` +
    `<title>${accessibleName}</title>` +
    (defs ? `<defs>${defs}</defs>` : "") +
    body +
    `</svg>`
  );
}

/**
 * The `?type=` query param when the caller stated one, else null. Split out of
 * {@link parseBadgeRatingParam} so the badge loader can tell "the visitor asked
 * for Elo" apart from "nobody asked" — only the latter may be re-derived from
 * the *resolved* profile key.
 */
export function explicitBadgeRatingParam(
  raw: string | null | undefined,
): BadgeRatingParam | null {
  const normalized = raw?.trim().toLowerCase();
  if (normalized && Object.hasOwn(BADGE_RATING_TYPES, normalized)) {
    return normalized as BadgeRatingParam;
  }
  return null;
}

/**
 * The rating a visitor most likely means for an identity: Elo for a FIDE-id
 * key, DWZ for everything else (a DSB key, and the safe default for a key we
 * cannot parse at all).
 */
export function defaultBadgeRatingParam(slugOrKey: string): BadgeRatingParam {
  return parsePlayerProfileKey(slugOrKey)?.type === "fide" ? "elo" : "dwz";
}

/**
 * Resolve the `?type=` query param against a slug. Unknown / missing values
 * fall back to {@link defaultBadgeRatingParam}. Note this can only ever see the
 * URL segment — for a canonical profile whose publicSlug is a vanity string the
 * loader re-derives the default from the resolved profileKey instead.
 */
export function parseBadgeRatingParam(
  raw: string | null | undefined,
  slugOrKey: string,
): BadgeRatingParam {
  return explicitBadgeRatingParam(raw) ?? defaultBadgeRatingParam(slugOrKey);
}

/** Resolve the `?trend=` query param — on unless explicitly switched off. */
export function parseBadgeTrendParam(raw: string | null | undefined): boolean {
  const normalized = raw?.trim().toLowerCase();
  return !(normalized === "0" || normalized === "false" || normalized === "no");
}
