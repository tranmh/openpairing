import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { uniqueSlug } from "../../helpers/unique-id";

test.describe("Result Entry — BOTH_CONFIRM", () => {
  test("submit → opponent confirms → result applied", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("confirm");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("BOTH_CONFIRM")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;
    const blackPlayer = players.find((p) => p.id === pairing.blackPlayerId)!;

    // Act: White submits result (separate portal driver)
    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );
    expect(submission.status).toBe("PENDING");

    // Act: Black confirms (separate portal driver)
    const blackPortal = portalDriverFactory();
    await blackPortal.authenticateAsPlayer(slug, blackPlayer.email!, tournament.id);
    const confirmation = await blackPortal.confirmResult(slug, submission.id);

    // Assert
    expect(confirmation.status).toBe("CONFIRMED");
    const updatedRound = await driver.getRound(tournament.id, 1);
    const updatedPairing = updatedRound.pairings!.find((p) => p.id === pairing.id);
    expect(updatedPairing?.result).toBe("WHITE_WIN");
  });

  test("submit → opponent disputes → arbiter overrides", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("dispute");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("BOTH_CONFIRM")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;
    const blackPlayer = players.find((p) => p.id === pairing.blackPlayerId)!;

    // Act: White submits
    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );

    // Act: Black disputes
    const blackPortal = portalDriverFactory();
    await blackPortal.authenticateAsPlayer(slug, blackPlayer.email!, tournament.id);
    const dispute = await blackPortal.disputeResult(slug, submission.id);

    // Assert: disputed, pairing still NOT_PLAYED
    expect(dispute.status).toBe("DISPUTED");
    const midRound = await driver.getRound(tournament.id, 1);
    expect(midRound.pairings!.find((p) => p.id === pairing.id)?.result).toBe("NOT_PLAYED");

    // Act: Arbiter overrides to DRAW
    await driver.overrideResultSubmission(tournament.id, submission.id, "DRAW");

    // Assert
    const finalRound = await driver.getRound(tournament.id, 1);
    expect(finalRound.pairings!.find((p) => p.id === pairing.id)?.result).toBe("DRAW");
  });

  test("submitter cannot confirm own submission", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("selfconf");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("BOTH_CONFIRM")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;

    // Act: White submits then tries to confirm own submission
    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );

    // Assert: self-confirm fails
    const res = await whitePortal.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/results/confirm`,
      { resultSubmissionId: submission.id }
    );
    expect(res.status).toBe(403);
  });
});
