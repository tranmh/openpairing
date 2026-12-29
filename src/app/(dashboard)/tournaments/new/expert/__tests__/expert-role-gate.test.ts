import { describe, it, expect, vi, beforeEach } from "vitest";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { findElement, findElements, rendered, runPage } from "@/test/server-page";
import ExpertNewTournamentPage from "../page";

/**
 * The /tournaments/new/expert page's role gate: canManageTournaments(), the
 * same allow-list as the wizard — no role list that could exclude
 * SUPER_ADMIN. The page is the escape hatch, so it links back to the wizard.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
});

async function visitAs(role: string | undefined) {
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role } } as never);
  return runPage(() => ExpertNewTournamentPage());
}

describe("(dashboard)/tournaments/new/expert/page.tsx — role gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => ExpertNewTournamentPage())).toEqual({ redirect: "/login" });
  });

  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("%s gets the expert form (SUPER_ADMIN included)", async (role) => {
    expect(findElement(rendered(await visitAs(role)), TournamentForm).props.mode).toBe("create");
  });

  it.each(["PLAYER", "VIEWER", "", undefined])("role %j is redirected to /tournaments", async (role) => {
    expect(await visitAs(role)).toEqual({ redirect: "/tournaments" });
  });

  it("links back to the wizard entry point (this is the escape-hatch surface, not the default)", async () => {
    const links = findElements<{ href: string }>(rendered(await visitAs("ARBITER")), Link);
    expect(links.map((l) => l.props.href)).toContain("/tournaments/new");
  });
});
