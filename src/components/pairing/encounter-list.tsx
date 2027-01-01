"use client";

import { ArrowLeftRight } from "lucide-react";
import { Tag } from "@/components/board-grid/tag";
import { Chess960SpChip } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import type { EncounterConfig } from "@/lib/encounter/config";
import { encounterMatchView } from "@/lib/encounter/match-view";
import { isLockingOnlineGame } from "@/lib/pairing/locked-games";
import { fromSideA, KoMatchList } from "./ko-match-list";
import { getDisplayRating, type PairingData } from "./pairing-types";
import { ScoreBefore } from "./score-before";

/**
 * A Swiss round of encounters (docs/plans/swiss-encounters.md): the same
 * blocks as a knockout match, one line per single game.
 */
export function EncounterList({
  pairings,
  config,
  status,
  sortingDisplay,
  readOnly = false,
  scoresBefore,
  labels,
  chess960Game,
  onResultChange,
  onSwapColors,
  onMoveBoard,
}: {
  pairings: PairingData[];
  config: EncounterConfig;
  status: string;
  sortingDisplay: string;
  readOnly?: boolean;
  scoresBefore?: Record<string, number>;
  labels: { swapColors: string; scoreBefore: string };
  chess960Game?: { tournamentId: string; roundNumber: number; onUpdated: () => void } | null;
  /** `cellId` addresses the single game (`encounterCellId`), the result reads from the left. */
  onResultChange: (cellId: string, result: string) => void;
  onSwapColors?: (pairingId: string) => void;
  onMoveBoard?: (pairingId: string, board: number) => unknown;
}) {
  const completed = status === "COMPLETED";
  const nameNotes = Object.fromEntries(
    pairings.flatMap((p) => [p.whitePlayer, ...(p.blackPlayer ? [p.blackPlayer] : [])]).map((player) => [
      player.id,
      <span key={player.id} className="ko-block-rating">
        ({getDisplayRating(player, sortingDisplay)})
        <ScoreBefore score={scoresBefore?.[player.id]} label={labels.scoreBefore} />
      </span>,
    ]),
  );
  const boardNotes = Object.fromEntries(
    pairings.filter((p) => p.blackPlayer !== null).map((p) => [
      p.id,
      <span key={p.id} className="ko-block-tools">
        {chess960Game && p.chess960Sp != null && (
          <>
            <Chess960SpChip sp={p.chess960Sp} />
            {!completed && !readOnly && (
              <PositionOverrideDialog
                tournamentId={chess960Game.tournamentId}
                roundNumber={chess960Game.roundNumber}
                pairingId={p.id}
                currentSp={p.chess960Sp}
                onUpdated={chess960Game.onUpdated}
              />
            )}
          </>
        )}
        {p.broadcastGame?.status === "LIVE" && <Tag variant="live" dot>LIVE</Tag>}
        {onSwapColors && !completed && !isLockingOnlineGame(p.onlineGame) && (
          <button
            type="button"
            className="bg-btn ghost sm print:hidden"
            aria-label={labels.swapColors}
            title={labels.swapColors}
            onClick={() => onSwapColors(p.id)}
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </span>,
    ]),
  );
  const matches = pairings.map((p) => encounterMatchView(p, 0, config));
  const aIsWhite = new Map(matches.flatMap((m) => m.cells.map((c) => [c.pairingId, c.aIsWhite])));
  return (
    <KoMatchList
      matches={matches}
      roundStatus={() => status}
      drawsAllowed={config.drawsAllowed}
      nameNotes={nameNotes}
      boardNotes={boardNotes}
      actions={
        readOnly
          ? undefined
          : {
              // The list hands over White : Black, an encounter stores every game from the left.
              enterResult: (_round, cellId, result) => onResultChange(cellId, fromSideA(result, aIsWhite.get(cellId) ?? true)),
              moveBoard: onMoveBoard && ((_round, cellId, board) => onMoveBoard(cellId.slice(0, cellId.lastIndexOf("#")), board)),
            }
      }
    />
  );
}
