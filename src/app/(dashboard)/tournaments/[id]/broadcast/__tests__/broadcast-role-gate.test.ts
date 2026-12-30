import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { BroadcastTab } from "@/components/tournament/broadcast-tab";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import BroadcastPage from "../page";

/**
 * The broadcast page's access gate: the same DB-authoritative
 * getTournamentAccess as the tournament layout. Foreign arbiters (READ_ONLY)
 * and no-access visitors are bounced; OWNER / FULL / OPERATIONS — including
 * an ADMIN with a stale JWT role — stay.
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

describe("/tournaments/[id]/broadcast page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => BroadcastPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("redirects no-access visitors to the public view and READ_ONLY ones to the overview, as getTournamentAccess() decides", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => BroadcastPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => BroadcastPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
  });

  it("does NOT read the role from the JWT session claim: an ADMIN claim without access is bounced", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => BroadcastPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
  });

  it("does NOT recompute permission from the session role: OWNER, FULL and OPERATIONS stay, whatever the claim", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    for (const level of ["OWNER", "FULL", "OPERATIONS"] as const) {
      vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: level }));
      const page = rendered(await runPage(() => BroadcastPage({ params })));
      expect(findElement(page, BroadcastTab).props.tournamentId).toBe("t1");
    }
  });
});
