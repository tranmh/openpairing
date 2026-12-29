import { describe, it, expect, vi, beforeEach } from "vitest";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { findElements, rendered, runPage, textOf } from "@/test/server-page";
import AccountProfilePage from "../page";

/**
 * /account/profile surfaces the Player rows linked to the signed-in user
 * (e.g. a child a parent registered) that no claimed PlayerProfile covers
 * yet, each with a claim link.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

const linkedPlayer = {
  id: "p1",
  name: "Mia Muster",
  fideId: null,
  pkz: null,
  dwzIndex: null,
  nationalId: null,
  email: null,
  birthDate: null,
  tournament: { id: "t1", name: "Kids Cup", publicSlug: null },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "PLAYER" } } as never);
  vi.mocked(db.user.findUnique).mockResolvedValue({ name: "Ann", publicSlug: null } as never);
  vi.mocked(db.player.findMany).mockResolvedValue([linkedPlayer] as never);
});

describe("/account/profile unclaimed-players surfacing", () => {
  it("queries db.player.findMany scoped to the session user", async () => {
    await runPage(() => AccountProfilePage());
    expect(db.player.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "u1" }) }),
    );
  });

  it("renders the unclaimed linked players with a claim link", async () => {
    const page = rendered(await runPage(() => AccountProfilePage()));
    const text = textOf(page);
    expect(text).toContain("playerProfile.unclaimedLinkedPlayers");
    expect(text).toContain("Mia Muster");
    expect(text).toContain("Kids Cup");
    const claim = findElements<{ href: string }>(page, Link).filter((l) =>
      l.props.href.startsWith("/public/profile/claim?key="),
    );
    expect(claim).toHaveLength(1);
  });

  it("shows the empty hint when no linked player is unclaimed", async () => {
    vi.mocked(db.player.findMany).mockResolvedValue([]);
    const text = textOf(rendered(await runPage(() => AccountProfilePage())));
    expect(text).toContain("playerProfile.unclaimedNone");
  });
});
