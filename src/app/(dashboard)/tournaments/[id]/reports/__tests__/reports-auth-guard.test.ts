import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { dashboardAccess, runPage } from "@/test/server-page";
import ReportsPage from "../page";

/** The reports page's auth guard: login first, then an unknown tournament goes back to the list. */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const searchParams = Promise.resolve({});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
});

describe("/tournaments/[id]/reports page — auth guard", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => ReportsPage({ params, searchParams }))).toEqual({ redirect: "/login" });
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("redirects to /tournaments for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => ReportsPage({ params, searchParams }))).toEqual({
      redirect: "/tournaments",
    });
    expect(db.tournament.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "t1" } }));
  });
});
