"use client";

// One board of the arbiter's grid: board number, both players with their
// ticking clocks (the running one emphasised), a small static board of the
// live position, the status, and the result once the game is over. The whole
// card opens the game's dialog.

import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { FenDiagram } from "@/components/chess960/fen-diagram";
import type { Seat } from "@/lib/online/types";
import { formatClockMs, resultLabel, TERMINATION_KEYS } from "../online-logic";
import { useTickingClock } from "../use-ticking-clock";
import { awaitsSettle, livePosition, STATUS_KEYS, type ArbiterGame } from "./arbiter-logic";

const STATUS_CLASS: Record<ArbiterGame["status"], string> = {
  ACTIVE: "bg-green-700 text-white",
  PAUSED: "bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-50",
  FINISHED: "bg-muted text-foreground",
  ABORTED: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100",
};

export interface GameCardProps {
  game: ArbiterGame;
  offset: number;
  onOpen: (gameId: string) => void;
}

export function GameCard({ game, offset, onOpen }: GameCardProps) {
  const t = useTranslations("online.arbiter");
  const tp = useTranslations("online.play");
  const clocks = useTickingClock(game, offset);
  const position = livePosition(game);
  const over = game.status === "FINISHED" || game.status === "ABORTED";
  const unsettled = awaitsSettle(game);

  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={() => onOpen(game.id)}
        className="flex w-full min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-start transition-colors hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none"
        aria-label={t("openGame", { board: game.boardNumber, white: game.white, black: game.black })}
        data-testid={`game-card-${game.id}`}
        data-status={game.status}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-sm font-semibold">{t("board", { board: game.boardNumber })}</span>
          <span className="flex items-center gap-1">
            {unsettled && (
              <span title={t("notSettled")} className="text-amber-700 dark:text-amber-400" data-testid="not-settled">
                <AlertTriangle aria-hidden className="h-4 w-4" />
                <span className="sr-only">{t("notSettled")}</span>
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[game.status]}`}
              data-testid="game-status-badge"
            >
              {t(STATUS_KEYS[game.status])}
            </span>
          </span>
        </div>

        <PlayerLine seat="BLACK" name={game.black} ms={clocks.black} running={clocks.running === "BLACK"} />
        <div className="mx-auto w-full max-w-[200px]">
          <FenDiagram
            fen={position.fen}
            size="100%"
            className="block h-auto w-full"
            highlightSquares={position.lastMove}
            ariaLabel={t("boardDiagram", { white: game.white, black: game.black })}
          />
        </div>
        <PlayerLine seat="WHITE" name={game.white} ms={clocks.white} running={clocks.running === "WHITE"} />

        {over && (
          <p className="text-xs" data-testid="game-result">
            {game.status === "FINISHED" && <span className="font-semibold">{resultLabel(game.result)}</span>}
            {game.termination && (
              <>
                {game.status === "FINISHED" ? " · " : ""}
                {tp(TERMINATION_KEYS[game.termination])}
              </>
            )}
          </p>
        )}
      </button>
    </li>
  );
}

function PlayerLine({ seat, name, ms, running }: { seat: Seat; name: string; ms: number; running: boolean }) {
  const t = useTranslations("online.arbiter");
  return (
    <span className="flex w-full min-w-0 items-center justify-between gap-2" data-running={running || undefined}>
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className={`inline-block h-3 w-3 shrink-0 rounded-sm border ${seat === "WHITE" ? "bg-white" : "bg-neutral-900"}`}
        />
        <span className={`truncate text-sm ${running ? "font-semibold" : ""}`}>{name}</span>
      </span>
      <span
        role="timer"
        aria-label={t("clockOf", { name })}
        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-sm tabular-nums ${
          running ? (ms < 10_000 ? "bg-red-700 text-white" : "bg-foreground text-background") : "bg-muted"
        }`}
        dir="ltr"
      >
        {formatClockMs(ms)}
      </span>
    </span>
  );
}
