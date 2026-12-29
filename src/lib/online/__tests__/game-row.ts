// A GameRow (store.ts) for the writer tests.
import { startFenFor } from "../rules";
import type { GameRow } from "../store";

export const T0 = new Date("2026-12-15T10:00:00Z");
export const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

export function gameRow(over: Partial<GameRow> & { team?: boolean } = {}): GameRow {
  const { team, ...rest } = over;
  const startFen = rest.startFen ?? startFenFor(null);
  const seats = {
    boardNumber: 3,
    whitePlayerId: "pw",
    blackPlayerId: "pb",
    whitePlayer: { name: "White, Wanda" },
    blackPlayer: { name: "Black, Bert" },
  };
  return {
    id: "g1",
    status: "ACTIVE",
    startFen,
    currentFen: startFen,
    moves: "",
    clocks: "",
    ply: 0,
    whiteMs: 60_000,
    blackMs: 60_000,
    incrementMs: 2_000,
    turnStartedAt: T0,
    deadlineAt: at(60),
    drawOfferBy: null,
    termination: null,
    result: null,
    settledAt: null,
    version: 0,
    startedAt: T0,
    finishedAt: null,
    updatedAt: T0,
    tournamentId: "t1",
    roundId: "r1",
    pairingId: team ? null : "p1",
    boardPairingId: team ? "bp1" : null,
    round: { roundNumber: 2 },
    tournament: { name: "Open 2026", onlineBaseMinutes: 1, onlineIncrementSeconds: 2, onlineChatEnabled: true },
    pairing: team ? null : seats,
    boardPairing: team
      ? {
          ...seats,
          // Match 2 of the round: match 1 has 4 boards, so board 3 here is venue board 7.
          teamPairing: {
            id: "tp2",
            matchNumber: 2,
            boardPairings: [
              { id: "bp-b4", boardNumber: 4 },
              { id: "bp1", boardNumber: 3 },
              { id: "bp-b1", boardNumber: 1 },
              { id: "bp-b2", boardNumber: 2 },
            ],
            round: {
              teamPairings: [
                { id: "tp1", _count: { boardPairings: 4 } },
                { id: "tp2", _count: { boardPairings: 4 } },
              ],
            },
          },
        }
      : null,
    ...rest,
  } as GameRow;
}
