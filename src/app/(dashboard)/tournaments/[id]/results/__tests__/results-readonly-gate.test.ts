import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { ResultSubmissionsTable } from "@/components/tournament/result-submissions-table";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import ResultSubmissionsPage from "../page";

/**
 * The result-submissions page's access gate: submissions carry the
 * submitter's contact email plus an Approve action, so a foreign READ_ONLY
 * arbiter is redirected to the overview before the submissions are queried.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const tournament = {
  id: "t1",
  name: "Open",
  type: "SWISS",
  status: "IN_PROGRESS",
  publicSlug: null,
  rounds: 7,
  _count: { players: 0, teams: 0 },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

describe("/tournaments/[id]/results page — readOnly access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => ResultSubmissionsPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => ResultSubmissionsPage({ params }))).toEqual({ notFound: true });
  });

  it("follows getTournamentAccess() (DB-authoritative), not the JWT role", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => ResultSubmissionsPage({ params }))).toEqual({
      redirect: "/tournaments/t1",
    });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");

    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    const page = rendered(await runPage(() => ResultSubmissionsPage({ params })));
    expect(findElement(page, ResultSubmissionsTable).props).toMatchObject({ tournamentId: "t1" });
  });

  it("redirects a foreign READ_ONLY arbiter back to the tournament overview before querying submissions", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => ResultSubmissionsPage({ params }))).toEqual({
      redirect: "/tournaments/t1",
    });
    expect(db.resultSubmission.findMany).not.toHaveBeenCalled();

    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    await runPage(() => ResultSubmissionsPage({ params }));
    expect(db.resultSubmission.findMany).toHaveBeenCalledTimes(1);
  });
});
