import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

test.describe("Kiosk submit-result endpoint", () => {
  test("creates a PENDING submission on the happy path", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-submit-ok");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withResultEntryMode("ARBITER_APPROVE")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];

    const res = await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: pairing.id,
          claimedResult: "WHITE_WIN",
          playerId: pairing.whitePlayerId,
        },
      },
    );
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.submissionId).toBe("string");
  });

  test("rejects with 400 on a team tournament", async ({ driver, request }) => {
    const slug = uniqueSlug("kiosk-team-reject");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swissTeam(2)
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    expect(tournament.id).toBeTruthy();

    const res = await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: "any-id",
          claimedResult: "WHITE_WIN",
          playerId: "any-id",
        },
      },
    );
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  test("rejects with 403 for a player not in the tournament", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-unknown-pair");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));

    const res = await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: "nonexistent-id",
          claimedResult: "WHITE_WIN",
          playerId: "nonexistent-id",
        },
      },
    );
    expect(res.status()).toBe(403);
  });

  test("rejects with 409 when a submission already exists", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-dup");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withResultEntryMode("ARBITER_APPROVE")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];

    const ok = await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: pairing.id,
          claimedResult: "WHITE_WIN",
          playerId: pairing.whitePlayerId,
        },
      },
    );
    expect(ok.status()).toBe(201);

    const dup = await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: pairing.id,
          claimedResult: "DRAW",
          playerId: pairing.whitePlayerId,
        },
      },
    );
    expect(dup.status()).toBe(409);
  });

  test("rejects with 403 when player is not in the pairing", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-not-in-pair");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withResultEntryMode("ARBITER_APPROVE")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairing0 = round.pairings![0];
    const pairing1 = round.pairings![1];

    // Use a player from a different pairing.
    const res = await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: pairing0.id,
          claimedResult: "WHITE_WIN",
          playerId: pairing1.whitePlayerId,
        },
      },
    );
    expect(res.status()).toBe(403);
  });

  test("appears as a Kiosk-tagged submission in the arbiter API", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-tag");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withResultEntryMode("ARBITER_APPROVE")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];

    await request.post(
      `/api/public/tournaments/${slug}/kiosk/submit-result`,
      {
        data: {
          pairingId: pairing.id,
          claimedResult: "DRAW",
          playerId: pairing.whitePlayerId,
        },
      },
    );

    const submissions = await driver.getResultSubmissions(tournament.id);
    const kioskSubs = submissions.filter(
      (s) => s.submittedByEmail === "kiosk@anonymous.local",
    );
    expect(kioskSubs.length).toBeGreaterThanOrEqual(1);
  });
});
