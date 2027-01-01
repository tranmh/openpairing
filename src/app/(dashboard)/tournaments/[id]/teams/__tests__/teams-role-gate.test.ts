import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TeamTable } from "@/components/tournament/team-table";
import { TOURNAMENT_TYPES, isTeamSystem } from "@/lib/tournament-types";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import TeamsPage from "../page";

/**
 * The teams page's gates: 404 for an unknown tournament, a redirect to the
 * overview for a non-team type, and `readOnly` from getTournamentAccess
 * (fail-closed) handed to <TeamTable> — a foreign arbiter sees the page with
 * the mutating controls hidden instead of being redirected.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const tournament = (type: string) => ({
  id: "t1",
  name: "League",
  type,
  status: "SETUP",
  publicSlug: null,
  rounds: 7,
  teams: [],
  roundsList: [],
  _count: { players: 0 },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament("SWISS_TEAM") as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

async function teamTableReadOnly() {
  const page = rendered(await runPage(() => TeamsPage({ params })));
  return findElement(page, TeamTable).props.readOnly;
}

describe("/tournaments/[id]/teams page — access gate", () => {
  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => TeamsPage({ params }))).toEqual({ notFound: true });
  });

  it.each(TOURNAMENT_TYPES)("%s: redirects to the overview unless it is a team system", async (type) => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament(type) as never);
    const outcome = await runPage(() => TeamsPage({ params }));
    if (isTeamSystem(type)) expect("rendered" in outcome).toBe(true);
    else expect(outcome).toEqual({ redirect: "/tournaments/t1" });
  });

  it("turns a visitor without access away before the page reads the tournament", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => TeamsPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("passes readOnly through to <TeamTable> so mutating controls hide instead of the page redirecting", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await teamTableReadOnly()).toBe(true);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    expect(await teamTableReadOnly()).toBe(false);
  });
});
