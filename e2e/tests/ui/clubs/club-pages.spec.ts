import { test, expect, type APIRequestContext } from "@playwright/test";
import { uniqueId } from "../../../helpers/unique-id";
import {
  insertRatingList,
  deleteRatingList,
} from "../../../helpers/rating-list-fixture";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter, promoteToAdmin } from "../../../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/** Cookie header from the API driver (private headers().cookie via cast). */
function cookieOf(driver: unknown): string {
  const api = driver as { headers: () => Record<string, string> };
  return api.headers().cookie ?? "";
}

/**
 * UI smoke coverage for the public club + rating surfaces: the directory, a
 * club profile reached by clicking through, the player lookup, and the stats
 * dashboard all render with seeded data.
 */
test.describe("Public club + rating UI", () => {
  test("directory → profile click-through, lookup and stats render", async ({
    request,
    page,
  }: {
    request: APIRequestContext;
    page: import("@playwright/test").Page;
  }) => {
    // An admin to trigger the club refresh.
    const id = uniqueId();
    const email = `${id}@clubs-test.local`;
    const driver = new ApiDriver(request, BASE_URL);
    await driver.registerUser(`User ${id}`, email, "Test123!");
    await promoteToArbiter(email);
    await promoteToAdmin(email);
    await driver.login(email, "Test123!");

    // Last token is a real city so the offline geocoder (last-word fallback)
    // resolves coordinates, which makes the profile render its location map.
    const clubName = `SC ${id} Berlin`;
    const vkz = `8${id}`.replace(/[^a-z0-9]/gi, "").slice(0, 8);
    let listId = "";
    try {
      listId = await insertRatingList({
        type: "DWZ",
        entries: [
          {
            name: "Beispiel,Bea",
            rating: 1750,
            pkz: `P${id}`,
            nationalId: `${vkz}-1`,
            dwzIndex: 1,
            club: clubName,
            membershipActive: true,
            federation: "GER",
          },
        ],
      });

      const refresh = await request.post("/api/admin/clubs/refresh", {
        headers: { cookie: cookieOf(driver) },
      });
      expect(refresh.status()).toBe(200);

      // Directory shows the club; click through to the profile. Filter via the
      // Name box (the directory reads its state, not the URL query) so the
      // freshly seeded club surfaces regardless of how many other clubs exist.
      await page.goto(`${BASE_URL}/public/clubs`);
      await page.getByRole("textbox", { name: "Name" }).fill(clubName);
      const clubLink = page.getByRole("link", { name: clubName });
      await expect(clubLink).toBeVisible();
      await clubLink.click();
      await expect(page.getByRole("heading", { name: clubName })).toBeVisible();
      // Roster shows the seeded member.
      await expect(page.getByText("Beispiel,Bea")).toBeVisible();
      // Geocoded club → the OpenStreetMap location map renders. The Leaflet
      // container mounts client-side regardless of tile network availability.
      await expect(page.locator(".leaflet-container")).toBeVisible();

      // Player lookup.
      await page.goto(`${BASE_URL}/public/players`);
      await page.getByRole("textbox").first().fill("Beispiel");
      await expect(page.getByText("Beispiel,Bea")).toBeVisible();

      // Stats dashboard renders headings.
      await page.goto(`${BASE_URL}/public/stats`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    } finally {
      if (listId) await deleteRatingList(listId);
    }
  });
});
