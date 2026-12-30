import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { AuditTable } from "@/components/tournament/audit-table";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import TournamentActivityPage from "../page";

/**
 * The activity (audit log) page's access gate. Access comes from the
 * request-cached, DB-authoritative getTournamentAccess — never from the JWT
 * role claim, which can be stale — and read-only or no-access visitors are
 * sent back to the overview.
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
  createdById: "owner",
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

describe("/tournaments/[id]/activity page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => TournamentActivityPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("redirects no-access visitors to the public view and READ_ONLY ones to the overview, as getTournamentAccess() decides", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => TournamentActivityPage({ params }))).toEqual({
      redirect: "/public/tournaments/t1",
    });
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => TournamentActivityPage({ params }))).toEqual({
      redirect: "/tournaments/t1",
    });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
  });

  it("does NOT read the role from the JWT session claim: an ADMIN claim without access is bounced", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => TournamentActivityPage({ params }))).toEqual({
      redirect: "/public/tournaments/t1",
    });
  });

  it("does NOT recompute permission from the session role: a stale PLAYER claim with FULL access stays", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: "FULL" }));
    const page = rendered(await runPage(() => TournamentActivityPage({ params })));
    expect(findElement(page, AuditTable).props.tournamentId).toBe("t1");
  });

  it("gates CSV export on the DB-authoritative access value: OWNER only", async () => {
    // An ADMIN JWT claim with FULL access does not export …
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: "FULL" }));
    const full = rendered(await runPage(() => TournamentActivityPage({ params })));
    expect(findElement(full, AuditTable).props.canExportCsv).toBe(false);
    // … the OWNER access does.
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: "OWNER" }));
    const owner = rendered(await runPage(() => TournamentActivityPage({ params })));
    expect(findElement(owner, AuditTable).props.canExportCsv).toBe(true);
  });
});
