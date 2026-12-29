import { describe, it, expect } from "vitest";
import type { Tournament as TrfTournament } from "@echecs/trf";
import { TournamentType } from "@/generated/prisma/client";
import { detectTournamentFormat, detectTournamentFormatWithReason } from "../detect-format";
import { generateRoundRobinSchedule } from "@/lib/pairing/round-robin";
import { validateTrfStructure, MAX_PLAYERS, MAX_ROUNDS } from "../validation";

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
  if (n < 3) {
    if (n === 2) {
      field[0]!.results.push({ round: 1, opponentId: 2, color: "w", result: "=" });
      field[1]!.results.push({ round: 1, opponentId: 1, color: "b", result: "=" });
    }
    return field;
  }
  for (const round of generateRoundRobinSchedule(n, cycles)) {
    for (const { home, away } of round.pairings) {
      if (!home || !away) continue;
      field[home - 1]!.results.push({ round: round.roundNumber, opponentId: away, color: "w", result: "1" });
      field[away - 1]!.results.push({ round: round.roundNumber, opponentId: home, color: "b", result: "0" });
    }
  }
  return field;
};

describe("detectTournamentFormat — explicit marker beats the count heuristic", () => {
  it("explicit Swiss overrides RR-shaped counts (8 players, 7 rounds)", () => {
    expect(
      detectTournamentFormat(baseTrf({ tournamentType: "Swiss System", players: players(8), rounds: 7 })),
    ).toBe(TournamentType.SWISS);
  });

  it("explicit Round Robin overrides Swiss-shaped counts (100 players, 9 rounds)", () => {
    expect(
      detectTournamentFormat(baseTrf({ tournamentType: "Round Robin", players: players(100), rounds: 9 })),
    ).toBe(TournamentType.ROUND_ROBIN);
  });

  it("unrecognized explicit type (e.g. German 'Schweizer System') falls back to the games", () => {
    expect(
      detectTournamentFormat(
        baseTrf({ tournamentType: "Schweizer System", players: players(100), rounds: 9 }),
      ),
    ).toBe(TournamentType.SWISS);
    // ...and the games can still say ROUND_ROBIN (decision D8, point 7).
    expect(
      detectTournamentFormat(
        baseTrf({ tournamentType: "Vollrundenturnier", players: rrPlayers(8, 1), rounds: 7 }),
      ),
    ).toBe(TournamentType.ROUND_ROBIN);
  });

  it("whitespace-only explicit type is ignored", () => {
    expect(
      detectTournamentFormat(baseTrf({ tournamentType: "   ", players: rrPlayers(8, 1), rounds: 7 })),
    ).toBe(TournamentType.ROUND_ROBIN);
  });
});

// Decision D8 (7): the games decide, not the declared round count.
describe("detectTournamentFormat — boundaries", () => {
  it.each([
    [3, 1], [4, 1], [5, 1], [5, 2], [6, 1], [6, 2], [6, 3], [7, 4], [10, 2], [14, 1],
  ])("%i players, a complete round robin of %i cycle(s) → ROUND_ROBIN", (n, cycles) => {
    const d = detectTournamentFormatWithReason(baseTrf({ players: rrPlayers(n, cycles), rounds: 0 }));
    expect(d).toEqual({ type: TournamentType.ROUND_ROBIN });
  });

  it("odd n, rounds === n / 2n declared but no games → SWISS in doubt; n-1 → SWISS, no doubt", () => {
    expect(detectTournamentFormatWithReason(baseTrf({ players: players(5), rounds: 5 })).doubt).toBeDefined();
    expect(detectTournamentFormatWithReason(baseTrf({ players: players(5), rounds: 10 })).doubt).toBeDefined();
    expect(detectTournamentFormatWithReason(baseTrf({ players: players(5), rounds: 4 }))).toEqual({ type: TournamentType.SWISS });
  });

  it("even n: rounds === n-1 / 2(n-1) / 3(n-1) declared but no games → SWISS in doubt; n → no doubt", () => {
    for (const rounds of [5, 10, 15]) {
      const d = detectTournamentFormatWithReason(baseTrf({ players: players(6), rounds }));
      expect(d.type).toBe(TournamentType.SWISS);
      expect(d.doubt).toBeDefined();
    }
    expect(detectTournamentFormatWithReason(baseTrf({ players: players(6), rounds: 6 }))).toEqual({ type: TournamentType.SWISS });
  });

  it("a round robin in progress (3 of 5 rounds played) → SWISS in doubt", () => {
    const field = rrPlayers(6, 1).map((p) => ({ ...p, results: p.results.filter((r) => r.round <= 3) }));
    const d = detectTournamentFormatWithReason(baseTrf({ players: field, rounds: 5 }));
    expect(d.type).toBe(TournamentType.SWISS);
    expect(d.doubt).toBeDefined();
  });

  it("a Swiss of 7 rounds with 8 players and a rematch → SWISS in doubt", () => {
    const field = rrPlayers(8, 1);
    // round 7: 1 meets 2 a second time instead of their round-7 opponents
    const p1 = field[0]!.results.find((r) => r.round === 7)!;
    p1.opponentId = 2;
    const d = detectTournamentFormatWithReason(baseTrf({ players: field, rounds: 7 }));
    expect(d.type).toBe(TournamentType.SWISS);
  });

  it("a forfeited game still counts as the pair's game", () => {
    const field = rrPlayers(4, 1);
    for (const p of field) for (const r of p.results) if (r.round === 2) r.result = r.color === "w" ? "+" : "-";
    expect(detectTournamentFormat(baseTrf({ players: field, rounds: 3 }))).toBe(TournamentType.ROUND_ROBIN);
  });

  it("a withdrawn player's games missing → SWISS in doubt", () => {
    const field = rrPlayers(6, 1).map((p) => ({ ...p, results: p.results.filter((r) => r.round <= 4 || (p.pairingNumber !== 1 && r.opponentId !== 1)) }));
    const d = detectTournamentFormatWithReason(baseTrf({ players: field, rounds: 5 }));
    expect(d.type).toBe(TournamentType.SWISS);
    expect(d.doubt).toBeDefined();
  });

  it("2 players who played their one game → ROUND_ROBIN; without the game → SWISS", () => {
    expect(detectTournamentFormat(baseTrf({ players: rrPlayers(2, 1), rounds: 1 }))).toBe(TournamentType.ROUND_ROBIN);
    expect(detectTournamentFormat(baseTrf({ players: players(2), rounds: 1 }))).toBe(TournamentType.SWISS);
  });

  it("rounds 0 with many players → SWISS", () => {
    expect(detectTournamentFormat(baseTrf({ players: players(22), rounds: 0 }))).toBe(TournamentType.SWISS);
  });
});

describe("validateTrfStructure — boundary pins", () => {
  it(`accepts exactly ${MAX_PLAYERS} players and exactly ${MAX_ROUNDS} rounds`, () => {
    const result = validateTrfStructure(baseTrf({ players: players(MAX_PLAYERS), rounds: MAX_ROUNDS }));
    expect(result.ok).toBe(true);
  });

  it("treats missing players array as EMPTY_PLAYERS (no crash)", () => {
    const result = validateTrfStructure(
      baseTrf({ players: undefined as unknown as TrfTournament["players"], rounds: 3 }),
    );
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("EMPTY_PLAYERS");
  });

  it("accepts rounds = 0 (SwissChess emits XXR-less files)", () => {
    expect(validateTrfStructure(baseTrf({ players: players(4), rounds: 0 })).ok).toBe(true);
  });

  it("an empty teams array does not trigger the team rejection", () => {
    const result = validateTrfStructure(baseTrf({ players: players(4), rounds: 3, teams: [] }));
    expect(result.ok).toBe(true);
  });
});
