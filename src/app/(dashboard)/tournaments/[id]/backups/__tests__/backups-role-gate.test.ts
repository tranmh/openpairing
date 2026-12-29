import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { BackupList } from "@/components/tournament/backup-list";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import BackupsPage from "../page";

/**
 * The backups page's access gate.
 *
 * Config-tier page (same class as registrations/check-in/media/disputes):
 * backups can contain registration tokens and other exportable secrets, so a
 * foreign READ_ONLY arbiter must be bounced to the overview rather than
 * merely having controls hidden in place.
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
  _count: { players: 0, teams: 0 },
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

describe("/tournaments/[id]/backups page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => BackupsPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => BackupsPage({ params }))).toEqual({ notFound: true });
  });

  it("follows getTournamentAccess() (DB-authoritative), not the JWT role", async () => {
    // A JWT claiming ADMIN does not let a READ_ONLY viewer in …
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => BackupsPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    // … and a stale PLAYER claim does not keep the owner out.
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    const page = rendered(await runPage(() => BackupsPage({ params })));
    expect(findElement(page, BackupList).props).toMatchObject({ tournamentId: "t1" });
  });

  it("redirects a foreign READ_ONLY arbiter back to the tournament overview", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => BackupsPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
  });
});
