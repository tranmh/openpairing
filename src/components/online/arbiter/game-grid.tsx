"use client";

// The boards of one round: one card per game, by board number. Finished and
// aborted games stay in the grid so they can be opened and replayed later.

import { useTranslations } from "next-intl";
import type { ArbiterGame } from "./arbiter-logic";
import { GameCard } from "./game-card";

export interface GameGridProps {
  games: ArbiterGame[];
  offset: number;
  onOpen: (gameId: string) => void;
}

export function GameGrid({ games, offset, onOpen }: GameGridProps) {
  const t = useTranslations("online.arbiter");
  if (games.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="no-games">
        {t("noGames")}
      </p>
    );
  }
  return (
    <ul
      className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
      aria-label={t("gridLabel")}
      data-testid="game-grid"
    >
      {games.map((game) => (
        <GameCard key={game.id} game={game} offset={offset} onOpen={onOpen} />
      ))}
    </ul>
  );
}
