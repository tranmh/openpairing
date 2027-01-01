/**
 * An encounter as the match blocks draw it (`KoMatchList`): the row's white
 * player is player A in every game, colours alternate, the games a decided
 * best of n no longer needs are left out. Pure, browser-safe.
 */
import type { GameResult } from "@/generated/prisma/client";
import type { MatchCell, MatchView, MatchViewSide } from "@/lib/knockout/match-view";
import { mirrorResultForColorSwap } from "@/lib/pairing/color-swap";
import { sectionOfGame } from "@/lib/match-format/sections";
import type { EncounterConfig } from "./config";
import { encounterState, hasWinner } from "./games";
import { encounterPoints } from "./points";
import { isPairedColour } from "./single-games";

export interface EncounterRow {
  id: string;
  boardNumber: number;
  result: string;
  encounterResults?: unknown;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string } | null;
}

/** The id of one single game (from 1) of an encounter. */
export function encounterCellId(pairingId: string, game: number): string {
  return `${pairingId}#${game}`;
}

const POINTS: Partial<Record<GameResult, [number, number]>> = {
  WHITE_WIN: [1, 0],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN: [0, 1],
  BLACK_WIN_FORFEIT: [0, 1],
  DRAW: [0.5, 0.5],
  DRAW_FORFEIT: [0.5, 0.5],
};

export function encounterMatchView(row: EncounterRow, roundNumber: number, config: EncounterConfig): MatchView {
  const side = (p: { id: string; name: string }): MatchViewSide => ({ id: p.id, name: p.name, seed: 0 });
  const base = { key: row.id, slot: row.boardNumber, a: side(row.whitePlayer), live: false, roundNumber };
  if (!row.blackPlayer) {
    const points = encounterPoints({ blackPlayerId: null, result: row.result as GameResult }, true, config);
    return { ...base, board: null, b: null, bye: true, cells: [], totalA: points, totalB: null, winnerId: null, status: "decided" };
  }
  const { games, score, finished, notNeeded, result } = encounterState(row.encounterResults, config);
  const cells = games.flatMap((own, i): MatchCell[] => {
    if (notNeeded[i]) return [];
    const aIsWhite = isPairedColour(i + 1);
    const open = own === "NOT_PLAYED";
    const [a, b] = POINTS[own] ?? [0, 0];
    const section = sectionOfGame(config.sections, i + 1);
    return [{
      pairingId: encounterCellId(row.id, i + 1),
      roundNumber,
      stage: null,
      aIsWhite,
      // Stored from player A's side; a cell holds White : Black.
      result: aIsWhite ? own : mirrorResultForColorSwap(own),
      a: open ? null : a,
      b: open ? null : b,
      forfeit: own.endsWith("FORFEIT"),
      open,
      ...(section ? { format: section.format, timeControl: section.timeControl, weight: section.weight } : {}),
    }];
  });
  const started = games.some((g) => g !== "NOT_PLAYED");
  const winner = !finished || !hasWinner(result) ? null : result.startsWith("WHITE") ? row.whitePlayer : row.blackPlayer;
  return {
    ...base,
    board: row.boardNumber,
    b: side(row.blackPlayer),
    bye: false,
    cells,
    totalA: started ? score.white : null,
    totalB: started ? score.black : null,
    winnerId: winner?.id ?? null,
    status: finished ? "decided" : started ? "running" : "pending",
  };
}
