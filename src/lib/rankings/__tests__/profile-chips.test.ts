import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      findUnique: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { loadRankChips, loadPerfGapChip } from "../profile-chips";

const mockFindUnique = vi.mocked(db.rankingEntry.findUnique);
const mockCount = vi.mocked(db.rankingEntry.count);

function person(overrides: Record<string, unknown> = {}) {
  return {
    id: "1",
    personKey: "fide:123",
    name: "Test,Player",
    title: null,
    fideId: "123",
    pkz: "P1",
    dwz: 1900,
    dwzIndex: 10,
    fideStd: 2000,
    fideRapid: null,
    fideBlitz: null,
    birthYear: 1990,
    sex: "M",
    federation: "GER",
    club: "SC Aktiv",
    clubSlug: "sc-aktiv",
    city: "Musterstadt",
    state: "Bayern",
    active: true,
    computedAt: new Date(),
    dwzPerfGap: null,
    perfGameCount: null,
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadRankChips", () => {
  test("fide key is tried before the pkz fallback (matches personKey identity)", async () => {
    mockFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(person());
    mockCount.mockResolvedValue(4);

    const chips = await loadRankChips({ pkz: "P1", fideId: "123" });

    expect(mockFindUnique).toHaveBeenNthCalledWith(1, {
      where: { personKey: "fide:123" },
    });
    expect(mockFindUnique).toHaveBeenNthCalledWith(2, {
      where: { personKey: "pkz:P1" },
    });
    expect(chips).toHaveLength(2);
  });

  test("ranks by DWZ (primary type) within club and state, active-only, 1-based", async () => {
    mockFindUnique.mockResolvedValueOnce(person());
    mockCount.mockResolvedValueOnce(2).mockResolvedValueOnce(417);

    const chips = await loadRankChips({ pkz: null, fideId: "123" });

    expect(mockCount).toHaveBeenNthCalledWith(1, {
      where: { active: true, clubSlug: "sc-aktiv", dwz: { gt: 1900 } },
    });
    expect(mockCount).toHaveBeenNthCalledWith(2, {
      where: { active: true, state: "Bayern", dwz: { gt: 1900 } },
    });
    expect(chips).toEqual([
      {
        scope: "club",
        scopeName: "SC Aktiv",
        rank: 3,
        href: "/public/players/rankings?club=sc-aktiv",
      },
      {
        scope: "state",
        scopeName: "Bayern",
        rank: 418,
        href: "/public/players/rankings?state=Bayern",
      },
    ]);
  });

  test("falls through to FIDE Standard when the person has no DWZ (href carries type)", async () => {
    mockFindUnique.mockResolvedValueOnce(person({ dwz: null, dwzIndex: null }));
    mockCount.mockResolvedValue(0);

    const chips = await loadRankChips({ pkz: null, fideId: "123" });

    expect(mockCount).toHaveBeenCalledWith({
      where: { active: true, clubSlug: "sc-aktiv", fideStd: { gt: 2000 } },
    });
    expect(chips[0].rank).toBe(1);
    expect(chips[0].href).toContain("type=FIDE_STANDARD");
  });

  test("no chips for inactive persons, unknown persons, or missing scopes", async () => {
    mockFindUnique.mockResolvedValueOnce(person({ active: false }));
    expect(await loadRankChips({ pkz: null, fideId: "123" })).toEqual([]);

    mockFindUnique.mockReset();
    mockFindUnique.mockResolvedValue(null);
    expect(await loadRankChips({ pkz: "P9", fideId: null })).toEqual([]);

    mockFindUnique.mockReset();
    mockFindUnique.mockResolvedValueOnce(
      person({ clubSlug: null, club: null, state: null }),
    );
    expect(await loadRankChips({ pkz: null, fideId: "123" })).toEqual([]);
    expect(mockCount).not.toHaveBeenCalled();
  });

  test("no identity keys → no chips and no queries", async () => {
    expect(await loadRankChips({ pkz: null, fideId: null })).toEqual([]);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });
});

describe("loadPerfGapChip", () => {
  test("fide key is tried before the pkz fallback (matches personKey identity)", async () => {
    mockFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(person({ dwzPerfGap: 140, perfGameCount: 32 }));

    const chip = await loadPerfGapChip({ pkz: "P1", fideId: "123" });

    expect(mockFindUnique).toHaveBeenNthCalledWith(1, {
      where: { personKey: "fide:123" },
    });
    expect(mockFindUnique).toHaveBeenNthCalledWith(2, {
      where: { personKey: "pkz:P1" },
    });
    expect(chip).toEqual({
      gap: 140,
      games: 32,
      href: "/public/players/perf-gap",
    });
  });

  test("negative gap is preserved (underperformance is information)", async () => {
    mockFindUnique.mockResolvedValueOnce(
      person({ dwzPerfGap: -80, perfGameCount: 15 }),
    );
    const chip = await loadPerfGapChip({ pkz: null, fideId: "123" });
    expect(chip).toMatchObject({ gap: -80, games: 15 });
  });

  test("null when dwzPerfGap is null (below the min-games / no-DWZ threshold)", async () => {
    mockFindUnique.mockResolvedValueOnce(
      person({ dwzPerfGap: null, perfGameCount: 6 }),
    );
    expect(await loadPerfGapChip({ pkz: null, fideId: "123" })).toBeNull();
  });

  test("null for inactive persons and persons not in the directory", async () => {
    mockFindUnique.mockResolvedValueOnce(
      person({ active: false, dwzPerfGap: 200, perfGameCount: 40 }),
    );
    expect(await loadPerfGapChip({ pkz: null, fideId: "123" })).toBeNull();

    mockFindUnique.mockReset();
    mockFindUnique.mockResolvedValue(null);
    expect(await loadPerfGapChip({ pkz: "P9", fideId: null })).toBeNull();
  });

  test("no identity keys → null without a query", async () => {
    expect(await loadPerfGapChip({ pkz: null, fideId: null })).toBeNull();
    expect(mockFindUnique).not.toHaveBeenCalled();
  });
});
