/**
 * GET …/push/targets (docs/plans/web-push-notifications.md §6): the names the
 * "Notify me" dialog offers, loaded when the dialog is first opened instead
 * of on every public page view. Push disabled → 404, unknown / draft
 * tournament → 404, players by starting rank then name with their team
 * names, teams only for team tournaments.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({
      body,
      status: init?.status ?? 200,
      headers: init?.headers ?? {},
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => (ns ? `${ns}.${key}` : key)),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  pushEnabled: vi.fn(),
  playerFindMany: vi.fn(),
  teamFindMany: vi.fn(),
}));
vi.mock("@/lib/public/resolve-public-tournament", () => ({ resolvePublicTournamentForApi: mocks.resolve }));
vi.mock("@/lib/push/config", () => ({ pushEnabled: mocks.pushEnabled }));
vi.mock("@/lib/db", () => ({
  db: { player: { findMany: mocks.playerFindMany }, team: { findMany: mocks.teamFindMany } },
}));

import { GET } from "../route";

type Res = { status: number; body: Record<string, unknown> };
const get = (slugOrId = "stadt") =>
  GET(new Request(`http://x/api/public/tournaments/${slugOrId}/push/targets`), {
    params: Promise.resolve({ slugOrId }),
  }) as unknown as Promise<Res>;

const ORDER = [{ startingRank: "asc" }, { name: "asc" }];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pushEnabled.mockReturnValue(true);
  mocks.resolve.mockResolvedValue({ id: "T1", type: "SWISS", publicSlug: "stadt" });
  mocks.playerFindMany.mockResolvedValue([
    { id: "p1", name: "Anna", startingRank: 1, teamMember: null },
    { id: "p2", name: "Bert", startingRank: 2, teamMember: { team: { name: "SK Altbach" } } },
  ]);
  mocks.teamFindMany.mockResolvedValue([{ id: "t1", name: "SK Altbach" }]);
});

describe("GET /push/targets", () => {
  it("individual tournament: the players with team names, no teams (no team query)", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      players: [
        { id: "p1", name: "Anna", startingRank: 1, teamName: null },
        { id: "p2", name: "Bert", startingRank: 2, teamName: "SK Altbach" },
      ],
      teams: [],
    });
    expect(mocks.resolve).toHaveBeenCalledWith("stadt");
    expect(mocks.playerFindMany).toHaveBeenCalledWith({
      where: { tournamentId: "T1" },
      orderBy: ORDER,
      select: {
        id: true,
        name: true,
        startingRank: true,
        teamMember: { select: { team: { select: { name: true } } } },
      },
    });
    expect(mocks.teamFindMany).not.toHaveBeenCalled();
  });

  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s: the teams too, same ordering", async (type) => {
    mocks.resolve.mockResolvedValue({ id: "T1", type, publicSlug: "stadt" });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.teams).toEqual([{ id: "t1", name: "SK Altbach" }]);
    expect(mocks.teamFindMany).toHaveBeenCalledWith({
      where: { tournamentId: "T1" },
      orderBy: ORDER,
      select: { id: true, name: true },
    });
  });

  it("404 when push is disabled, without touching the database", async () => {
    mocks.pushEnabled.mockReturnValue(false);
    const res = await get();
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "push.api.disabled" });
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.playerFindMany).not.toHaveBeenCalled();
  });

  it("404 for an unknown, draft or test-copy tournament (the public resolver finds none)", async () => {
    mocks.resolve.mockResolvedValue(null);
    const res = await get("draft");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "apiError.tournamentNotFound" });
    expect(mocks.playerFindMany).not.toHaveBeenCalled();
  });
});
