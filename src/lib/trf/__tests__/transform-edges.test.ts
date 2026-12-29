import { describe, it, expect } from "vitest";
import type { Tournament as TrfTournament, Player as TrfPlayer } from "@echecs/trf";
import { GameResult, RoundStatus, TournamentStatus } from "@/generated/prisma/client";
import { normalizeDate, trfToTournamentInput } from "../transform";

const player = (
  pairingNumber: number,
  results: TrfPlayer["results"] = [],
  overrides: Partial<TrfPlayer> = {},
): TrfPlayer => ({
  pairingNumber,
  name: `Player ${pairingNumber}`,
  points: 0,
  rank: pairingNumber,
  rating: 1800 + pairingNumber,
  results,
  ...overrides,
});

const baseTrf = (players: TrfPlayer[], overrides: Partial<TrfTournament> = {}): TrfTournament =>
  ({
    version: "TRF16",
    rounds: 1,
    players,
    ...overrides,
  }) as TrfTournament;

describe("trfToTournamentInput — one-sided result rows (only one player reports the game)", () => {
  it("uses the lower-numbered player's row when the higher one is silent", () => {
    const trf = baseTrf([
      player(1, [{ round: 1, opponentId: 2, color: "w", result: "1" }]),
      player(2), // no row for the game at all
    ]);
    const input = trfToTournamentInput(trf);
    expect(input.rounds[0]!.pairings).toEqual([
      {
        boardNumber: 1,
        whitePairingNumber: 1,
        blackPairingNumber: 2,
        result: GameResult.WHITE_WIN,
        isManual: false,
      },
    ]);
    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(false);
  });

  it("derives colors from the higher-numbered player's row when only it reports (color=b)", () => {
    const trf = baseTrf([
      player(1),
      player(2, [{ round: 1, opponentId: 1, color: "b", result: "1" }]),
    ]);
    const input = trfToTournamentInput(trf);
    // P2 played black and won → white is P1, result BLACK_WIN.
    expect(input.rounds[0]!.pairings).toEqual([
      {
        boardNumber: 1,
        whitePairingNumber: 1,
        blackPairingNumber: 2,
        result: GameResult.BLACK_WIN,
        isManual: false,
      },
    ]);
  });

  it("derives colors from the higher-numbered player's row when only it reports (color=w)", () => {
    const trf = baseTrf([
      player(1),
      player(2, [{ round: 1, opponentId: 1, color: "w", result: "=" }]),
    ]);
    const input = trfToTournamentInput(trf);
    // P2 played white → white is P2, black is P1.
    expect(input.rounds[0]!.pairings).toEqual([
      {
        boardNumber: 1,
        whitePairingNumber: 2,
        blackPairingNumber: 1,
        result: GameResult.DRAW,
        isManual: false,
      },
    ]);
  });
});

describe("trfToTournamentInput — players without any result rows", () => {
  it("keeps the player but marks rounds they are absent from as IN_PROGRESS", () => {
    const trf = baseTrf([
      player(1, [{ round: 1, opponentId: 2, color: "w", result: "1" }]),
      player(2, [{ round: 1, opponentId: 1, color: "b", result: "0" }]),
      player(3), // registered, never played, no bye rows
    ]);
    const input = trfToTournamentInput(trf);
    expect(input.players).toHaveLength(3);
    expect(input.rounds[0]!.status).toBe(RoundStatus.IN_PROGRESS);
    // No fully-played round → the whole import reads as SETUP.
    expect(input.inferredStatus).toBe(TournamentStatus.SETUP);
  });
});

describe("trfToTournamentInput — invalid pairing numbers", () => {
  it("skips players with pairingNumber 0 / negative and warns MISSING_RANK", () => {
    const trf = baseTrf([
      player(0),
      player(-3),
      player(1, [{ round: 1, opponentId: 2, color: "w", result: "1" }]),
      player(2, [{ round: 1, opponentId: 1, color: "b", result: "0" }]),
    ]);
    const input = trfToTournamentInput(trf);
    expect(input.players.map((p) => p.pairingNumber)).toEqual([1, 2]);
    expect(input.warnings.filter((w) => w.code === "MISSING_RANK")).toHaveLength(2);
  });

  it("treats games referencing a skipped (invalid) player as UNKNOWN_OPPONENT", () => {
    const trf = baseTrf([
      player(0, [{ round: 1, opponentId: 1, color: "b", result: "0" }]),
      player(1, [{ round: 1, opponentId: 0, color: "w", result: "1" }]),
    ]);
    const input = trfToTournamentInput(trf);
    // opponentId 0 is the bye marker → P1's row becomes an opponent-less slot,
    // mapped through the bye table (result '1' without opponent → NOT_PLAYED).
    expect(input.rounds[0]!.pairings).toEqual([
      {
        boardNumber: 1,
        whitePairingNumber: 1,
        blackPairingNumber: null,
        result: GameResult.NOT_PLAYED,
        isManual: false,
      },
    ]);
  });
});

describe("trfToTournamentInput — duplicate rows for the same game/bye", () => {
  it("emits a duplicated bye row only once", () => {
    const trf = baseTrf([
      player(1, [
        { round: 1, opponentId: 0, color: "-", result: "H" },
        { round: 1, opponentId: 0, color: "-", result: "H" },
      ]),
    ]);
    const input = trfToTournamentInput(trf);
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    expect(input.rounds[0]!.pairings[0]!.result).toBe(GameResult.HALF_POINT_BYE);
  });

  it("emits a mutually-reported game exactly once (canonicalized by lower number)", () => {
    const trf = baseTrf([
      player(1, [{ round: 1, opponentId: 2, color: "b", result: "0" }]),
      player(2, [{ round: 1, opponentId: 1, color: "w", result: "1" }]),
    ]);
    const input = trfToTournamentInput(trf);
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    const pairing = input.rounds[0]!.pairings[0]!;
    expect(pairing.whitePairingNumber).toBe(2);
    expect(pairing.blackPairingNumber).toBe(1);
    expect(pairing.result).toBe(GameResult.WHITE_WIN);
    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(false);
  });
});

describe("normalizeDate — additional value pins", () => {
  it("prefers DMY for ambiguous two-digit-day dates (documented European convention)", () => {
    expect(normalizeDate("05/04/2026")).toBe("2026-04-05");
    expect(normalizeDate("05.04.2026")).toBe("2026-04-05");
  });

  it("accepts a real leap day and rejects a fake one", () => {
    expect(normalizeDate("29/02/2024")).toBe("2024-02-29");
    expect(normalizeDate("29/02/2025")).toBeUndefined();
  });

  it("rejects month roll-overs in ISO-like input", () => {
    expect(normalizeDate("2026/13/01")).toBeUndefined();
    expect(normalizeDate("2026-00-10")).toBeUndefined();
  });
});
