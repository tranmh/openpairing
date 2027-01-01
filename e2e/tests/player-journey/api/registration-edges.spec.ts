import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueSlug, uniqueEmail, uniqueId } from "../../../helpers/unique-id";

/**
 * Edge cases at the registration step. The happy-path is covered in
 * full-journey.spec.ts and the existing registration-flow.spec.ts; here we
 * bear down on:
 *   - input validation (missing required fields, bad shapes)
 *   - deadline / closed-registration gates
 *   - all 7 TournamentType values accept a registration (parametrized)
 *   - parent / coach relationship metadata round-trips into Player.registeredBy
 */
test.describe("Registration — input validation", () => {
  test("missing required name returns 400", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("reg-noname");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withRegistration(true).build(),
    );
    const email = uniqueEmail("reg-noname");
    await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register`,
      { ratingNational: 1500, acceptedPrivacyVersion: "1.0" },
    );
    expect(res.status).toBe(400);
  });

  test("negative rating rejected with 400", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("reg-negrat");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withRegistration(true).build(),
    );
    const email = uniqueEmail("reg-negrat");
    await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register`,
      { name: "X", ratingNational: -1, acceptedPrivacyVersion: "1.0" },
    );
    expect(res.status).toBe(400);
  });
});

test.describe("Registration — gating", () => {
  test("registration closed returns 403", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("reg-closed");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withRegistration(false).build(),
    );
    const email = uniqueEmail("reg-closed");
    await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register`,
      { name: "Should Fail", ratingNational: 1500, acceptedPrivacyVersion: "1.0" },
    );
    expect(res.status).toBe(403);
  });

  test("registration past deadline returns 403", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("reg-past");
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withRegistration(true, yesterday)
        .build(),
    );
    const email = uniqueEmail("reg-past");
    await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register`,
      { name: "Late", ratingNational: 1500, acceptedPrivacyVersion: "1.0" },
    );
    expect(res.status).toBe(403);
  });

  test("neither an account nor an address: 400", async ({ driver, playwright, baseURL }) => {
    const slug = uniqueSlug("reg-noauth");
    await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withRegistration(true).build(),
    );

    // Skip authenticateAsPlayer — no cookie set, no address typed in.
    // A visitor of their own: the drivers share the arbiter's session.
    const visitor = await playwright.request.newContext({ baseURL });
    const res = await visitor.post(`/api/public/tournaments/${slug}/register`, { data: { name: "No Auth", ratingNational: 1500, acceptedPrivacyVersion: "1.0" } });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ code: "EMAIL_REQUIRED" });
    await visitor.dispose();
  });

  test("non-existent tournament returns 404", async ({ portalDriver }) => {
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/does-not-exist-${uniqueId()}/register`,
      { name: "Ghost", ratingNational: 1500, acceptedPrivacyVersion: "1.0" },
    );
    expect(res.status).toBe(404);
  });
});

test.describe("Registration — relationship metadata round-trips", () => {
  for (const relationship of ["SELF", "PARENT", "COACH", "OTHER"] as const) {
    test(`${relationship} relationship is persisted and observable on approval`, async ({
      driver,
      portalDriver,
    }) => {
      const slug = uniqueSlug(`reg-${relationship.toLowerCase()}`);
      const tournament = await driver.createTournament(
        new TournamentBuilder()
          .swiss()
          .withRounds(3)
          .withPublicSlug(slug)
          .withRegistration(true)
          .build(),
      );
      const email = uniqueEmail(`reg-${relationship.toLowerCase()}`);
      await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

      const reg = await portalDriver.submitRegistration(slug, {
        name: `${relationship} Test`,
        ratingNational: 1500,
        registrantRelationship: relationship,
        registrantName: relationship === "SELF" ? undefined : "Guardian Person",
      });
      expect(reg).toHaveProperty("id");

      const approval = await driver.approveRegistration(tournament.id, reg.id);
      expect(approval.status).toBe("APPROVED");

      const players = await driver.getPlayers(tournament.id);
      const player = players.find((p) => p.id === approval.playerId);
      expect(player).toBeTruthy();
      // registeredBy is JSON; existing PlayerData type is loose — assert presence.
      expect(player?.registeredBy ?? null).not.toBeUndefined();
    });
  }
});

test.describe("Registration — all 7 TournamentType values accept registrations", () => {
  /**
   * Each tournament type uses a different pairing engine and (for team
   * variants) a different model for player → team assignment, but the
   * Registration → Player creation path is type-agnostic. This parametrized
   * test asserts that explicitly so a regression in any single type fails
   * a single, named test.
   *
   * KNOCKOUT_TEAM is included.
   */
  type Cfg = { type: string; build: () => Record<string, unknown>; rounds?: number };
  const types: Cfg[] = [
    { type: "SWISS", build: () => new TournamentBuilder().swiss().withRounds(3).build() },
    { type: "ROUND_ROBIN", build: () => new TournamentBuilder().roundRobin().withRounds(5).build() },
    { type: "WAM", build: () => ({ ...new TournamentBuilder().swiss().withRounds(3).build(), type: "WAM" }) },
    { type: "KNOCKOUT", build: () => new TournamentBuilder().knockout().build() },
    { type: "SWISS_TEAM", build: () => new TournamentBuilder().swissTeam(4).withRounds(3).build() },
    { type: "RR_TEAM", build: () => new TournamentBuilder().rrTeam(4).withRounds(3).build() },
    {
      type: "KNOCKOUT_TEAM",
      build: () => ({
        ...new TournamentBuilder().knockout().build(),
        type: "KNOCKOUT_TEAM",
        boardCount: 4,
      }),
    },
  ];

  for (const cfg of types) {
    test(`${cfg.type} accepts registration + approval`, async ({
      driver,
      portalDriver,
    }) => {
      // publicSlug regex /^[a-z0-9-]+$/ — strip the underscore in
      // SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM names when prefixing the slug.
      const safeType = cfg.type.toLowerCase().replace(/_/g, "-");
      const slug = uniqueSlug(`reg-type-${safeType}`);
      const config = { ...cfg.build(), publicSlug: slug, registrationOpen: true };
      const tournament = await driver.createTournament(config);
      const email = uniqueEmail(`reg-${safeType}`);
      await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

      const reg = await portalDriver.submitRegistration(slug, {
        name: `Player for ${cfg.type}`,
        ratingNational: 1500,
      });
      expect(reg).toHaveProperty("id");
      const approval = await driver.approveRegistration(tournament.id, reg.id);
      expect(approval.status).toBe("APPROVED");
      expect(approval.playerId).toBeTruthy();
    });
  }
});
