import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueSlug, uniqueEmail } from "../../../helpers/unique-id";

/**
 * Team captain self-registration — full lifecycle + gates.
 * Feature plan: docs/plans/team-captain-registration.md
 */

function teamSubmission(prefix: string) {
  return {
    teamName: `${prefix} Team I`,
    teamShortName: `${prefix.slice(0, 3).toUpperCase()} I`,
    captainName: "Cap Tain",
    players: [
      { name: `${prefix} Board One`, ratingNational: 2000, ratingInternational: 0 },
      { name: `${prefix} Board Two`, ratingNational: 1900, ratingInternational: 0 },
      { name: `${prefix} Board Three`, ratingNational: 1800, ratingInternational: 0 },
      { name: `${prefix} Board Four`, ratingNational: 1700, ratingInternational: 0 },
    ],
  };
}

/** The three team types this feature must cover (all-seven-types rule:
 *  SWISS / ROUND_ROBIN / WAM / KNOCKOUT have no teams — the non-team gate
 *  is asserted separately below). */
const TEAM_TYPE_BUILDERS: Array<{
  label: string;
  build: (slug: string) => Record<string, unknown>;
}> = [
  {
    label: "SWISS_TEAM",
    build: (slug) =>
      new TournamentBuilder()
        .swissTeam(4)
        .withRounds(5)
        .withPublicSlug(slug)
        .withRegistration(true)
        .withTeamRegistration(true)
        .build(),
  },
  {
    label: "RR_TEAM",
    build: (slug) =>
      new TournamentBuilder()
        .rrTeam(4)
        .withRounds(3)
        .withPublicSlug(slug)
        .withRegistration(true)
        .withTeamRegistration(true)
        .build(),
  },
  {
    label: "KNOCKOUT_TEAM",
    build: (slug) =>
      new TournamentBuilder()
        .knockoutTeam(4)
        .withRounds(2)
        .withPublicSlug(slug)
        .withRegistration(true)
        .withTeamRegistration(true)
        .build(),
  },
];

test.describe("Team Registration — Full Lifecycle", () => {
  for (const { label, build } of TEAM_TYPE_BUILDERS) {
    test(`${label}: submit → approve → team + players + board order`, async ({
      driver,
      portalDriver,
    }) => {
      // Arrange
      const slug = uniqueSlug(`treg-${label.toLowerCase().replace(/_/g, "-")}`);
      const tournament = await driver.createTournament(build(slug));
      await driver.publishTournament(tournament.id, true);

      const captainEmail = uniqueEmail("captain");
      await portalDriver.authenticateAsPlayer(slug, captainEmail, tournament.id);

      // Act: captain submits a whole team
      const submission = teamSubmission(label);
      const created = await portalDriver.submitTeamRegistration(slug, submission);

      // Assert: pending
      expect(created.status).toBe("PENDING");
      expect(created.teamName).toBe(submission.teamName);

      // Captain sees the submission in the status list
      const own = await portalDriver.getTeamRegistrations(slug);
      expect(own.teamRegistrations).toHaveLength(1);
      expect(own.teamRegistrations[0].status).toBe("PENDING");
      expect(own.teamRegistrations[0].players).toEqual(
        submission.players.map((p) => p.name)
      );

      // Arbiter sees it pending
      const pending = await driver.getTeamRegistrations(tournament.id, "PENDING");
      const pendingReg = pending.find((r) => r.email === captainEmail);
      expect(pendingReg).toBeTruthy();

      // Act: arbiter approves
      const approval = await driver.approveTeamRegistration(
        tournament.id,
        pendingReg!.id
      );
      expect(approval.status).toBe("APPROVED");
      expect(approval.teamId).toBeTruthy();

      // Assert: team materialized with roster in board order
      const teams = await driver.getTeams(tournament.id);
      expect(teams).toHaveLength(1);
      expect(teams[0].name).toBe(submission.teamName);
      expect(teams[0].members).toHaveLength(4);
      expect(teams[0].members.map((m) => m.boardNumber)).toEqual([1, 2, 3, 4]);

      const players = await driver.getPlayers(tournament.id);
      expect(players).toHaveLength(4);
      expect(players.map((p) => p.name).sort()).toEqual(
        submission.players.map((p) => p.name).sort()
      );

      // Captain's status list reflects the approval
      const afterApproval = await portalDriver.getTeamRegistrations(slug);
      expect(afterApproval.teamRegistrations[0].status).toBe("APPROVED");
    });
  }

  test("reject with note — no team created, note visible to captain", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("treg-rej");
    const tournament = await driver.createTournament(
      TEAM_TYPE_BUILDERS[0].build(slug)
    );
    await driver.publishTournament(tournament.id, true);

    const captainEmail = uniqueEmail("rej-captain");
    await portalDriver.authenticateAsPlayer(slug, captainEmail, tournament.id);
    const created = await portalDriver.submitTeamRegistration(
      slug,
      teamSubmission("Rejected")
    );

    const rejection = await driver.rejectTeamRegistration(
      tournament.id,
      created.id,
      "Lineup incomplete"
    );
    expect(rejection.status).toBe("REJECTED");

    const teams = await driver.getTeams(tournament.id);
    expect(teams).toHaveLength(0);
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(0);

    const own = await portalDriver.getTeamRegistrations(slug);
    expect(own.teamRegistrations[0].status).toBe("REJECTED");
    expect(own.teamRegistrations[0].rejectionNote).toBe("Lineup incomplete");
  });

  test("second decision on a processed registration → 409", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("treg-twice");
    const tournament = await driver.createTournament(
      TEAM_TYPE_BUILDERS[0].build(slug)
    );
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("twice-captain"),
      tournament.id
    );
    const created = await portalDriver.submitTeamRegistration(
      slug,
      teamSubmission("Twice")
    );
    await driver.approveTeamRegistration(tournament.id, created.id);

    await expect(
      driver.rejectTeamRegistration(tournament.id, created.id, "too late")
    ).rejects.toThrow(/409/);
  });
});

test.describe("Team Registration — Gates", () => {
  test("allowTeamRegistration off → 403", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("treg-off");
    const config = new TournamentBuilder()
      .swissTeam(4)
      .withRounds(5)
      .withPublicSlug(slug)
      .withRegistration(true) // registration open, but team flag OFF
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("off-captain"),
      tournament.id
    );
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register-team`,
      teamSubmission("Off")
    );
    expect(res.status).toBe(403);
  });

  test("registrationOpen off → 403 even with team flag on", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("treg-closed");
    const config = new TournamentBuilder()
      .swissTeam(4)
      .withRounds(5)
      .withPublicSlug(slug)
      .withRegistration(false)
      .withTeamRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("closed-captain"),
      tournament.id
    );
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register-team`,
      teamSubmission("Closed")
    );
    expect(res.status).toBe(403);
  });

  test("non-team tournament → 400 notTeamType", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("treg-swiss");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(5)
      .withPublicSlug(slug)
      .withRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("swiss-captain"),
      tournament.id
    );
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register-team`,
      teamSubmission("Swiss")
    );
    expect(res.status).toBe(400);
  });

  test("without magic-link auth → 401", async ({ driver, playwright, baseURL }) => {
    const slug = uniqueSlug("treg-noauth");
    const tournament = await driver.createTournament(
      TEAM_TYPE_BUILDERS[0].build(slug)
    );
    await driver.publishTournament(tournament.id, true);

    // No authenticateAsPlayer call — the portal cookie is missing.
    // A visitor of their own: the drivers share the arbiter's session.
    const visitor = await playwright.request.newContext({ baseURL });
    const res = await visitor.post(`/api/public/tournaments/${slug}/register-team`, { data: teamSubmission("NoAuth") });
    expect(res.status()).toBe(401);
    await visitor.dispose();
  });

  test("privacy consent gate enforced server-side", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("treg-priv");
    const tournament = await driver.createTournament(
      TEAM_TYPE_BUILDERS[0].build(slug)
    );
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("priv-captain"),
      tournament.id
    );
    // rawRequest bypasses the driver's consent auto-injection.
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register-team`,
      {
        ...teamSubmission("Priv"),
        consents: { photoConsent: false, profileConsent: false },
      }
    );
    expect(res.status).toBe(400);
  });
});

test.describe("Team Registration — Duplicate Guards", () => {
  test("duplicate team name → 409", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("treg-dupname");
    const tournament = await driver.createTournament(
      TEAM_TYPE_BUILDERS[0].build(slug)
    );
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("dup-captain"),
      tournament.id
    );
    const submission = teamSubmission("DupName");
    await portalDriver.submitTeamRegistration(slug, submission);

    // Same team name again (different roster) — pending submission blocks it.
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register-team`,
      {
        ...submission,
        players: [
          { name: "Someone Else", ratingNational: 1500, ratingInternational: 0 },
        ],
        consents: {
          acceptedPrivacyVersion: "1.0",
          photoConsent: false,
          profileConsent: false,
        },
      }
    );
    expect(res.status).toBe(409);
  });

  test("duplicate roster player across submissions → 409", async ({
    driver,
    portalDriver,
    portalDriverFactory,
  }) => {
    const slug = uniqueSlug("treg-dupplayer");
    const tournament = await driver.createTournament(
      TEAM_TYPE_BUILDERS[0].build(slug)
    );
    await driver.publishTournament(tournament.id, true);

    await portalDriver.authenticateAsPlayer(
      slug,
      uniqueEmail("dup-captain-a"),
      tournament.id
    );
    const first = teamSubmission("DupPlayerA");
    await portalDriver.submitTeamRegistration(slug, first);

    // A second captain submits a different team that shares one player.
    const other = portalDriverFactory();
    await other.authenticateAsPlayer(
      slug,
      uniqueEmail("dup-captain-b"),
      tournament.id
    );
    const second = teamSubmission("DupPlayerB");
    second.players[3] = first.players[0]; // shared player
    const res = await other.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register-team`,
      {
        ...second,
        consents: {
          acceptedPrivacyVersion: "1.0",
          photoConsent: false,
          profileConsent: false,
        },
      }
    );
    expect(res.status).toBe(409);
  });
});
