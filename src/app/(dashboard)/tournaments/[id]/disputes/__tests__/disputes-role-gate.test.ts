import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { READ_ONLY_ACCESS, dashboardAccess, rendered, runPage, textOf } from "@/test/server-page";
import DisputesPage from "../page";

/**
 * The disputes page's access gate: the same DB-authoritative
 * getTournamentAccess as the tournament layout, so page and shell can't
 * drift. Foreign arbiters (READ_ONLY) and no-access visitors are bounced;
 * OWNER / FULL / OPERATIONS — admin tier, owner or collaborator, including an
 * ADMIN with a stale JWT role — stay.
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

/** The page rendered (its empty state shows) rather than redirected. */
async function rendersDisputes() {
  const page = rendered(await runPage(() => DisputesPage({ params })));
  expect(textOf(page)).toContain("disputes.empty");
}

describe("/tournaments/[id]/disputes page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => DisputesPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("redirects no-access visitors to the public view and READ_ONLY ones to the overview, as getTournamentAccess() decides", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => DisputesPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => DisputesPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    expect(db.resultDispute.findMany).not.toHaveBeenCalled();

    // Positive control: with access, the page does load the disputes, so the
    // assertion above is about the gate and not about a query that moved.
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    await rendersDisputes();
    expect(db.resultDispute.findMany).toHaveBeenCalledTimes(1);
  });

  it("does NOT read the role from the JWT session claim: an ADMIN claim without access is bounced", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => DisputesPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
  });

  it("does NOT recompute permission from the session role: a stale PLAYER claim with access stays", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    await rendersDisputes();
  });

  it("lets SUPER_ADMIN and collaborators in (no bare ADMIN-or-owner check)", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "SUPER_ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: "FULL" }));
    await rendersDisputes();
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: "OPERATIONS" }));
    await rendersDisputes();
  });
});
