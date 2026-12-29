import { test, expect } from "../../../fixtures/base";
import {
  insertRatingList,
  deleteRatingList,
} from "../../../helpers/rating-list-fixture";
import {
  insertPercentileSnapshots,
  deletePercentileSnapshots,
} from "../../../helpers/percentile-fixture";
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
 * End-to-end coverage for the talent finder: seed a youth player + Jahrgang-
 * percentile snapshots a year apart, rebuild RankingEntry (which materializes
 * the 12-month delta from those snapshots), then assert talents.json surfaces
 * the player ordered by delta, plus input validation.
 */
test.describe("Public talent finder", () => {
  test.describe.configure({ mode: "serial" });

  test("refresh → talents.json surfaces the seeded riser", async ({
    arbiter,
    request,
  }) => {
    // Full-table rebuild against a possibly fully-imported dev DB (~1 min).
    test.setTimeout(600_000);

    await promoteToAdmin(arbiter.email);
    const cookie = await cookieOf(arbiter.driver);

    const talentPkz = `P${uniqueId()}`;
    const talentName = "Talent,Tina";
    const birthYear = new Date().getFullYear() - 13; // solidly in U14/U16
    const now = Date.now();
    const monthsAgo = (m: number) => new Date(now - m * 30 * 24 * 3600 * 1000);

    let dwzListId = "";
    try {
      dwzListId = await insertRatingList({
        type: "DWZ",
        entries: [
          {
            name: talentName,
            rating: 1650,
            pkz: talentPkz,
            nationalId: `10001-${uniqueId().slice(0, 4)}`,
            membershipActive: true,
            birthDate: String(birthYear),
          },
        ],
      });
      // Endpoints for the 12-month window: a huge rise (0.5 → 99.5) puts the
      // fixture at the very top of the delta ordering, so page 1 must show it
      // regardless of surrounding data.
      await insertPercentileSnapshots([
        {
          type: "DWZ",
          subjectKey: talentPkz,
          birthYear,
          percentile: 0.5,
          cohortSize: 1000,
          observedAt: monthsAgo(13),
        },
        {
          type: "DWZ",
          subjectKey: talentPkz,
          birthYear,
          percentile: 99.5,
          cohortSize: 1000,
          observedAt: monthsAgo(1),
        },
      ]);

      const rankingRefresh = await request.post("/api/admin/rankings/refresh", {
        headers: cookie ? { cookie } : {},
        timeout: 420_000,
      });
      expect(rankingRefresh.status()).toBe(200);
      const refreshBody = await rankingRefresh.json();
      expect(refreshBody.deltaCount).toBeGreaterThanOrEqual(1);

      const res = await request.get("/api/public/players/talents.json");
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.total).toBeGreaterThanOrEqual(1);
      const tina = body.talents.find(
        (row: { name: string }) => row.name === talentName,
      );
      expect(tina, "seeded riser appears on the first delta page").toBeTruthy();
      // The payload's delta field is window-agnostic ("percentileDelta",
      // sorted by the selected window — 12m by default). 99 = the seeded
      // 99.5 − 0.5 endpoints.
      expect(tina).toMatchObject({
        birthYear,
        rating: 1650,
        percentileDelta: 99,
      });
      // Ordering: deltas are non-increasing down the page.
      const deltas = body.talents.map(
        (row: { percentileDelta: number }) => row.percentileDelta,
      );
      for (let i = 1; i < deltas.length; i++) {
        expect(deltas[i]).toBeLessThanOrEqual(deltas[i - 1]);
      }

      // The bracket filter excludes the fixture when it doesn't match.
      const u8 = await request.get(
        "/api/public/players/talents.json?ageBracket=U8",
      );
      expect(u8.status()).toBe(200);
      const u8Body = await u8.json();
      expect(
        u8Body.talents.some(
          (row: { name: string }) => row.name === talentName,
        ),
      ).toBe(false);
    } finally {
      if (dwzListId) await deleteRatingList(dwzListId);
      await deletePercentileSnapshots([talentPkz]);
    }
  });

  test("talents.json validates input (400 with details)", async ({ request }) => {
    // Senior brackets are rejected — the finder is youth-only.
    const senior = await request.get(
      "/api/public/players/talents.json?ageBracket=S50",
    );
    expect(senior.status()).toBe(400);
    expect((await senior.json()).details).toBeTruthy();

    const badType = await request.get(
      "/api/public/players/talents.json?type=NATIONAL",
    );
    expect(badType.status()).toBe(400);

    const badPage = await request.get(
      "/api/public/players/talents.json?page=0",
    );
    expect(badPage.status()).toBe(400);
  });
});
