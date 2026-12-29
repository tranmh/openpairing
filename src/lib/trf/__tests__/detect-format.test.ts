import { describe, it, expect } from "vitest";
import { TournamentType } from "@/generated/prisma/client";
import { detectTournamentFormat, detectTournamentFormatWithReason } from "../detect-format";
import { generateRoundRobinSchedule } from "@/lib/pairing/round-robin";
import type { Tournament as TrfTournament } from "@echecs/trf";

const baseTrf = (overrides: Partial<TrfTournament>): TrfTournament =>
  ({
    version: "TRF16",
    rounds: 0,
    players: [],
    ...overrides,
  }) as TrfTournament;

const players = (n: number): TrfTournament["players"] =>
  Array.from({ length: n }, (_, i) => ({
    pairingNumber: i + 1,
    name: `Player ${i + 1}`,
    points: 0,
    rank: i + 1,
    results: [],
  }));

/** A field whose results are a complete Berger round robin of `cycles` cycles. */
const rrPlayers = (n: number, cycles: number): TrfTournament["players"] => {
  const field = players(n);
  for (const round of generateRoundRobinSchedule(n, cycles)) {
    for (const { home, away } of round.pairings) {
      if (!home || !away) continue;
      field[home - 1]!.results.push({ round: round.roundNumber, opponentId: away, color: "w", result: "1" });
      field[away - 1]!.results.push({ round: round.roundNumber, opponentId: home, color: "b", result: "0" });
    }
  }
  return field;
};

describe("detectTournamentFormat — explicit type marker", () => {
  it("matches 'Individual: Swiss-System' (Lichess/JaVaFo dialect) → SWISS", () => {
    expect(
      detectTournamentFormat(baseTrf({ tournamentType: "Individual: Swiss-System", rounds: 9, players: players(52) })),
    ).toBe(TournamentType.SWISS);
  });

  it("matches 'Round Robin' or 'Berger' → ROUND_ROBIN", () => {
    expect(detectTournamentFormat(baseTrf({ tournamentType: "Round Robin", players: players(8), rounds: 7 }))).toBe(
      TournamentType.ROUND_ROBIN,
    );
    expect(detectTournamentFormat(baseTrf({ tournamentType: "round-robin", players: players(8), rounds: 7 }))).toBe(
      TournamentType.ROUND_ROBIN,
    );
    expect(detectTournamentFormat(baseTrf({ tournamentType: "Berger", players: players(6), rounds: 5 }))).toBe(
      TournamentType.ROUND_ROBIN,
    );
  });
});

// Decision D8 (7): without a 092 type line the games decide. Everybody met
// everybody equally often (1..4 cycles) → ROUND_ROBIN; a round count like a
// round robin's without such games → SWISS, with the reason (`doubt`).
describe("detectTournamentFormat — the games decide", () => {
  it("8 players, a complete single round robin (7 rounds) → ROUND_ROBIN", () => {
    expect(detectTournamentFormat(baseTrf({ players: rrPlayers(8, 1), rounds: 7 }))).toBe(TournamentType.ROUND_ROBIN);
  });

  it("7 players, a complete single round robin (7 rounds, one bye each) → ROUND_ROBIN", () => {
    expect(detectTournamentFormat(baseTrf({ players: rrPlayers(7, 1), rounds: 7 }))).toBe(TournamentType.ROUND_ROBIN);
  });

  it("6 players, a complete double round robin (10 rounds) → ROUND_ROBIN", () => {
    expect(detectTournamentFormat(baseTrf({ players: rrPlayers(6, 2), rounds: 10 }))).toBe(TournamentType.ROUND_ROBIN);
  });

  it("8 players, 7 rounds declared but no games yet → SWISS, in doubt", () => {
    const d = detectTournamentFormatWithReason(baseTrf({ players: players(8), rounds: 7 }));
    expect(d.type).toBe(TournamentType.SWISS);
    expect(d.doubt).toMatch(/7 rounds for 8 players/);
  });

  it("100 players + 9 rounds → SWISS (rounds far below n-1), no doubt", () => {
    const d = detectTournamentFormatWithReason(baseTrf({ players: players(100), rounds: 9 }));
    expect(d).toEqual({ type: TournamentType.SWISS });
  });

  it("0 or 1 player → SWISS (degenerate)", () => {
    expect(detectTournamentFormat(baseTrf({ players: players(0), rounds: 0 }))).toBe(TournamentType.SWISS);
    expect(detectTournamentFormat(baseTrf({ players: players(1), rounds: 0 }))).toBe(TournamentType.SWISS);
  });
});
