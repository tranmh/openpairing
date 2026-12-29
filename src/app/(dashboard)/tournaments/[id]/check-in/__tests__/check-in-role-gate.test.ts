import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { CheckInDashboard } from "@/components/tournament/check-in-dashboard";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import CheckInPage from "../page";

/**
 * The check-in page's access gate.
 *
 * Config-tier page: the player list here includes emails and a toggle
 * action, so a foreign READ_ONLY arbiter must be bounced to the overview.
 * There are TWO distinct `readOnly` concepts — do not conflate them:
 *   - `access.readOnly` (from getTournamentAccess) gates the WHOLE PAGE via
 *     a redirect.
 *   - `readOnly` on <CheckInDashboard> is the unrelated "check-in is frozen
 *     because a round already completed" flag for a page the visitor IS
 *     allowed to see.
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
  status: "IN_PROGRESS",
  publicSlug: null,
  rounds: 7,
  players: [
    { id: "p1", name: "Anna", startingRank: 1, email: "anna@example.org", checkIn: null },
  ],
  roundsList: [],
  _count: { teams: 0 },
  ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament() as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

describe("/tournaments/[id]/check-in page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => CheckInPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => CheckInPage({ params }))).toEqual({ notFound: true });
  });

  it("follows getTournamentAccess() (DB-authoritative), not the JWT role", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ADMIN" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => CheckInPage({ params }))).toEqual({ redirect: "/tournaments/t1" });
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");

    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    expect("rendered" in (await runPage(() => CheckInPage({ params })))).toBe(true);
  });

  it("redirects a foreign READ_ONLY arbiter to the overview: the player emails never reach the page", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect(await runPage(() => CheckInPage({ params }))).toEqual({ redirect: "/tournaments/t1" });

    // The allowed visitor does get the emails — so the redirect is what keeps them out.
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    const page = rendered(await runPage(() => CheckInPage({ params })));
    expect(findElement(page, CheckInDashboard).props.players).toEqual([
      expect.objectContaining({ id: "p1", email: "anna@example.org" }),
    ]);
  });

  it("keeps the completed-rounds freeze flag distinct from the access-tier readOnly gate", async () => {
    const before = rendered(await runPage(() => CheckInPage({ params })));
    expect(findElement(before, CheckInDashboard).props.readOnly).toBe(false);

    vi.mocked(db.tournament.findUnique).mockResolvedValue(
      tournament({ roundsList: [{ id: "r1" }] }) as never,
    );
    const frozen = rendered(await runPage(() => CheckInPage({ params })));
    expect(findElement(frozen, CheckInDashboard).props.readOnly).toBe(true);
  });
});
