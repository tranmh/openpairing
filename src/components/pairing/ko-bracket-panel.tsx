"use client";

import { useTranslations } from "next-intl";
import { BracketTree } from "@/components/knockout/bracket-tree";
import type { BracketView, MatchView } from "@/lib/knockout/match-view";

/** KnockoutView's bracket view (the tree itself: components/knockout/bracket-tree.tsx). `onSelect`: a click on a match. */
export function KoBracketPanel({
  bracket,
  tournamentId,
  onSelect,
  players,
}: {
  bracket: BracketView;
  tournamentId: string;
  /** The sides are players, not teams. */
  players: boolean;
  onSelect?: (match: MatchView) => void;
}) {
  const t = useTranslations("pairing");
  return (
    <div className="bg-form-card ko-panel" style={{ marginBottom: 0 }}>
      {bracket.sections.length === 0 && <p style={{ color: "var(--bg-muted)" }}>{t("noPairings")}</p>}
      <BracketTree bracket={bracket} tournamentId={tournamentId} onSelect={onSelect} players={players} />
    </div>
  );
}
