/**
 * Club contact data (team leagues, review finding 17; Phase 2b review
 * finding 3): only the creator and the admin tier see contact name / e-mail /
 * phone; others — an organizer fielding a team of the club included, since
 * anyone can link any club to a team of his own — get the club without them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    leagueClub: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    team: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { clubContactViewer, listLeagueClubs, loadLeagueClub } from "../club-store";

const club = (id: string, createdById: string) => ({
  id,
  name: `Club ${id}`,
  shortName: id.toUpperCase(),
  zps: null,
  contactName: "Erika Muster",
  contactEmail: "erika@example.org",
  contactPhone: "0711 123",
  website: null,
  createdById,
  venues: [{ id: "v1", number: 1, name: "Hall" }],
  teams: [],
  _count: { venues: 1, teams: 2 },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.team.findMany).mockResolvedValue([] as never);
});

describe("clubContactViewer", () => {
  it("the creator and the admin tier only; fielding a team of the club grants nothing; no query", () => {
    const clubs = [club("a", "u1"), club("b", "other"), club("c", "other")];
    expect([...clubContactViewer({ id: "u1", role: "ARBITER" }, clubs)]).toEqual(["a"]);
    expect(clubContactViewer({ id: "x", role: "ADMIN" }, clubs).size).toBe(3);
    expect(clubContactViewer({ id: "x", role: "SUPER_ADMIN" }, clubs).size).toBe(3);
    expect(clubContactViewer({ id: "u1", role: "UNKNOWN" }, clubs).size).toBe(0);
    expect(db.team.findMany).not.toHaveBeenCalled();
  });
});

describe("listLeagueClubs / loadLeagueClub", () => {
  it("a foreign organizer gets no contact data, even with a team of the club linked; the venues stay", async () => {
    vi.mocked(db.team.findMany).mockResolvedValue([{ leagueClubId: "b" }] as never);
    vi.mocked(db.leagueClub.findUnique).mockResolvedValue(club("b", "other") as never);
    const seen = await loadLeagueClub("b", { id: "u1", role: "ARBITER" });
    expect(seen).toMatchObject({ contactName: null, contactEmail: null, contactPhone: null, contactsHidden: true, name: "Club b" });
    expect(seen!.venues).toHaveLength(1);
  });

  it("the creator sees everything", async () => {
    vi.mocked(db.leagueClub.findUnique).mockResolvedValue(club("b", "u1") as never);
    expect(await loadLeagueClub("b", { id: "u1", role: "ARBITER" })).toMatchObject({
      contactEmail: "erika@example.org",
      contactsHidden: false,
    });
  });

  it("the list hides per club", async () => {
    vi.mocked(db.leagueClub.count).mockResolvedValue(2 as never);
    vi.mocked(db.leagueClub.findMany).mockResolvedValue([club("a", "u1"), club("b", "other")] as never);
    const { clubs } = await listLeagueClubs({}, { id: "u1", role: "ARBITER" });
    expect(clubs.map((c) => [c.id, c.contactName, c.contactsHidden])).toEqual([
      ["a", "Erika Muster", false],
      ["b", null, true],
    ]);
  });
});
