/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    categoryConfig: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    // Team leagues (Phase 3): the match facts' round days and club venues (none).
    roundSchedule: { findMany: vi.fn(async () => []) },
    clubVenue: { findMany: vi.fn(async () => []) },
    broadcastGame: { findMany: vi.fn() },
    // Stage pipeline (Phase 10). Every snapshot builder resolves the pipeline
    // first; a single-stage tournament returns an EMPTY stage list, which is what
    // keeps these snapshots byte-identical to their pre-pipeline shape.
    stage: { findMany: vi.fn(async () => []) },
    stageSlot: { findMany: vi.fn(async () => []) },
    stageGroup: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(),
}));
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: vi.fn(),
}));
vi.mock("@/lib/reports/crosstable", () => ({
  buildCrosstableMatrix: vi.fn(() => "individual-matrix"),
  buildTeamCrosstableMatrix: vi.fn(() => "team-matrix"),
}));

import { db } from "@/lib/db";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { buildCrosstableMatrix, buildTeamCrosstableMatrix } from "@/lib/reports/crosstable";
import {
  getStandingsSnapshot,
  getPairingsSnapshot,
  getLatestResultsSnapshot,
  getCrosstableSnapshot,
  getKoBracketSnapshot,
} from "@/lib/kiosk/snapshots";

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockRounds = vi.mocked(db.round.findMany);
const mockPairings = vi.mocked(db.pairing.findMany);
const mockTeamPairings = vi.mocked(db.teamPairing.findMany);
const mockBroadcastGames = vi.mocked(db.broadcastGame.findMany);
const mockCalcStandings = vi.mocked(calculateStandings);
const mockCalcTeamStandings = vi.mocked(calculateTeamStandings);
const mockCalcWam = vi.mocked(calculateWamStandings);
const mockBuildCrosstable = vi.mocked(buildCrosstableMatrix);
const mockBuildTeamCrosstable = vi.mocked(buildTeamCrosstableMatrix);

function baseMeta(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    name: "Spring Open",
    type: "SWISS",
    rounds: 7,
    koBracketFormat: null,
    koGrandFinalMode: null,
    ratedFide: false,
    fideRatingType: "NONE",
    sortingDisplay: "NATIONAL_RATING",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockBroadcastGames.mockResolvedValue([]);
});

describe("getStandingsSnapshot", () => {
  it("returns a wam variant with per-group rows/columns/flags", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "WAM" }) as never);
    mockCalcWam.mockResolvedValue({
      groups: [
        {
          groupName: "U12",
          completedRounds: 2,
          totalRounds: 5,
          standings: {
            rows: [
              { rank: 1, playerId: "p1", name: "Alice", rating: 1500, score: 2, tiebreaks: [{ type: "buchholz", value: 3 }] },
            ],
            tiebreakColumns: [{ type: "buchholz", abbreviation: "BH" }],
            droppedTiebreaks: ["sonneborn"],
          },
        },
        {
          groupName: "U18",
          completedRounds: 1,
          totalRounds: 5,
          standings: { rows: [], tiebreakColumns: [], droppedTiebreaks: [] },
        },
      ],
    } as never);

    const snap = await getStandingsSnapshot("t1");
    expect(snap.variant).toBe("wam");
    if (snap.variant !== "wam") throw new Error("expected wam");
    expect(snap.groups).toHaveLength(2);
    expect(snap.groups[0]).toMatchObject({
      groupName: "U12",
      completedRounds: 2,
      totalRounds: 5,
      tiebreaksDroppedUnrated: true,
    });
    expect(snap.groups[0].rows[0]).toMatchObject({
      playerId: "p1",
      withdrawn: false,
    });
    // no dropped tiebreaks -> flag false
    expect(snap.groups[1].tiebreaksDroppedUnrated).toBe(false);
    // withdrawn coerced to boolean even when undefined on the source row
    expect(snap.groups[1].rows).toEqual([]);
  });

  it("does not hit round/calculateStandings machinery for wam (short-circuits before round lookup)", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "WAM" }) as never);
    mockCalcWam.mockResolvedValue({ groups: [] } as never);
    await getStandingsSnapshot("t1");
    expect(mockRounds).not.toHaveBeenCalled();
    expect(mockCalcStandings).not.toHaveBeenCalled();
  });

  it("returns empty individual rows when no round has completed and none is explicitly requested", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([] as never);

    const snap = await getStandingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBeNull();
    expect(snap.rows).toEqual([]);
    expect(snap.tiebreakColumns).toEqual([]);
    expect(mockCalcStandings).not.toHaveBeenCalled();
  });

  it("returns empty team rows when no round has completed", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "SWISS_TEAM" }) as never);
    mockRounds.mockResolvedValue([] as never);

    const snap = await getStandingsSnapshot("t1");
    expect(snap.variant).toBe("team");
    if (snap.variant !== "team") throw new Error("expected team");
    expect(snap.round).toBeNull();
    expect(snap.rows).toEqual([]);
    expect(mockCalcTeamStandings).not.toHaveBeenCalled();
  });

  it("defaults to the latest COMPLETED round when upToRound is omitted", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([{ roundNumber: 2 }, { roundNumber: 5 }] as never);
    mockCalcStandings.mockResolvedValue({
      rows: [],
      tiebreakColumns: [],
      droppedTiebreaks: [],
    } as never);

    const snap = await getStandingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBe(5);
    expect(mockCalcStandings).toHaveBeenCalledWith("t1", 5);
  });

  it("honors an explicit upToRound over the latest completed round", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([{ roundNumber: 2 }, { roundNumber: 5 }] as never);
    mockCalcStandings.mockResolvedValue({
      rows: [],
      tiebreakColumns: [],
      droppedTiebreaks: [],
    } as never);

    const snap = await getStandingsSnapshot("t1", 2);
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBe(2);
    expect(mockCalcStandings).toHaveBeenCalledWith("t1", 2);
  });

  it("sets tiebreaksDroppedUnrated=true only when droppedTiebreaks is non-empty (individual)", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([{ roundNumber: 1 }] as never);
    mockCalcStandings.mockResolvedValue({
      rows: [],
      tiebreakColumns: [],
      droppedTiebreaks: ["buchholz"],
    } as never);

    const snap = await getStandingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.tiebreaksDroppedUnrated).toBe(true);
  });

  it("builds a team snapshot with mapped rows/tiebreak columns for an explicit round", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "RR_TEAM" }) as never);
    mockRounds.mockResolvedValue([{ roundNumber: 3 }] as never);
    mockCalcTeamStandings.mockResolvedValue({
      rows: [
        {
          rank: 1,
          teamId: "team1",
          name: "Rooks",
          shortName: "RK",
          averageRating: 1900,
          matchPoints: 4,
          gamePoints: 6,
          tiebreaks: [{ type: "spr", value: 10 }],
        },
      ],
      tiebreakColumns: [{ type: "spr", abbreviation: "SPR" }],
    } as never);

    const snap = await getStandingsSnapshot("t1", 3);
    expect(snap.variant).toBe("team");
    if (snap.variant !== "team") throw new Error("expected team");
    expect(snap.rows).toEqual([
      {
        rank: 1,
        teamId: "team1",
        name: "Rooks",
        shortName: "RK",
        averageRating: 1900,
        matchPoints: 4,
        gamePoints: 6,
        tiebreaks: [{ type: "spr", value: 10 }],
      },
    ]);
  });
});

describe("getPairingsSnapshot", () => {
  it("returns an 'empty' variant when there are no PAIRED/IN_PROGRESS/COMPLETED rounds", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "SCHEDULED", chess960Sp: null }] as never);

    const snap = await getPairingsSnapshot("t1");
    expect(snap.variant).toBe("empty");
    expect(mockPairings).not.toHaveBeenCalled();
  });

  it("prefers the active (PAIRED/IN_PROGRESS) round over a later-numbered completed one", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([
      { id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null },
      { id: "r2", roundNumber: 2, status: "PAIRED", chess960Sp: null },
    ] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBe(2);
    expect(snap.roundStatus).toBe("PAIRED");
  });

  it("prefers an active round even when a higher-numbered round is already COMPLETED", async () => {
    // Round order alone must not decide this — an out-of-order completion (round 3
    // finished while round 2 is still active, e.g. a late makeup game) must still
    // surface the active round so spectators see what's happening now.
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([
      { id: "r2", roundNumber: 2, status: "IN_PROGRESS", chess960Sp: null },
      { id: "r3", roundNumber: 3, status: "COMPLETED", chess960Sp: null },
    ] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBe(2);
    expect(snap.roundStatus).toBe("IN_PROGRESS");
  });

  it("falls back to the latest COMPLETED round when nothing is active", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([
      { id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null },
      { id: "r2", roundNumber: 2, status: "COMPLETED", chess960Sp: null },
    ] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBe(2);
  });

  it("honors an explicit selectedRound over the computed default", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([
      { id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null },
      { id: "r2", roundNumber: 2, status: "PAIRED", chess960Sp: null },
    ] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1", 1);
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.round).toBe(1);
  });

  it("reports availableRounds only for PAIRED/IN_PROGRESS/COMPLETED, excluding SCHEDULED", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([
      { id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null },
      { id: "r2", roundNumber: 2, status: "PAIRED", chess960Sp: null },
      { id: "r3", roundNumber: 3, status: "SCHEDULED", chess960Sp: null },
    ] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.availableRounds).toEqual([
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "PAIRED" },
    ]);
  });

  it("attaches chess960 info (TOURNAMENT mode) and null when chess960 is off", async () => {
    mockTournament.mockResolvedValue(
      baseMeta({ chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 }) as never,
    );
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.chess960).toEqual({ mode: "TOURNAMENT", sp: 518 });
  });

  it("resolves chess960 ROUND mode from the round's own chess960Sp", async () => {
    mockTournament.mockResolvedValue(baseMeta({ chess960: true, chess960Mode: "ROUND" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: 42 }] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.chess960).toEqual({ mode: "ROUND", sp: 42 });
  });

  it("resolves a null sp at the round level in GAME mode (each row/board carries its own SP instead)", async () => {
    mockTournament.mockResolvedValue(baseMeta({ chess960: true, chess960Mode: "GAME" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: 99 }] as never);
    mockPairings.mockResolvedValue([] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.chess960).toEqual({ mode: "GAME", sp: null });
  });

  it("maps individual pairing rows including live game refs matched by pairingId", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockPairings.mockResolvedValue([
      {
        id: "pairing1",
        boardNumber: 1,
        whitePlayer: { id: "w1", name: "Alice", group: null },
        blackPlayer: { id: "b1", name: "Bob", group: null },
        result: "NOT_PLAYED",
        chess960Sp: null,
      },
      {
        id: "pairing2",
        boardNumber: 2,
        whitePlayer: { id: "w2", name: "Cara", group: null },
        blackPlayer: null,
        result: "BYE",
        chess960Sp: null,
      },
    ] as never);
    mockBroadcastGames.mockResolvedValue([
      { id: "bg1", status: "LIVE", pairingId: "pairing1", boardPairingId: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.pairings).toEqual([
      {
        id: "pairing1",
        boardNumber: 1,
        whitePlayer: { id: "w1", name: "Alice" },
        blackPlayer: { id: "b1", name: "Bob" },
        result: "NOT_PLAYED",
        group: null,
        chess960Sp: null,
        liveGame: { id: "bg1", live: true },
      },
      {
        id: "pairing2",
        boardNumber: 2,
        whitePlayer: { id: "w2", name: "Cara" },
        blackPlayer: null,
        result: "BYE",
        group: null,
        chess960Sp: null,
        liveGame: null,
      },
    ]);
  });

  it("marks liveGame as not-live when a matched broadcast game isn't LIVE", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockPairings.mockResolvedValue([
      {
        id: "pairing1",
        boardNumber: 1,
        whitePlayer: { id: "w1", name: "Alice", group: null },
        blackPlayer: { id: "b1", name: "Bob", group: null },
        result: "NOT_PLAYED",
        chess960Sp: null,
      },
    ] as never);
    mockBroadcastGames.mockResolvedValue([
      { id: "bg1", status: "FINISHED", pairingId: "pairing1", boardPairingId: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.pairings[0].liveGame).toEqual({ id: "bg1", live: false });
  });

  it("groups WAM pairings by whitePlayer.group, sorted alphabetically, with '?' for missing group", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "WAM" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockPairings.mockResolvedValue([
      { id: "p1", boardNumber: 1, whitePlayer: { id: "w1", name: "A", group: "U18" }, blackPlayer: null, result: "BYE", chess960Sp: null },
      { id: "p2", boardNumber: 1, whitePlayer: { id: "w2", name: "B", group: "U12" }, blackPlayer: null, result: "BYE", chess960Sp: null },
      { id: "p3", boardNumber: 2, whitePlayer: { id: "w3", name: "C", group: null }, blackPlayer: null, result: "BYE", chess960Sp: null },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    expect(snap.variant).toBe("wam");
    if (snap.variant !== "wam") throw new Error("expected wam");
    expect(snap.groups.map((g) => g.groupName)).toEqual(["?", "U12", "U18"]);
    expect(snap.groups.find((g) => g.groupName === "U12")!.pairings).toHaveLength(1);
  });

  it("maps team pairing rows including per-board live game refs matched by boardPairingId", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "SWISS_TEAM" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockTeamPairings.mockResolvedValue([
      {
        id: "tp1",
        homeTeam: { id: "home", name: "Rooks" },
        awayTeam: { id: "away", name: "Bishops" },
        homeScore: 2.5,
        awayScore: 1.5,
        boardPairings: [
          {
            id: "bp1",
            boardNumber: 1,
            whitePlayer: { name: "Alice" },
            blackPlayer: { name: "Bob" },
            result: "WHITE_WIN",
            chess960Sp: null,
          },
        ],
      },
    ] as never);
    mockBroadcastGames.mockResolvedValue([
      { id: "bg1", status: "LIVE", pairingId: null, boardPairingId: "bp1" },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    expect(snap.variant).toBe("team");
    if (snap.variant !== "team") throw new Error("expected team");
    expect(snap.teamPairings).toEqual([
      {
        id: "tp1",
        homeTeam: { id: "home", name: "Rooks" },
        awayTeam: { id: "away", name: "Bishops" },
        homeScore: 2.5,
        awayScore: 1.5,
        facts: null,
        boards: [
          {
            boardNumber: 1,
            whitePlayerName: "Alice",
            blackPlayerName: "Bob",
            result: "WHITE_WIN",
            chess960Sp: null,
            liveGame: { id: "bg1", live: true },
          },
        ],
      },
    ]);
  });

  it("defaults a team's null awayTeam and missing board player names", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "SWISS_TEAM" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockTeamPairings.mockResolvedValue([
      {
        id: "tp1",
        homeTeam: { id: "home", name: "Rooks" },
        awayTeam: null,
        homeScore: 4,
        awayScore: 0,
        boardPairings: [
          {
            id: "bp1",
            boardNumber: 1,
            whitePlayer: null,
            blackPlayer: null,
            result: "BYE",
            chess960Sp: null,
          },
        ],
      },
    ] as never);

    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "team") throw new Error("expected team");
    expect(snap.teamPairings[0].awayTeam).toBeNull();
    expect(snap.teamPairings[0].boards[0]).toMatchObject({
      whitePlayerName: "",
      blackPlayerName: null,
    });
  });
});

describe("getLatestResultsSnapshot", () => {
  it("clamps limit to [1,50] and floors non-integers", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockPairings.mockResolvedValue([] as never);

    await getLatestResultsSnapshot("t1", 0);
    expect(mockPairings.mock.calls[0]![0]).toMatchObject({ take: 1 });

    await getLatestResultsSnapshot("t1", -5);
    expect(mockPairings.mock.calls[1]![0]).toMatchObject({ take: 1 });

    await getLatestResultsSnapshot("t1", 3.9);
    expect(mockPairings.mock.calls[2]![0]).toMatchObject({ take: 3 });

    await getLatestResultsSnapshot("t1", 1000);
    expect(mockPairings.mock.calls[3]![0]).toMatchObject({ take: 50 });
  });

  it("defaults to a limit of 20 when omitted", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockPairings.mockResolvedValue([] as never);

    await getLatestResultsSnapshot("t1");
    expect(mockPairings.mock.calls[0]![0]).toMatchObject({ take: 20 });
  });

  it("maps individual entries with ISO updatedAt and board/round info", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    const updatedAt = new Date("2026-01-05T10:00:00.000Z");
    mockPairings.mockResolvedValue([
      {
        id: "pairing1",
        boardNumber: 1,
        whitePlayer: { name: "Alice" },
        blackPlayer: { name: "Bob" },
        result: "WHITE_WIN",
        round: { roundNumber: 3 },
        updatedAt,
      },
    ] as never);

    const snap = await getLatestResultsSnapshot("t1");
    expect(snap.entries).toEqual([
      {
        pairingId: "pairing1",
        kind: "individual",
        roundNumber: 3,
        boardNumber: 1,
        whitePlayerName: "Alice",
        blackPlayerName: "Bob",
        result: "WHITE_WIN",
        updatedAt: updatedAt.toISOString(),
      },
    ]);
  });

  it("maps team-match entries for team tournaments", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "KNOCKOUT_TEAM" }) as never);
    const updatedAt = new Date("2026-02-01T12:00:00.000Z");
    mockTeamPairings.mockResolvedValue([
      {
        id: "tp1",
        homeTeam: { name: "Rooks" },
        awayTeam: { name: "Bishops" },
        homeScore: 3,
        awayScore: 1,
        round: { roundNumber: 2 },
        updatedAt,
      },
    ] as never);

    const snap = await getLatestResultsSnapshot("t1");
    expect(snap.entries).toEqual([
      {
        pairingId: "tp1",
        kind: "team-match",
        roundNumber: 2,
        homeTeamName: "Rooks",
        awayTeamName: "Bishops",
        homeScore: 3,
        awayScore: 1,
        updatedAt: updatedAt.toISOString(),
      },
    ]);
    expect(mockPairings).not.toHaveBeenCalled();
  });

  it("defaults a team-match awayTeamName to null when there is no away team", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "RR_TEAM" }) as never);
    mockTeamPairings.mockResolvedValue([
      {
        id: "tp1",
        homeTeam: { name: "Rooks" },
        awayTeam: null,
        homeScore: 4,
        awayScore: 0,
        round: { roundNumber: 1 },
        updatedAt: new Date(),
      },
    ] as never);

    const snap = await getLatestResultsSnapshot("t1");
    expect(snap.entries[0]).toMatchObject({ awayTeamName: null });
  });
});

/** The rows of an ungrouped crosstable snapshot (the grouped variant has `groups`). */
function rowsOf(snap: Awaited<ReturnType<typeof getCrosstableSnapshot>>) {
  return snap.variant === "grouped" ? undefined : snap.rows;
}

describe("getCrosstableSnapshot", () => {
  it("returns empty individual rows when no round has completed", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds.mockResolvedValue([] as never);

    const snap = await getCrosstableSnapshot("t1");
    expect(snap.variant).toBe("individual");
    expect(snap.round).toBeNull();
    expect(rowsOf(snap)).toEqual([]);
    expect(mockCalcStandings).not.toHaveBeenCalled();
  });

  it("returns empty team rows when no round has completed", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "SWISS_TEAM" }) as never);
    mockRounds.mockResolvedValue([] as never);

    const snap = await getCrosstableSnapshot("t1");
    expect(snap.variant).toBe("team");
    expect(snap.round).toBeNull();
    expect(rowsOf(snap)).toEqual([]);
  });

  it("builds an individual crosstable from the latest completed round", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockRounds
      .mockResolvedValueOnce([{ roundNumber: 1 }, { roundNumber: 4 }] as never) // completedRounds lookup
      .mockResolvedValueOnce([{ roundNumber: 1, pairings: [] }, { roundNumber: 4, pairings: [] }] as never); // roundsData lookup
    mockCalcStandings.mockResolvedValue({ rows: [], tiebreakColumns: [] } as never);

    const snap = await getCrosstableSnapshot("t1");
    expect(snap.variant).toBe("individual");
    expect(snap.round).toBe(4);
    expect(mockCalcStandings).toHaveBeenCalledWith("t1", 4);
    expect(mockBuildCrosstable).toHaveBeenCalled();
    expect(rowsOf(snap)).toBe("individual-matrix");
  });

  it("builds a team crosstable from the latest completed round", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "RR_TEAM" }) as never);
    mockRounds
      .mockResolvedValueOnce([{ roundNumber: 2 }] as never)
      .mockResolvedValueOnce([{ roundNumber: 2, teamPairings: [] }] as never);
    mockCalcTeamStandings.mockResolvedValue({ rows: [], tiebreakColumns: [] } as never);

    const snap = await getCrosstableSnapshot("t1");
    expect(snap.variant).toBe("team");
    expect(snap.round).toBe(2);
    expect(mockCalcTeamStandings).toHaveBeenCalledWith("t1", 2);
    expect(mockBuildTeamCrosstable).toHaveBeenCalled();
    expect(rowsOf(snap)).toBe("team-matrix");
  });
});

describe("getKoBracketSnapshot", () => {
  it("returns an empty rounds array with bracket metadata when there are no rounds", async () => {
    mockTournament.mockResolvedValue(
      baseMeta({ koBracketFormat: "SINGLE_ELIM", koGrandFinalMode: "SINGLE_GAME" }) as never,
    );
    mockRounds.mockResolvedValue([] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(snap.rounds).toEqual([]);
    expect(snap.bracketFormat).toBe("SINGLE_ELIM");
    expect(snap.grandFinalMode).toBe("SINGLE_GAME");
  });

  it("maps individual KO matches with resolved chess960 SP per round (ROUND mode)", async () => {
    mockTournament.mockResolvedValue(
      baseMeta({ type: "KNOCKOUT", chess960: true, chess960Mode: "ROUND" }) as never,
    );
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: 77 }] as never);
    mockPairings.mockResolvedValue([
      {
        id: "pairing1",
        koMatchNumber: 1,
        koBracketSlot: 0,
        whitePlayer: { name: "Alice" },
        blackPlayer: { name: "Bob" },
        result: "WHITE_WIN",
        chess960Sp: 77,
      },
    ] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(snap.chess960Mode).toBe("ROUND");
    expect(snap.rounds).toHaveLength(1);
    expect(snap.rounds[0].chess960Sp).toBe(77);
    expect(snap.rounds[0].matches[0]).toMatchObject({
      matchNumber: 1,
      bracketSlot: 0,
      whitePlayerName: "Alice",
      blackPlayerName: "Bob",
      whiteTeamName: null,
      blackTeamName: null,
      result: "WHITE_WIN",
      boards: [],
    });
  });

  it("defaults matchNumber to 0 when koMatchNumber is missing", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "KNOCKOUT" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null }] as never);
    mockPairings.mockResolvedValue([
      {
        id: "pairing1",
        koMatchNumber: null,
        koBracketSlot: null,
        whitePlayer: null,
        blackPlayer: null,
        result: "NOT_PLAYED",
        chess960Sp: null,
      },
    ] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(snap.rounds[0].matches[0]).toMatchObject({
      matchNumber: 0,
      bracketSlot: null,
      whitePlayerName: null,
      blackPlayerName: null,
    });
  });

  it("maps team KO matches with per-board results and live refs", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "KNOCKOUT_TEAM" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null }] as never);
    mockTeamPairings.mockResolvedValue([
      {
        id: "tp1",
        koMatchNumber: 1,
        koBracketSlot: 0,
        homeTeam: { name: "Rooks" },
        awayTeam: { name: "Bishops" },
        homeScore: 2.5,
        awayScore: 1.5,
        boardPairings: [
          {
            id: "bp1",
            boardNumber: 1,
            whitePlayer: { name: "Alice" },
            blackPlayer: { name: "Bob" },
            result: "WHITE_WIN",
            chess960Sp: null,
          },
        ],
      },
    ] as never);
    mockBroadcastGames.mockResolvedValue([
      { id: "bg1", status: "LIVE", pairingId: null, boardPairingId: "bp1" },
    ] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(snap.rounds[0].matches[0]).toMatchObject({
      matchNumber: 1,
      bracketSlot: 0,
      whiteTeamName: "Rooks",
      blackTeamName: "Bishops",
      whitePlayerName: null,
      blackPlayerName: null,
      result: "2.5-1.5",
    });
    expect(snap.rounds[0].matches[0].boards).toEqual([
      {
        boardNumber: 1,
        whitePlayerName: "Alice",
        blackPlayerName: "Bob",
        result: "WHITE_WIN",
        chess960Sp: null,
        liveGame: { id: "bg1", live: true },
      },
    ]);
  });

  it("defaults a KO team match's missing away team to null and koMatchNumber to 0", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "KNOCKOUT_TEAM" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "COMPLETED", chess960Sp: null }] as never);
    mockTeamPairings.mockResolvedValue([
      {
        id: "tp1",
        koMatchNumber: null,
        koBracketSlot: null,
        homeTeam: null,
        awayTeam: null,
        homeScore: 4,
        awayScore: 0,
        boardPairings: [],
      },
    ] as never);

    const snap = await getKoBracketSnapshot("t1");
    expect(snap.rounds[0].matches[0]).toMatchObject({
      matchNumber: 0,
      whiteTeamName: null,
      blackTeamName: null,
    });
  });
});

describe("defined order of the result ticker and the knockout bracket (finding 102)", () => {
  it("the ticker orders newest first, a tie by the later round, then the later board, then id (the clock's order)", async () => {
    mockTournament.mockResolvedValue(baseMeta() as never);
    mockPairings.mockResolvedValue([] as never);
    await getLatestResultsSnapshot("t1");
    expect(mockPairings.mock.calls[0]![0]).toMatchObject({
      orderBy: [{ updatedAt: "desc" }, { round: { roundNumber: "desc" } }, { boardNumber: "desc" }, { id: "desc" }],
    });
  });

  it("an individual bracket round orders its games by game, board, slot, then id", async () => {
    mockTournament.mockResolvedValue(baseMeta({ type: "KNOCKOUT" }) as never);
    mockRounds.mockResolvedValue([{ id: "r1", roundNumber: 1, status: "PAIRED", chess960Sp: null }] as never);
    mockPairings.mockResolvedValue([] as never);
    await getKoBracketSnapshot("t1");
    expect(mockPairings.mock.calls.at(-1)![0]).toMatchObject({
      where: { roundId: "r1" },
      orderBy: [{ koMatchNumber: "asc" }, { boardNumber: "asc" }, { koBracketSlot: "asc" }, { id: "asc" }],
    });
  });
});
