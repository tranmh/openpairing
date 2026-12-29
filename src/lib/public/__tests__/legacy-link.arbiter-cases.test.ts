/**
 * Review R1, finding 4: an old (pre-D5.8) link is resolved by one indexed
 * lookup of the current keys it can have become — never by reading every
 * unclaimed alias. Expected candidates by hand from the old rule (ä/ö/ü →
 * a/o/u, ß cut out) and the new one (ae/oe/ue, ss).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockUserFindFirst = vi.fn();
const mockAliasFindFirst = vi.fn();
const mockAliasFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    user: { findFirst: (...a: unknown[]) => mockUserFindFirst(...a) },
    arbiterAlias: {
      findFirst: (...a: unknown[]) => mockAliasFindFirst(...a),
      findMany: (...a: unknown[]) => mockAliasFindMany(...a),
    },
  },
}));

import { LEGACY_CANDIDATE_LIMIT, legacyKeyCandidates, resolveArbiter } from "../resolve-arbiter";

beforeEach(() => {
  vi.clearAllMocks();
  mockUserFindFirst.mockResolvedValue(null);
  mockAliasFindFirst.mockResolvedValue(null);
  mockAliasFindMany.mockResolvedValue([]);
});

describe("legacyKeyCandidates", () => {
  it.each([
    ["muller", "mueller"], // Müller
    ["hans-muller", "hans-mueller"],
    ["jurgen-soder", "juergen-soeder"], // Jürgen Söder
    ["hans-wei", "hans-weiss"], // Hans Weiß
    ["gro", "gross"], // Groß
    ["wei-mann", "weissmann"], // Weißmann
    ["wei-hans", "weiss-hans"], // "Weiß Hans" (ß before the space)
    ["strau-johann", "strauss-johann"], // Strauß, Johann
    ["hans-jurgen-muller", "hans-juergen-mueller"],
    ["schafer", "schaefer"],
    ["boll", "boell"],
  ])("%s → includes %s", (oldKey, current) => {
    expect(legacyKeyCandidates(oldKey)).toContain(current);
  });

  it("never the old key itself (the direct lookup covers a row still on it)", () => {
    expect(legacyKeyCandidates("muller")).not.toContain("muller");
  });

  it("'muller' has exactly the variants of its one u and the end: mueller, mullerss, muellerss", () => {
    expect(legacyKeyCandidates("muller").sort()).toEqual(["muellerss", "mueller", "mullerss"].sort());
  });

  it("bounded: a key with many a/o/u and dashes gives at most the limit", () => {
    const list = legacyKeyCandidates("aaaa-oooo-uuuu-aaaa-oooo");
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(LEGACY_CANDIDATE_LIMIT);
  });

  it.each([["иванов-иван"], ["Hans-Weiss"], ["hans weiss"], ["a".repeat(81)], [""]])(
    "%s is no old key shape → no candidates",
    (key) => {
      expect(legacyKeyCandidates(key)).toEqual([]);
    },
  );
});

describe("resolveArbiter with an old link", () => {
  const mueller = { id: "m", normalizedName: "hans-mueller", rawNames: ["Hans Müller"] };

  it("finds the stub under its current key with one indexed IN lookup", async () => {
    mockAliasFindMany.mockResolvedValue([mueller]);
    expect(await resolveArbiter("hans-muller")).toEqual({ kind: "stub", alias: mueller });
    expect(mockAliasFindMany).toHaveBeenCalledTimes(1);
    const where = mockAliasFindMany.mock.calls[0][0].where;
    expect(where.userId).toBeNull();
    expect(where.normalizedName.in).toContain("hans-mueller");
    expect(where.normalizedName.in.length).toBeLessThanOrEqual(LEGACY_CANDIDATE_LIMIT);
  });

  it("a candidate row none of whose raw names had this old key is not it ('Hans Mueller' had 'hans-mueller') → 404", async () => {
    mockAliasFindMany.mockResolvedValue([{ id: "x", normalizedName: "hans-mueller", rawNames: ["Hans Mueller"] }]);
    expect(await resolveArbiter("hans-muller")).toBeNull();
  });

  it("a stub merged into a claimed row: the lookup is unclaimed-only → 404 (recorded limit)", async () => {
    expect(await resolveArbiter("hans-wei")).toBeNull();
    expect(mockAliasFindMany.mock.calls[0][0].where.userId).toBeNull();
  });

  it("a non-ASCII key never runs the old-link lookup", async () => {
    expect(await resolveArbiter("%D0%B8%D0%B2%D0%B0%D0%BD")).toBeNull();
    expect(mockAliasFindMany).not.toHaveBeenCalled();
  });

  it("'gro' (Groß): candidates groe, gross, groess → the 'gross' stub", async () => {
    const gross = { id: "g", normalizedName: "gross", rawNames: ["Groß"] };
    mockAliasFindMany.mockResolvedValue([gross]);
    expect(await resolveArbiter("gro")).toEqual({ kind: "stub", alias: gross });
    expect([...mockAliasFindMany.mock.calls[0][0].where.normalizedName.in].sort()).toEqual(["groe", "groess", "gross"]);
  });
});
