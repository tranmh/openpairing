import { describe, it, expect, vi } from "vitest";
import {
  effectiveRating,
  resolveStartRating,
  snapshotTournamentRatings,
  syncAtStartOnUpdate,
} from "../rating-snapshot";
import type { SortingDisplay } from "@/generated/prisma/client";

const sortings: SortingDisplay[] = [
  "NATIONAL_RATING",
  "NATIONAL_RATING_ONLY",
  "INTERNATIONAL_RATING",
  "INTERNATIONAL_RATING_ONLY",
  "INT_THEN_NAT_RATING",
  "NAT_THEN_INT_RATING",
  "RATING_MAX",
];

describe("effectiveRating", () => {
  describe("when atStart is set, prefers atStart over live", () => {
    it.each(sortings)("for %s", (sd) => {
      const player = {
        ratingNational: 9999,
        ratingInternational: 9999,
        ratingNationalAtStart: 1850,
        ratingInternationalAtStart: 2000,
      };
      const result = effectiveRating(player, sd);
      // No matter the sorting display, result must be derived from atStart values,
      // NEVER from the 9999 live values.
      expect(result).not.toBe(9999);
      expect([1850, 2000]).toContain(result);
    });
  });

  describe("when atStart is null, falls back to live values", () => {
    it.each(sortings)("for %s", (sd) => {
      const player = {
        ratingNational: 1700,
        ratingInternational: 1900,
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
      };
      const result = effectiveRating(player, sd);
      // Must equal the value getPlayerRating would have returned with the live values.
      expect([1700, 1900]).toContain(result);
    });
  });

  describe("mixed: only national atStart set", () => {
    it("national_atStart present + international_atStart null → national fallback to atStart, international fallback to live", () => {
      const player = {
        ratingNational: 9999,
        ratingInternational: 1900,
        ratingNationalAtStart: 1700,
        ratingInternationalAtStart: null,
      };
      expect(effectiveRating(player, "NATIONAL_RATING")).toBe(1700);
      expect(effectiveRating(player, "INTERNATIONAL_RATING")).toBe(1900);
    });
  });

  describe("specific SortingDisplay semantics", () => {
    const player = {
      ratingNational: 1500,
      ratingInternational: 0,
      ratingNationalAtStart: 1700,
      ratingInternationalAtStart: 1900,
    };

    it("NATIONAL_RATING returns nationalAtStart", () => {
      expect(effectiveRating(player, "NATIONAL_RATING")).toBe(1700);
    });

    it("INTERNATIONAL_RATING returns internationalAtStart", () => {
      expect(effectiveRating(player, "INTERNATIONAL_RATING")).toBe(1900);
    });

    it("INT_THEN_NAT_RATING prefers internationalAtStart when > 0", () => {
      expect(effectiveRating(player, "INT_THEN_NAT_RATING")).toBe(1900);
    });

    it("INT_THEN_NAT_RATING falls to nationalAtStart when internationalAtStart is 0 and international live is 0", () => {
      // atStart=0 + live=0 → effective international rating is 0 → cascade
      // to national. With the post-fix semantics, atStart=0 is the "unset"
      // sentinel and falls back to international live first; both being 0
      // is the case that triggers the cascade.
      const p = { ...player, ratingInternationalAtStart: 0 };
      expect(effectiveRating(p, "INT_THEN_NAT_RATING")).toBe(1700);
    });

    it("NAT_THEN_INT_RATING prefers nationalAtStart when > 0", () => {
      expect(effectiveRating(player, "NAT_THEN_INT_RATING")).toBe(1700);
    });

    it("NAT_THEN_INT_RATING falls to internationalAtStart when both national values are 0", () => {
      // Need national effective to be 0 for the cascade to trigger. With the
      // post-fix semantics that means BOTH ratingNational and
      // ratingNationalAtStart must be 0.
      const p = { ...player, ratingNational: 0, ratingNationalAtStart: 0 };
      expect(effectiveRating(p, "NAT_THEN_INT_RATING")).toBe(1900);
    });

    it("RATING_MAX returns the larger of the two atStart values", () => {
      expect(effectiveRating(player, "RATING_MAX")).toBe(1900);
    });
  });

  describe("atStart=0 is treated as unset (falls back to live)", () => {
    // Freeze only kicks in once Start > 0. atStart=0 means "never set" and
    // must fall back to live, matching the NULL case. Both DWZ (national) and
    // Elo (international) follow the same rule.
    it("national: atStart=0 + live>0 → uses live for national rating", () => {
      const player = {
        ratingNational: 1500,
        ratingInternational: 0,
        ratingNationalAtStart: 0,
        ratingInternationalAtStart: 0,
      };
      expect(effectiveRating(player, "NATIONAL_RATING")).toBe(1500);
    });

    it("international: atStart=0 + live>0 → uses live for international rating", () => {
      const player = {
        ratingNational: 0,
        ratingInternational: 2100,
        ratingNationalAtStart: 0,
        ratingInternationalAtStart: 0,
      };
      expect(effectiveRating(player, "INTERNATIONAL_RATING")).toBe(2100);
    });

    it("national atStart=0 + national live=0 → returns 0 (truly unrated)", () => {
      const player = {
        ratingNational: 0,
        ratingInternational: 0,
        ratingNationalAtStart: 0,
        ratingInternationalAtStart: 0,
      };
      expect(effectiveRating(player, "NATIONAL_RATING")).toBe(0);
    });

    it("mixed: national frozen >0, international atStart=0 → national uses atStart, international falls back to live", () => {
      const player = {
        ratingNational: 1550,
        ratingInternational: 2050,
        ratingNationalAtStart: 1500,
        ratingInternationalAtStart: 0,
      };
      expect(effectiveRating(player, "NATIONAL_RATING")).toBe(1500);
      expect(effectiveRating(player, "INTERNATIONAL_RATING")).toBe(2050);
    });
  });
});

describe("resolveStartRating", () => {
  // A frozen start-rating of 0 means "no rating" (the DWZ-snapshot freeze only
  // engages once Start > 0). It must be treated as "no snapshot" and fall back
  // to the live rating — exactly like NULL. This is the fix for the
  // "1530 → 2031 (+501)" bogus performance bug: a player frozen at 0 who later
  // gets a real DWZ must feed the live rating into the rated path, not the
  // unrated first-DWZ performance path.
  it("start=0 + live=1530 → falls back to live (1530)", () => {
    expect(resolveStartRating(0, 1530)).toBe(1530);
  });

  it("start=null + live=1530 → falls back to live (1530)", () => {
    expect(resolveStartRating(null, 1530)).toBe(1530);
  });

  it("start=1400 (real frozen rating) + live=1530 → keeps frozen start (1400)", () => {
    expect(resolveStartRating(1400, 1530)).toBe(1400);
  });

  it("start=0 + live=0 → 0 (truly unrated)", () => {
    expect(resolveStartRating(0, 0)).toBe(0);
  });
});

describe("snapshotTournamentRatings", () => {
  it("issues a single raw UPDATE copying live → atStart for the tournament's players", async () => {
    const executeRaw = vi.fn().mockResolvedValue(8);
    // Minimal stub matching the executor surface the helper consumes.
    const tx = { $executeRaw: executeRaw } as unknown as Parameters<
      typeof snapshotTournamentRatings
    >[0];

    await snapshotTournamentRatings(tx, "tour_abc");

    expect(executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = executeRaw.mock.calls[0] as [
      ReadonlyArray<string>,
      ...unknown[],
    ];
    // The template strings array must mention both column names and the WHERE.
    expect(strings.join("?")).toContain("ratingNationalAtStart");
    expect(strings.join("?")).toContain("ratingInternationalAtStart");
    expect(strings.join("?")).toContain("tournamentId");
    // The tournament id must appear among the interpolated values.
    expect(values).toContain("tour_abc");
  });

  it("guards each field independently — only writes atStart when the live value > 0", async () => {
    // Players with live=0 (truly unrated at round 1) keep atStart NULL so the
    // freeze only engages once a real rating exists. National (DWZ) and
    // international (Elo) are guarded independently.
    const executeRaw = vi.fn().mockResolvedValue(0);
    const tx = { $executeRaw: executeRaw } as unknown as Parameters<
      typeof snapshotTournamentRatings
    >[0];

    await snapshotTournamentRatings(tx, "tour_xyz");

    const [strings] = executeRaw.mock.calls[0] as [ReadonlyArray<string>];
    const sql = strings.join("?");
    // Conditional update: zero-rated columns are skipped per field.
    expect(sql).toMatch(/CASE\s+WHEN\s+"ratingNational"\s*>\s*0/i);
    expect(sql).toMatch(/CASE\s+WHEN\s+"ratingInternational"\s*>\s*0/i);
  });
});

describe("syncAtStartOnUpdate", () => {
  // The "set-once" rule: a live-rating update also writes atStart whenever
  // atStart is currently unset (NULL or 0) and the new live value > 0. Once
  // atStart > 0, it is frozen and never changes. National (DWZ) and
  // international (Elo) are evaluated independently.

  describe("national (DWZ)", () => {
    it("atStart=NULL + new live=1500 → syncs national atStart=1500", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: null, ratingInternationalAtStart: null },
        { ratingNational: 1500, ratingInternational: 0 },
      );
      expect(result.ratingNationalAtStart).toBe(1500);
    });

    it("atStart=0 + new live=1500 → syncs national atStart=1500 (treats 0 as unset)", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: 0, ratingInternationalAtStart: null },
        { ratingNational: 1500, ratingInternational: 0 },
      );
      expect(result.ratingNationalAtStart).toBe(1500);
    });

    it("atStart=1700 (already frozen) + new live=1800 → does NOT touch atStart", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: 1700, ratingInternationalAtStart: null },
        { ratingNational: 1800, ratingInternational: 0 },
      );
      expect(result.ratingNationalAtStart).toBeUndefined();
    });

    it("atStart=NULL + new live=0 → does NOT write atStart (nothing to freeze)", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: null, ratingInternationalAtStart: null },
        { ratingNational: 0, ratingInternational: 0 },
      );
      expect(result.ratingNationalAtStart).toBeUndefined();
    });
  });

  describe("international (Elo)", () => {
    it("atStart=NULL + new live=2100 → syncs international atStart=2100", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: null, ratingInternationalAtStart: null },
        { ratingNational: 0, ratingInternational: 2100 },
      );
      expect(result.ratingInternationalAtStart).toBe(2100);
    });

    it("atStart=0 + new live=2100 → syncs international atStart=2100", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: null, ratingInternationalAtStart: 0 },
        { ratingNational: 0, ratingInternational: 2100 },
      );
      expect(result.ratingInternationalAtStart).toBe(2100);
    });

    it("atStart=2000 (already frozen) + new live=2050 → does NOT touch atStart", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: null, ratingInternationalAtStart: 2000 },
        { ratingNational: 0, ratingInternational: 2050 },
      );
      expect(result.ratingInternationalAtStart).toBeUndefined();
    });
  });

  describe("mixed: national and international decided independently", () => {
    it("national frozen (1700) + international unset (NULL) → only international syncs", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: 1700, ratingInternationalAtStart: null },
        { ratingNational: 1750, ratingInternational: 2100 },
      );
      expect(result.ratingNationalAtStart).toBeUndefined();
      expect(result.ratingInternationalAtStart).toBe(2100);
    });

    it("national unset (0) + international unset (NULL) + both new live > 0 → both sync", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: 0, ratingInternationalAtStart: null },
        { ratingNational: 1500, ratingInternational: 2100 },
      );
      expect(result.ratingNationalAtStart).toBe(1500);
      expect(result.ratingInternationalAtStart).toBe(2100);
    });

    it("both atStart already frozen → returns empty object (no writes)", () => {
      const result = syncAtStartOnUpdate(
        { ratingNationalAtStart: 1700, ratingInternationalAtStart: 2000 },
        { ratingNational: 1750, ratingInternational: 2050 },
      );
      expect(result).toEqual({});
    });
  });
});
