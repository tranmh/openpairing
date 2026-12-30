import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { PlayerDetailView } from "@/components/dwz/player-detail-view";
import { dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import PlayerDetailPage, { generateMetadata } from "../page";

/**
 * The dashboard player detail page: login gate, 404 for an unknown
 * player / tournament pair, and both loaders scoped to the tournament — a
 * player id from another tournament must not resolve.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));
vi.mock("@/lib/dwz/loader", () => ({ loadPlayerDwzHistory: vi.fn() }));
vi.mock("@/lib/metadata/dashboard-meta", () => ({ getTournamentMeta: vi.fn() }));

const params = Promise.resolve({ id: "t1", playerId: "p1" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(loadPlayerDwzHistory).mockResolvedValue({ player: { id: "p1" } } as never);
});

describe("/tournaments/[id]/players/[playerId] page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => PlayerDetailPage({ params }))).toEqual({ redirect: "/login" });
    vi.mocked(auth).mockResolvedValue({ user: {} } as never);
    expect(await runPage(() => PlayerDetailPage({ params }))).toEqual({ redirect: "/login" });
    expect(loadPlayerDwzHistory).not.toHaveBeenCalled();
  });

  it("sends a visitor without access to the public view, without reading the player", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => PlayerDetailPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
    expect(loadPlayerDwzHistory).not.toHaveBeenCalled();
  });

  it("returns notFound when loadPlayerDwzHistory resolves no payload (unknown player/tournament pair)", async () => {
    vi.mocked(loadPlayerDwzHistory).mockResolvedValue(null);
    expect(await runPage(() => PlayerDetailPage({ params }))).toEqual({ notFound: true });
  });

  it("scopes the player lookup to the tournamentId, not just the playerId, in both the metadata and page loaders", async () => {
    const page = rendered(await runPage(() => PlayerDetailPage({ params })));
    // The dashboard sees every entered captain result (team leagues, Phase 6 item 7).
    expect(loadPlayerDwzHistory).toHaveBeenCalledWith("t1", "p1", { publicView: false });
    expect(findElement(page, PlayerDetailView).props.backHref).toBe("/tournaments/t1/standings");

    vi.mocked(getTournamentMeta).mockResolvedValue({ name: "Open", event: null } as never);
    vi.mocked(db.player.findFirst).mockResolvedValue({ name: "Anna" } as never);
    await generateMetadata({ params: Promise.resolve({ id: "t1", playerId: "p-meta" }) });
    expect(db.player.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "p-meta", tournamentId: "t1" } }),
    );
  });
});
