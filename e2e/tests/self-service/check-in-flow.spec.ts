import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { uniqueSlug } from "../../helpers/unique-id";

test.describe("Check-In Flow", () => {
  test("manual check-in, self check-in, mark absent", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("checkin");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withCheckIn()
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(8, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    // Act: Arbiter manually checks in player 1
    await driver.manualCheckIn(tournament.id, players[0].id);

    // Act: Player 2 self-checks in via portal
    const player2Portal = portalDriverFactory();
    await player2Portal.authenticateAsPlayer(slug, players[1].email!, tournament.id);
    await player2Portal.selfCheckIn(slug, players[1].id);

    // Assert: 2 of 8 checked in
    const checkIns = await driver.getCheckIns(tournament.id);
    expect(checkIns.total).toBe(8);
    expect(checkIns.checkedIn).toBe(2);

    const p1 = checkIns.players.find((p) => p.id === players[0].id);
    expect(p1?.checkedIn).toBe(true);
    expect(p1?.checkInMethod).toBe("MANUAL");

    const p2 = checkIns.players.find((p) => p.id === players[1].id);
    expect(p2?.checkedIn).toBe(true);

    // Act: Mark absent
    const result = await driver.markAbsent(tournament.id);

    // Assert: 6 players deactivated
    expect(result.markedInactive).toBe(6);
    const updatedPlayers = await driver.getPlayers(tournament.id);
    const active = updatedPlayers.filter((p) => p.active !== false);
    const inactive = updatedPlayers.filter((p) => p.active === false);
    expect(active).toHaveLength(2);
    expect(inactive).toHaveLength(6);
  });

  test("duplicate check-in is idempotent or returns 409", async ({
    driver,
  }) => {
    // Arrange
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withCheckIn()
      .build();
    const tournament = await driver.createTournament(config);
    const player = await driver.addPlayer(tournament.id, {
      name: "Check-In Test",
      ratingNational: 2000,
    });

    // Act: check in twice
    await driver.manualCheckIn(tournament.id, player.id);
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/check-ins/manual`,
      { playerId: player.id }
    );

    // Assert: either 200 (idempotent) or 409 (already checked in) — both acceptable
    expect([200, 409]).toContain(res.status);

    // Final state: still 1 check-in
    const checkIns = await driver.getCheckIns(tournament.id);
    expect(checkIns.checkedIn).toBe(1);
  });
});
