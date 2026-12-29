"use client";

import { Tag } from "@/components/board-grid/tag";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

interface BracketMatch {
  /** Unique in the round (`buildBracketMatches`); the slot number when absent. */
  key?: string;
  slotNumber: number;
  player1: { id: string; name: string; seed: number } | null;
  player2: { id: string; name: string; seed: number } | null;
  score1: number | null;
  score2: number | null;
  winnerId: string | null;
  status: "pending" | "in_progress" | "completed";
  /** A matched broadcast game is currently live for this match. */
  live?: boolean;
}

interface BracketRound {
  label: string;
  matches: BracketMatch[];
}

interface BracketTreeProps {
  rounds: BracketRound[];
  bracketType?: string;
}

export function BracketTree({ rounds, bracketType }: BracketTreeProps) {
  const tk = useTranslations("knockout");
  if (rounds.length === 0) {
    return <p className="text-muted-foreground text-sm">{tk("noBracketData")}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <div
        className="flex gap-6 min-w-max p-4"
        style={{ alignItems: "center" }}
      >
        {rounds.map((round, roundIdx) => (
          <div key={roundIdx} className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-muted-foreground text-center mb-2">
              {round.label}
            </h3>
            <div
              className="flex flex-col justify-around"
              style={{
                gap: `${Math.pow(2, roundIdx) * 1.5 - 1}rem`,
                paddingTop: `${(Math.pow(2, roundIdx) - 1) * 0.75}rem`,
              }}
            >
              {round.matches.map((match) => (
                <MatchCard key={match.key ?? match.slotNumber} match={match} />
              ))}
            </div>
          </div>
        ))}
      </div>
      {bracketType && bracketType !== "WINNER" && (() => {
        const label =
          bracketType === "LOSER"
            ? tk("bracketLabel.losers")
            : bracketType === "GRAND_FINAL"
              ? tk("bracketLabel.grandFinal")
              : null;
        return label === null ? null : (
          <div className="text-xs text-muted-foreground text-center mt-2">
            {label}
          </div>
        );
      })()}
    </div>
  );
}

function MatchCard({ match }: { match: BracketMatch }) {
  return (
    <div className="border rounded-md w-56 overflow-hidden shadow-sm relative">
      {match.live && (
        <span className="absolute right-1 top-1">
          <Tag variant="live" dot>
            LIVE
          </Tag>
        </span>
      )}
      <PlayerRow
        player={match.player1}
        score={match.score1}
        isWinner={match.winnerId !== null && match.player1?.id === match.winnerId}
        status={match.status}
      />
      <div className="border-t" />
      <PlayerRow
        player={match.player2}
        score={match.score2}
        isWinner={match.winnerId !== null && match.player2?.id === match.winnerId}
        status={match.status}
      />
    </div>
  );
}

function PlayerRow({
  player,
  score,
  isWinner,
  status,
}: {
  player: { id: string; name: string; seed: number } | null;
  score: number | null;
  isWinner: boolean;
  status: string;
}) {
  if (!player) {
    return (
      <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground bg-muted/30">
        <span>BYE</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-between px-3 py-2 text-sm",
        isWinner && "bg-green-50 dark:bg-green-950/20 font-medium",
        status === "completed" && !isWinner && "text-muted-foreground"
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-xs text-muted-foreground w-4 shrink-0">
          {player.seed > 0 ? player.seed : ""}
        </span>
        <span className="truncate">{player.name}</span>
      </div>
      {score !== null && (
        <span className="font-mono text-xs ml-2 shrink-0">
          {score % 1 === 0 ? score : score.toFixed(1)}
        </span>
      )}
    </div>
  );
}
