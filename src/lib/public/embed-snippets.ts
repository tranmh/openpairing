import { parsePlayerProfileKey } from "@/lib/profile/key";
import { BADGE_HEIGHT, type BadgeRatingParam } from "@/lib/public/player-badge";

/**
 * Copy-paste embed snippets for the live rating badge — pure string builders.
 *
 * Three target surfaces, three escaping regimes:
 *   - **HTML** (club websites, CMS blocks): attribute-escaped, `&` → `&amp;`
 *     so a query string does not produce invalid markup.
 *   - **Markdown** (GitHub, Discord, forums, README files): `[`/`]` in the alt
 *     text escaped, URLs percent-encoded (spaces and parentheses would end the
 *     link target early).
 *   - **BBCode** (phpBB / Schachfeld-style forum signatures): BBCode has *no*
 *     escape mechanism, so brackets in URLs must be percent-encoded away.
 *
 * All three point `<img>` at the badge and wrap it in a link to the public
 * profile — the permanent backlink this feature exists for. Deliberately no
 * `rel="nofollow"`.
 */

export interface EmbedSnippetInput {
  /** Absolute badge URL (…/badge.svg[?type=…&trend=0]). */
  badgeUrl: string;
  /** Absolute public profile URL the badge links to. */
  profileUrl: string;
  /** Alt text / accessible name, e.g. "Mustermann, Max — DWZ 1874". */
  altText: string;
}

export interface EmbedSnippets {
  html: string;
  markdown: string;
  bbcode: string;
}

/** Escape for an HTML attribute value or text node. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Percent-encode the characters that break a Markdown/BBCode link target,
 * without double-encoding an already-encoded URL (`encodeURI` leaves `%`,
 * `&`, `?` and `=` alone). Parentheses and brackets are encoded explicitly
 * because `encodeURI` keeps them but both markup languages treat them as
 * delimiters.
 */
function encodeUrlForMarkup(url: string): string {
  return encodeURI(url)
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\[/g, "%5B")
    .replace(/\]/g, "%5D");
}

/** Escape the Markdown metacharacters that can terminate an image alt text. */
function escapeMarkdownAlt(text: string): string {
  return text.replace(/([[\]\\])/g, "\\$1");
}

/** `<a href=profile><img src=badge …></a>` — one line, paste-anywhere. */
export function buildHtmlSnippet({
  badgeUrl,
  profileUrl,
  altText,
}: EmbedSnippetInput): string {
  return (
    `<a href="${escapeHtml(profileUrl)}">` +
    `<img src="${escapeHtml(badgeUrl)}" alt="${escapeHtml(altText)}" ` +
    `height="${BADGE_HEIGHT}" loading="lazy" decoding="async">` +
    `</a>`
  );
}

/** `[![alt](badge)](profile)` */
export function buildMarkdownSnippet({
  badgeUrl,
  profileUrl,
  altText,
}: EmbedSnippetInput): string {
  return `[![${escapeMarkdownAlt(altText)}](${encodeUrlForMarkup(badgeUrl)})](${encodeUrlForMarkup(profileUrl)})`;
}

/** `[url=profile][img]badge[/img][/url]` — BBCode `[img]` carries no alt text. */
export function buildBbcodeSnippet({
  badgeUrl,
  profileUrl,
}: EmbedSnippetInput): string {
  return `[url=${encodeUrlForMarkup(profileUrl)}][img]${encodeUrlForMarkup(badgeUrl)}[/img][/url]`;
}

/** All three snippets at once — what the embed UI renders. */
export function buildEmbedSnippets(input: EmbedSnippetInput): EmbedSnippets {
  return {
    html: buildHtmlSnippet(input),
    markdown: buildMarkdownSnippet(input),
    bbcode: buildBbcodeSnippet(input),
  };
}

/** Strip a trailing slash so `${base}/path` never doubles up. */
function normalizeBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export interface BadgeUrlInput {
  /** Absolute origin, e.g. from `getServerBaseUrl()`. */
  baseUrl: string;
  /** Public slug or profile key of the player. */
  slugOrId: string;
  /** Rating type; omitted → the route's identity-based default. */
  type?: BadgeRatingParam;
  /** Trend segment; omitted or true → default (on), so no query param. */
  trend?: boolean;
}

/**
 * Absolute badge URL. Only non-default params are appended, so the common case
 * stays a clean, cache-friendly path with no query string at all.
 */
export function buildBadgeUrl({
  baseUrl,
  slugOrId,
  type,
  trend,
}: BadgeUrlInput): string {
  const params: string[] = [];
  if (type) params.push(`type=${type}`);
  if (trend === false) params.push("trend=0");
  const query = params.length > 0 ? `?${params.join("&")}` : "";
  return `${normalizeBase(baseUrl)}/api/public/players/${encodeURIComponent(slugOrId)}/badge.svg${query}`;
}

/**
 * Rewrite an existing absolute badge URL for the options a visitor picked in
 * the embed panel. Default values are expressed by *removing* the param, so the
 * common URL stays the canonical, cache-friendly one. Malformed input is handed
 * back untouched (the UI must not blow up on a bad prop).
 */
export function applyBadgeUrlOptions(
  badgeUrl: string,
  { type, trend }: { type?: BadgeRatingParam | "auto"; trend?: boolean } = {},
): string {
  let url: URL;
  try {
    url = new URL(badgeUrl);
  } catch {
    return badgeUrl;
  }
  if (type === undefined || type === "auto") url.searchParams.delete("type");
  else url.searchParams.set("type", type);
  if (trend === false) url.searchParams.set("trend", "0");
  else url.searchParams.delete("trend");
  return url.toString();
}

/** Absolute public profile URL — the backlink target. */
export function buildProfileUrl({
  baseUrl,
  slugOrId,
}: {
  baseUrl: string;
  slugOrId: string;
}): string {
  return `${normalizeBase(baseUrl)}/public/players/${encodeURIComponent(slugOrId)}`;
}

/** Current ratings keyed by rating-list type, as the profile page resolves them. */
export interface EmbedRatings {
  DWZ?: number | null;
  FIDE_STANDARD?: number | null;
  FIDE_RAPID?: number | null;
  FIDE_BLITZ?: number | null;
}

const EMBED_TYPE_ORDER = [
  ["dwz", "DWZ"],
  ["elo", "FIDE_STANDARD"],
  ["rapid", "FIDE_RAPID"],
  ["blitz", "FIDE_BLITZ"],
] as const satisfies readonly (readonly [BadgeRatingParam, keyof EmbedRatings])[];

/**
 * Which rating types the embed panel's picker should offer: exactly the ones
 * this player actually has, so no choice can produce a badge that renders "–".
 * Returns undefined when we know of no rating at all — the panel then offers
 * all four rather than an empty picker (the badge route's own identity default
 * still picks something sensible).
 */
export function badgeTypesForRatings(
  ratings: EmbedRatings,
): BadgeRatingParam[] | undefined {
  const present = EMBED_TYPE_ORDER.filter(
    ([, key]) => ratings[key] != null,
  ).map(([param]) => param);
  return present.length > 0 ? present : undefined;
}

/**
 * Whether a profile key can back an embeddable badge at all. An `email-…` key
 * is a hashed mailbox with no rating-list identity, so `…/badge.svg` 404s for
 * it — offering a copy-paste snippet that renders a broken image is worse than
 * showing no panel. Every other kind (fide / dsb / nat, and a vanity publicSlug
 * that resolves to one of them) does get a badge, with "–" at worst.
 */
export function canEmbedBadge(profileKey: string): boolean {
  return parsePlayerProfileKey(profileKey)?.type !== "email";
}
