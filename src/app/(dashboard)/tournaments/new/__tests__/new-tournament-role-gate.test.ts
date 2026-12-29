import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { TournamentWizard } from "@/components/tournament/tournament-wizard";
import { findElements, rendered, runPage } from "@/test/server-page";
import NewTournamentPage from "../page";

/**
 * The /tournaments/new (wizard) page's role gate: canManageTournaments(),
 * the same allow-list as the API guard behind POST /api/tournaments.
 * A bare `role !== "ARBITER" && role !== "ADMIN"` check once bounced
 * SUPER_ADMIN to /tournaments.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
});

async function visitAs(role: string | undefined) {
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role } } as never);
  return runPage(() => NewTournamentPage());
}

describe("(dashboard)/tournaments/new/page.tsx — role gate", () => {
  it("redirects unauthenticated visitors to /login, returning to the form afterwards", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => NewTournamentPage())).toEqual({
      redirect: "/login?next=/tournaments/new",
    });
  });

  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("%s gets the wizard (SUPER_ADMIN included)", async (role) => {
    expect(findElements(rendered(await visitAs(role)), TournamentWizard)).toHaveLength(1);
  });

  it.each(["PLAYER", "VIEWER", "", undefined])("role %j is redirected to /tournaments", async (role) => {
    expect(await visitAs(role)).toEqual({ redirect: "/tournaments" });
  });
});
