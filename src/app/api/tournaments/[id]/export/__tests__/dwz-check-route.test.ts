import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/dwz?check=1` (altbach-day FINDING-36): the
 * overview's Export DWZ button asks first, so a file the DSB format cannot
 * hold (a player without birth year, no time control, …) is explained on the
 * dashboard instead of the browser leaving for the plain-text 400.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const tournamentFindUnique = vi.fn();
const teamPairingFindMany = vi.fn(async () => [] as unknown[]);
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    teamPairing: { findMany: (...a: unknown[]) => teamPairingFindMany(...(a as [])) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/dwz/route";

const params = Promise.resolve({ id: "t1" });
const url = (q = "") => new Request(`https://x/api/tournaments/t1/export/dwz${q}`);

function player(rank: number, birthDate: Date | null = new Date(Date.UTC(2015, 0, 1))) {
  return {
    id: `p${rank}`,
    name: `Player ${rank}`,
    startingRank: rank,
    ratingInternational: 0,
    fideId: null,
    nationalId: null,
    pkz: null,
    club: null,
    birthDate,
    sex: "M",
    active: true,
  };
}

const TOURNAMENT = {
  id: "t1",
  name: "SSGT",
  type: "SWISS",
  isTestCopy: false,
  testCopyOfId: null,
  location: "Altbach",
  chiefArbiter: "Leitung",
  organizer: null,
  website: null,
  remarks: null,
  ageGroups: null,
  dateFrom: new Date("2026-06-14"),
  dateTo: new Date("2026-06-14"),
  timeControl: "15 min",
  rounds: 1,
  players: [player(1), player(2)],
  roundsList: [
    { roundNumber: 1, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }], teamPairings: [] },
  ],
};

beforeEach(() => vi.clearAllMocks());

describe("Export DWZ ?check=1", () => {
  test("a complete tournament: { ok: true }, no file", async () => {
    tournamentFindUnique.mockResolvedValue(TOURNAMENT);
    const res = await GET(url("?check=1"), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test("final review: a team tournament with results not approved yet: { ok: true } with notices naming the matches", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...TOURNAMENT,
      type: "RR_TEAM",
      roundsList: [{ roundNumber: 1, pairings: [], teamPairings: [{ boardPairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }] }] }],
    });
    teamPairingFindMany.mockResolvedValueOnce([{ round: { roundNumber: 1 }, homeTeam: { name: "Home" }, awayTeam: { name: "Away" } }]);
    const body = await (await GET(url("?check=1"), { params })).json();
    expect(body).toEqual({ ok: true, title: "apiError.dwzExportUnapproved", notices: ["apiError.dwzExportUnapprovedMatch"] });
    expect(teamPairingFindMany.mock.calls.at(-1)).toBeDefined();
    // An individual tournament reads no team match.
    teamPairingFindMany.mockClear();
    tournamentFindUnique.mockResolvedValue(TOURNAMENT);
    expect(await (await GET(url("?check=1"), { params })).json()).toEqual({ ok: true });
    expect(teamPairingFindMany).not.toHaveBeenCalled();
  });

  test("a player without birth year: 200 { ok: false } naming the player; the download stays the plain-text 400", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, players: [player(1), player(2, null)] });
    const res = await GET(url("?check=1"), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: false,
      title: "apiError.dwzExportIncomplete",
      issues: ["apiError.dwzExportIssueMissingBirthYear: Player 2"],
    });

    const download = await GET(url(), { params });
    expect(download.status).toBe(400);
    expect(await download.text()).toBe("apiError.dwzExportIncomplete\napiError.dwzExportIssueMissingBirthYear: Player 2");
  });

  test("a type the DSB format cannot map is explained the same way", async () => {
    tournamentFindUnique.mockResolvedValue({ ...TOURNAMENT, type: "UNKNOWN_SYSTEM" });
    const body = await (await GET(url("?check=1"), { params })).json();
    expect(body.ok).toBe(false);
    expect(body.issues).toEqual(["apiError.dwzExportTypeUnsupported"]);
  });
});
