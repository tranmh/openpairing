import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder, generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import { runTournament } from "../../../helpers/tournament-runner";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { postRound, type BlockedBody, type RawResponse } from "../../../helpers/blocks";

/**
 * Round creation reliability — the final review of
 * docs/plans/arbiter-flexibility.md (findings 3, 6, 10), over HTTP.
 *
 * - Two generations of the same round at once (two tabs, a double click):
 *   one round, the other request an explained 409 — never a 500. Which block
 *   the loser meets depends on timing: ROUND_ALREADY_CREATED when both passed
 *   the guards before either wrote (class ii: reload the rounds / open the
 *   pairings), otherwise the guard that sees the new round
 *   (PREVIOUS_ROUND_INCOMPLETE, SCHEDULE_ALREADY_GENERATED). The exact race is
 *   pinned on real Postgres by
 *   src/app/api/tournaments/[id]/rounds/__tests__/concurrent-generation.integration.test.ts
 *   (every generator, the round made by hand). Covered here: SWISS round 2,
 *   ROUND_ROBIN's schedule, KNOCKOUT round 1, SWISS_TEAM would need a team
 *   fixture and adds no code path the Swiss one does not (the catch sits in
 *   the shared dispatch).
 * - An accepted ROUNDS_LIMIT_REACHED followed by an engine failure leaves the
 *   round budget as it was (the acceptance is written with the round).
 * - The prelude's FIDE-mode and unrated-lottery refusals are explained blocks:
 *   FIDE_UNSORTED_START, FIDE_UNRATED_LOTTERY (both class ii, "open the
 *   participant list", legacy 409 FIDE_MODE_LOCKED) and
 *   UNRATED_LOTTERY_NOT_APPLICABLE (class ii, "generate without the draw";
 *   was a bare 400). FIDE mode is individual Swiss only (the lottery's other
 *   system, Swiss team, has no FIDE mode); the not-applicable case is shown on
 *   a round robin.
 */

function expectExplained(res: RawResponse, code: string, legacyCode = code): BlockedBody {
  expect(res.status, JSON.stringify(res.body)).toBe(409);
  const body = res.body as BlockedBody;
  expect(body.code).toBe(legacyCode);
  expect(body.block.code).toBe(code);
  expect(body.block.reason.length).toBeGreaterThan(0);
  expect(body.block.reason).not.toMatch(/[{}]/);
  for (const w of body.block.workarounds) expect(w.label.length).toBeGreaterThan(0);
  return body;
}

async function startedRounds(driver: TournamentDriver, tid: string): Promise<number[]> {
  const t = await driver.getTournament(tid);
  return ((t.roundsList ?? []) as { roundNumber: number; status: string }[])
    .filter((r) => r.status !== "PENDING")
    .map((r) => r.roundNumber)
    .sort((a, b) => a - b);
}

/** One 201 and one explained 409 (never a 500); the 409's block is one the race can meet. */
function expectOneRoundOneExplained(answers: RawResponse[], loserBlocks: string[]) {
  const statuses = answers.map((a) => a.status).sort();
  expect(statuses, JSON.stringify(answers.map((a) => a.body))).toEqual([201, 409]);
  const loser = answers.find((a) => a.status === 409)!.body as BlockedBody;
  expect(loserBlocks).toContain(loser.block.code);
  if (loser.block.code === "ROUND_ALREADY_CREATED") {
    expect(loser.block.overridable).toBe(false);
    expect(loser.block.workarounds.map((w) => w.id)).toEqual(["reloadRounds", "openPairings"]);
  }
}

test.describe("Two generations of the same round at once", () => {
  test("SWISS round 2: one round, the other an explained 409", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    await runTournament(driver, t.id, 1, allWhiteWins);

    const answers = await Promise.all([postRound(driver, t.id), postRound(driver, t.id)]);

    expectOneRoundOneExplained(answers, ["ROUND_ALREADY_CREATED", "PREVIOUS_ROUND_INCOMPLETE"]);
    expect(await startedRounds(driver, t.id)).toEqual([1, 2]);
    expect((await driver.getRound(t.id, 2)).pairings).toHaveLength(4);
  });

  test("ROUND_ROBIN schedule: one schedule, the other an explained 409", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin("standard").withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    const answers = await Promise.all([postRound(driver, t.id), postRound(driver, t.id)]);

    expectOneRoundOneExplained(answers, [
      "ROUND_ALREADY_CREATED",
      "PREVIOUS_ROUND_INCOMPLETE",
      "SCHEDULE_ALREADY_GENERATED",
    ]);
    expect(await startedRounds(driver, t.id)).toEqual([1, 2, 3]);
  });

  test("KNOCKOUT round 1 and a round made by hand: one round each time", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().build());
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    const engine = await Promise.all([postRound(driver, t.id), postRound(driver, t.id)]);
    expectOneRoundOneExplained(engine, ["ROUND_ALREADY_CREATED", "PREVIOUS_ROUND_INCOMPLETE"]);
    expect(await startedRounds(driver, t.id)).toEqual([1]);

    const s = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(s.id, generatePlayers(4));
    const byHand = await Promise.all([postRound(driver, s.id, { manual: true }), postRound(driver, s.id, { manual: true })]);
    // A round made by hand over an open round is acceptable (class i), so the
    // loser of a timing race may also meet PREVIOUS_ROUND_INCOMPLETE as class i.
    expectOneRoundOneExplained(byHand, ["ROUND_ALREADY_CREATED", "PREVIOUS_ROUND_INCOMPLETE"]);
    expect(await startedRounds(driver, s.id)).toEqual([1]);
  });
});

test.describe("An accepted block is written with the round", () => {
  test("reopen and one more round accepted, then no legal pairing: status and round budget stay", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(1).build());
    await driver.addPlayersBulk(t.id, generatePlayers(2));
    await runTournament(driver, t.id, 1, allWhiteWins);
    const played = await driver.getTournament(t.id);
    expect(played.rounds).toBe(1);
    expect(played.status).toBe("COMPLETED");

    // Both accepted (reopen, one more round); the only two players met in
    // round 1, so there is no legal round 2.
    const refused = await postRound(driver, t.id, { ack: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] });
    expectExplained(refused, "ENGINE_FAILED");

    const after = await driver.getTournament(t.id);
    expect(after.rounds).toBe(1);
    expect(after.status).toBe("COMPLETED");
    expect(await startedRounds(driver, t.id)).toEqual([1]);
  });
});

test.describe("FIDE mode and the unrated lottery: explained blocks", () => {
  test("an unsorted start under FIDE mode: the sort block first, accepting it meets FIDE_UNSORTED_START", async ({
    driver,
  }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(3).build(), fideMode: "ACTIVE" });
    // generatePlayers() is rating-descending — reversed it is guaranteed unsorted.
    await driver.addPlayersBulk(t.id, generatePlayers(6).reverse());

    // Without the acknowledgement: the sort block (the sort dialog opens on it).
    expectExplained(await postRound(driver, t.id), "PARTICIPANTS_NOT_SORTED");

    // The readiness panel already says that accepting it would not help.
    const readiness = await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/next/readiness`);
    expect(readiness.status).toBe(200);
    const codes = (readiness.body as { blocks: BlockedBody[] }).blocks.map((b) => b.block.code);
    expect(codes).toEqual(["PARTICIPANTS_NOT_SORTED", "FIDE_UNSORTED_START"]);

    for (const opts of [{ force: true }, { ack: ["PARTICIPANTS_NOT_SORTED"] }]) {
      const forced = expectExplained(await postRound(driver, t.id, opts), "FIDE_UNSORTED_START", "FIDE_MODE_LOCKED");
      expect(forced.block.overridable).toBe(false);
      expect(forced.block.ack).toBeNull();
      expect(forced.block.workarounds).toEqual([
        expect.objectContaining({ id: "openPlayers", kind: "link", href: `/tournaments/${t.id}/players` }),
      ]);
    }
    expect(await startedRounds(driver, t.id)).toEqual([]);
    expect((await driver.getTournament(t.id)).fideMode).toBe("ACTIVE");
  });

  test("the unrated lottery under FIDE mode: FIDE_UNRATED_LOTTERY, nothing drawn", async ({ driver }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(3).build(), fideMode: "ACTIVE" });
    await driver.addPlayersBulk(t.id, [
      ...generatePlayers(4),
      PlayerBuilder.create(5).withName("Unrated").withRating(0, 0).build(),
    ]);
    const ranksBefore = (await driver.getPlayers(t.id)).map((p) => [p.id, p.startingRank]).sort();

    const refused = expectExplained(
      await postRound(driver, t.id, { unratedLottery: true }),
      "FIDE_UNRATED_LOTTERY",
      "FIDE_MODE_LOCKED",
    );
    expect(refused.block.overridable).toBe(false);
    expect(refused.block.workarounds.map((w) => w.id)).toEqual(["openPlayers"]);

    const ranksAfter = (await driver.getPlayers(t.id)).map((p) => [p.id, p.startingRank]).sort();
    expect(ranksAfter).toEqual(ranksBefore);
    expect(await startedRounds(driver, t.id)).toEqual([]);

    // The preview reports the same block, writing nothing.
    const preview = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?preview=1&unratedLottery=1`, {});
    expect(preview.status).toBe(200);
    expect((preview.body as { blocks: BlockedBody[] }).blocks.map((b) => b.block.code)).toEqual(["FIDE_UNRATED_LOTTERY"]);
  });

  test("the unrated lottery where it does not apply: UNRATED_LOTTERY_NOT_APPLICABLE, generate without it", async ({
    driver,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin("standard").withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    const refused = expectExplained(await postRound(driver, t.id, { unratedLottery: true }), "UNRATED_LOTTERY_NOT_APPLICABLE");
    expect(refused.block.overridable).toBe(false);
    expect(refused.block.workarounds).toEqual([
      expect.objectContaining({ id: "generateWithoutLottery", kind: "action" }),
    ]);
    expect(await startedRounds(driver, t.id)).toEqual([]);

    // The way out: the same generation without the flag.
    expect((await postRound(driver, t.id)).status).toBe(201);
  });
});
