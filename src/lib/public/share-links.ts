/**
 * Pure share-URL / share-text builders for the player-profile share bar
 * (`src/components/profile/player-share-bar.tsx`). No DOM, no i18n — the
 * localized sentence around the rating comes from next-intl at the call site;
 * these functions only assemble URLs and language-neutral rating labels.
 */

import type { RatingListType } from "@/generated/prisma/client";

export type ShareRatingType = Extract<
  RatingListType,
  "DWZ" | "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ"
>;

export interface ShareRating {
  type: ShareRatingType;
  value: number;
}

const DWZ_FIRST: ShareRatingType[] = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
];
const FIDE_FIRST: ShareRatingType[] = [
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
  "DWZ",
];

/**
 * Pick the rating to headline in share text. DWZ-first by default (the profile
 * surface is DWZ-centric); pass `prefer: "FIDE"` for fide-keyed profiles.
 * Returns null when no usable (finite) rating exists.
 */
export function pickPrimaryShareRating(
  ratings: Partial<Record<RatingListType, number | null | undefined>>,
  prefer: "DWZ" | "FIDE" = "DWZ",
): ShareRating | null {
  const order = prefer === "FIDE" ? FIDE_FIRST : DWZ_FIRST;
  for (const type of order) {
    const value = ratings[type];
    if (typeof value === "number" && Number.isFinite(value)) {
      return { type, value };
    }
  }
  return null;
}

/** Language-neutral rating label, e.g. "DWZ 1874" / "Elo 2412" / "Elo Rapid 2388". */
export function ratingShareLabel(rating: ShareRating): string {
  const prefix =
    rating.type === "DWZ"
      ? "DWZ"
      : rating.type === "FIDE_STANDARD"
        ? "Elo"
        : rating.type === "FIDE_RAPID"
          ? "Elo Rapid"
          : "Elo Blitz";
  return `${prefix} ${rating.value}`;
}

/** Absolute public profile URL, e.g. https://openpairing.org/public/players/max-mustermann */
export function playerProfileUrl(origin: string, slugOrId: string): string {
  return `${origin.replace(/\/+$/, "")}/public/players/${encodeURIComponent(slugOrId)}`;
}

/** WhatsApp share deep link — text and URL travel together in one message. */
export function whatsappShareUrl(text: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
}

/** X (Twitter) web intent. */
export function xShareUrl(text: string, url: string): string {
  const params = new URLSearchParams({ text, url });
  return `https://twitter.com/intent/tweet?${params.toString()}`;
}
