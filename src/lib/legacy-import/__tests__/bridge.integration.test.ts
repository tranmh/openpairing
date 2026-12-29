import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import {
  bulkInsertRatingEntries,
  type BulkRatingEntry,
} from "@/lib/rating-lists/bulk-insert";
import { buildLegacyKeyBridge } from "../bridge";
import { db } from "@/lib/db";

// Hits the local Postgres. The legacy world keys players by MVDSB PKZ while
// the modern Wertungsportal sync keys them by its own member id (e.g.
// "NU3982503") — verified against the 2026-08-02 production dump: ZERO
// overlap. The only join between the two is the ZPS club number: an OPEN
// legacy membership's `clubVkz-spielernummer` equals the modern
// `RatingListEntry.nationalId`. This suite verifies that bridge: open
// memberships bridge, closed ones don't, and multi-club ambiguity resolves
// deterministically (latest `von` wins, then smallest modern key).

const haveDb = Boolean(process.env.DATABASE_URL);

const RUN = `BR${Date.now() % 100000000}`;
const vkz = (s: string) => `${RUN}${s}`;

function entry(
  ratingListId: string,
  overrides: Partial<BulkRatingEntry>,
): BulkRatingEntry {
  return {
    ratingListId,
    name: "Bridge,Person",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    birthDate: "1980",
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    pkz: null,
    dwzIndex: null,
    membershipActive: true,
    ...overrides,
  };
}

describe.runIf(haveDb)("buildLegacyKeyBridge", () => {
  const listIds: string[] = [];
  let pg: Client;

  beforeAll(async () => {
    pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();

    const list = await db.ratingList.create({
      data: { type: "DWZ", validityPeriod: RUN, playerCount: 3 },
    });
    listIds.push(list.id);
    await bulkInsertRatingEntries([
      entry(list.id, { pkz: `${RUN}M1`, nationalId: `${vkz("A")}-101` }),
      entry(list.id, { pkz: `${RUN}M2`, nationalId: `${vkz("B")}-202` }),
      entry(list.id, { pkz: `${RUN}M3`, nationalId: `${vkz("C")}-303` }),
    ]);

    const base = Math.floor(Math.random() * 1e8) + 2e9;
    await db.legacyMembership.createMany({
      data: [
        // Simple: open membership bridging L1 -> M1.
        {
          legacyId: base + 1,
          pkz: `${RUN}L1`,
          clubVkz: vkz("A"),
          spielernummer: "101",
          von: new Date("2015-01-01"),
          bis: null,
        },
        // Closed membership — must NOT bridge (number was since reassigned).
        {
          legacyId: base + 2,
          pkz: `${RUN}L2`,
          clubVkz: vkz("A"),
          spielernummer: "101",
          von: new Date("2000-01-01"),
          bis: new Date("2010-01-01"),
        },
        // Ambiguous multi-club player: two open memberships, both bridging.
        // The later `von` (club C -> M3) must win deterministically.
        {
          legacyId: base + 3,
          pkz: `${RUN}L3`,
          clubVkz: vkz("B"),
          spielernummer: "202",
          von: new Date("2012-06-01"),
          bis: null,
        },
        {
          legacyId: base + 4,
          pkz: `${RUN}L3`,
          clubVkz: vkz("C"),
          spielernummer: "303",
          von: new Date("2020-06-01"),
          bis: null,
        },
      ],
    });
  });

  afterAll(async () => {
    await db.legacyMembership.deleteMany({ where: { pkz: { startsWith: RUN } } });
    for (const id of listIds.splice(0)) {
      await db.ratingList.delete({ where: { id } }).catch(() => {});
    }
    await pg.end();
  });

  test("bridges open memberships, skips closed ones, resolves ambiguity by latest von", async () => {
    const bridge = await buildLegacyKeyBridge(pg);

    expect(bridge.map.get(`${RUN}L1`)).toBe(`${RUN}M1`);
    // L2's only membership is closed — the ZPS number belongs to L1 now.
    expect(bridge.map.get(`${RUN}L2`)).toBeUndefined();
    // Multi-club: the 2020 membership (club C -> M3) outranks the 2012 one.
    expect(bridge.map.get(`${RUN}L3`)).toBe(`${RUN}M3`);

    expect(bridge.bridged).toBeGreaterThanOrEqual(2);
    expect(bridge.ambiguous).toBeGreaterThanOrEqual(1);
  });
});
