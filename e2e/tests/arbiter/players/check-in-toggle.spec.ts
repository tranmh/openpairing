import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder } from "../../../data/player-builder";
import { uniqueEmail } from "../../../helpers/unique-id";

/**
 * Players B — check-in toggle (arbiter side + player side).
 *
 * 1. Arbiter enables check-in via tournament update.
 * 2. Arbiter manual-checks-in a Player (no portal cookie path).
 * 3. Arbiter sees the check-in surface via GET /check-ins.
 * 4. Player self-checks-in via the public route (portal cookie).
 * 5. Arbiter marks remaining absent.
 */

test.describe("Arbiter players — check-in toggle", () => {
  test("manual arbiter check-in moves player to checkedIn=true", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withCheckIn().build(),
    );
    const player = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Manual Mary").build(),
    );

    const before = await driver.getCheckIns(t.id);
    expect(before.players.find((p) => p.id === player.id)?.checkedIn).toBe(
      false,
    );

    await driver.manualCheckIn(t.id, player.id);

    const after = await driver.getCheckIns(t.id);
    const row = after.players.find((p) => p.id === player.id);
    expect(row?.checkedIn).toBe(true);
    expect(row?.checkInMethod).toBeTruthy();
  });

  test("player self check-in via portal cookie", async ({
    driver,
    portalDriver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .withCheckIn()
        .withRegistration(true)
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    // Create a Player whose `email` matches the portal email — that's the
    // server's binding rule for self-check-in (see check-in route).
    const playerEmail = uniqueEmail("checkin");
    const player = await driver.addPlayer(t.id, {
      name: "Self Sam",
      email: playerEmail,
      ratingNational: 1500,
    });

    await portalDriver.authenticateAsPlayer(slug, playerEmail, t.id);
    await portalDriver.selfCheckIn(slug, player.id);

    const status = await driver.getCheckIns(t.id);
    const row = status.players.find((p) => p.id === player.id);
    expect(row?.checkedIn).toBe(true);
  });

  test("mark-absent flips remaining un-checked-in players to inactive", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withCheckIn().build(),
    );
    const checkedIn = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Present Pat").build(),
    );
    const absent = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(2).withName("Absent Alex").build(),
    );

    await driver.manualCheckIn(t.id, checkedIn.id);

    const result = await driver.markAbsent(t.id);
    expect(result.markedInactive).toBe(1);

    const players = await driver.getPlayers(t.id);
    expect(players.find((p) => p.id === checkedIn.id)?.active).toBe(true);
    expect(players.find((p) => p.id === absent.id)?.active).toBe(false);
  });

  test("self check-in fails with 403 when checkInEnabled=false", async ({
    driver,
    portalDriver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        // checkInEnabled NOT set — defaults to false
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    const email = uniqueEmail("blocked");
    const player = await driver.addPlayer(t.id, {
      name: "Blocked Bob",
      email,
      ratingNational: 1400,
    });

    await portalDriver.authenticateAsPlayer(slug, email, t.id);
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/check-in`,
      { playerId: player.id },
    );
    expect(res.status).toBe(403);
  });
});
