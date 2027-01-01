import { useLocale, useTranslations } from "next-intl";
import type { MatchSection } from "@/lib/match-format/sections";
import type { TimeControlType } from "@/generated/prisma/client";

/** A game's own format, as a cell of the match view or a stored row names it. */
export interface GameFormat {
  format?: TimeControlType | null;
  timeControl?: string | null;
  weight?: number | null;
}

/** "×2": only where a game counts other than 1. */
export function weightText(weight: number | null | undefined, locale: string): string {
  return weight == null || weight === 1 ? "" : `×${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(weight)}`;
}

/** The label of a game's format: "Rapid ×2", with its time control "Rapid 15+10 ×2"; "" in a match of one format. */
export function useGameFormat(): (game: GameFormat, withTime?: boolean) => string {
  const t = useTranslations("matchFormat");
  const locale = useLocale();
  return (game, withTime = false) =>
    game.format ? [t(game.format), withTime ? game.timeControl : null, weightText(game.weight, locale)].filter(Boolean).join(" ") : "";
}

/** "1 Rapid 15+10 ×2, 2 Blitz 3+2": the sections of a match in one line. */
export function useSectionsText(): (sections: readonly MatchSection[]) => string {
  const label = useGameFormat();
  return (sections) => sections.map((s) => `${s.games} ${label(s, true)}`).join(", ");
}
