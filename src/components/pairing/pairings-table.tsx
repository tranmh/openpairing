"use client";

import { compareWamGroupNames } from "@/lib/wam/group-order";
import { Tag } from "@/components/board-grid/tag";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeftRight } from "lucide-react";
import {
  RESULT_OPTIONS,
  RESULT_OPTIONS_AS_ITEMS,
  getResultLabel,
} from "@/lib/pairing/result-display";
import { Chess960SpChip } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { isLockingOnlineGame } from "@/lib/pairing/locked-games";
import type { EncounterConfig } from "@/lib/encounter/config";
import { BoardNumber } from "./board-number";
import { EncounterList } from "./encounter-list";
import { quickResultProps } from "./quick-results";
import { PlayerName } from "./player-card";
import { ScoreBefore } from "./score-before";
import { getDisplayRating, type PairingData } from "./pairing-types";

/**
 * Read-mode round table of the individual pairing view (result selects,
 * read-only results, the per-game colour-swap button, WAM group headers,
 * chess960 game chips, points before the round). pairings-view.tsx
 * re-exports `PairingsTable`.
 */

// --- Pairings table (supports WAM group headers) ---

function PairingsTableBody({
  pairings,
  status,
  sortingDisplay,
  onResultChange,
  onSwapColors,
  onMoveBoard,
  labels,
  chess960Game,
  readOnly = false,
  scoresBefore,
}: {
  pairings: PairingData[];
  status: string;
  sortingDisplay: string;
  onResultChange: (cellId: string, result: string) => void;
  /**
   * Narrow color correction (swap White/Black on one game). Supplied only when
   * the viewer may do it on this round — see `canSwapColors` in PairingsView.
   * Omitted → no button is rendered at all.
   */
  onSwapColors?: (pairingId: string) => void;
  /** Puts a pairing on another board; omitted → the number is plain text. */
  onMoveBoard?: (pairingId: string, board: number) => unknown;
  labels: { bye: string; white: string; result: string; black: string; swapColors: string; scoreBefore: string };
  /** GAME mode: render a per-game SP chip (+ override while not completed). */
  chess960Game?: { tournamentId: string; roundNumber: number; onUpdated: () => void } | null;
  /** Read-only viewer: results render as plain text, no override controls. */
  readOnly?: boolean;
  /** playerId → points before this round; absent/empty → no points shown. */
  scoresBefore?: Record<string, number>;
}) {
  return (
    <>
      {pairings.map((pairing) => {
        const isBye = pairing.blackPlayer === null;
        return (
          <tr key={pairing.id}>
            <td className="num">
              <BoardNumber board={pairing.boardNumber} onMove={onMoveBoard && !isBye ? (board) => onMoveBoard(pairing.id, board) : undefined} />
              {chess960Game && pairing.blackPlayer !== null && pairing.chess960Sp != null && (
                <span style={{ marginLeft: 6, display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Chess960SpChip sp={pairing.chess960Sp} />
                  {status !== "COMPLETED" && !readOnly && (
                    <PositionOverrideDialog
                      tournamentId={chess960Game.tournamentId}
                      roundNumber={chess960Game.roundNumber}
                      pairingId={pairing.id}
                      currentSp={pairing.chess960Sp}
                      onUpdated={chess960Game.onUpdated}
                    />
                  )}
                </span>
              )}
              {pairing.broadcastGame?.status === "LIVE" && (
                <span style={{ marginLeft: 6 }}>
                  <Tag variant="live" dot>
                    LIVE
                  </Tag>
                </span>
              )}
            </td>
            <td className="cell-white" data-label={labels.white} style={{ fontWeight: 500 }}>
              <PlayerName id={pairing.whitePlayer.id} name={pairing.whitePlayer.name} />
              <span className="num" style={{ marginLeft: 8, color: "var(--bg-muted)" }}>
                ({getDisplayRating(pairing.whitePlayer, sortingDisplay)})
              </span>
              <ScoreBefore score={scoresBefore?.[pairing.whitePlayer.id]} label={labels.scoreBefore} />
            </td>
            <td className="center cell-result">
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  justifyContent: "center",
                }}
              >
                {isBye ? (
                  <span className="num" style={{ color: "var(--bg-muted)" }}>
                    {getResultLabel(pairing.result)}
                  </span>
                ) : readOnly ? (
                  <span className="num">{getResultLabel(pairing.result)}</span>
                ) : (
                  <Select
                    value={pairing.result}
                    onValueChange={(val) => {
                      if (val !== null) {
                        onResultChange(pairing.id, val);
                      }
                    }}
                    disabled={status === "COMPLETED"}
                    items={RESULT_OPTIONS_AS_ITEMS}
                  >
                    <SelectTrigger className="h-8 w-28 mx-auto" aria-label={`${labels.result}: ${pairing.whitePlayer.name} – ${pairing.blackPlayer?.name ?? ""}`} {...quickResultProps(pairing.result, (result) => onResultChange(pairing.id, result))}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RESULT_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {/* Narrow color correction: a bye has no second seat, a
                    COMPLETED round must be reopened first, and a game played
                    online keeps its seats (the server answers PAIRING_HAS_RESULT). */}
                {onSwapColors && !isBye && status !== "COMPLETED" && !isLockingOnlineGame(pairing.onlineGame) && (
                  <button
                    type="button"
                    className="bg-btn ghost sm print:hidden"
                    aria-label={labels.swapColors}
                    title={labels.swapColors}
                    onClick={() => onSwapColors(pairing.id)}
                  >
                    <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </span>
            </td>
            <td className="cell-black" data-label={labels.black}>
              {isBye ? (
                <span style={{ color: "var(--bg-muted)" }}>{labels.bye}</span>
              ) : (
                <>
                  <span style={{ fontWeight: 500 }}><PlayerName id={pairing.blackPlayer!.id} name={pairing.blackPlayer!.name} /></span>
                  <span className="num" style={{ marginLeft: 8, color: "var(--bg-muted)" }}>
                    ({getDisplayRating(pairing.blackPlayer!, sortingDisplay)})
                  </span>
                  <ScoreBefore score={scoresBefore?.[pairing.blackPlayer!.id]} label={labels.scoreBefore} />
                </>
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}

export function PairingsTable({
  pairings,
  status,
  sortingDisplay,
  playerGroups,
  onResultChange,
  onSwapColors,
  onMoveBoard,
  labels,
  chess960Game,
  readOnly = false,
  scoresBefore,
  encounter = null,
}: {
  pairings: PairingData[];
  status: string;
  sortingDisplay: string;
  playerGroups?: Record<string, string>;
  /** Several games per pairing (the round's encounter rules): shown as match blocks. */
  encounter?: EncounterConfig | null;
  onResultChange: (cellId: string, result: string) => void;
  onSwapColors?: (pairingId: string) => void;
  /** Puts a pairing on another board; omitted → the number is plain text. */
  onMoveBoard?: (pairingId: string, board: number) => unknown;
  labels: { bd: string; white: string; result: string; black: string; bye: string; group: string; swapColors: string; scoreBefore: string };
  chess960Game?: { tournamentId: string; roundNumber: number; onUpdated: () => void } | null;
  readOnly?: boolean;
  scoresBefore?: Record<string, number>;
}) {
  if (encounter) {
    return (
      <EncounterList
        pairings={pairings}
        config={encounter}
        status={status}
        sortingDisplay={sortingDisplay}
        readOnly={readOnly}
        scoresBefore={scoresBefore}
        labels={labels}
        chess960Game={chess960Game}
        onResultChange={onResultChange}
        onSwapColors={onSwapColors}
        onMoveBoard={onMoveBoard}
      />
    );
  }

  // Group pairings by WAM group if playerGroups is provided
  if (playerGroups) {
    const grouped = new Map<string, PairingData[]>();
    for (const pairing of pairings) {
      const group = playerGroups[pairing.whitePlayer.id] ?? "?";
      const list = grouped.get(group) ?? [];
      list.push(pairing);
      grouped.set(group, list);
    }
    const sortedGroups = Array.from(grouped.entries()).sort(([a], [b]) => compareWamGroupNames(a, b));

    return (
      <div className="space-y-4">
        {sortedGroups.map(([groupName, groupPairings]) => (
          <div key={groupName}>
            <h3 className="bg-h3" style={{ marginBottom: 8 }}>
              {labels.group} {groupName}
            </h3>
            <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
              <table className="bg-table bg-table-pairings">
                <thead>
                  <tr>
                    <th className="rank">{labels.bd}</th>
                    <th>{labels.white}</th>
                    <th className="center">{labels.result}</th>
                    <th>{labels.black}</th>
                  </tr>
                </thead>
                <tbody>
                  <PairingsTableBody
                    pairings={groupPairings}
                    status={status}
                    sortingDisplay={sortingDisplay}
                    onResultChange={onResultChange}
                    onSwapColors={onSwapColors}
                    onMoveBoard={onMoveBoard}
                    labels={labels}
                    chess960Game={chess960Game}
                    readOnly={readOnly}
                    scoresBefore={scoresBefore}
                  />
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
      <table className="bg-table bg-table-pairings">
        <thead>
          <tr>
            <th className="rank">{labels.bd}</th>
            <th>{labels.white}</th>
            <th className="center">{labels.result}</th>
            <th>{labels.black}</th>
          </tr>
        </thead>
        <tbody>
          <PairingsTableBody
            pairings={pairings}
            status={status}
            sortingDisplay={sortingDisplay}
            onResultChange={onResultChange}
            onSwapColors={onSwapColors}
            onMoveBoard={onMoveBoard}
            labels={labels}
            chess960Game={chess960Game}
            readOnly={readOnly}
            scoresBefore={scoresBefore}
          />
        </tbody>
      </table>
    </div>
  );
}
