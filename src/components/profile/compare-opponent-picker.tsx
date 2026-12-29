"use client";

import { PlayerLookup, type MergedEntry } from "@/components/clubs/player-lookup";
import { publicProfileKey } from "@/lib/profile/profile-link";

interface Props {
  /** Which compare slot a picked player fills. */
  pick: "a" | "b";
  /** Already-fixed slugs to carry along in the target URL. */
  aSlug?: string;
  bSlug?: string;
  autoFocus?: boolean;
}

/**
 * Opponent picker for `/public/players/compare`: the shared PlayerLookup
 * search, with result rows linking into the compare page (filling the `pick`
 * slot) instead of the player's profile. Client wrapper because the link
 * builder is a function and can't cross the RSC boundary as a prop.
 */
export function CompareOpponentPicker({ pick, aSlug, bSlug, autoFocus = true }: Props) {
  const linkFor = (entry: MergedEntry): string | null => {
    const key = publicProfileKey(entry);
    if (!key) return null;
    const a = pick === "a" ? key : aSlug;
    const b = pick === "b" ? key : bSlug;
    const params = new URLSearchParams();
    if (a) params.set("a", a);
    if (b) params.set("b", b);
    return `/public/players/compare?${params.toString()}`;
  };
  return <PlayerLookup linkFor={linkFor} autoFocus={autoFocus} />;
}
