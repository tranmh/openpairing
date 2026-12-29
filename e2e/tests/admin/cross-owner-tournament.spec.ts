/**
 * Admin cross-owner tournament access.
 *
 * `checkOwnership` (src/lib/auth-helpers.ts) returns true for ADMIN against
 * any tournament. That implicit super-power is the most security-relevant
 * admin behaviour in the app. These specs exercise it end-to-end:
 *
 *   1. ARBITER A creates a tournament.
 *   2. ARBITER B (a different user) cannot see/edit/delete it.
 *   3. ADMIN can see/edit/delete it.
 *
 * Driven through the public API so the role-gate in
 * `requireTournamentAccess` is what actually decides — no shortcut via
 * direct DB writes.
 */
import { expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import { uniqueId } from "../../helpers/unique-id";
import { promoteToArbiter, promoteToAdmin } from "../../helpers/db-admin";
import { createDriver } from "../../drivers/driver-factory";
import { TournamentBuilder } from "../../data/tournament-builder";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const DRIVER_TYPE = process.env.E2E_DRIVER || "api";

// In UI mode the driver runs the login flow against a Playwright `Page`
// and the resulting NextAuth cookies are written to that page's
// BrowserContext. Three users on a single shared `page` would stomp each
// other (last login wins) and worse — every test assertion via
// `<userCtx>.request.get(...)` would hit a DIFFERENT cookie jar than the
// one `login()` populated, returning 401. Per Playwright docs,
// `BrowserContext.request` shares the context's cookie store with any
// `Page` opened in that context, so giving each user its own
// (`context`, `page`) pair fixes both problems.
//
// In API mode there is no `Page`; the APIRequestContext IS the cookie
// jar, and `<userCtx>.request` is the only thing that ever sees the
// session cookie. `userPage` stays undefined in that branch.
async function newUserSession(
  browser: { newContext(): Promise<BrowserContext> },
): Promise<{ ctx: BrowserContext; page: Page | undefined }> {
  const ctx = await browser.newContext();
  const page = DRIVER_TYPE === "ui" ? await ctx.newPage() : undefined;
  return { ctx, page };
}

test.describe("admin can access tournaments owned by other users", () => {
  test("admin reads + edits + deletes another arbiter's tournament", async ({
    request,
    browser,
  }) => {
    const owner = `owner-${uniqueId()}@test.local`;
    const stranger = `stranger-${uniqueId()}@test.local`;
    const admin = `admin-${uniqueId()}@test.local`;

    // ── Arrange: arbiter creates a tournament under their session ───
    const ownerSession = await newUserSession(browser);
    const ownerDriver = createDriver(
      ownerSession.ctx.request,
      BASE_URL,
      ownerSession.page,
    );
    await ownerDriver.registerUser("Owner", owner, "Test123!");
    await promoteToArbiter(owner);
    await ownerDriver.login(owner, "Test123!");
    const tour = await ownerDriver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withName(`OwnerTournament ${uniqueId()}`)
        .withRounds(5)
        .build(),
    );
    expect(tour.id).toBeTruthy();

    // ── Stranger arbiter must NOT see/edit/delete it ───────────────
    const strangerSession = await newUserSession(browser);
    const strangerDriver = createDriver(
      strangerSession.ctx.request,
      BASE_URL,
      strangerSession.page,
    );
    await strangerDriver.registerUser("Stranger", stranger, "Test123!");
    await promoteToArbiter(stranger);
    await strangerDriver.login(stranger, "Test123!");

    // Since the arbiter read-only feature, a stranger arbiter may READ the
    // tournament (200, secrets stripped) but must NOT edit it.
    const strangerRead = await strangerSession.ctx.request.get(
      `${BASE_URL}/api/tournaments/${tour.id}`,
    );
    expect(strangerRead.status()).toBe(200);
    const strangerBody = (await strangerRead.json()) as {
      registrationToken?: unknown;
    };
    expect(strangerBody.registrationToken).toBeUndefined();

    const strangerPatch = await strangerSession.ctx.request.put(
      `${BASE_URL}/api/tournaments/${tour.id}`,
      { data: { name: "Stolen" } },
    );
    expect([403, 404]).toContain(strangerPatch.status());

    // ── Admin CAN see + edit + delete ───────────────────────────────
    const adminSession = await newUserSession(browser);
    const adminDriver = createDriver(
      adminSession.ctx.request,
      BASE_URL,
      adminSession.page,
    );
    await adminDriver.registerUser("Admin", admin, "Test123!");
    await promoteToAdmin(admin);
    await adminDriver.login(admin, "Test123!");

    const adminRead = await adminSession.ctx.request.get(
      `${BASE_URL}/api/tournaments/${tour.id}`,
    );
    expect(adminRead.status()).toBe(200);
    const readBody = await adminRead.json();
    expect(readBody.id).toBe(tour.id);

    // Use the driver helper — PUT requires the full tournament form schema
    // and the helper handles the merge. The fact that the admin (not the
    // owner) can issue the update is what we're verifying.
    const patched = await adminDriver.updateTournament(tour.id, {
      name: "Renamed by admin",
    });
    expect(patched.name).toBe("Renamed by admin");

    // Driver helper takes care of the confirmSlug query param.
    await adminDriver.deleteTournament(tour.id);
    const post = await adminSession.ctx.request.get(
      `${BASE_URL}/api/tournaments/${tour.id}`,
    );
    expect(post.status()).toBe(404);

    // ── Cleanup ─────────────────────────────────────────────────────
    await ownerSession.ctx.close();
    await strangerSession.ctx.close();
    await adminSession.ctx.close();

    // Best-effort user cleanup (tournaments already cascaded).
    const { deleteUserCascade } = await import("../../helpers/db-admin");
    await deleteUserCascade(owner);
    await deleteUserCascade(stranger);
    await deleteUserCascade(admin);

    void request;
  });
});
