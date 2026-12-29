/**
 * The club directory page's admins panel (team leagues, Phase 6 item 7;
 * final review B3): the club's creator appoints no club admin — he gets a
 * note (the officials routes answer 403 clubAdminsByAdmins); the club's
 * admins and the admin tier manage; other organizers see no panel. Driven as a server page (`src/test/server-page.ts`).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { loadLeagueClub, loadOfficialClubIds } from "@/lib/league/club-store";
import { OfficialsPanel } from "@/components/league/captain/officials-panel";
import { findElements, rendered, runPage, textOf } from "@/test/server-page";
import LeagueClubPage from "../page";

vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/league/club-store", () => ({ loadLeagueClub: vi.fn(), loadOfficialClubIds: vi.fn() }));

const CLUB = {
  id: "club1",
  name: "SK Nord",
  shortName: null,
  zps: null,
  contactName: null,
  contactEmail: null,
  contactPhone: null,
  website: null,
  contactsHidden: false,
  createdById: "creator",
  venues: [],
  teams: [],
};

function signIn(id: string, role: string) {
  vi.mocked(auth).mockResolvedValue({ user: { id, role } } as never);
}

async function page() {
  return rendered(await runPage(() => LeagueClubPage({ params: Promise.resolve({ id: "club1" }) })));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadLeagueClub).mockResolvedValue(CLUB as never);
  vi.mocked(loadOfficialClubIds).mockResolvedValue(new Set());
});

describe("/league/clubs/[id] — the club admins panel", () => {
  it("the creator of a club gets the note, no panel — with or without admins", async () => {
    signIn("creator", "ARBITER");
    const tree = await page();
    expect(findElements(tree, OfficialsPanel)).toHaveLength(0);
    expect(textOf(tree)).toContain("leagueApi.officials.clubAdminsByAdmins");
    expect(textOf(tree)).toContain("captain.clubAdminsTitle");
    expect(db.clubOfficial.count).not.toHaveBeenCalled();
  });

  it("a club admin manages its admins (and sees the club's contact data)", async () => {
    signIn("captain", "ARBITER");
    vi.mocked(loadOfficialClubIds).mockResolvedValue(new Set(["club1"]));
    const tree = await page();
    expect(findElements(tree, OfficialsPanel)).toHaveLength(1);
    expect(textOf(tree)).not.toContain("leagueApi.officials.clubAdminsByAdmins");
    expect(loadLeagueClub).toHaveBeenCalledWith("club1", { id: "captain", role: "ARBITER", officialClubIds: new Set(["club1"]) });
    expect(db.clubOfficial.count).not.toHaveBeenCalled();
  });

  it("the admin tier manages, without counting", async () => {
    signIn("admin", "ADMIN");
    const tree = await page();
    expect(findElements(tree, OfficialsPanel)).toHaveLength(1);
    expect(db.clubOfficial.count).not.toHaveBeenCalled();
  });

  it("another organizer sees no admins panel", async () => {
    signIn("other", "ARBITER");
    const tree = await page();
    expect(findElements(tree, OfficialsPanel)).toHaveLength(0);
    expect(textOf(tree)).not.toContain("captain.clubAdminsTitle");
  });
});
