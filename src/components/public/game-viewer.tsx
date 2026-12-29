"use client";

import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FenDiagram } from "@/components/chess960/fen-diagram";
import { replayGame } from "@/lib/broadcast/replay";
import { formatClock } from "@/lib/broadcast/clock";

export interface GameViewerProps {
  pgn: string;
  whiteName: string;
  blackName: string;
  resultTag: string | null;
  status: "LIVE" | "FINISHED" | "UNMATCHED";
  whiteClockSec: number | null;
  blackClockSec: number | null;
}

/**
 * Replayable board: positions are derived from the PGN in the client via
 * chessops (`replayGame`). Keyboard ← → ↑/Home ↓/End navigate; the move
 * list doubles as direct navigation.
 */
export function GameViewer({
  pgn,
  whiteName,
  blackName,
  resultTag,
  status,
  whiteClockSec,
  blackClockSec,
}: GameViewerProps) {
  const t = useTranslations("broadcast");
  const replay = useMemo(() => replayGame(pgn), [pgn]);
  // ply = number of half-moves shown; -1 follows the live tip, so a poll
  // update appending moves keeps the viewer pinned only when it was there.
  const [ply, setPly] = useState(-1);

  const clamped = ply === -1 ? replay.plies.length : Math.min(ply, replay.plies.length);
  const current = clamped > 0 ? replay.plies[clamped - 1] : null;
  const fen = current?.fen ?? replay.startFen;

  const go = useCallback(
    (next: number) =>
      setPly(next >= replay.plies.length ? -1 : Math.max(0, next)),
    [replay.plies.length],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") go(clamped - 1);
    else if (e.key === "ArrowRight") go(clamped + 1);
    else if (e.key === "Home" || e.key === "ArrowUp") go(0);
    else if (e.key === "End" || e.key === "ArrowDown") go(replay.plies.length);
    else return;
    e.preventDefault();
  };

  return (
    <div
      className="grid gap-4 md:grid-cols-[minmax(0,480px)_minmax(200px,1fr)]"
      onKeyDown={onKeyDown}
      data-testid="broadcast-game-viewer"
    >
      <div className="space-y-2">
        <PlayerBar name={blackName} clockSec={blackClockSec} toMove={isToMove(fen, "b", status)} />
        <FenDiagram
          fen={fen}
          size="100%"
          className="h-auto w-full max-w-[480px]"
          highlightSquares={[current?.from, current?.to].filter((x): x is string => !!x)}
          ariaLabel={t("boardAria", { white: whiteName, black: blackName })}
        />
        <PlayerBar name={whiteName} clockSec={whiteClockSec} toMove={isToMove(fen, "w", status)} />

        <div className="flex items-center gap-1" role="group" aria-label={t("moveNavigation")}>
          <Button variant="outline" size="sm" aria-label={t("navFirst")} disabled={clamped === 0} onClick={() => go(0)}>
            <ChevronFirst aria-hidden className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" aria-label={t("navPrev")} disabled={clamped === 0} onClick={() => go(clamped - 1)}>
            <ChevronLeft aria-hidden className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("navNext")}
            disabled={clamped === replay.plies.length}
            onClick={() => go(clamped + 1)}
          >
            <ChevronRight aria-hidden className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("navLast")}
            disabled={clamped === replay.plies.length}
            onClick={() => go(replay.plies.length)}
          >
            <ChevronLast aria-hidden className="h-4 w-4" />
          </Button>
          <span
            className="ml-2 text-sm"
            style={{ color: "var(--bg-muted)" }}
            aria-live="polite"
          >
            {clamped}/{replay.plies.length}
            {resultTag ? ` · ${resultTag}` : ""}
          </span>
        </div>
      </div>

      <ol
        className="max-h-[480px] list-none overflow-y-auto rounded-md border p-2 text-sm"
        aria-label={t("moveList")}
      >
        {replay.plies.length === 0 && (
          <li style={{ color: "var(--bg-muted)" }}>{t("noMovesYet")}</li>
        )}
        {replay.plies.map((p, i) => (
          <li key={i} className="inline">
            {i % 2 === 0 && (
              <span className="ml-1" style={{ color: "var(--bg-muted)" }}>
                {Math.floor(i / 2) + 1}.
              </span>
            )}{" "}
            <button
              type="button"
              className="rounded px-1 font-mono focus-visible:outline focus-visible:outline-2"
              style={
                i + 1 === clamped
                  ? { background: "var(--bg-accent)", color: "var(--bg-inv)", fontWeight: 600 }
                  : undefined
              }
              aria-current={i + 1 === clamped ? "step" : undefined}
              onClick={() => go(i + 1)}
            >
              {p.san}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function isToMove(fen: string, color: "w" | "b", status: GameViewerProps["status"]): boolean {
  if (status !== "LIVE") return false;
  return fen.split(/\s+/)[1] === color;
}

function PlayerBar({
  name,
  clockSec,
  toMove,
}: {
  name: string;
  clockSec: number | null;
  toMove: boolean;
}) {
  return (
    <div className="flex max-w-[480px] items-center justify-between gap-2 text-sm">
      <span className={`truncate ${toMove ? "font-semibold" : ""}`}>{name}</span>
      <span className="font-mono tabular-nums" aria-hidden={clockSec === null}>
        {formatClock(clockSec)}
      </span>
    </div>
  );
}
