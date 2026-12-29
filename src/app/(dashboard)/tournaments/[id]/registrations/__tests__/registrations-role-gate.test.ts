import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { RegistrationTable } from "@/components/tournament/registration-table";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import RegistrationsPage from "../page";

/**
 * The registrations page's access gate: registrations carry contact data and
 * approve/reject actions, so a foreign READ_ONLY arbiter is bounced to the
 * overview (the APIs already 403).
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
  status: "SETUP",
  publicSlug: null,
  rounds: 7,
  registrations: [],
  teamRegistrations: [],
  _count: { players: 0, teams: 0 },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

describe("/tournaments/[id]/registrations page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => RegistrationsPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => RegistrationsPage({ params }))).toEqual({ notFound: true });
  });

  it("follows getTournamentAccess() (DB-authoritative), not the JWT role", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => RegistrationsPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");

    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    const page = rendered(await runPage(() => RegistrationsPage({ params })));
    expect(findElement(page, RegistrationTable).props).toMatchObject({ tournamentId: "t1" });
  });

  it("redirects a foreign READ_ONLY arbiter back to the tournament overview", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => RegistrationsPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
  });
});
