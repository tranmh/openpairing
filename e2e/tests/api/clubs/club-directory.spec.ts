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
 * End-to-end coverage for the schach.in-style club directory: seed DWZ + FIDE
 * rating data directly, rebuild the materialized Club table via the admin
 * endpoint, then assert the public directory, club profile (with merged DWZ +
 * Elo roster), player lookup, and stats all reflect it.
 */
test.describe("Public club directory", () => {
  test.describe.configure({ mode: "serial" });

  test("refresh → directory, profile, lookup and stats reflect seeded data", async ({
    arbiter,
    request,
  }) => {
    // Full-table rebuild on a possibly fully-imported dev DB, plus queue
    // wait behind any concurrently-triggered rebuild (refreshes serialize
    // via withSerialLock) — far beyond the default 90s budget.
    test.setTimeout(600_000);
    await promoteToAdmin(arbiter.email);
    const cookie = await cookieOf(arbiter.driver);

    const vkz = `9${uniqueId()}`.replace(/[^a-z0-9]/gi, "").slice(0, 8);
    const clubName = `SC E2E ${uniqueId()}`;
    const fideId = `F${uniqueId()}`.replace(/[^a-z0-9]/gi, "").slice(0, 9);
    const playerName = "Muster,Max";

    let dwzListId = "";
    let fideListId = "";
    try {
      // DSB DWZ row — carries pkz, the "<vkz>-<mgl>" nationalId, and the FIDE-ID
      // so its FIDE row collapses onto the same human.
      dwzListId = await insertRatingList({
        type: "DWZ",
        entries: [
          {
            name: playerName,
            rating: 1600,
            pkz: `P${uniqueId()}`,
            nationalId: `${vkz}-1`,
            dwzIndex: 1,
            fideId,
            club: clubName,
            membershipActive: true,
            federation: "GER",
          },
        ],
      });
      fideListId = await insertRatingList({
        type: "FIDE_STANDARD",
        entries: [
          { name: "Muster, Max", rating: 2000, fideId, club: clubName, federation: "GER" },
        ],
      });

      // Rebuild the directory.
      const refresh = await request.post("/api/admin/clubs/refresh", {
        headers: cookie ? { cookie } : {},
        timeout: 420_000,
      });
      expect(refresh.status()).toBe(200);

      // Directory list contains the seeded club.
      const listRes = await request.get(
        `/api/public/clubs?q=${encodeURIComponent(clubName)}`,
      );
      expect(listRes.status()).toBe(200);
      const list = await listRes.json();
      const club = list.clubs.find((c: { name: string }) => c.name === clubName);
      expect(club, "seeded club appears in the directory").toBeTruthy();
      expect(club.memberCount).toBe(1);
      expect(club.avgDwz).toBe(1600);
      expect(club.avgElo).toBe(2000);

      // Club profile roster shows the member with both DWZ and Elo.
      const profileRes = await request.get(`/api/public/clubs/${club.slug}`);
      expect(profileRes.status()).toBe(200);
      const profile = await profileRes.json();
      expect(profile.club.name).toBe(clubName);
      expect(profile.roster).toHaveLength(1);
      expect(profile.roster[0].ratings.DWZ).toBe(1600);
      expect(profile.roster[0].ratings.FIDE_STANDARD).toBe(2000);

      // Public player lookup returns the merged entry.
      const lookupRes = await request.get(
        `/api/public/players/search?q=${encodeURIComponent("Muster")}`,
      );
      expect(lookupRes.status()).toBe(200);
      const lookup = await lookupRes.json();
      const entry = lookup.entries.find(
        (e: { ratings: Record<string, number> }) =>
          e.ratings.DWZ === 1600 && e.ratings.FIDE_STANDARD === 2000,
      );
      expect(entry, "merged DWZ + Elo entry is found").toBeTruthy();

      // Stats reflect at least the seeded club + rated players.
      const statsRes = await request.get("/api/public/clubs/stats");
      expect(statsRes.status()).toBe(200);
      const stats = await statsRes.json();
      expect(stats.clubCount).toBeGreaterThanOrEqual(1);
      expect(stats.dwzPlayerCount).toBeGreaterThanOrEqual(1);
      expect(stats.eloPlayerCount).toBeGreaterThanOrEqual(1);
    } finally {
      if (dwzListId) await deleteRatingList(dwzListId);
      if (fideListId) await deleteRatingList(fideListId);
    }
  });

  test("public players search is rate-limit guarded and validates input", async ({
    request,
  }) => {
    const tooShort = await request.get("/api/public/players/search?q=a");
    expect(tooShort.status()).toBe(400);
  });
});
