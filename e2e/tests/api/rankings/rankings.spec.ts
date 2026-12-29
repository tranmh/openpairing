import { test, expect } from "../../../fixtures/base";
import {
  insertRatingList,
  deleteRatingList,
} from "../../../helpers/rating-list-fixture";
import { promoteToAdmin } from "../../../helpers/db-admin";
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
 * End-to-end coverage for the ranking directory: seed DWZ + FIDE rating data,
 * rebuild the materialized Club table (region source) and RankingEntry table
 * via the admin endpoints, then assert the public rankings.json reflects the
 * merged person with filters, inactive handling, and validation.
 */
test.describe("Public ranking directory", () => {
  test.describe.configure({ mode: "serial" });

  test("refresh → rankings.json reflects seeded players", async ({
    arbiter,
    request,
  }) => {
    // Two full-table rebuilds against a possibly fully-imported dev DB
    // (~1 min each) — far beyond the default 90s budget.
    test.setTimeout(600_000);

    await promoteToAdmin(arbiter.email);
    const cookie = await cookieOf(arbiter.driver);

    const vkz = `9${uniqueId()}`.replace(/[^a-z0-9]/gi, "").slice(0, 8);
    const clubName = `SC Ranking E2E ${uniqueId()}`;
    const fideId = `9${uniqueId()}`.replace(/[^0-9]/g, "").padEnd(9, "7").slice(0, 9);
    const activeName = "Rangliste,Rita";
    const passiveName = "Passiv,Paul";

    let dwzListId = "";
    let fideListId = "";
    try {
      dwzListId = await insertRatingList({
        type: "DWZ",
        entries: [
          {
            name: activeName,
            rating: 1600,
            pkz: `P${uniqueId()}`,
            nationalId: `${vkz}-1`,
            dwzIndex: 7,
            fideId,
            club: clubName,
            membershipActive: true,
            federation: "GER",
          },
          {
            name: passiveName,
            rating: 1990,
            pkz: `P${uniqueId()}`,
            nationalId: `${vkz}-2`,
            dwzIndex: 3,
            club: clubName,
            membershipActive: false,
            federation: "GER",
          },
        ],
      });
      fideListId = await insertRatingList({
        type: "FIDE_STANDARD",
        entries: [
          {
            name: "Rangliste, Rita",
            rating: 2000,
            fideId,
            club: clubName,
            federation: "GER",
          },
        ],
      });

      // Clubs first (rankings join Club rows for slug/region), then rankings.
      const clubRefresh = await request.post("/api/admin/clubs/refresh", {
        headers: cookie ? { cookie } : {},
        timeout: 420_000,
      });
      expect(clubRefresh.status()).toBe(200);
      const rankingRefresh = await request.post("/api/admin/rankings/refresh", {
        headers: cookie ? { cookie } : {},
        timeout: 420_000,
      });
      expect(rankingRefresh.status()).toBe(200);
      const refreshBody = await rankingRefresh.json();
      expect(refreshBody.personCount).toBeGreaterThanOrEqual(2);

      // Resolve the club slug to scope the ranking query to our fixture.
      const clubsRes = await request.get(
        `/api/public/clubs?q=${encodeURIComponent(clubName)}`,
      );
      expect(clubsRes.status()).toBe(200);
      const clubSlug = (await clubsRes.json()).clubs.find(
        (c: { name: string }) => c.name === clubName,
      )?.slug;
      expect(clubSlug, "seeded club resolves to a directory slug").toBeTruthy();

      // Default (active-only) club ranking: exactly the active player, with
      // DWZ and Elo merged onto one row.
      const defaultRes = await request.get(
        `/api/public/players/rankings.json?club=${encodeURIComponent(clubSlug)}`,
      );
      expect(defaultRes.status()).toBe(200);
      const defaultBody = await defaultRes.json();
      expect(defaultBody.total).toBe(1);
      expect(defaultBody.rankings[0]).toMatchObject({
        rank: 1,
        name: activeName,
        dwz: 1600,
        fideStd: 2000,
        federation: "GER",
        active: true,
      });
      // Percentile fields ship in the payload; the value is a 0..100 float or
      // null (cohort below the minimum size on a sparse test DB).
      const rita = defaultBody.rankings[0];
      expect("dwzPercentile" in rita).toBe(true);
      if (rita.dwzPercentile !== null) {
        expect(rita.dwzPercentile).toBeGreaterThan(0);
        expect(rita.dwzPercentile).toBeLessThanOrEqual(100);
      }

      // includeInactive surfaces the passive member, ranked by DWZ.
      const inactiveRes = await request.get(
        `/api/public/players/rankings.json?club=${encodeURIComponent(clubSlug)}&includeInactive=true`,
      );
      expect(inactiveRes.status()).toBe(200);
      const inactiveBody = await inactiveRes.json();
      expect(inactiveBody.total).toBe(2);
      expect(inactiveBody.rankings[0].name).toBe(passiveName);
      expect(inactiveBody.rankings[0].active).toBe(false);
      expect(inactiveBody.rankings[1].name).toBe(activeName);

      // Rating-type switch: the FIDE Standard list ranks by fideStd; the
      // passive player has no Elo, so only Rita appears even with inactives.
      const eloRes = await request.get(
        `/api/public/players/rankings.json?club=${encodeURIComponent(clubSlug)}&type=FIDE_STANDARD&includeInactive=true`,
      );
      expect(eloRes.status()).toBe(200);
      const eloBody = await eloRes.json();
      expect(eloBody.total).toBe(1);
      expect(eloBody.rankings[0].fideStd).toBe(2000);
    } finally {
      if (dwzListId) await deleteRatingList(dwzListId);
      if (fideListId) await deleteRatingList(fideListId);
    }
  });

  test("rankings.json validates input (400 with details)", async ({ request }) => {
    const badBracket = await request.get(
      "/api/public/players/rankings.json?ageBracket=U13",
    );
    expect(badBracket.status()).toBe(400);
    expect((await badBracket.json()).details).toBeTruthy();

    const badFederation = await request.get(
      "/api/public/players/rankings.json?federation=GERMANY",
    );
    expect(badFederation.status()).toBe(400);

    const badPage = await request.get(
      "/api/public/players/rankings.json?page=0",
    );
    expect(badPage.status()).toBe(400);
  });
});
