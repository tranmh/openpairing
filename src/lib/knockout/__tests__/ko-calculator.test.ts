import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Batch 06 audit: direct coverage for ko-calculator.ts ─────
//
// ko-calculator.ts had no direct tests (only e2e smoke via the standings
// route). The db mock below is FAITHFUL to the queries the calculator
// issues: it applies the `koBracketType` where-filter, the pairing-level
// `blackPlayerId: { not: null }` / `awayTeamId: { not: null }` filters and
// the `koMatchNumber` ordering — so these tests exercise the real contract
// between the Prisma query shape and the pure standings core.

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import {
  calculateKoStandings,
  calculateTeamKoStandings,
} from "../ko-calculator";

const mockTournament = vi.mocked(db.tournament.findUnique);
// Untyped handle: Prisma's findMany signature rejects the narrowed
// fixture-args implementation in installFixtures (same idiom as
// src/lib/profile/__tests__/rating-history.test.ts).
const mockRounds = db.round.findMany as unknown as ReturnType<typeof vi.fn>;
const mockPlayers = vi.mocked(db.player.findMany);
const mockTeams = vi.mocked(db.team.findMany);

interface FixtureRound {
  roundNumber: number;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings?: Array<{
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
  }>;
  teamPairings?: Array<{
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
  }>;
}

function fixtureRound(
  overrides: Partial<FixtureRound> & { roundNumber: number },
): FixtureRound {
  return {
    koBracketType: "WINNER",
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    ...overrides,
  };
}

/** Mirrors Prisma's scalar-filter semantics for the fields the query uses. */
function matchesFilter(value: string | null, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (filter === null || typeof filter === "string") return value === filter;
  const f = filter as { in?: string[]; not?: string | null };
  if (f.in !== undefined) return value !== null && f.in.includes(value);
  if (f.not !== undefined) return value !== f.not;
  return true;
}

function installFixtures(opts: {
  status: string;
  rounds: FixtureRound[];
  players?: { id: string; name: string; active?: boolean }[];
  teams?: { id: string; name: string; active?: boolean }[];
}) {
  mockTournament.mockResolvedValue({ status: opts.status } as never);
  mockPlayers.mockResolvedValue((opts.players ?? []) as never);
  mockTeams.mockResolvedValue((opts.teams ?? []) as never);

  mockRounds.mockImplementation((async (args?: {
    where?: { koBracketType?: unknown };
    include?: {
      pairings?: { where?: { blackPlayerId?: { not?: unknown } } };
      teamPairings?: { where?: { awayTeamId?: { not?: unknown } } };
    };
    orderBy?: unknown;
  }) => {
    const rows = opts.rounds
      .filter((r) => matchesFilter(r.koBracketType, args?.where?.koBracketType))
      .sort((a, b) => a.roundNumber - b.roundNumber)
      .map((r) => {
        const out: Record<string, unknown> = { ...r };
        if (args?.include?.pairings) {
          let ps = r.pairings ?? [];
          if (args.include.pairings.where?.blackPlayerId?.not === null) {
            ps = ps.filter((p) => p.blackPlayerId !== null);
          }
          out.pairings = [...ps].sort(
            (a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0),
          );
        }
        if (args?.include?.teamPairings) {
          let ts = r.teamPairings ?? [];
          if (args.include.teamPairings.where?.awayTeamId?.not === null) {
            ts = ts.filter((t) => t.awayTeamId !== null);
          }
          out.teamPairings = ts;
        }
        return out;
      });
    return rows as never;
  }) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("calculateKoStandings (single elimination)", () => {
  const players = [
    { id: "p1", name: "Alice" },
    { id: "p2", name: "Bob" },
    { id: "p3", name: "Cara" },
    { id: "p4", name: "Dan" },
  ];

  it("ranks a completed 4-player bracket 1/2/3/3 with mapped names", async () => {
    installFixtures({
      status: "COMPLETED",
      players,
      rounds: [
        fixtureRound({
          roundNumber: 1,
          koRoundIndex: 0,
          pairings: [
            { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
            { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
          ],
        }),
        fixtureRound({
          roundNumber: 2,
          koRoundIndex: 1,
          pairings: [
            { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN" },
          ],
        }),
      ],
    });

    const result = await calculateKoStandings("tid");

    expect(result.isComplete).toBe(true);
    expect(result.entries).toEqual([
      { rank: 1, playerId: "p1", playerName: "Alice", eliminatedInRound: null },
      { rank: 2, playerId: "p3", playerName: "Cara", eliminatedInRound: null },
      { rank: 3, playerId: "p2", playerName: "Bob", eliminatedInRound: null },
      { rank: 3, playerId: "p4", playerName: "Dan", eliminatedInRound: null },
    ]);
  });

  it("mid-tournament: every entrant is listed — the players still in share rank 1, the round-1 losers their band (FINDING-30)", async () => {
    installFixtures({
      status: "IN_PROGRESS",
      players,
      rounds: [
        fixtureRound({
          roundNumber: 1,
          koRoundIndex: 0,
          pairings: [
            { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
            { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
          ],
        }),
      ],
    });

    const result = await calculateKoStandings("tid");

    expect(result.isComplete).toBe(false);
    // The two winners are still in (nobody ahead of the other), the two
    // round-1 losers of the 4 bracket are out in the semi-finals' band.
    expect(result.entries.map((e) => [e.playerId, e.rank])).toEqual([
      ["p1", 1],
      ["p3", 1],
      ["p2", 3],
      ["p4", 3],
    ]);
  });

  it("folds a tiebreak sub-round into its parent bracket round end-to-end (query → chain → ranking)", async () => {
    installFixtures({
      status: "COMPLETED",
      players,
      rounds: [
        fixtureRound({
          roundNumber: 1,
          koRoundIndex: 0,
          pairings: [
            { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
            { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
          ],
        }),
        fixtureRound({
          roundNumber: 2,
          koRoundIndex: 0,
          koTiebreakStage: "RAPID",
          koParentRoundNumber: 1,
          pairings: [
            // Deliberately listed g2-first: the query orders by koMatchNumber,
            // which the mock reproduces — the anchor must stay game 1.
            { koBracketSlot: 2, koMatchNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", result: "BLACK_WIN" },
            { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
          ],
        }),
        fixtureRound({
          roundNumber: 3,
          koRoundIndex: 1,
          pairings: [
            { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN" },
          ],
        }),
      ],
    });

    const result = await calculateKoStandings("tid");

    // 4 entries, each player exactly once — the sub-round is NOT a round.
    expect(result.entries).toHaveLength(4);
    expect(result.entries.map((e) => e.playerId).sort()).toEqual([
      "p1", "p2", "p3", "p4",
    ]);
    expect(result.entries.find((e) => e.playerId === "p1")!.rank).toBe(1);
    expect(result.entries.find((e) => e.playerId === "p3")!.rank).toBe(2);
    expect(result.entries.find((e) => e.playerId === "p4")!.rank).toBe(3);
    expect(result.entries.find((e) => e.playerId === "p2")!.rank).toBe(3);
  });

  it("falls back to 'Unknown' for a player missing from the player table", async () => {
    installFixtures({
      status: "COMPLETED",
      players: [{ id: "p1", name: "Alice" }], // p2 deleted
      rounds: [
        fixtureRound({
          roundNumber: 1,
          koRoundIndex: 0,
          pairings: [
            { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          ],
        }),
      ],
    });

    const result = await calculateKoStandings("tid");
    expect(result.entries.find((e) => e.playerId === "p2")!.playerName).toBe(
      "Unknown",
    );
  });

  it("returns an empty standings list for a tournament with no rounds", async () => {
    installFixtures({ status: "SETUP", players, rounds: [] });
    const result = await calculateKoStandings("tid");
    expect(result.entries).toEqual([]);
    expect(result.isComplete).toBe(false);
  });
});

describe("calculateTeamKoStandings", () => {
  const teams = [
    { id: "t1", name: "Rooks" },
    { id: "t2", name: "Knights" },
    { id: "t3", name: "Bishops" },
    { id: "t4", name: "Pawns" },
  ];

  it("aggregates 2-game team matches (alternating home) and ranks a completed bracket", async () => {
    installFixtures({
      status: "COMPLETED",
      teams,
      rounds: [
        fixtureRound({
          roundNumber: 1,
          koRoundIndex: 0,
          teamPairings: [
            // Slot 1: t1 leads game 1, t2 wins on aggregate 5-3.
            { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 3, awayScore: 1 },
            { koBracketSlot: 1, koMatchNumber: 2, homeTeamId: "t2", awayTeamId: "t1", homeScore: 4, awayScore: 0 },
            // Slot 2: t3 wins both games.
            { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "t3", awayTeamId: "t4", homeScore: 3, awayScore: 1 },
            { koBracketSlot: 2, koMatchNumber: 2, homeTeamId: "t4", awayTeamId: "t3", homeScore: 1, awayScore: 3 },
          ],
        }),
        fixtureRound({
          roundNumber: 2,
          koRoundIndex: 1,
          teamPairings: [
            { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t2", awayTeamId: "t3", homeScore: 2.5, awayScore: 1.5 },
          ],
        }),
      ],
    });

    const result = await calculateTeamKoStandings("tid");

    expect(result.isComplete).toBe(true);
    expect(result.entries).toEqual([
      { rank: 1, playerId: "t2", playerName: "Knights", eliminatedInRound: null },
      { rank: 2, playerId: "t3", playerName: "Bishops", eliminatedInRound: null },
      { rank: 3, playerId: "t1", playerName: "Rooks", eliminatedInRound: null },
      { rank: 3, playerId: "t4", playerName: "Pawns", eliminatedInRound: null },
    ]);
  });

  it("lists a bye advancer as still in, never as a loser", async () => {
    installFixtures({
      status: "IN_PROGRESS",
      teams,
      rounds: [
        fixtureRound({
          roundNumber: 1,
          koRoundIndex: 0,
          teamPairings: [
            { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: null, homeScore: 4, awayScore: 0 },
            { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "t3", awayTeamId: "t4", homeScore: 3, awayScore: 1 },
          ],
        }),
      ],
    });

    const result = await calculateTeamKoStandings("tid");
    // The bye advancer and the match winner are still in; only the real
    // match's loser is out.
    expect(result.entries.map((e) => [e.playerId, e.rank])).toEqual([
      ["t1", 1],
      ["t3", 1],
      ["t4", 3],
    ]);
    expect(result.isComplete).toBe(false);
  });
});

describe("withdrawn finalists (F-A7)", () => {
  const semis = (team: boolean) =>
    fixtureRound({
      roundNumber: 1,
      koRoundIndex: 0,
      ...(team
        ? {
            teamPairings: [
              { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 3, awayScore: 1 },
              { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "t3", awayTeamId: "t4", homeScore: 3, awayScore: 1 },
            ],
          }
        : {
            pairings: [
              { koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
              { koBracketSlot: 2, koMatchNumber: 1, whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" },
            ],
          }),
    });

  it("KNOCKOUT: the finalist withdrawn before the final is second, the other the champion", async () => {
    installFixtures({
      status: "COMPLETED",
      players: [
        { id: "p1", name: "Alice", active: true },
        { id: "p2", name: "Bob", active: true },
        { id: "p3", name: "Cara", active: false },
        { id: "p4", name: "Dan", active: true },
      ],
      rounds: [semis(false)],
    });
    const result = await calculateKoStandings("tid");
    expect(result.entries.map((e) => [e.playerId, e.rank])).toEqual([
      ["p1", 1],
      ["p3", 2],
      ["p2", 3],
      ["p4", 3],
    ]);
  });

  it("KNOCKOUT_TEAM: the finalist team withdrawn before the final is second", async () => {
    installFixtures({
      status: "COMPLETED",
      teams: [
        { id: "t1", name: "Rooks", active: false },
        { id: "t2", name: "Knights", active: true },
        { id: "t3", name: "Bishops", active: true },
        { id: "t4", name: "Pawns", active: true },
      ],
      rounds: [semis(true)],
    });
    const result = await calculateTeamKoStandings("tid");
    expect(result.entries.map((e) => [e.playerId, e.rank])).toEqual([
      ["t3", 1],
      ["t1", 2],
      ["t2", 3],
      ["t4", 3],
    ]);
  });
});
