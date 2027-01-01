/**
 * Official club or group: the kind is where the entry comes from. No request
 * can make a group official (docs/plans/one-account.md).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    club: { count: vi.fn(), findMany: vi.fn() },
    leagueClub: { count: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })) }));

import { GET } from "@/app/api/public/clubs/route";
import { leagueClubSchema, toLeagueClubData } from "@/lib/validations/league";
import { parseClubView } from "../kind";

const get = async (query: string) => {
  const res = await GET(new Request(`http://localhost/api/public/clubs${query}`), { params: Promise.resolve({}) });
  expect(res!.status).toBe(200);
  return res!.json();
};
const official = { slug: "sv-wernau", name: "SV Wernau", federation: "GER", city: "Wernau", postalCode: "73249", memberCount: 40 };
const group = {
  id: "g1",
  name: "SV Wernau Blitz",
  shortName: null,
  venues: [{ city: "Wernau" }],
  _count: { members: 3 },
};

beforeEach(() => {
  vi.clearAllMocks();
  db.club.count.mockResolvedValue(1);
  db.club.findMany.mockResolvedValue([official]);
  db.leagueClub.count.mockResolvedValue(1);
  db.leagueClub.findMany.mockResolvedValue([group]);
});

describe("the club directory's two views", () => {
  it("each entry is in exactly one: the views read different tables", async () => {
    const a = await get("?q=wernau");
    expect(a.clubs).toEqual([expect.objectContaining({ kind: "official", name: "SV Wernau" })]);
    expect(db.leagueClub.findMany).not.toHaveBeenCalled();

    vi.clearAllMocks();
    db.leagueClub.count.mockResolvedValue(1);
    db.leagueClub.findMany.mockResolvedValue([group]);
    const b = await get("?view=groups&q=wernau");
    expect(b.clubs).toEqual([expect.objectContaining({ kind: "group", id: "g1", name: "SV Wernau Blitz", city: "Wernau", memberCount: 3 })]);
    expect(db.club.findMany).not.toHaveBeenCalled();
  });

  it("search and filters reach the groups", async () => {
    await get("?view=groups&q=wer&city=Wernau&postalCode=73");
    const { AND } = db.leagueClub.findMany.mock.calls[0][0].where;
    expect(AND).toHaveLength(3);
    expect(JSON.stringify(AND)).toMatch(/"wer".*"Wernau".*"73"/);
  });

  it("contact data is not read for the public list", async () => {
    await get("?view=groups");
    expect(JSON.stringify(db.leagueClub.findMany.mock.calls[0][0].select)).not.toMatch(/contact|createdBy|address/i);
  });

  it("an unknown view is the official one", () => {
    expect(["groups", "official", "x", undefined, ["groups"]].map(parseClubView)).toEqual(["groups", "official", "official", "official", "official"]);
  });
});

it("a user cannot mark a group as official: the fields do not exist", () => {
  const data = toLeagueClubData(leagueClubSchema.parse({ name: "Meine Gruppe", kind: "official", official: true, verified: true }));
  expect(Object.keys(data)).not.toEqual(expect.arrayContaining(["kind"]));
  expect(JSON.stringify(data)).not.toMatch(/official|verified/);
});
