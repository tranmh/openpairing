import { test, expect } from "../../../fixtures/base";
import {
  insertRatingList,
  deleteRatingList,
} from "../../../helpers/rating-list-fixture";
import { promoteToAdmin } from "../../../helpers/db-admin";
import {
  insertVkzClubFixture,
  deleteVkzClubFixture,
} from "../../../helpers/verband-fixture";
import { uniqueId } from "../../../helpers/unique-id";

/** Cookie header from either the UI driver (cookieHeader()) or the API driver
 *  (private headers().cookie, reached via a structural cast). */
async function cookieOf(driver: unknown): Promise<string> {
  const ui = driver as { cookieHeader?: () => Promise<string> };
  if (typeof ui.cookieHeader === "function") return await ui.cookieHeader();
  const api = driver as { headers: () => Record<string, string> };
  return api.headers().cookie ?? "";
}

/**
 * End-to-end coverage for the Talent Index (age-adjusted rating): seed a youth
 * DWZ player, rebuild RankingEntry (which materializes the score = rating −
 * cohortMedian(birthYear), see src/lib/rankings/age-adjusted.ts), then assert
 * talent-index.json surfaces the player, ordered descending, plus input
 * validation. The spec seeds Wanda's cohort itself (35 peers); the exact
 * score still depends on whatever else the database holds, so the spec pins
 * the invariants (present, integer, below the raw rating for a
 * mid-strength youth) and leaves the formula to the lib's unit tests.
 */
test.describe("Public Talent Index", () => {
  test.describe.configure({ mode: "serial" });

  test("refresh → talent-index.json surfaces the seeded youth score", async ({
    arbiter,
    request,
  }) => {
    // Full-table rebuild against a possibly fully-imported dev DB (~1 min).
    test.setTimeout(600_000);

    await promoteToAdmin(arbiter.email);
    const cookie = await cookieOf(arbiter.driver);

    const talentPkz = `P${uniqueId()}`;
    const talentName = "Wunderkind,Wanda";
    const year = new Date().getFullYear();
    const birthYear = year - 13; // age 13 → solidly youth
    const rating = 1650;
    // Unique vkz + synthetic Verband code: the refresh stamps Wanda's
    // RankingEntry with this lvCode (via the vkz→Club join), so the query
    // below can scope to ?lv= instead of hoping she makes page 1 of a
    // fully-imported dev DB (real 13-year-olds outscore a 1650).
    const vkz = `9${uniqueId()}`.replace(/[^0-9]/g, "").padEnd(7, "3").slice(0, 7);
    const lvCode = "ZZE2ETI";

    let dwzListId = "";
    try {
      await insertVkzClubFixture({ vkz, lvCode });
      // Wanda's own birth-year cohort: a score needs a cohort of at least
      // MIN_COHORT_SIZE (30, src/lib/rankings/percentile.ts) active players.
      // The spec once relied on the real DSB list the dev server's startup
      // sync imports in the background — on a database without it (sync not
      // finished, a fresh throwaway database) Wanda's cohort was herself and
      // talentIndexCount stayed 0 (flaky). 35 peers of her year, 1300–1640,
      // outside her Verband (no club row for their vkz).
      const peers = Array.from({ length: 35 }, (_, i) => ({
        name: `Kohorte${uniqueId()},Peer${i}`,
        rating: 1300 + i * 10,
        pkz: `P${uniqueId()}`,
        nationalId: `X${uniqueId().slice(0, 4)}-${i}`,
        membershipActive: true,
        birthDate: String(birthYear),
      }));
      dwzListId = await insertRatingList({
        type: "DWZ",
        entries: [
          {
            name: talentName,
            rating,
            pkz: talentPkz,
            nationalId: `${vkz}-${uniqueId().slice(0, 4)}`,
            membershipActive: true,
            birthDate: String(birthYear),
          },
          ...peers,
        ],
      });

      const rankingRefresh = await request.post("/api/admin/rankings/refresh", {
        headers: cookie ? { cookie } : {},
        timeout: 420_000,
      });
      expect(rankingRefresh.status()).toBe(200);
      const refreshBody = await rankingRefresh.json();
      expect(refreshBody.talentIndexCount).toBeGreaterThanOrEqual(1);

      const res = await request.get(
        `/api/public/players/talent-index.json?lv=${lvCode}`,
      );
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.total).toBeGreaterThanOrEqual(1);
      const wanda = body.talents.find(
        (row: { name: string }) => row.name === talentName,
      );
      expect(wanda, "seeded youth appears in the Talent Index").toBeTruthy();
      expect(wanda).toMatchObject({ birthYear, rating });
      // score = rating − cohortMedian: an integer, and negative-to-modest for
      // a 1650 thirteen-year-old against any realistic cohort (median > 0).
      expect(Number.isInteger(wanda.score)).toBe(true);
      expect(wanda.score).toBeLessThan(rating);

      // Ordering: the sort key is the age-cohort PERCENTILE, not the raw
      // score (a +200 U14 outranks a stronger adult by design — see
      // age-adjusted-query.ts). Non-increasing down the unscoped page.
      const unscoped = await request.get(
        "/api/public/players/talent-index.json",
      );
      expect(unscoped.status()).toBe(200);
      const percentiles = (await unscoped.json()).talents
        .map((row: { percentile: number | null }) => row.percentile)
        .filter((p: number | null): p is number => p !== null);
      for (let i = 1; i < percentiles.length; i++) {
        expect(percentiles[i]).toBeLessThanOrEqual(percentiles[i - 1]);
      }

      // The bracket filter excludes the fixture when it doesn't match.
      const u8 = await request.get(
        `/api/public/players/talent-index.json?lv=${lvCode}&ageBracket=U8`,
      );
      expect(u8.status()).toBe(200);
      expect(
        (await u8.json()).talents.some(
          (row: { name: string }) => row.name === talentName,
        ),
      ).toBe(false);
    } finally {
      if (dwzListId) await deleteRatingList(dwzListId);
      await deleteVkzClubFixture(vkz);
    }
  });

  test("talent-index.json validates input (400 with details)", async ({
    request,
  }) => {
    // The cohort-median metric is ALL-ages: senior brackets are valid...
    const senior = await request.get(
      "/api/public/players/talent-index.json?ageBracket=S50",
    );
    expect(senior.status()).toBe(200);

    // ...but unknown bracket values fail closed.
    const unknown = await request.get(
      "/api/public/players/talent-index.json?ageBracket=U999",
    );
    expect(unknown.status()).toBe(400);
    expect((await unknown.json()).details).toBeTruthy();

    // Age-adjusted covers every rating type (DWZ + FIDE Std/Rapid/Blitz)...
    const rapid = await request.get(
      "/api/public/players/talent-index.json?type=FIDE_RAPID",
    );
    expect(rapid.status()).toBe(200);

    // ...but unknown types fail closed.
    const badType = await request.get(
      "/api/public/players/talent-index.json?type=BULLET",
    );
    expect(badType.status()).toBe(400);

    const badPage = await request.get(
      "/api/public/players/talent-index.json?page=0",
    );
    expect(badPage.status()).toBe(400);
  });
});
