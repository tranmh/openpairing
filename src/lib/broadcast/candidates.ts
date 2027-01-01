// Build the matcher's CandidatePairing list from a round, for both shapes:
// individual rounds (Pairing rows; candidate.id = pairingId) and team rounds
// (BoardPairing rows flattened across matches; candidate.id = boardPairingId).

import { resolveChess960Sp, type Chess960TournamentFields } from "@/lib/chess960";
import type { CandidatePairing } from "./types";

export type CandidateLinkKind = "pairing" | "boardPairing";

export interface IndividualPairingRow {
  id: string;
  boardNumber: number;
  result?: string;
  chess960Sp: number | null;
  whitePlayer: { name: string };
  blackPlayer: { name: string } | null;
}

export interface TeamPairingRow {
  id: string;
  boardPairings: Array<{
    id: string;
    boardNumber: number;
    chess960Sp: number | null;
    whitePlayer: { name: string };
    blackPlayer: { name: string } | null;
  }>;
}

export function candidatesFromIndividualRound(
  tournament: Chess960TournamentFields,
  round: { chess960Sp: number | null },
  pairings: IndividualPairingRow[],
): CandidatePairing[] {
  return pairings.map((p) => ({
    id: p.id,
    boardNumber: p.boardNumber,
    whiteName: p.whitePlayer.name,
    blackName: p.blackPlayer?.name ?? null,
    chess960Sp: resolveChess960Sp({ tournament, round, game: p }),
    ...(p.result !== undefined && p.result !== "NOT_PLAYED" ? { decided: true } : {}),
  }));
}

/**
 * Team rounds: venue boards are global 1..N in published match order — a
 * running counter over each match's boards (sorted by board number). When the
 * venue numbers boards differently, the source's offset/manual mapping or the
 * name fallback takes over.
 */
export function candidatesFromTeamRound(
  tournament: Chess960TournamentFields,
  round: { chess960Sp: number | null },
  teamPairings: TeamPairingRow[],
): CandidatePairing[] {
  const out: CandidatePairing[] = [];
  let venueBoard = 0;
  for (const match of teamPairings) {
    const boards = [...match.boardPairings].sort((a, b) => a.boardNumber - b.boardNumber);
    for (const bp of boards) {
      venueBoard += 1;
      out.push({
        id: bp.id,
        boardNumber: venueBoard,
        whiteName: bp.whitePlayer.name,
        blackName: bp.blackPlayer?.name ?? null,
        chess960Sp: resolveChess960Sp({ tournament, round, game: bp }),
      });
    }
  }
  return out;
}
