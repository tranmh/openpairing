import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUniqueOrThrow: vi.fn() },
    broadcastGame: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { getBroadcastSnapshot } from "../snapshots";

const mockTournament = vi.mocked(db.tournament.findUniqueOrThrow);
const mockGames = vi.mocked(db.broadcastGame.findMany);

function baseGame(overrides: Record<string, unknown> = {}) {
  return {
    id: "g1",
    status: "LIVE",
    venueBoard: 1,
    pgn: '[White "Fallback White"]\n[Black "Fallback Black"]\n[Result "*"]\n\n1. e4 *',
    currentFen: "fen-after-e4",
    moveCount: 1,
    resultTag: null,
    whiteClockSec: 5400,
    blackClockSec: 5400,
    lastMoveAt: null,
    round: { roundNumber: 1 },
    pairing: null,
    boardPairing: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournament.mockResolvedValue({ name: "Spring Open", broadcastRevision: 7 } as never);
});

describe("getBroadcastSnapshot", () => {
  it("returns the tournament name and broadcastRevision", async () => {
    mockGames.mockResolvedValue([]);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.tournamentName).toBe("Spring Open");
    expect(snap.revision).toBe(7);
    expect(snap.games).toEqual([]);
  });

  it("handles a tournament with zero broadcast games (no rows yet)", async () => {
    mockGames.mockResolvedValue([]);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games).toEqual([]);
    expect(snap.updatedAt).toEqual(expect.any(String));
  });

  it("prefers the linked individual pairing's player names over the PGN tags", async () => {
    mockGames.mockResolvedValue([
      baseGame({
        pairing: {
          whitePlayer: { name: "Anderson, Paul" },
          blackPlayer: { name: "Bergmann, Klara" },
        },
      }),
    ] as never);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games[0].whiteName).toBe("Anderson, Paul");
    expect(snap.games[0].blackName).toBe("Bergmann, Klara");
  });

  it("falls back to the boardPairing's player names for team rounds", async () => {
    mockGames.mockResolvedValue([
      baseGame({
        pairing: null,
        boardPairing: {
          whitePlayer: { name: "Costa, Maria" },
          blackPlayer: { name: "Diaz, Ines" },
        },
      }),
    ] as never);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games[0].whiteName).toBe("Costa, Maria");
    expect(snap.games[0].blackName).toBe("Diaz, Ines");
  });

  it("falls back to the stored PGN tags when unmatched (no pairing/boardPairing link)", async () => {
    mockGames.mockResolvedValue([baseGame({})] as never);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games[0].whiteName).toBe("Fallback White");
    expect(snap.games[0].blackName).toBe("Fallback Black");
  });

  it("falls back to '?' when neither a link nor a PGN tag can supply a name", async () => {
    mockGames.mockResolvedValue([
      baseGame({ pgn: '[Result "*"]\n\n1. e4 *' }),
    ] as never);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games[0].whiteName).toBe("?");
    expect(snap.games[0].blackName).toBe("?");
  });

  it("passes through status, board number and clocks verbatim (no re-derivation)", async () => {
    mockGames.mockResolvedValue([
      baseGame({
        status: "UNMATCHED",
        venueBoard: 3,
        whiteClockSec: 120,
        blackClockSec: null,
        resultTag: "1/2-1/2",
        moveCount: 42,
      }),
    ] as never);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games[0]).toMatchObject({
      status: "UNMATCHED",
      venueBoard: 3,
      whiteClockSec: 120,
      blackClockSec: null,
      resultTag: "1/2-1/2",
      moveCount: 42,
    });
  });

  it("serializes lastMoveAt to an ISO string, and null stays null", async () => {
    const when = new Date("2026-06-01T12:00:00.000Z");
    mockGames.mockResolvedValue([
      baseGame({ id: "g1", lastMoveAt: when }),
      baseGame({ id: "g2", lastMoveAt: null }),
    ] as never);
    const snap = await getBroadcastSnapshot("t1");
    expect(snap.games[0].lastMoveAt).toBe(when.toISOString());
    expect(snap.games[1].lastMoveAt).toBeNull();
  });

  it("queries games scoped to the tournament via round.tournamentId, ordered by round then venue board", async () => {
    mockGames.mockResolvedValue([]);
    await getBroadcastSnapshot("t1");
    expect(mockGames).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { round: { tournamentId: "t1" } },
        orderBy: [{ round: { roundNumber: "asc" } }, { venueBoard: "asc" }],
      }),
    );
  });
});
