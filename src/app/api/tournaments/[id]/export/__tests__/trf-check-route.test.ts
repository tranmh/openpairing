// src/app/api/tournaments/[id]/export/__tests__/trf-check-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/trf?check=1` — the pre-download check the
 * export button runs. It answers JSON listing every player of the file that
 * lacks a birth date, FIDE ID or federation code (FIDE does not rate a file
 * without them), computed over EXACTLY the player list and rounds the real
 * download would use: same type/stage gates, same StageSlot roster.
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
  ratedFide: true,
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
  stageFindMany.mockResolvedValue([QUALIFIER]);
  stageSlotFindMany.mockResolvedValue([]);
});

type CheckBody = {
  playerCount: number;
  counts: { birthDate: number; fideId: number; federation: number };
  players: { id: string; name: string; startingRank: number; missing: string[] }[];
};

describe("?check=1", () => {
  test("answers JSON with the missing-data report instead of the file", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...TOURNAMENT,
      players: [
        { ...player("p1", 1), fideId: "1503014", birthDate: new Date("1990-01-01") },
        player("p2", 2),
        { ...player("p3", 3), fideId: "4611", birthDate: new Date("1980-01-01"), federation: null },
        { ...player("p4", 4), fideId: "4612", birthDate: new Date("1981-01-01") },
      ],
    });
    const res = await GET(req("?check=1"), { params });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(res.headers.get("Content-Disposition")).toBeNull();
    const body = (await res.json()) as CheckBody;
    expect(body.playerCount).toBe(4);
    expect(body.counts).toEqual({ name: 0, birthDate: 1, fideId: 1, federation: 1 });
    expect(body.players).toEqual([
      { id: "p2", name: "Player 2", startingRank: 2, missing: ["birthDate", "fideId"] },
      { id: "p3", name: "Player 3", startingRank: 3, missing: ["federation"] },
    ]);
    expect(buildTrfExport).not.toHaveBeenCalled();
  });

  // Altbach FINDING-40: FIDE rates nobody in a tournament not rated by FIDE,
  // so the button has nothing to warn about there.
  test("a tournament not rated by FIDE lists nobody", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, ratedFide: false });
    const res = await GET(req("?check=1"), { params });
    expect(res.status).toBe(200);
    const body = (await res.json()) as CheckBody & { fideRated: boolean };
    expect(body).toMatchObject({ fideRated: false, playerCount: 4, players: [] });
    const query = tournamentFindUnique.mock.calls[0]![0] as { select: Record<string, unknown> };
    expect(query.select.ratedFide).toBe(true);
  });

  test("a stage check covers only that stage's StageSlot roster", async () => {
    const LATER = { id: "s1", name: "Finale", pairingSystem: "ROUND_ROBIN", index: 1 };
    stageFindMany.mockResolvedValue([QUALIFIER, LATER]);
    stageSlotFindMany.mockResolvedValue([{ playerId: "p1" }, { playerId: "p2" }]);
    const res = await GET(req("?stageId=s1&check=1"), { params });
    expect(res.status).toBe(200);
    const body = (await res.json()) as CheckBody;
    expect(body.playerCount).toBe(2);
    expect(body.players.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  test("the download gates still apply", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type: "KNOCKOUT" });
    const res = await GET(req("?check=1"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.trfExportIndividualSwissRrOnly");

    stageFindMany.mockResolvedValue([QUALIFIER, BRACKET]);
    tournamentFindUnique.mockResolvedValue(TOURNAMENT);
    const pipeline = await GET(req("?check=1"), { params });
    expect(pipeline.status).toBe(400);
    expect(await pipeline.text()).toBe("apiError.trfStageRequired");
  });

  test("without check=1 the file is downloaded as before", async () => {
    for (const query of ["", "?check=0"]) {
      buildTrfExport.mockClear();
      const res = await GET(req(query), { params });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("TRF-OUTPUT");
      expect(buildTrfExport).toHaveBeenCalledTimes(1);
    }
  });
});
