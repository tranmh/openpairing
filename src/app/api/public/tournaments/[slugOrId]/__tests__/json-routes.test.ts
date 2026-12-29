import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => mockResolve(...a),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

const mockStandings = vi.fn();
const mockPairings = vi.fn();
const mockCrosstable = vi.fn();
const mockBracket = vi.fn();
vi.mock("@/lib/kiosk/snapshots", () => ({
  getStandingsSnapshot: (...a: unknown[]) => mockStandings(...a),
  getPairingsSnapshot: (...a: unknown[]) => mockPairings(...a),
  getCrosstableSnapshot: (...a: unknown[]) => mockCrosstable(...a),
  getKoBracketSnapshot: (...a: unknown[]) => mockBracket(...a),
}));

const mockDwz = vi.fn();
vi.mock("@/lib/dwz/loader", () => ({
  loadPlayerDwzHistory: (...a: unknown[]) => mockDwz(...a),
}));

const mockPlayerFindMany = vi.fn();
const mockRoundFindMany = vi.fn();
const mockScheduleFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: (...a: unknown[]) => mockPlayerFindMany(...a) },
    round: { findMany: (...a: unknown[]) => mockRoundFindMany(...a) },
    roundSchedule: { findMany: (...a: unknown[]) => mockScheduleFindMany(...a) },
    // hasKnockoutBracket (bracket.json, bundle): no knockout stage.
    stage: { count: async () => 0 },
  },
}));

import { GET as standingsGET } from "../standings.json/route";
import { GET as pairingsGET } from "../pairings.json/route";
import { GET as crosstableGET } from "../crosstable.json/route";
import { GET as bracketGET } from "../bracket.json/route";
import { GET as playersGET } from "../players.json/route";
import { GET as playerGET } from "../players/[playerId]/player.json/route";
import { GET as scheduleGET } from "../schedule.json/route";
import { GET as infoGET } from "../info.json/route";
import { GET as tournamentGET } from "../tournament.json/route";

function tournament(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    publicSlug: "spring-open",
    name: "Spring Open",
    type: "SWISS" as TournamentType,
    status: "IN_PROGRESS",
    organizer: null,
    chiefArbiter: null,
    director: null,
    federation: null,
    location: null,
    timeControl: null,
    timeControlType: "CLASSICAL",
    ratedFide: false,
    ratedNational: false,
    rounds: 5,
    remarks: null,
    dateFrom: null,
    dateTo: null,
    descriptionDe: null,
    descriptionEn: null,
    ...overrides,
  };
}

const ctx = (slugOrId = "spring-open") => ({
  params: Promise.resolve({ slugOrId }),
});
const playerCtx = (playerId: string, slugOrId = "spring-open") => ({
  params: Promise.resolve({ slugOrId, playerId }),
});

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(tournament());
  mockStandings.mockResolvedValue({ variant: "individual", rows: [] });
  mockPairings.mockResolvedValue({ variant: "individual", pairings: [] });
  mockCrosstable.mockResolvedValue({ variant: "individual", rows: [] });
  mockBracket.mockResolvedValue({ tournamentName: "Spring Open", rounds: [] });
  mockDwz.mockResolvedValue({ player: { id: "p1", name: "Alice" } });
  mockPlayerFindMany.mockResolvedValue([]);
  mockRoundFindMany.mockResolvedValue([]);
  mockScheduleFindMany.mockResolvedValue([]);
});

async function bodyOf(res: Response) {
  return JSON.parse(await res.text());
}

describe("standings.json", () => {
  it("forces a JSON download wrapped in the public envelope", async () => {
    const res = await standingsGET(new Request("http://x/standings.json"), ctx());
    expect(res.headers.get("Content-Type")).toMatch(/application\/json/);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="spring-open-standings.json"',
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await bodyOf(res);
    expect(body.format).toBe("openpairing-tournament-json");
    expect(body.version).toBe(1);
    expect(body.section).toBe("standings");
    expect(body.tournament.slug).toBe("spring-open");
    expect(body.data.variant).toBe("individual");
  });

  it("passes ?round and ?category through and names the file by round", async () => {
    const res = await standingsGET(
      new Request("http://x/standings.json?round=3&category=c1"),
      ctx(),
    );
    expect(mockStandings).toHaveBeenCalledWith("t1", 3, "c1");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="spring-open-standings-r3.json"',
    );
  });
});

describe("pairings.json", () => {
  it("passes ?round through", async () => {
    const res = await pairingsGET(
      new Request("http://x/pairings.json?round=2"),
      ctx(),
    );
    expect(mockPairings).toHaveBeenCalledWith("t1", 2);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="spring-open-pairings-r2.json"',
    );
  });
});

describe("crosstable.json", () => {
  it("downloads for a non-knockout tournament", async () => {
    const res = await crosstableGET(new Request("http://x"), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("crosstable.json");
    expect(mockCrosstable).toHaveBeenCalledWith("t1");
  });

  it("404s for a knockout tournament", async () => {
    mockResolve.mockResolvedValue(tournament({ type: "KNOCKOUT" }));
    const res = await crosstableGET(new Request("http://x"), ctx());
    expect(res.status).toBe(404);
    expect(mockCrosstable).not.toHaveBeenCalled();
  });
});

describe("bracket.json", () => {
  it("downloads for a knockout tournament", async () => {
    mockResolve.mockResolvedValue(tournament({ type: "KNOCKOUT_TEAM" }));
    const res = await bracketGET(new Request("http://x"), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("bracket.json");
    expect(mockBracket).toHaveBeenCalledWith("t1");
  });

  it("404s for a non-knockout tournament", async () => {
    const res = await bracketGET(new Request("http://x"), ctx());
    expect(res.status).toBe(404);
    expect(mockBracket).not.toHaveBeenCalled();
  });
});

describe("players.json / schedule.json / info.json", () => {
  it("players.json wraps the player section", async () => {
    const res = await playersGET(new Request("http://x"), ctx());
    const body = await bodyOf(res);
    expect(body.section).toBe("players");
    expect(res.headers.get("Content-Disposition")).toContain("players.json");
  });

  it("schedule.json wraps the schedule section", async () => {
    const res = await scheduleGET(new Request("http://x"), ctx());
    const body = await bodyOf(res);
    expect(body.section).toBe("schedule");
  });

  it("info.json wraps the info section", async () => {
    const res = await infoGET(new Request("http://x"), ctx());
    const body = await bodyOf(res);
    expect(body.section).toBe("info");
    expect(body.data.name).toBe("Spring Open");
  });
});

describe("players/[playerId].json", () => {
  it("downloads a found player", async () => {
    const res = await playerGET(new Request("http://x"), playerCtx("p1"));
    expect(res.status).toBe(200);
    // Public: held captain results are left out (team leagues, Phase 6 item 7).
    expect(mockDwz).toHaveBeenCalledWith("t1", "p1", { publicView: true });
    expect(res.headers.get("Content-Disposition")).toContain("player-p1.json");
  });

  it("404s when the player is not found", async () => {
    mockDwz.mockResolvedValue(null);
    const res = await playerGET(new Request("http://x"), playerCtx("missing"));
    expect(res.status).toBe(404);
  });
});

describe("tournament.json (bundle)", () => {
  it("bundles crosstable for a swiss tournament", async () => {
    const res = await tournamentGET(new Request("http://x"), ctx());
    const body = await bodyOf(res);
    expect(body.section).toBe("bundle");
    expect(body.data.crosstable).toBeDefined();
    expect(body.data.bracket).toBeUndefined();
    expect(res.headers.get("Content-Disposition")).toContain("tournament.json");
  });

  it("bundles bracket for a knockout tournament", async () => {
    mockResolve.mockResolvedValue(tournament({ type: "KNOCKOUT" }));
    const res = await tournamentGET(new Request("http://x"), ctx());
    const body = await bodyOf(res);
    expect(body.data.bracket).toBeDefined();
    expect(body.data.crosstable).toBeUndefined();
  });
});
