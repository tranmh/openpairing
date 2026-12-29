import { test, expect } from "../../../fixtures/base";
import {
  insertVerbandFixture,
  insertRankingOrgFixture,
  deleteVerbandFixture,
} from "../../../helpers/verband-fixture";
import {
  insertRatingList,
  deleteRatingList,
} from "../../../helpers/rating-list-fixture";

/** Cookie header from either the UI driver (cookieHeader()) or the API driver
 *  (private headers().cookie, reached via a structural cast). Mirrors
 *  e2e/tests/api/rankings/rankings.spec.ts. */
async function cookieOf(driver: unknown): Promise<string> {
  const ui = driver as { cookieHeader?: () => Promise<string> };
  if (typeof ui.cookieHeader === "function") return await ui.cookieHeader();
  const api = driver as { headers: () => Record<string, string> };
  return api.headers().cookie ?? "";
}

/**
 * Coverage for three arbiter feedback items (docs/plans/arbiter-feedback…):
 *
 *  1. Verband/Bezirk filters on the public ranking directory actually
 *     NARROW the result set (not just render the selects).
 * 12. The rankings full CSV/JSON export + its nav entry are reachable.
 * 13. The rating-list dropdown dedupes half-imported (playerCount = 0)
 *     lists behind `?nonEmpty=1`.
 *
 * Items 1 and 12 share the same ZZE2E-prefixed org/ranking fixture (see
 * verband-fixture.ts), so they run serially in one describe against a
 * single beforeAll/afterAll to avoid a delete racing a still-running read.
 */
test.describe("Public rankings: Verband/Bezirk filters, full export, nav entry", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    await insertVerbandFixture();
    await insertRankingOrgFixture();
  });

  test.afterAll(async () => {
    await deleteVerbandFixture();
  });

  test("lv filter narrows rankings.json to the two ZZE2EL1 fixture rows", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/public/players/rankings.json?lv=ZZE2EL1",
    );
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.total).toBe(2);
    const names = body.rankings.map((r: { name: string }) => r.name);
    expect(names).toContain("ZZ E2E Spieler Eins");
    expect(names).toContain("ZZ E2E Spieler Zwei");
    expect(names).not.toContain("ZZ E2E Spieler Drei");
  });

  test("bezirk filter further narrows to a single fixture row", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/public/players/rankings.json?lv=ZZE2EL1&bezirk=ZZE2EB1",
    );
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.total).toBe(1);
    expect(body.rankings[0].name).toBe("ZZ E2E Spieler Eins");
  });

  test("rankings-export.json returns the filtered fixture rows as a download", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/public/players/rankings-export.json?lv=ZZE2EL1",
    );
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toContain("attachment");
    expect(res.headers()["content-disposition"]).toContain("rankings.json");

    const body = await res.json();
    expect(body.count).toBe(2);
    const names = body.data.map((r: { name: string }) => r.name);
    expect(names).toContain("ZZ E2E Spieler Eins");
    expect(names).toContain("ZZ E2E Spieler Zwei");
  });

  test("rankings-export.csv returns the same filter as CSV", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/public/players/rankings-export.csv?lv=ZZE2EL1",
    );
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["content-disposition"]).toContain("attachment");

    const csv = await res.text();
    // Strip the UTF-8 BOM before splitting so the header-row assertion
    // isn't polluted by a leading ﻿ on the first cell.
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "rank,name,title,fideId,dwz,fideStd,fideRapid,fideBlitz,birthYear,sex,federation,club,city,state",
    );
    // Header row + exactly the two ZZE2EL1 fixture rows.
    expect(lines).toHaveLength(3);
    expect(lines.some((l) => l.includes("ZZ E2E Spieler Eins"))).toBe(true);
    expect(lines.some((l) => l.includes("ZZ E2E Spieler Zwei"))).toBe(true);
  });

  test("the rankings directory is linked from the public nav", async ({
    request,
  }) => {
    // /archive renders <Navbar variant="public" /> (publicLinks), which is
    // where the rankings entry landed (src/components/nav/nav-links.ts).
    const res = await request.get("/archive");
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/public/players/rankings"');
  });
});

test.describe("Rating-list dropdown dedupe (arbiter item 13)", () => {
  test("GET /api/rating-lists?nonEmpty=1 hides zero-entry lists, keeps populated ones", async ({
    arbiter,
    request,
  }) => {
    let emptyListId = "";
    let populatedListId = "";
    try {
      emptyListId = await insertRatingList({ type: "DWZ", entries: [] });
      populatedListId = await insertRatingList({
        type: "DWZ",
        entries: [{ name: "Dedupe,Test", rating: 1500 }],
      });

      const cookie = await cookieOf(arbiter.driver);
      const res = await request.get("/api/rating-lists?nonEmpty=1", {
        headers: cookie ? { cookie } : {},
      });
      expect(res.status()).toBe(200);
      const lists: { id: string; playerCount: number }[] = await res.json();
      const ids = lists.map((l) => l.id);

      expect(ids).not.toContain(emptyListId);
      expect(ids).toContain(populatedListId);

      // Without the flag, the half-imported list is still visible (arbiters
      // can still see/delete it from the admin table).
      const unfiltered = await request.get("/api/rating-lists", {
        headers: cookie ? { cookie } : {},
      });
      expect(unfiltered.status()).toBe(200);
      const unfilteredIds = (await unfiltered.json()).map(
        (l: { id: string }) => l.id,
      );
      expect(unfilteredIds).toContain(emptyListId);
    } finally {
      if (emptyListId) await deleteRatingList(emptyListId);
      if (populatedListId) await deleteRatingList(populatedListId);
    }
  });

  // The other half of item 13 — deduping rating lists that share a rating
  // period but have a *null* validityPeriod at import time — is exercised
  // by the import-path unit tests, not here; it never reaches an HTTP
  // boundary this spec can observe.
});
