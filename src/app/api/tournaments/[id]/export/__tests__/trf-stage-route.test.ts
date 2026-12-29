// src/app/api/tournaments/[id]/export/__tests__/trf-stage-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/trf` with the Phase-11 stage picker
 * (docs/plans/multi-stage-pipeline.md §Exports).
 *
 * Contract, in priority order:
 *  1. a SINGLE-stage tournament answers exactly as before — same query, same type
 *     gate, same file (the pure-builder byte-identity pin lives in
 *     `src/lib/export/__tests__/trf-stage-export.test.ts`);
 *  2. a pipeline REQUIRES `?stageId=` — never a silently flattened file;
 *  3. only Swiss/round-robin stages are exportable, everything else is gated;
 *  4. the chosen stage is self-contained: its rounds renumbered 1..n, its own
 *     roster as the player list, its own round count in the header.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));

const buildTrfExport = vi.fn((..._args: unknown[]) => "TRF-OUTPUT");
vi.mock("@/lib/export/trf-export", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/trf-export")>();
  return { ...actual, buildTrfExport: (...a: unknown[]) => buildTrfExport(...a) };
});

// The rank column's standings (FINDING-02): stubbed, the route only passes them on.
const loadTrfRanks = vi.fn(async (..._args: unknown[]) => new Map<string, number>());
vi.mock("@/lib/export/trf-ranks", () => ({
  loadTrfRanks: (...a: unknown[]) => loadTrfRanks(...a),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
const stageSlotFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
    stageSlot: { findMany: (...a: unknown[]) => stageSlotFindMany(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/trf/route";

const params = Promise.resolve({ id: "t1" });
function req(query = "") {
  return new Request(`https://x/api/tournaments/t1/export/trf${query}`);
}

function player(id: string, rank: number) {
  return {
    id,
    name: `Player ${rank}`,
    startingRank: rank,
    title: null,
    ratingInternational: 2000 + rank,
    fideId: null,
    birthDate: null,
    federation: "GER",
    sex: "M",
  };
}

function round(roundNumber: number, stageId: string, white: string, black: string) {
  return {
    roundNumber,
    stageId,
    pairings: [
      { whitePlayerId: white, blackPlayerId: black, result: "WHITE_WIN" },
    ],
  };
}

const TOURNAMENT = {
  id: "t1",
  name: "Pipeline Open",
  type: "SWISS",
  location: "Stuttgart",
  federation: "GER",
  chiefArbiter: null,
  deputyChiefArbiter: null,
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-05"),
  timeControl: "90/40+30",
  rounds: 7,
  remarks: null,
  fideEventCode: null,
  players: [player("p1", 1), player("p2", 2), player("p3", 3), player("p4", 4)],
  roundsList: [
    round(1, "s0", "p1", "p3"),
    round(2, "s0", "p2", "p4"),
    round(6, "s1", "p1", "p2"),
    round(7, "s1", "p2", "p1"),
  ],
};

const QUALIFIER = { id: "s0", name: "Vorrunde", pairingSystem: "SWISS", index: 0 };
const BRACKET = { id: "s1", name: "Endrunde", pairingSystem: "KNOCKOUT", index: 1 };

beforeEach(() => {
  vi.clearAllMocks();
  buildTrfExport.mockReturnValue("TRF-OUTPUT");
  tournamentFindUnique.mockResolvedValue(TOURNAMENT);
  stageFindMany.mockResolvedValue([QUALIFIER, BRACKET]);
  stageSlotFindMany.mockResolvedValue([]);
});

describe("withdrawn players", () => {
  test("the query loads withdrawn players too, with their active flag", async () => {
    // A player deactivated mid-event still played rated games. Filtering the
    // roster to `active: true` dropped them (and their opponents' games) from
    // the file, so FIDE never rated those games. The builder decides who
    // stays (active OR paired) — the query must hand it everyone.
    stageFindMany.mockResolvedValue([QUALIFIER]);
    await GET(req(), { params });
    const query = tournamentFindUnique.mock.calls[0]![0] as {
      select: { players: { where?: unknown; select: Record<string, unknown> } };
    };
    expect(query.select.players.where).toBeUndefined();
    expect(query.select.players.select.active).toBe(true);
  });
});

describe("a round-robin round's schedule flag (withdrawal credit, open issues A18)", () => {
  const RR = { ...TOURNAMENT, type: "ROUND_ROBIN", roundsList: [round(1, "s0", "p1", "p3"), round(2, "s0", "p2", "p4")] };
  const scheduledFlags = () =>
    (buildTrfExport.mock.calls[0] as unknown as [unknown, unknown, { scheduled?: boolean }[]])[2].map((r) => r.scheduled);

  test("the query reads the tournament's rrMode", async () => {
    stageFindMany.mockResolvedValue([{ ...QUALIFIER, pairingSystem: "ROUND_ROBIN" }]);
    tournamentFindUnique.mockResolvedValue({ ...RR, rrMode: "standard" });
    await GET(req(), { params });
    const query = tournamentFindUnique.mock.calls[0]![0] as { select: Record<string, unknown> };
    expect(query.select.rrMode).toBe(true);
  });

  test("standard mode: the rounds are a schedule; manual mode: paired one at a time", async () => {
    stageFindMany.mockResolvedValue([{ ...QUALIFIER, pairingSystem: "ROUND_ROBIN" }]);
    tournamentFindUnique.mockResolvedValue({ ...RR, rrMode: "standard" });
    await GET(req(), { params });
    expect(scheduledFlags()).toEqual([true, true]);

    buildTrfExport.mockClear();
    tournamentFindUnique.mockResolvedValue({ ...RR, rrMode: "manual" });
    await GET(req(), { params });
    expect(scheduledFlags()).toEqual([false, false]);
  });
});

describe("single-stage tournaments are untouched", () => {
  test("no stageId: every completed round, the tournament's own round count", async () => {
    stageFindMany.mockResolvedValue([QUALIFIER]);
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("TRF-OUTPUT");
    const [info, players, rounds] = buildTrfExport.mock.calls[0] as unknown as [
      { name: string; rounds: number; type: string },
      unknown[],
      { roundNumber: number }[],
    ];
    expect(info.name).toBe("Pipeline Open");
    expect(info.rounds).toBe(7);
    expect(info.type).toBe("SWISS");
    expect(players).toHaveLength(4);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 6, 7]);
    expect(stageSlotFindMany).not.toHaveBeenCalled();
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="pipeline-open.trf"',
    );
  });

  test("an unsupported tournament type keeps its long-standing message", async () => {
    stageFindMany.mockResolvedValue([QUALIFIER]);
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type: "KNOCKOUT" });
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfExportIndividualSwissRrOnly");
  });

  test("a stageId that names the one stage is honoured, a stale one is an error", async () => {
    stageFindMany.mockResolvedValue([QUALIFIER]);
    const ok = await GET(req("?stageId=s0"), { params });
    expect(ok.status).toBe(200);

    const stale = await GET(req("?stageId=nope"), { params });
    expect(stale.status).toBe(400);
    expect(await stale.text()).toBe("apiError.trfStageNotFound");
  });
});

describe("a pipeline must pick a stage", () => {
  test("no stageId → 400, never a flattened file", async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfStageRequired");
    expect(buildTrfExport).not.toHaveBeenCalled();
  });

  test("a bracket stage is gated with the stage-level message", async () => {
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfStageNotExportable");
    expect(buildTrfExport).not.toHaveBeenCalled();
  });

  test("a placement stage is gated too", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { ...BRACKET, pairingSystem: "PLACEMENT_BRACKET" },
    ]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfStageNotExportable");
  });

  test("a team stage is gated too", async () => {
    stageFindMany.mockResolvedValue([
      { ...QUALIFIER, pairingSystem: "SWISS_TEAM" },
      BRACKET,
    ]);
    const res = await GET(req("?stageId=s0"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfStageNotExportable");
  });

  test("an unknown stage id is an error, not a fallback", async () => {
    const res = await GET(req("?stageId=ghost"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfStageNotFound");
  });

  test("a blank stageId fails Zod validation", async () => {
    const res = await GET(req("?stageId=%20%20"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfStageInvalid");
  });
});

describe("the chosen stage is a self-contained event", () => {
  test("stage 0 of a pipeline: its own rounds, renumbered, whole active field", async () => {
    const res = await GET(req("?stageId=s0"), { params });
    expect(res.status).toBe(200);
    const [info, players, rounds] = buildTrfExport.mock.calls[0] as unknown as [
      { name: string; rounds: number; type: string },
      unknown[],
      { roundNumber: number }[],
    ];
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(info.rounds).toBe(2);
    expect(info.name).toBe("Pipeline Open - Vorrunde");
    expect(players).toHaveLength(4);
    // Stage 0's roster is the whole field, so its slots are never queried.
    expect(stageSlotFindMany).not.toHaveBeenCalled();
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="pipeline-open-vorrunde.trf"',
    );
  });

  test("a later Swiss/RR stage is scoped to its StageSlot roster and renumbered 1..n", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalrunde", pairingSystem: "ROUND_ROBIN", index: 1 },
    ]);
    stageSlotFindMany.mockResolvedValue([
      { playerId: "p1" },
      { playerId: "p2" },
    ]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(200);
    const [info, players, rounds] = buildTrfExport.mock.calls[0] as unknown as [
      { rounds: number; type: string },
      { id: string }[],
      { roundNumber: number }[],
    ];
    // Global rounds 6 and 7 become 1 and 2.
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2]);
    expect(info.rounds).toBe(2);
    expect(info.type).toBe("ROUND_ROBIN");
    // Eliminated players never appear with a row of unplayed rounds.
    expect(players.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(stageSlotFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { stageId: "s1" } }),
    );
  });

  test("an empty StageSlot roster falls back to the active field, never to nothing", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalrunde", pairingSystem: "SWISS", index: 1 },
    ]);
    stageSlotFindMany.mockResolvedValue([]);
    await GET(req("?stageId=s1"), { params });
    const [, players] = buildTrfExport.mock.calls[0] as unknown as [unknown, unknown[]];
    expect(players).toHaveLength(4);
  });

  test("a grouped later stage: one file across its groups (StageGroups are never read)", async () => {
    // The db mock has no `stageGroup`: a read would throw.
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalgruppen", pairingSystem: "ROUND_ROBIN", index: 1 },
    ]);
    stageSlotFindMany.mockResolvedValue([
      { playerId: "p1", groupId: "gA" },
      { playerId: "p2", groupId: "gA" },
      { playerId: "p3", groupId: "gB" },
    ]);
    const res = await GET(req("?stageId=s1"), { params });
    expect(res.status).toBe(200);
    const [, players] = buildTrfExport.mock.calls[0] as unknown as [unknown, { id: string }[]];
    expect(players.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  test("the roster is read by player id: a team-only and an empty slot are dropped, a both-ids slot counts as its player", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalrunde", pairingSystem: "ROUND_ROBIN", index: 1 },
    ]);
    stageSlotFindMany.mockResolvedValue([
      { playerId: "p2", teamId: null },
      { playerId: null, teamId: "t1" },
      { playerId: null, teamId: null },
      { playerId: "p4", teamId: "t2" },
    ]);
    await GET(req("?stageId=s1"), { params });
    const [, players] = buildTrfExport.mock.calls[0] as unknown as [unknown, { id: string }[]];
    // The tournament's player order, not the seed order.
    expect(players.map((p) => p.id)).toEqual(["p2", "p4"]);
  });

  test("slots carrying only team ids leave the roster empty: the whole field", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalrunde", pairingSystem: "SWISS", index: 1 },
    ]);
    stageSlotFindMany.mockResolvedValue([{ playerId: null, teamId: "t1" }]);
    await GET(req("?stageId=s1"), { params });
    const [, players] = buildTrfExport.mock.calls[0] as unknown as [unknown, unknown[]];
    expect(players).toHaveLength(4);
  });

  test("check mode reports on the same scoped field", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalrunde", pairingSystem: "ROUND_ROBIN", index: 1 },
    ]);
    stageSlotFindMany.mockResolvedValue([{ playerId: "p1" }]);
    const res = await GET(req("?stageId=s1&check=1"), { params });
    expect(res.status).toBe(200);
    expect(buildTrfExport).not.toHaveBeenCalled();
    expect(stageSlotFindMany).toHaveBeenCalledTimes(1);
  });

  test("a playoff mini-stage (round-robin Stichkampf) is exportable", async () => {
    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "sp", name: "Stichkampf", pairingSystem: "ROUND_ROBIN", index: 1 },
      { ...BRACKET, index: 2 },
    ]);
    stageSlotFindMany.mockResolvedValue([{ playerId: "p1" }, { playerId: "p2" }]);
    tournamentFindUnique.mockResolvedValue({
      ...TOURNAMENT,
      roundsList: [...TOURNAMENT.roundsList, round(5, "sp", "p1", "p2")],
    });
    const res = await GET(req("?stageId=sp"), { params });
    expect(res.status).toBe(200);
    const [info, , rounds] = buildTrfExport.mock.calls[0] as unknown as [
      { rounds: number },
      unknown,
      { roundNumber: number }[],
    ];
    expect(rounds.map((r) => r.roundNumber)).toEqual([1]);
    expect(info.rounds).toBe(1);
  });

  test("the rank column: the standings of the exported scope are passed to the builder (FINDING-02)", async () => {
    const ranks = new Map([["p3", 1], ["p1", 2]]);
    loadTrfRanks.mockResolvedValue(ranks);
    stageFindMany.mockResolvedValue([QUALIFIER]);
    await GET(req(), { params });
    expect(loadTrfRanks).toHaveBeenLastCalledWith("t1", "SWISS", null);
    expect(buildTrfExport.mock.calls[0]![3]).toBe(ranks);

    stageFindMany.mockResolvedValue([
      QUALIFIER,
      { id: "s1", name: "Finalrunde", pairingSystem: "ROUND_ROBIN", index: 1 },
    ]);
    await GET(req("?stageId=s1"), { params });
    expect(loadTrfRanks).toHaveBeenLastCalledWith("t1", "SWISS", "s1");
  });

  test("404 when the tournament does not exist", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await GET(req(), { params });
    expect(res.status).toBe(404);
  });
});
