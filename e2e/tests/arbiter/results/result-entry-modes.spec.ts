import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueEmail } from "../../../helpers/unique-id";

/**
 * Results E — three resultEntryMode values exercised end-to-end with a
 * portal-driver player.
 *
 *   - DIRECT_SUBMIT  : player POST writes the pairing result + APPROVED
 *                       submission immediately.
 *   - ARBITER_APPROVE: player POST creates a PENDING submission; arbiter
 *                       approves; pairing result is then written.
 *   - BOTH_CONFIRM   : player POST creates PENDING; opponent confirms via
 *                       /results/confirm; submission flips to CONFIRMED;
 *                       arbiter still approves.
 *
 * For each mode we use a 2-player Swiss (1 round, 1 pairing) so the test
 * has a deterministic single pairing to drive.
 */

async function setupTwoPlayerSwiss(
  driver: import("../../../drivers/tournament-driver").TournamentDriver,
  mode: "ARBITER_APPROVE" | "BOTH_CONFIRM" | "DIRECT_SUBMIT",
) {
  const t = await driver.createTournament(
    new TournamentBuilder()
      .swiss()
      .withRounds(1)
      .withPublicSlug()
      .withResultEntryMode(mode)
      .build(),
  );
  const slug = (t.publicSlug as string) || t.id;

  const whiteEmail = uniqueEmail("white");
  const blackEmail = uniqueEmail("black");

  await driver.addPlayer(t.id, {
    name: "White Player",
    email: whiteEmail,
    ratingNational: 2200,
  });
  await driver.addPlayer(t.id, {
    name: "Black Player",
    email: blackEmail,
    ratingNational: 2000,
  });

  const round = await driver.generateRound(t.id);
  const pairing = (round.pairings || []).find((p) => p.blackPlayerId);
  if (!pairing) throw new Error("expected one real pairing");

  return {
    tournament: t,
    slug,
    pairing,
    whiteEmail,
    blackEmail,
    whitePlayerId: pairing.whitePlayerId,
    blackPlayerId: pairing.blackPlayerId as string,
  };
}

test.describe("Results — entry mode: DIRECT_SUBMIT", () => {
  test("player submission immediately writes result and APPROVED submission", async ({
    driver,
    portalDriver,
  }) => {
    const setup = await setupTwoPlayerSwiss(driver, "DIRECT_SUBMIT");

    await portalDriver.authenticateAsPlayer(
      setup.slug,
      setup.whiteEmail,
      setup.tournament.id,
    );
    const submission = await portalDriver.submitResult(
      setup.slug,
      setup.pairing.id,
      setup.whitePlayerId,
      "WHITE_WIN",
    );

    expect(submission.status).toBe("APPROVED");

    const round = await driver.getRound(setup.tournament.id, 1);
    const updatedPairing = round.pairings!.find(
      (p) => p.id === setup.pairing.id,
    );
    expect(updatedPairing?.result).toBe("WHITE_WIN");
  });
});

test.describe("Results — entry mode: ARBITER_APPROVE", () => {
  test("player submission becomes PENDING; arbiter approve writes the result", async ({
    driver,
    portalDriver,
  }) => {
    const setup = await setupTwoPlayerSwiss(driver, "ARBITER_APPROVE");

    await portalDriver.authenticateAsPlayer(
      setup.slug,
      setup.whiteEmail,
      setup.tournament.id,
    );
    const submission = await portalDriver.submitResult(
      setup.slug,
      setup.pairing.id,
      setup.whitePlayerId,
      "WHITE_WIN",
    );

    expect(submission.status).toBe("PENDING");

    // Pairing result still NOT_PLAYED until arbiter approves
    const before = await driver.getRound(setup.tournament.id, 1);
    expect(
      before.pairings!.find((p) => p.id === setup.pairing.id)?.result,
    ).toBe("NOT_PLAYED");

    await driver.approveResultSubmission(setup.tournament.id, submission.id);

    const after = await driver.getRound(setup.tournament.id, 1);
    expect(
      after.pairings!.find((p) => p.id === setup.pairing.id)?.result,
    ).toBe("WHITE_WIN");

    // The round is now COMPLETED (single pairing, single result).
    expect(after.status).toBe("COMPLETED");
  });
});

test.describe("Results — entry mode: BOTH_CONFIRM", () => {
  test("submitter PENDING → opponent confirms → arbiter approves", async ({
    driver,
    portalDriverFactory,
  }) => {
    const setup = await setupTwoPlayerSwiss(driver, "BOTH_CONFIRM");

    const whitePortal = portalDriverFactory();
    await whitePortal.authenticateAsPlayer(
      setup.slug,
      setup.whiteEmail,
      setup.tournament.id,
    );
    const submission = await whitePortal.submitResult(
      setup.slug,
      setup.pairing.id,
      setup.whitePlayerId,
      "WHITE_WIN",
    );
    expect(submission.status).toBe("PENDING");

    // Opponent confirms via the portal /results/confirm route
    const blackPortal = portalDriverFactory();
    await blackPortal.authenticateAsPlayer(
      setup.slug,
      setup.blackEmail,
      setup.tournament.id,
    );
    const confirm = await blackPortal.confirmResult(setup.slug, submission.id);
    expect(["CONFIRMED", "APPROVED"]).toContain(confirm.status);

    // Arbiter sees a CONFIRMED (or already-APPROVED) submission and
    // finalises with approve.
    const pending = await driver.getResultSubmissions(setup.tournament.id);
    const sub = pending.find((s) => s.id === submission.id);
    expect(sub).toBeTruthy();

    if (sub!.status !== "APPROVED") {
      await driver.approveResultSubmission(
        setup.tournament.id,
        submission.id,
      );
    }

    const after = await driver.getRound(setup.tournament.id, 1);
    expect(
      after.pairings!.find((p) => p.id === setup.pairing.id)?.result,
    ).toBe("WHITE_WIN");
  });
});
