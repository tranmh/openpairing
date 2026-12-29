import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder, generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { getAuditEvents } from "../../../helpers/db-admin";
import type { PlayerData, RoundData } from "../../../drivers/tournament-driver";

/**
 * Round-1 "draw lots without ratings" (docs/plans/unrated-lottery-round-one.md).
 *
 * Under the default `unratedHandling = ESTIMATE_REQUIRED` the preflight blocks
 * round generation with the explained 409 `NO_RATING_FOR_DISPLAY` (its first
 * way out the draw; altbach-day FINDING-03) while any participant has
 * rating 0. `POST /rounds?unratedLottery=1` lifts that for round 1 of a Swiss
 * tournament: shuffle the starting list, switch the policy to SORT_TO_END,
 * audit, then pair normally (top half vs bottom half — NOT random boards).
 */

/** True iff `ranks` is exactly the set {1..n}, each appearing once. */
function isPermutationOf(ranks: number[], n: number): boolean {
  if (ranks.length !== n) return false;
  const sorted = [...ranks].sort((a, b) => a - b);
  return sorted.every((r, i) => r === i + 1);
}

function unratedPlayers(count: number, offset = 0): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) =>
    PlayerBuilder.create(offset + i + 1)
      .withName(`Unrated ${String(i + 1).padStart(2, "0")}`)
      .withRating(0, 0)
      .build(),
  );
}

test.describe("Round-1 unrated lottery (SWISS)", () => {
  test("the preflight block (409) carries the machine-readable code; the lottery pairs round 1 and later rounds stay unblocked", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    // 8 rated + 4 unrated players.
    await driver.addPlayersBulk(tournament.id, [
      ...generatePlayers(8),
      ...unratedPlayers(4, 8),
    ]);
    const before = await driver.getPlayers(tournament.id);
    const beforeIds = before.map((p) => p.id).sort();

    // 1. Default policy blocks round 1 — an explained block, with the
    //    structured fields the client keys its dialog off.
    const blocked = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
      {},
    );
    expect(blocked.status).toBe(409);
    const blockedBody = blocked.body as {
      code: string;
      count: number;
      affectedNames: string[];
      details: string[];
      block: { code: string; overridable: boolean; workarounds: { id: string }[] };
    };
    expect(blockedBody.code).toBe("NO_RATING_FOR_DISPLAY");
    expect(blockedBody.block.overridable).toBe(false);
    expect(blockedBody.block.workarounds.map((w) => w.id)).toEqual([
      "drawUnratedLottery",
      "sortUnratedToEnd",
      "changeRatingDisplay",
      "updateRatings",
    ]);
    expect(blockedBody.count).toBe(4);
    expect(blockedBody.affectedNames).toHaveLength(4);
    expect(blockedBody.details).toHaveLength(1);

    // 2. The lottery: one call, round 1 comes back paired.
    const drawn = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?unratedLottery=1`,
      {},
    );
    expect(drawn.status).toBe(201);
    const round1 = drawn.body as RoundData;
    expect(round1.roundNumber).toBe(1);
    const pairings = round1.pairings ?? [];
    // 12 players → 6 real boards, nobody sits out, nobody "plays the bye".
    expect(pairings).toHaveLength(6);
    expect(pairings.every((p) => p.blackPlayerId !== null)).toBe(true);
    const seated = new Set(
      pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]),
    );
    expect(seated.size).toBe(12);

    // 3. Starting ranks were redrawn as a permutation over the same players.
    const after = await driver.getPlayers(tournament.id);
    expect(after.map((p) => p.id).sort()).toEqual(beforeIds);
    expect(isPermutationOf(after.map((p) => p.startingRank), 12)).toBe(true);

    // 4. Policy switched so later rounds don't re-block.
    const refreshed = await driver.getTournament(tournament.id);
    expect(refreshed.unratedHandling).toBe("SORT_TO_END");

    // 5. Audited.
    const audits = await getAuditEvents(tournament.id, "STARTING_RANK_REGENERATED");
    expect(audits.length).toBeGreaterThanOrEqual(1);

    // 6. The flag is single-use. While the drawn round 1 is still being
    //    played, the shared "previous round not completed" guard answers
    //    first (it precedes the lottery guards in the prelude, which need the
    //    next round number) — the explained 409 PREVIOUS_ROUND_INCOMPLETE
    //    block, nothing redrawn.
    const ranksAfterDraw = after.map((p) => [p.id, p.startingRank]).sort();
    const whilePlaying = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?unratedLottery=1`,
      {},
    );
    expect(whilePlaying.status).toBe(409);
    expect((whilePlaying.body as { code?: string }).code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect((whilePlaying.body as { error: string }).error).toEqual(expect.any(String));

    // 7. Once round 1 is complete the lottery guard itself refuses the flag:
    //    not round 1 any more, and the policy is no longer ESTIMATE_REQUIRED.
    await driver.submitResults(
      tournament.id,
      1,
      pairings.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );
    const again = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?unratedLottery=1`,
      {},
    );
    // An explained block since the final review of arbiter-flexibility
    // (class ii, "generate without the draw"); was a bare 400.
    expect(again.status).toBe(409);
    expect((again.body as { code: string }).code).toBe(
      "UNRATED_LOTTERY_NOT_APPLICABLE",
    );
    expect((again.body as { block: { code: string } }).block.code).toBe(
      "UNRATED_LOTTERY_NOT_APPLICABLE",
    );
    // Neither refusal touched the drawn starting list.
    const afterRefusals = await driver.getPlayers(tournament.id);
    expect(afterRefusals.map((p) => [p.id, p.startingRank]).sort()).toEqual(ranksAfterDraw);

    // 8. Round 2 generates without any flag.
    const round2 = await driver.generateRound(tournament.id);
    expect(round2.roundNumber).toBe(2);
  });

  test("a field with NO ratings at all pairs 6 boards from a drawn list", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, unratedPlayers(12));

    const drawn = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?unratedLottery=1`,
      {},
    );
    expect(drawn.status).toBe(201);
    const pairings = (drawn.body as RoundData).pairings ?? [];
    expect(pairings).toHaveLength(6);
    expect(pairings.every((p) => p.blackPlayerId !== null)).toBe(true);

    const players: PlayerData[] = await driver.getPlayers(tournament.id);
    expect(isPermutationOf(players.map((p) => p.startingRank), 12)).toBe(true);
  });

  test("the flag is refused on a non-Swiss tournament", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().build(),
    );
    await driver.addPlayersBulk(tournament.id, unratedPlayers(4));

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?unratedLottery=1`,
      {},
    );
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe(
      "UNRATED_LOTTERY_NOT_APPLICABLE",
    );
  });
});

test.describe("Round-1 unrated lottery (SWISS_TEAM)", () => {
  test("one fully unrated team blocks round 1; the lottery redraws the team list and pairs", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swissTeam(2).withRounds(3).build(),
    );
    // 4 teams × 2 boards: teams A–C rated, team D entirely unrated.
    await driver.addPlayersBulk(tournament.id, [
      ...generatePlayers(6),
      ...unratedPlayers(2, 6),
    ]);
    const players = await driver.getPlayers(tournament.id);
    const rated = players.filter((p) => (p.ratingNational as number) > 0);
    const unrated = players.filter((p) => (p.ratingNational as number) === 0);
    const setups = [
      ...generateTeams(3, 2, rated),
      ...generateTeams(1, 2, unrated).map((t) => ({ ...t, name: "Team D", shortName: "TD" })),
    ];
    for (const setup of setups) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(tournament.id, team.id, setup.memberAssignments);
    }

    const blocked = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
      {},
    );
    expect(blocked.status).toBe(409);
    expect((blocked.body as { code: string; count: number }).code).toBe(
      "NO_RATING_FOR_DISPLAY",
    );
    expect((blocked.body as { count: number }).count).toBe(1);

    const drawn = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds?unratedLottery=1`,
      {},
    );
    expect(drawn.status).toBe(201);
    const round1 = drawn.body as RoundData;
    expect(round1.teamPairings ?? []).toHaveLength(2);

    const teams = await driver.getTeams(tournament.id);
    expect(isPermutationOf(teams.map((t) => t.startingRank), 4)).toBe(true);

    const refreshed = await driver.getTournament(tournament.id);
    expect(refreshed.unratedHandling).toBe("SORT_TO_END");
  });
});
