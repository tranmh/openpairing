import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { uniqueSlug } from "../../helpers/unique-id";

test.describe("Result Entry — ARBITER_APPROVE", () => {
  test("player submits → arbiter approves → result applied", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("arbiter");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("ARBITER_APPROVE")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;

    // Act: player submits
    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );
    expect(submission.status).toBe("PENDING");

    // Act: arbiter views and approves
    const submissions = await driver.getResultSubmissions(tournament.id, 1);
    const found = submissions.find((s) => s.id === submission.id);
    expect(found).toBeTruthy();
    expect(found!.claimedResult).toBe("WHITE_WIN");

    await driver.approveResultSubmission(tournament.id, submission.id);

    // Assert
    const updatedRound = await driver.getRound(tournament.id, 1);
    const updatedPairing = updatedRound.pairings!.find((p) => p.id === pairing.id);
    expect(updatedPairing?.result).toBe("WHITE_WIN");
  });

  test("arbiter overrides to different result", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("override");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("ARBITER_APPROVE")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;

    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );

    // Act: arbiter overrides to DRAW
    await driver.overrideResultSubmission(tournament.id, submission.id, "DRAW");

    // Assert: DRAW applied, not WHITE_WIN
    const updatedRound = await driver.getRound(tournament.id, 1);
    const updatedPairing = updatedRound.pairings!.find((p) => p.id === pairing.id);
    expect(updatedPairing?.result).toBe("DRAW");
  });

  test("approve already-approved submission returns 409", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("dup-approve");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withResultEntryMode("ARBITER_APPROVE")
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const whitePlayer = players.find((p) => p.id === pairing.whitePlayerId)!;

    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(slug, whitePlayer.email!, tournament.id);
    const submission = await whitePortal.submitResult(
      slug,
      pairing.id,
      whitePlayer.id,
      "WHITE_WIN"
    );

    await driver.approveResultSubmission(tournament.id, submission.id);

    // Act & Assert: second approve fails
    const res = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/result-submissions/${submission.id}`,
      { action: "APPROVE" }
    );
    expect(res.status).toBe(409);
  });
});
