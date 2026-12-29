// JSON-serializable broadcast snapshots, mirroring src/lib/kiosk/snapshots.ts.
// Consumed by the public polling endpoint (revision 304s), the kiosk
// `view=games` and the public games tab's live refresh.

import { db } from "@/lib/db";
import { extractPgnTag } from "./pgn-tags";

export type BroadcastGameSnapshotStatus = "LIVE" | "FINISHED" | "UNMATCHED";

export interface BroadcastGameSnapshot {
  id: string;
  status: BroadcastGameSnapshotStatus;
  roundNumber: number;
  venueBoard: number | null;
  whiteName: string;
  blackName: string;
  currentFen: string;
  moveCount: number;
  resultTag: string | null;
  whiteClockSec: number | null;
  blackClockSec: number | null;
  lastMoveAt: string | null;
}

export interface BroadcastSnapshot {
  revision: number;
  tournamentName: string;
  games: BroadcastGameSnapshot[];
  updatedAt: string;
}

export async function getBroadcastSnapshot(tournamentId: string): Promise<BroadcastSnapshot> {
  const tournament = await db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: { name: true, broadcastRevision: true },
  });

  const rows = await db.broadcastGame.findMany({
    where: { round: { tournamentId } },
    orderBy: [{ round: { roundNumber: "asc" } }, { venueBoard: "asc" }],
    include: {
      round: { select: { roundNumber: true } },
      pairing: {
        include: {
          whitePlayer: { select: { name: true } },
          blackPlayer: { select: { name: true } },
        },
      },
      boardPairing: {
        include: {
          whitePlayer: { select: { name: true } },
          blackPlayer: { select: { name: true } },
        },
      },
    },
  });

  return {
    revision: tournament.broadcastRevision,
    tournamentName: tournament.name,
    games: rows.map((g) => ({
      id: g.id,
      status: g.status,
      roundNumber: g.round.roundNumber,
      venueBoard: g.venueBoard,
      whiteName:
        g.pairing?.whitePlayer.name ??
        g.boardPairing?.whitePlayer.name ??
        extractPgnTag(g.pgn, "White") ??
        "?",
      blackName:
        g.pairing?.blackPlayer?.name ??
        g.boardPairing?.blackPlayer?.name ??
        extractPgnTag(g.pgn, "Black") ??
        "?",
      currentFen: g.currentFen,
      moveCount: g.moveCount,
      resultTag: g.resultTag,
      whiteClockSec: g.whiteClockSec,
      blackClockSec: g.blackClockSec,
      lastMoveAt: g.lastMoveAt?.toISOString() ?? null,
    })),
    updatedAt: new Date().toISOString(),
  };
}
