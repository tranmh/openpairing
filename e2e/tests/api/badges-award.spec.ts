import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";
import type { PairingData, ResultEntry } from "../../drivers/tournament-driver";
import { submitResultsForRounds } from "../../helpers/tournament-runner";
import {
  readBadgesRaw,
  readProfileRaw,
  resetRateLimitsByPrefix,
  setPlayerClaimCode,
} from "../../helpers/player-journey";
import { uniqueEmail, uniqueId } from "../../helpers/unique-id";

/**
 * Achievement badges (docs/plans/player-journey-bundle.md, D2): written when
 * a tournament reaches COMPLETED (fireTournamentCompleted →
 * syncBadgesForTournament) and when a profile is claimed, for claimed
 * profiles only (real-identity keys). The writer runs after the response, so
 * the spec polls. PERFECT_SCORE needs at least 5 games over the board and
 * every round won: a six-player round robin, five rounds.
 */

/** The given player wins each of their games; every other game is drawn. */
function winnerOrDraw(winnerId: string) {
  return (pairings: PairingData[]): ResultEntry[] =>
    pairings
      .filter((p) => p.blackPlayerId !== null)
      .map((p) => ({
        pairingId: p.id,
        result:
          p.whitePlayerId === winnerId ? "WHITE_WIN" : p.blackPlayerId === winnerId ? "BLACK_WIN" : "DRAW",
      }));
}
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

test.beforeEach(async () => {
  await resetRateLimitsByPrefix("profile-claim-code:");
});

test.describe("achievement badges", () => {
  test("a claimed player who wins every game gets PERFECT_SCORE when the tournament completes; an unclaimed one gets no profile", async ({
    driver,
    request,
  }) => {
    const run = uniqueId();
    const fideA = String(96000000 + Math.floor(Math.random() * 999999));
    const fideB = String(97000000 + Math.floor(Math.random() * 999999));
    const emailA = uniqueEmail(`badge-a-${run}`);

    const tournament = await driver.createTournament(new TournamentBuilder().roundRobin().build());
    await driver.addPlayersBulk(tournament.id, [
      PlayerBuilder.create(1).withName(`Badge A ${run}`).withFideId(fideA).withEmail(emailA).build(),
      PlayerBuilder.create(2).withName(`Badge B ${run}`).withFideId(fideB).build(),
      ...[3, 4, 5, 6].map((n) => PlayerBuilder.create(n).withName(`Badge ${n} ${run}`).build()),
    ]);
    const players = await driver.getPlayers(tournament.id);
    const a = players.find((p) => p.name === `Badge A ${run}`)!;

    // A claims the profile (by code) before the end: nothing earned yet.
    const claimCode = `B${run.slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(a.id, claimCode);
    const claim = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode, email: emailA },
    });
    expect(claim.status()).toBe(200);
    expect(await readBadgesRaw(`fide-${fideA}`)).toEqual([]);

    // Five rounds, A wins each game → the last round completes the
    // tournament → badges (ordered by type). A round robin's POST writes the
    // whole schedule at once (as dwz-export.spec.ts drives it); a second POST
    // would pair nothing, so the five rounds are read and played one by one.
    await driver.generateRound(tournament.id);
    await submitResultsForRounds(driver, tournament.id, 5, winnerOrDraw(a.id));

    await expect
      .poll(async () => (await readBadgesRaw(`fide-${fideA}`)).map((b) => [b.type, b.payload]), {
        timeout: 15_000,
      })
      // readBadgesRaw orders by the BadgeType enum's declaration order
      // (prisma/schema.prisma: PERFECT_SCORE before NO_FORFEITS), not by name.
      .toEqual([
        ["PERFECT_SCORE", { tournamentId: tournament.id }],
        ["NO_FORFEITS", { tournamentId: tournament.id }],
      ]);

    // B never claimed: no profile row is created, no badge written.
    expect(await readProfileRaw(`fide-${fideB}`)).toBeNull();

    // The share image of the badge renders (shipped type, claimed profile).
    const badge = (await readBadgesRaw(`fide-${fideA}`)).find((b) => b.type === "PERFECT_SCORE")!;
    const og = await request.get(`${BASE_URL}/api/og/badge/${badge.id}`);
    expect(og.status()).toBe(200);
  });
});
