import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  createApprovedPlayer,
  readPlayerRaw,
  readProfileRaw,
  setUserRole,
  countUsersWithEmail,
} from "../../../helpers/player-journey";
import { uniqueSlug, uniqueEmail, uniqueId } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";

/**
 * Split-profile contract — exhaustive coverage of the
 *   POST /api/account/players/[profileKey]/split
 * endpoint. The split-player-api.spec.ts already covers auth/validation
 * smoke; this spec drives FULL workflows (parent registers child →
 * approval → split into a fresh User → original parent loses access).
 */
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

test.describe("Split — happy path: parent splits child to fresh email", () => {
  test("parent's userId no longer owns the Player after split; new User exists", async ({
    portalDriverFactory,
    playwright,
  }) => {
    // Parent acts as registrant for a child. Register parent's User as a
    // PLAYER (not an ARBITER, because the trainer/parent acts via the
    // /account/profile UI, which requires their User to be PLAYER).
    //
    // We need an ARBITER to own the tournament so we can approve the
    // registration. Use the default `driver` fixture for that, but split
    // is invoked from the parent's session.
    const parentEmail = uniqueEmail("split-parent");
    const childEmail = uniqueEmail("split-child");
    const fideId = String(91000000 + Math.floor(Math.random() * 999999));

    // Arbiter sets up the tournament and registers the child *on behalf
    // of* the parent (parent's email is the registrant's identity).
    const arbiterCtx = await playwright.request.newContext();
    const parentCtx = await playwright.request.newContext();
    try {
      const arbiterDriver = new ApiDriver(arbiterCtx, BASE_URL);
      const arbiterEmail = uniqueEmail("split-arb");
      await arbiterDriver.registerUser("Split Arb", arbiterEmail, "Test123!");
      await promoteToArbiter(arbiterEmail);
      await arbiterDriver.login(arbiterEmail, "Test123!");

      // Parent registers as PLAYER (via the standard self-registration).
      const parentDriver = new ApiDriver(parentCtx, BASE_URL);
      await parentDriver.registerUser(
        "Parent Player",
        parentEmail,
        "Test123!",
      );
      // Parent's role stays PLAYER (default after security commit).

      // Build tournament, register the child via parent's email (as the
      // portal cookie identity). The registration auto-creates a User for
      // the parent's email if none exists — but here, parent already has
      // one, so it's idempotent.
      const portal = portalDriverFactory();
      const slug = uniqueSlug("split-parent");
      const tournament = await arbiterDriver.createTournament(
        new TournamentBuilder()
          .swiss()
          .withRounds(3)
          .withPublicSlug(slug)
          .withRegistration(true)
          .build(),
      );
      await portal.authenticateAsPlayer(slug, parentEmail, tournament.id);

      const reg = await portal.submitRegistration(slug, {
        name: "Junior Player",
        ratingNational: 1200,
        fideId,
        registrantRelationship: "PARENT",
        registrantName: "Parent Person",
      });
      const approval = await arbiterDriver.approveRegistration(
        tournament.id,
        reg.id,
      );
      const childPlayerId = approval.playerId;

      // Sanity: profileKey is the FIDE one. With relationship=PARENT, the
      // approval did NOT auto-claim, so the PlayerProfile may not exist.
      const profileKey = `fide-${fideId}`;

      // Now parent logs in (credentials).
      await parentDriver.login(parentEmail, "Test123!");

      // Player.userId is set to the parent's User (from registration).
      const playerBefore = await readPlayerRaw(childPlayerId);
      expect(playerBefore?.email).toBe(parentEmail);

      // Parent calls split → moves Player to a fresh User identified by
      // the kid's own email, AND claims the PlayerProfile for the kid.
      const res = await parentDriver.rawRequest(
        "POST",
        `/api/account/players/${profileKey}/split`,
        { email: childEmail, name: "Junior Player" },
      );
      expect(res.status).toBe(200);
      const body = res.body as {
        ok: boolean;
        newUserId: string;
        transferred: { players: number; profileClaim: boolean };
      };
      expect(body.ok).toBe(true);
      expect(body.transferred.players).toBe(1);

      // Player.userId now points at the kid's new User; email is updated.
      const playerAfter = await readPlayerRaw(childPlayerId);
      expect(playerAfter?.userId).toBe(body.newUserId);
      expect(playerAfter?.email).toBe(childEmail);

      // Kid's User exists exactly once.
      expect(await countUsersWithEmail(childEmail)).toBe(1);

      // Profile claim is now on the kid's User.
      const profileAfter = await readProfileRaw(profileKey);
      // (Profile may be null if no auto-claim occurred AND split didn't
      // create one — split() only updates an EXISTING profile.)
      if (profileAfter) {
        expect(profileAfter.claimedByUserId).toBe(body.newUserId);
      }
    } finally {
      await arbiterCtx.dispose();
      await parentCtx.dispose();
    }
  });
});

test.describe("Split — error cases", () => {
  test("split-to-self returns 400", async ({ driver }) => {
    // Driver is logged in as ARBITER. Split target is the same email.
    // We need to know the driver's email — it's not exposed, but the
    // contract is identity-based: passing the caller's email should
    // produce 400 split_to_self. Since we can't reach into the fixture
    // for the email, verify with a freshly-known account.
    const ctx = (await driver.rawRequest("GET", "/api/auth/csrf")).body;
    void ctx;

    // Easier: do this with a freshly-registered driver in an isolated ctx.
    // The base fixture's driver email is `${unique}@test.local` — we read
    // it back via /api/me/profile (returns email).
    const me = await driver.rawRequest("GET", "/api/me/profile");
    expect(me.status).toBe(200);
    const myEmail = (me.body as { email: string }).email;

    const res = await driver.rawRequest(
      "POST",
      `/api/account/players/fide-${uniqueId()}/split`,
      { email: myEmail },
    );
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("split_to_self");
  });

  test("no matching Player rows returns 403", async ({ driver }) => {
    const res = await driver.rawRequest(
      "POST",
      `/api/account/players/fide-no-match-${uniqueId()}/split`,
      { email: uniqueEmail("split-target") },
    );
    expect(res.status).toBe(403);
    expect((res.body as { error: string }).error).toBe("no_matching_players");
  });

  test("target email is staff (ARBITER) returns 409", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    // Caller registers as PARENT for a child (so caller has a Player row).
    const ctx = await playwright.request.newContext();
    try {
      const parentDriver = new ApiDriver(ctx, BASE_URL);
      const parentEmail = uniqueEmail("split-staff-parent");
      await parentDriver.registerUser("Staff Parent", parentEmail, "Test123!");
      await parentDriver.login(parentEmail, "Test123!");

      // Arbiter creates tournament + approves.
      const slug = uniqueSlug("split-staff");
      const tournament = await driver.createTournament(
        new TournamentBuilder()
          .swiss()
          .withRounds(3)
          .withPublicSlug(slug)
          .withRegistration(true)
          .build(),
      );
      const fideId = String(90000000 + Math.floor(Math.random() * 999999));
      await portalDriver.authenticateAsPlayer(slug, parentEmail, tournament.id);
      const reg = await portalDriver.submitRegistration(slug, {
        name: "Junior",
        ratingNational: 1100,
        fideId,
        registrantRelationship: "PARENT",
      });
      await driver.approveRegistration(tournament.id, reg.id);

      // Target email: an existing ARBITER (the test-fixture driver IS one).
      const me = await driver.rawRequest("GET", "/api/me/profile");
      const arbiterEmail = (me.body as { email: string }).email;

      const res = await parentDriver.rawRequest(
        "POST",
        `/api/account/players/fide-${fideId}/split`,
        { email: arbiterEmail },
      );
      expect(res.status).toBe(409);
      expect((res.body as { error: string }).error).toBe(
        "target_email_is_staff",
      );
    } finally {
      await ctx.dispose();
    }
  });

  test("profile claimed by a different user returns 409 profile_claimed_by_other", async ({
    driver,
    portalDriverFactory,
    playwright,
  }) => {
    const fideId = String(89000000 + Math.floor(Math.random() * 999999));
    const profileKey = `fide-${fideId}`;
    // Setup: another user (Alice) auto-claims via SELF registration.
    const aliceEmail = uniqueEmail("split-alice");
    await createApprovedPlayer(driver, portalDriverFactory(), {
      email: aliceEmail,
      fideId,
      relationship: "SELF",
    });
    const aliceProfile = await readProfileRaw(profileKey);
    expect(aliceProfile?.claimedByUserId).toBeTruthy();

    // Parent registers a different child with the SAME fideId — auto-claim
    // is skipped (relationship=PARENT) → profile stays Alice's.
    const ctx = await playwright.request.newContext();
    try {
      const parentDriver = new ApiDriver(ctx, BASE_URL);
      const parentEmail = uniqueEmail("split-pother");
      await parentDriver.registerUser("Other Parent", parentEmail, "Test123!");
      await parentDriver.login(parentEmail, "Test123!");

      const slug = uniqueSlug("split-other");
      const tournament = await driver.createTournament(
        new TournamentBuilder()
          .swiss()
          .withRounds(3)
          .withPublicSlug(slug)
          .withRegistration(true)
          .build(),
      );
      const portal = portalDriverFactory();
      await portal.authenticateAsPlayer(slug, parentEmail, tournament.id);
      const reg = await portal.submitRegistration(slug, {
        name: "Other Child",
        ratingNational: 1100,
        fideId,
        registrantRelationship: "PARENT",
      });
      await driver.approveRegistration(tournament.id, reg.id);

      // Parent attempts split — profile is Alice's. Expect 409.
      const res = await parentDriver.rawRequest(
        "POST",
        `/api/account/players/${profileKey}/split`,
        { email: uniqueEmail("split-target") },
      );
      expect(res.status).toBe(409);
      expect((res.body as { error: string }).error).toBe(
        "profile_claimed_by_other",
      );
    } finally {
      await ctx.dispose();
    }
  });
});

test.describe("Split — ADMIN override", () => {
  test("ADMIN can split even when profile is claimed by a different user", async ({
    driver,
    portalDriverFactory,
    playwright,
  }) => {
    // Same setup as profile_claimed_by_other, but caller is ADMIN.
    const fideId = String(88000000 + Math.floor(Math.random() * 999999));
    const profileKey = `fide-${fideId}`;
    const aliceEmail = uniqueEmail("split-admin-alice");
    await createApprovedPlayer(driver, portalDriverFactory(), {
      email: aliceEmail,
      fideId,
      relationship: "SELF",
    });

    const ctx = await playwright.request.newContext();
    try {
      const adminDriver = new ApiDriver(ctx, BASE_URL);
      const adminEmail = uniqueEmail("split-admin");
      await adminDriver.registerUser("Admin User", adminEmail, "Test123!");
      await setUserRole(adminEmail, "ADMIN");
      await adminDriver.login(adminEmail, "Test123!");

      const targetEmail = uniqueEmail("split-admin-target");
      const res = await adminDriver.rawRequest(
        "POST",
        `/api/account/players/${profileKey}/split`,
        { email: targetEmail },
      );
      // ADMIN bypasses the claim check. matching=findPlayersForProfileKey.
      // Should succeed (200) when there are Player rows for the key.
      expect(res.status).toBe(200);
      const body = res.body as { ok: boolean; transferred: { players: number } };
      expect(body.ok).toBe(true);
      expect(body.transferred.players).toBeGreaterThanOrEqual(1);
    } finally {
      await ctx.dispose();
    }
  });
});
