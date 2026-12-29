/// <reference types="vitest/globals" />
/**
 * The arbiter presses "Update ratings" with a DWZ or FIDE list. Who matches,
 * who stays untouched, what the toast counts. Expected buckets follow the
 * route's documented invariant:
 *   total = unmatched + notFoundInList + unchanged + updated.
 */
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn(), update: vi.fn() },
    ratingList: { findUnique: vi.fn() },
    ratingListEntry: { findMany: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/audit", () => ({ AUDIT_SAMPLE_CAP: 20, logAudit: vi.fn().mockResolvedValue(undefined) }));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockPlayers = vi.mocked(db.player.findMany);
const mockUpdate = vi.mocked(db.player.update);
const mockList = vi.mocked(db.ratingList.findUnique);
const mockEntries = vi.mocked(db.ratingListEntry.findMany);
const mockRounds = vi.mocked(db.round.count);
const mockTx = vi.mocked(db.$transaction);

type Body = { total: number; matched: number; unmatched: number; notFoundInList: number; unchanged: number; updated: number };

let lockedIds: string[] | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  lockedIds = null;
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  mockRounds.mockResolvedValue(0 as never);
  mockList.mockResolvedValue({ id: "rl", type: "DWZ" } as never);
  mockUpdate.mockResolvedValue({} as never);
  mockTx.mockImplementation(async (cb: unknown) =>
    (cb as (tx: unknown) => unknown)({
      $queryRaw: vi.fn(async () => {
        const roster = (await mockPlayers.mock.results.at(-1)?.value) as { id: string }[];
        return (lockedIds ?? roster.map((p) => p.id)).map((id) => ({ id }));
      }),
      player: { update: mockUpdate },
    }),
  );
});

function player(o: Record<string, unknown>) {
  return {
    id: "p1", fideId: null, nationalId: null, ratingNational: 0, ratingInternational: 0,
    title: null, kFactor: null, federation: null, club: null, sex: null, birthDate: null, ...o,
  };
}
function entry(o: Record<string, unknown>) {
  return {
    nationalId: null, fideId: null, pkz: null, rating: 0, title: null, kFactor: null, federation: null,
    club: null, sex: null, birthDate: null, membershipActive: null, ...o,
  };
}
async function post(): Promise<{ body: Body; status: number }> {
  const { POST } = await import("../update-ratings/route");
  return POST({ json: () => Promise.resolve({ ratingListId: "rl" }) } as Request, {
    params: Promise.resolve({ id: "t1" }),
  }) as unknown as Promise<{ body: Body; status: number }>;
}
function writes(): Array<{ id: string; data: Record<string, unknown> }> {
  return mockUpdate.mock.calls.map((c) => {
    const a = c[0] as { where: { id: string }; data: Record<string, unknown> };
    return { id: a.where.id, data: a.data };
  });
}
function invariant(b: Body) {
  expect(b.total).toBe(b.unmatched + b.notFoundInList + b.unchanged + b.updated);
  expect(b.matched).toBe(b.total - b.unmatched);
}

describe("a second refresh with the same list changes nothing", () => {
  it("same DWZ, federation, club, sex and birth year → unchanged, no write (regression: counted as updated)", async () => {
    mockPlayers.mockResolvedValue([
      player({ nationalId: "C0317-14", ratingNational: 1650, federation: "GER", club: "SF Plochingen", sex: "M", birthDate: new Date("1980-01-01T00:00:00.000Z") }),
    ] as never);
    mockEntries.mockResolvedValue([
      entry({ nationalId: "C0317-14", rating: 1650, federation: "GER", club: "SF Plochingen", sex: "M", birthDate: "1980" }),
    ] as never);
    const { body } = await post();
    expect(body).toMatchObject({ matched: 1, unchanged: 1, updated: 0 });
    expect(mockUpdate).not.toHaveBeenCalled();
    invariant(body);
  });

  it("same FIDE rating, title and K → unchanged", async () => {
    mockList.mockResolvedValue({ id: "rl", type: "FIDE_STANDARD" } as never);
    mockPlayers.mockResolvedValue([player({ fideId: "4100018", ratingInternational: 2105, title: "FM", kFactor: 20, federation: "GER" })] as never);
    mockEntries.mockResolvedValue([entry({ fideId: "4100018", rating: 2105, title: "FM", kFactor: 20, federation: "GER" })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ unchanged: 1, updated: 0 });
  });

  it("only the federation differs → only the federation is written", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1500, federation: "GER", club: "X" })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1500, federation: "AUT", club: "X" })] as never);
    const { body } = await post();
    expect(body.updated).toBe(1);
    expect(writes()).toEqual([{ id: "p1", data: { federation: "AUT" } }]);
  });

  it("passive matched row whose active club is already the player's → unchanged", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "C0327-5", ratingNational: 1500, club: "SF Plochingen" })] as never);
    mockEntries.mockImplementation((async (args: { where: Record<string, unknown> }) =>
      args.where.membershipActive === true
        ? [{ pkz: "77", club: "SF Plochingen" }]
        : [entry({ nationalId: "C0327-5", pkz: "77", rating: 1500, club: "SV Esslingen", membershipActive: false })]) as never);
    const { body } = await post();
    expect(body).toMatchObject({ unchanged: 1, updated: 0 });
  });
});

describe("what a refresh writes", () => {
  it("unrated → rated: DWZ 0 becomes 1450 on ratingNational only", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 0, ratingInternational: 1500 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1450 })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { ratingNational: 1450 } }]);
  });

  it("FIDE Rapid list writes ratingInternational and never touches the DWZ", async () => {
    mockList.mockResolvedValue({ id: "rl", type: "FIDE_RAPID" } as never);
    mockPlayers.mockResolvedValue([player({ fideId: "1", ratingNational: 1700, ratingInternational: 0 })] as never);
    mockEntries.mockResolvedValue([entry({ fideId: "1", rating: 1790 })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { ratingInternational: 1790 } }]);
  });

  it("a new title (FM → IM) and a new K (40 → 20) are written", async () => {
    mockList.mockResolvedValue({ id: "rl", type: "FIDE_STANDARD" } as never);
    mockPlayers.mockResolvedValue([player({ fideId: "1", ratingInternational: 2400, title: "FM", kFactor: 40 })] as never);
    mockEntries.mockResolvedValue([entry({ fideId: "1", rating: 2400, title: "IM", kFactor: 20 })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { title: "IM", kFactor: 20 } }]);
  });

  it("the list has no title → the player's WGM is kept (null never erases)", async () => {
    mockList.mockResolvedValue({ id: "rl", type: "FIDE_STANDARD" } as never);
    mockPlayers.mockResolvedValue([player({ fideId: "1", ratingInternational: 2300, title: "WGM" })] as never);
    mockEntries.mockResolvedValue([entry({ fideId: "1", rating: 2310, title: null })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { ratingInternational: 2310 } }]);
  });

  it("birth year '0000' from a legacy list is never written as the year 0 (regression)", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1500 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1500, birthDate: "0000" })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ unchanged: 1, updated: 0 });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("a new birth year is written as 1 January UTC", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", birthDate: new Date("1980-01-01T00:00:00.000Z") })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", birthDate: "1981" })] as never);
    await post();
    expect(writes()[0].data.birthDate).toEqual(new Date("1981-01-01T00:00:00.000Z"));
  });

  it("sex correction M → F is written", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", sex: "M" })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", sex: "F" })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { sex: "F" } }]);
  });

  it("two players with the same national id (entered twice) are both refreshed", async () => {
    mockPlayers.mockResolvedValue([player({ id: "a", nationalId: "N1" }), player({ id: "b", nationalId: "N1" })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1600 })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ matched: 2, updated: 2 });
    expect(writes().map((w) => w.id)).toEqual(["a", "b"]);
  });

  it("matching is exact: a national id with different zero padding is 'not in list', never guessed", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "C0317-014" })] as never);
    mockEntries.mockResolvedValue([] as never);
    const { body } = await post();
    expect(body).toMatchObject({ matched: 1, notFoundInList: 1, updated: 0 });
    const where = (mockEntries.mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where.nationalId).toEqual({ in: ["C0317-014"] });
  });
});

describe("buckets on a mixed roster", () => {
  it("six players: no id, empty id, not in list, unchanged, rated, newly rated", async () => {
    mockPlayers.mockResolvedValue([
      player({ id: "noid" }),
      player({ id: "empty", nationalId: "" }),
      player({ id: "typo", nationalId: "X-9" }),
      player({ id: "same", nationalId: "N2", ratingNational: 1500 }),
      player({ id: "up", nationalId: "N3", ratingNational: 1500 }),
      player({ id: "new", nationalId: "N4", ratingNational: 0 }),
    ] as never);
    mockEntries.mockResolvedValue([
      entry({ nationalId: "N2", rating: 1500 }),
      entry({ nationalId: "N3", rating: 1512 }),
      entry({ nationalId: "N4", rating: 1100 }),
    ] as never);
    const { body } = await post();
    expect(body).toEqual({ total: 6, matched: 4, unmatched: 2, notFoundInList: 1, unchanged: 1, updated: 2 });
    invariant(body);
  });

  it("a player deleted while the refresh ran is skipped, the count says so", async () => {
    mockPlayers.mockResolvedValue([player({ id: "a", nationalId: "N1" }), player({ id: "gone", nationalId: "N2" })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1500 }), entry({ nationalId: "N2", rating: 1600 })] as never);
    lockedIds = ["a"];
    const { body } = await post();
    expect(body.updated).toBe(1);
    expect(writes().map((w) => w.id)).toEqual(["a"]);
  });

  it("mid-tournament: only rating deltas go into the audit sample, metadata-only changes do not", async () => {
    mockRounds.mockResolvedValue(3 as never);
    mockPlayers.mockResolvedValue([
      player({ id: "r", nationalId: "N1", ratingNational: 1500 }),
      player({ id: "m", nationalId: "N2", ratingNational: 1500, club: "Old" }),
    ] as never);
    mockEntries.mockResolvedValue([
      entry({ nationalId: "N1", rating: 1520 }),
      entry({ nationalId: "N2", rating: 1500, club: "New" }),
    ] as never);
    await post();
    const payload = (vi.mocked(logAudit).mock.calls[0]![0] as unknown as { payload: { updatedPlayerCount: number; sample: unknown[] } }).payload;
    expect(payload.updatedPlayerCount).toBe(1);
    expect(payload.sample).toEqual([{ playerId: "r", delta: { old: 1500, new: 1520 } }]);
  });
});

describe("a missing value in the list never deletes what the tournament has", () => {
  it("DWZ list row with DWZ 0 does not wipe the 1720 the arbiter typed in → unchanged", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1720 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 0 })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ matched: 1, unchanged: 1, updated: 0 });
    expect(mockUpdate).not.toHaveBeenCalled();
    invariant(body);
  });

  it("FIDE list row with rating 0 does not wipe the Elo 1850 → unchanged", async () => {
    mockList.mockResolvedValue({ id: "rl", type: "FIDE_STANDARD" } as never);
    mockPlayers.mockResolvedValue([player({ fideId: "9", ratingInternational: 1850 })] as never);
    mockEntries.mockResolvedValue([entry({ fideId: "9", rating: 0 })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ unchanged: 1, updated: 0 });
  });

  it("rating 0 in the list but a new club → only the club is written, the DWZ stays", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1720, club: "A" })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 0, club: "B" })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { club: "B" } }]);
  });

  it("an unrated player and a list row without a rating: unchanged (0 stays 0)", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 0 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 0 })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ unchanged: 1, updated: 0 });
  });

  it("a negative rating in the list is no rating either", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1500 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: -1 })] as never);
    expect((await post()).body).toMatchObject({ unchanged: 1 });
  });

  it("a real lower rating does overwrite (1720 → 1690)", async () => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1720 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1690 })] as never);
    await post();
    expect(writes()).toEqual([{ id: "p1", data: { ratingNational: 1690 } }]);
  });

  it.each([
    ["title", "FM", ""],
    ["title", "WIM", "   "],
    ["federation", "GER", ""],
    ["club", "SK Muster", ""],
    ["sex", "F", " "],
  ])("an empty %s in the list keeps the player's %s", async (field, have, listValue) => {
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1500, [field]: have })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 1500, [field]: listValue })] as never);
    const { body } = await post();
    expect(body).toMatchObject({ unchanged: 1, updated: 0 });
  });

  it("K-factor 0 in the list keeps the player's K 40", async () => {
    mockList.mockResolvedValue({ id: "rl", type: "FIDE_STANDARD" } as never);
    mockPlayers.mockResolvedValue([player({ fideId: "9", ratingInternational: 1850, kFactor: 40 })] as never);
    mockEntries.mockResolvedValue([entry({ fideId: "9", rating: 1850, kFactor: 0 })] as never);
    expect((await post()).body).toMatchObject({ unchanged: 1 });
  });

  it("mid-tournament: a row with DWZ 0 leaves no audit delta", async () => {
    mockRounds.mockResolvedValue(2 as never);
    mockPlayers.mockResolvedValue([player({ nationalId: "N1", ratingNational: 1720 })] as never);
    mockEntries.mockResolvedValue([entry({ nationalId: "N1", rating: 0 })] as never);
    await post();
    expect(logAudit).not.toHaveBeenCalled();
  });
});
