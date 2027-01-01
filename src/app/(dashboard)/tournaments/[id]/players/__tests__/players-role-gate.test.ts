import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { PlayerTable } from "@/components/tournament/player-table";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import PlayersPage from "../page";

/**
 * The players page: 404 for an unknown tournament, `readOnly` from
 * getTournamentAccess (fail-closed) handed to <PlayerTable> — a foreign
 * arbiter sees the page with the mutating controls hidden instead of being
 * redirected — and the move targets: every sibling tournament of the event,
 * started (a non-PENDING round) or not.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const tournament = (patch: Record<string, unknown> = {}) => ({
  id: "t1",
  name: "Open",
  type: "SWISS",
  status: "SETUP",
  publicSlug: null,
  rounds: 7,
  eventId: null,
  ageGroups: null,
  cutoffDate: null,
  dateFrom: new Date("2026-05-01T00:00:00Z"),
  players: [],
  roundsList: [],
  categoryConfigs: [],
  subgroups: [],
  _count: { teams: 0 },
  ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament() as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

async function playerTableProps() {
  const page = rendered(await runPage(() => PlayersPage({ params })));
  return findElement(page, PlayerTable).props;
}

describe("/tournaments/[id]/players page — access gate", () => {
  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => PlayersPage({ params }))).toEqual({ notFound: true });
  });

  it("turns a visitor without access away before the page reads the tournament", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => PlayersPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("passes readOnly through to <PlayerTable> so mutating controls hide instead of the page redirecting", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect((await playerTableProps()).readOnly).toBe(true);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    expect((await playerTableProps()).readOnly).toBe(false);
  });

  it("offers every sibling tournament as a move target, marking those with a non-PENDING round as started", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament({ eventId: "e1" }) as never);
    vi.mocked(db.tournament.findMany).mockResolvedValue([
      { id: "t2", name: "A-Open", type: "SWISS", _count: { roundsList: 0 } },
      { id: "t3", name: "B-Open", type: "ROUND_ROBIN", _count: { roundsList: 2 } },
    ] as never);
    expect((await playerTableProps()).moveTargets).toEqual([
      { id: "t2", name: "A-Open", type: "SWISS", started: false },
      { id: "t3", name: "B-Open", type: "ROUND_ROBIN", started: true },
    ]);
    // "Started" counts only rounds that are not PENDING placeholders.
    const query = vi.mocked(db.tournament.findMany).mock.calls[0][0] as {
      where: unknown;
      select: { _count: { select: { roundsList: { where: unknown } } } };
    };
    expect(query.where).toEqual({ eventId: "e1", id: { not: "t1" }, followUpOf: { is: null } });
    expect(query.select._count.select.roundsList.where).toEqual({ status: { not: "PENDING" } });
  });
});
