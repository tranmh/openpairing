import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
    },
    ratingListEntry: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { searchDwzLocal } from "../dwz-search";

const mockFindFirst = vi.mocked(db.ratingList.findFirst);
const mockFindMany = vi.mocked(db.ratingListEntry.findMany);
const mockCount = vi.mocked(db.ratingListEntry.count);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("searchDwzLocal", () => {
  test("returns null when no DWZ list exists", async () => {
    mockFindFirst.mockResolvedValue(null);

    const result = await searchDwzLocal("Mueller", { limit: 20, offset: 0 });
    expect(result).toBeNull();
  });

  test("ignores in-progress DWZ list (playerCount=0 sentinel)", async () => {
    // No completed list available → findFirst returns null → searchDwzLocal returns null
    mockFindFirst.mockResolvedValue(null);

    const result = await searchDwzLocal("Mueller", { limit: 20, offset: 0 });
    expect(result).toBeNull();

    // The query must require playerCount > 0 so an in-progress list is skipped
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: "DWZ",
          playerCount: { gt: 0 },
        }),
      }),
    );
  });

  test("serves the newest complete DWZ list when several exist (an import between completion and the old list's delete)", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-new" } as never);
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("Mueller", { limit: 20, offset: 0 });

    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ importedAt: "desc" }, { id: "desc" }] }),
    );
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ ratingListId: "list-new" }) }),
    );
  });

  test("collapses a person's multiple club memberships to their ACTIVE row", async () => {
    // One RatingListEntry per club membership; the public registration picker
    // must show one row per human, carrying the active club — not let the
    // registrant accidentally pick a passive membership's club.
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([
      {
        id: "e1", name: "Mustermann,Marcus", rating: 1371, club: "SGem Vaihingen/Rohr",
        fideId: null, nationalId: "A0001-11", birthDate: null, federation: "GER",
        sex: "M", pkz: "PKZ7", dwzIndex: 20, membershipActive: false,
      },
      {
        id: "e2", name: "Mustermann,Marcus", rating: 1371, club: "SF Plochingen",
        fideId: null, nationalId: "C0327-9045", birthDate: null, federation: "GER",
        sex: "M", pkz: "PKZ7", dwzIndex: 20, membershipActive: true,
      },
    ] as never);
    mockCount.mockResolvedValue(2);

    const result = await searchDwzLocal("Mustermann", { limit: 20, offset: 0 });
    expect(result!.players).toHaveLength(1);
    expect(result!.players[0].club).toBe("SF Plochingen");
    expect(result!.players[0].nationalId).toBe("C0327-9045");
  });

  test("keeps distinct humans and pkz-less rows separate", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([
      { id: "e1", name: "Müller,A", rating: 1500, club: "SC A", fideId: null, nationalId: "A-1", birthDate: null, federation: null, sex: null, pkz: "P1", dwzIndex: null, membershipActive: true },
      { id: "e2", name: "Müller,B", rating: 1600, club: "SC B", fideId: null, nationalId: "B-2", birthDate: null, federation: null, sex: null, pkz: "P2", dwzIndex: null, membershipActive: true },
      { id: "e3", name: "Müller,C", rating: 1700, club: "SC C", fideId: null, nationalId: "C-3", birthDate: null, federation: null, sex: null, pkz: null, dwzIndex: null, membershipActive: null },
    ] as never);
    mockCount.mockResolvedValue(3);

    const result = await searchDwzLocal("Müller", { limit: 20, offset: 0 });
    expect(result!.players.map((p) => p.name)).toEqual(["Müller,A", "Müller,B", "Müller,C"]);
  });

  test("returns empty array when DWZ list exists but no matches", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    const result = await searchDwzLocal("Nonexistent", { limit: 20, offset: 0 });
    expect(result).toEqual({ players: [], total: 0 });
  });

  test("maps RatingListEntry to DwzSearchPlayer shape", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([
      {
        id: "entry-1",
        name: "Mueller,Thomas",
        rating: 2100,
        fideId: "12345678",
        nationalId: "C0101-1014",
        birthDate: "1989",
        federation: "GER",
        sex: "M",
        club: "SK Bayern",
        pkz: "10029745",
        dwzIndex: 50,
        title: "FM",
        kFactor: null,
        ratingListId: "list-1",
      },
    ] as never);
    mockCount.mockResolvedValue(1);

    const result = await searchDwzLocal("Mueller", { limit: 20, offset: 0 });

    expect(result).not.toBeNull();
    expect(result!.total).toBe(1);
    expect(result!.players).toHaveLength(1);

    const player = result!.players[0];
    expect(player.id).toBe("entry-1");
    expect(player.name).toBe("Mueller,Thomas");
    expect(player.dwz).toBe(2100);
    expect(player.club).toBe("SK Bayern");
    expect(player.fideId).toBe("12345678");
    expect(player.nationalId).toBe("C0101-1014");
    expect(player.birthDate).toBe("1989");
    expect(player.federation).toBe("GER");
    expect(player.sex).toBe("M");
    expect(player.pkz).toBe("10029745");
    expect(player.dwzIndex).toBe(50);
  });

  test("handles all-null optional fields gracefully", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([
      {
        id: "entry-1",
        name: "Unknown,Player",
        rating: 0,
        fideId: null,
        nationalId: null,
        birthDate: null,
        federation: null,
        sex: null,
        club: null,
        pkz: null,
        dwzIndex: null,
        title: null,
        kFactor: null,
        ratingListId: "list-1",
      },
    ] as never);
    mockCount.mockResolvedValue(1);

    const result = await searchDwzLocal("Unknown", { limit: 20, offset: 0 });
    const p = result!.players[0];

    expect(p.club).toBe("");
    expect(p.fideId).toBeNull();
    expect(p.nationalId).toBeNull();
    expect(p.birthDate).toBeNull();
    expect(p.sex).toBeNull();
    expect(p.federation).toBeNull();
    expect(p.pkz).toBeNull();
    expect(p.dwzIndex).toBeNull();
    expect(p.dwz).toBe(0);
  });

  test("uses startsWith by default (no wildcard)", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-42" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("Weber", { limit: 10, offset: 5 });

    const expectedWhere = {
      ratingListId: "list-42",
      OR: [
        { name: { startsWith: "Weber", mode: "insensitive" } },
        { fideId: "Weber" },
        { nationalId: "Weber" },
        { pkz: "Weber" },
      ],
    };

    expect(mockFindMany).toHaveBeenCalledWith({
      where: expectedWhere,
      orderBy: { name: "asc" },
      take: 10,
      skip: 5,
    });
    expect(mockCount).toHaveBeenCalledWith({ where: expectedWhere });
  });

  test("uses contains when query starts with *", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-42" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("*weber", { limit: 20, offset: 0 });

    const expectedWhere = {
      ratingListId: "list-42",
      OR: [
        { name: { contains: "weber", mode: "insensitive" } },
        { fideId: "weber" },
        { nationalId: "weber" },
        { pkz: "weber" },
      ],
    };

    expect(mockFindMany).toHaveBeenCalledWith({
      where: expectedWhere,
      orderBy: { name: "asc" },
      take: 20,
      skip: 0,
    });
  });

  test("returns empty result for bare wildcard '*'", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);

    const result = await searchDwzLocal("*", { limit: 20, offset: 0 });
    expect(result).toEqual({ players: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("returns empty result for empty string", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);

    const result = await searchDwzLocal("", { limit: 20, offset: 0 });
    expect(result).toEqual({ players: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("returns empty result for whitespace-only query", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);

    const result = await searchDwzLocal("   ", { limit: 20, offset: 0 });
    expect(result).toEqual({ players: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("strips * only from start, not from middle of query", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("Weber*", { limit: 20, offset: 0 });

    // "Weber*" has no leading *, so it should use startsWith with the literal "Weber*"
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { name: { startsWith: "Weber*", mode: "insensitive" } },
          ]),
        }),
      }),
    );
  });

  test("double wildcard '**foo' strips one * and uses contains with '*foo'", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("**foo", { limit: 20, offset: 0 });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { name: { contains: "*foo", mode: "insensitive" } },
          ]),
        }),
      }),
    );
  });

  test("exact comma-separated name like 'Muster,Max' uses startsWith", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("Muster,Max", { limit: 20, offset: 0 });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { name: { startsWith: "Muster,Max", mode: "insensitive" } },
          ]),
        }),
      }),
    );
  });

  test("passes limit and offset correctly to Prisma", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("Test", { limit: 5, offset: 10 });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 5,
        skip: 10,
      }),
    );
  });

  test("returns empty result for '* ' (wildcard + whitespace)", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);

    const result = await searchDwzLocal("* ", { limit: 20, offset: 0 });
    expect(result).toEqual({ players: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("trims search term: '* Weber ' becomes startsWith 'Weber' with contains", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    await searchDwzLocal("* Weber ", { limit: 20, offset: 0 });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { name: { contains: "Weber", mode: "insensitive" } },
          ]),
        }),
      }),
    );
  });

  test("total reflects count, not result length", async () => {
    mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
    mockFindMany.mockResolvedValue([
      {
        id: "e1",
        name: "A,B",
        rating: 0,
        fideId: null,
        nationalId: null,
        birthDate: null,
        federation: null,
        sex: null,
        club: null,
        pkz: null,
        dwzIndex: null,
        title: null,
        kFactor: null,
        ratingListId: "list-1",
      },
    ] as never);
    mockCount.mockResolvedValue(100);

    const result = await searchDwzLocal("A", { limit: 1, offset: 0 });
    expect(result!.players).toHaveLength(1);
    expect(result!.total).toBe(100);
  });

  describe("club filter", () => {
    test("club-only search (empty query) applies club AND filter without name OR", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
      mockFindMany.mockResolvedValue([]);
      mockCount.mockResolvedValue(0);

      await searchDwzLocal("", { limit: 50, offset: 0, club: "Altbach" });

      expect(mockFindMany).toHaveBeenCalledWith({
        where: {
          ratingListId: "list-1",
          club: { contains: "Altbach", mode: "insensitive" },
        },
        orderBy: { name: "asc" },
        take: 50,
        skip: 0,
      });
    });

    test("name + club combines OR group with club AND", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
      mockFindMany.mockResolvedValue([]);
      mockCount.mockResolvedValue(0);

      await searchDwzLocal("Wolf", { limit: 50, offset: 0, club: "Altbach" });

      expect(mockFindMany).toHaveBeenCalledWith({
        where: {
          ratingListId: "list-1",
          club: { contains: "Altbach", mode: "insensitive" },
          OR: [
            { name: { startsWith: "Wolf", mode: "insensitive" } },
            { fideId: "Wolf" },
            { nationalId: "Wolf" },
            { pkz: "Wolf" },
          ],
        },
        orderBy: { name: "asc" },
        take: 50,
        skip: 0,
      });
    });

    test("empty query and empty club returns empty result without DB hit", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);

      const result = await searchDwzLocal("", { limit: 50, offset: 0, club: "" });
      expect(result).toEqual({ players: [], total: 0 });
      expect(mockFindMany).not.toHaveBeenCalled();
    });

    test("empty query and whitespace-only club returns empty result", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);

      const result = await searchDwzLocal("", { limit: 50, offset: 0, club: "  " });
      expect(result).toEqual({ players: [], total: 0 });
      expect(mockFindMany).not.toHaveBeenCalled();
    });

    test("club is trimmed before use", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
      mockFindMany.mockResolvedValue([]);
      mockCount.mockResolvedValue(0);

      await searchDwzLocal("", { limit: 50, offset: 0, club: "  Altbach  " });

      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            club: { contains: "Altbach", mode: "insensitive" },
          }),
        }),
      );
    });

    test("wildcard name + club: name uses contains, club uses contains", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
      mockFindMany.mockResolvedValue([]);
      mockCount.mockResolvedValue(0);

      await searchDwzLocal("*Wolf", { limit: 50, offset: 0, club: "Altbach" });

      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            club: { contains: "Altbach", mode: "insensitive" },
            OR: expect.arrayContaining([
              { name: { contains: "Wolf", mode: "insensitive" } },
            ]),
          }),
        }),
      );
    });

    test("club passed to count as well", async () => {
      mockFindFirst.mockResolvedValue({ id: "list-1" } as never);
      mockFindMany.mockResolvedValue([]);
      mockCount.mockResolvedValue(0);

      await searchDwzLocal("", { limit: 50, offset: 0, club: "Altbach" });

      expect(mockCount).toHaveBeenCalledWith({
        where: {
          ratingListId: "list-1",
          club: { contains: "Altbach", mode: "insensitive" },
        },
      });
    });
  });
});
