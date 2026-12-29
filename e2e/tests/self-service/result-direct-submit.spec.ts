import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { uniqueSlug } from "../../helpers/unique-id";

test.describe("Result Entry — DIRECT_SUBMIT", () => {
  test("player submits result, applied immediately", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("direct");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("DIRECT_SUBMIT")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairings = round.pairings!;
    const pairing = pairings[0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;

    // Act
    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );

    // Assert: immediately approved
    expect(submission.status).toBe("APPROVED");
    expect(submission.claimedResult).toBe("WHITE_WIN");

    const updatedRound = await driver.getRound(tournament.id, 1);
    const updatedPairing = updatedRound.pairings!.find((p) => p.id === pairing.id);
    expect(updatedPairing?.result).toBe("WHITE_WIN");

    // Complete remaining pairings via arbiter
    const remaining = pairings
      .filter((p) => p.id !== pairing.id && p.blackPlayerId)
      .map((p) => ({ pairingId: p.id, result: "DRAW" }));
    if (remaining.length > 0) {
      await driver.submitResults(tournament.id, 1, remaining);
    }

    // Assert: round completed
    const finalRound = await driver.getRound(tournament.id, 1);
    expect(finalRound.status).toBe("COMPLETED");
  });
});
