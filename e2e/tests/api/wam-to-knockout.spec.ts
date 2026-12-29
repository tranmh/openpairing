import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import type { PairingData, PlayerData, TournamentDriver } from "../../drivers/tournament-driver";
import { expectBlock, postRound } from "../../helpers/blocks";

/**
 * A WAM's knockout phase on stages (A9, docs/plans/open-issues-after-refactoring.md;
 * the owner's decision of 2026-12-13): once the group rounds are played, the
 * WAM converts to KNOCKOUT — an appended knockout stage, the cut per group
 * (TOP_K_PER_GROUP), seeded crossed (CROSS_GROUP_SNAKE: A1–B2, B1–A2). The
 * type stays WAM (stage 0's system); the bracket's rounds go through the
 * knockout generators; the Endstand places the qualifiers by the bracket
 * and the others by their group rank.
 *
 * Two groups of four, the stronger player (lower starting rank) wins every
 * game, so each group's table is strict: A1 > A2 > A3 > A4, the same in B.
 * WAM and knockout need no Swiss engine.
 */

const GROUPS = ["A", "A", "A", "A", "B", "B", "B", "B"];

interface GroupTable {
  groupName: string;
  standings: { rows: { playerId: string; rank: number }[] };
}

/** The stronger player wins every game (a bye keeps its own result). */
async function playStrongerWins(driver: TournamentDriver, tid: string, n: number, rankOf: Map<string, number>) {
  const round = await driver.getRound(tid, n);
  const open = (round.pairings ?? []).filter((p: PairingData) => p.blackPlayerId && p.result === "NOT_PLAYED");
  if (open.length === 0) return;
  await driver.submitResults(
    tid,
    n,
    open.map((p) => ({
      pairingId: p.id,
      result: rankOf.get(p.whitePlayerId)! < rankOf.get(p.blackPlayerId!)! ? "WHITE_WIN" : "BLACK_WIN",
    })),
  );
}

const pairKey = (a: string, b: string | null) => [a, b ?? "BYE"].sort().join("|");

/** A WAM of two groups of four with its three group rounds played; the group tables. */
async function wamPlayed(driver: TournamentDriver) {
  const t = await driver.createTournament(new TournamentBuilder().wam().build());
  await driver.addPlayersBulk(t.id, generatePlayers(8, { groupSplit: GROUPS }));
  const players: PlayerData[] = await driver.getPlayers(t.id);
  const rankOf = new Map(players.map((p) => [p.id, p.startingRank]));
  const schedule = await postRound(driver, t.id, { force: true });
  expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
  for (let n = 1; n <= 3; n++) await playStrongerWins(driver, t.id, n, rankOf);
  const standings = await driver.rawRequest("GET", `/api/tournaments/${t.id}/standings`);
  const groups = (standings.body as { groups: GroupTable[] }).groups;
  const seat = (group: string, rank: number) =>
    groups.find((g) => g.groupName === group)!.standings.rows.find((r) => r.rank === rank)!.playerId;
  return { tid: t.id, rankOf, seat };
}

function convert(driver: TournamentDriver, tid: string, cutSize: number, ack = true) {
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
    action: "convertType",
    targetType: "KNOCKOUT",
    cutSize,
    ...(ack ? { acknowledge: ["CONVERT_AFTER_ROUNDS"] } : {}),
  });
}

async function pairsOf(driver: TournamentDriver, tid: string, n: number): Promise<string[]> {
  const round = await driver.getRound(tid, n);
  return (round.pairings ?? []).filter((p) => p.blackPlayerId).map((p) => pairKey(p.whitePlayerId, p.blackPlayerId)).sort();
}

/**
 * Generate and play the knockout stage's rounds until the bracket is decided.
 * A double-elimination generation creates the winner-bracket round and the
 * loser-bracket round of one bracket level in a single POST (the body is then
 * an array of rounds, as in altbach-day/07-derived-knockout.spec.ts), so every
 * round the POST created is played.
 */
async function playBracket(driver: TournamentDriver, tid: string, rankOf: Map<string, number>) {
  for (let step = 0; step < 8; step++) {
    const res = await postRound(driver, tid);
    if (res.status !== 201) return res;
    const created = (Array.isArray(res.body) ? res.body : [res.body]) as { roundNumber: number }[];
    for (const { roundNumber } of created) await playStrongerWins(driver, tid, roundNumber, rankOf);
  }
  throw new Error("the bracket was not decided within 8 generations");
}

test.describe("WAM → knockout stage (A9)", () => {
  test("groups played → cut per group asked → crossed bracket → decided → Endstand by bracket, then group rank", async ({
    driver,
  }) => {
    const { tid, rankOf, seat } = await wamPlayed(driver);

    // A cut that is not the same number from each group: 400, explained.
    const uneven = await convert(driver, tid, 3);
    expect(uneven.status, JSON.stringify(uneven.body)).toBe(400);
    expect(uneven.body).toMatchObject({ code: "CUT_SIZE_INVALID" });

    // Asked first, like every conversion after rounds.
    const ask = await convert(driver, tid, 4, false);
    expectBlock(ask, "CONVERT_AFTER_ROUNDS", true);
    expect((ask.body as { conversion: unknown }).conversion).toMatchObject({
      mode: "append-stage",
      keptRounds: [1, 2, 3],
      stage: { pairingSystem: "KNOCKOUT", cutSize: 4, perGroup: 2 },
    });

    const res = await convert(driver, tid, 4);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body as { conversion: { transitionPending: boolean } }).conversion.transitionPending).toBe(false);
    expect((await driver.getTournament(tid)).type).toBe("WAM");
    const stages = (await driver.rawRequest("GET", `/api/tournaments/${tid}/stages`)).body as {
      stages: { id: string; pairingSystem: string; status: string; transitionRule: { kind: string; k: number; seeding: string } | null }[];
    };
    // The close does not activate the next stage: it stays PENDING until its
    // first round is generated (the status decision of the transition engine,
    // src/lib/stages/transition.ts module doc, since ad528727).
    expect(stages.stages.map((s) => [s.pairingSystem, s.status])).toEqual([
      ["WAM", "COMPLETED"],
      ["KNOCKOUT", "PENDING"],
    ]);
    expect(stages.stages[0].transitionRule).toMatchObject({ kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE" });

    // The stage tab of the WAM stage answers its groups.
    const groupTab = await driver.rawRequest("GET", `/api/tournaments/${tid}/standings?stageId=${stages.stages[0].id}`);
    expect(groupTab.body).toMatchObject({ variant: "grouped" });
    expect((groupTab.body as { groups: { label: string }[] }).groups.map((g) => g.label)).toEqual(["A", "B"]);

    // The bracket's first round: crossed, never two of one group.
    const first = await postRound(driver, tid);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const afterFirst = (await driver.rawRequest("GET", `/api/tournaments/${tid}/stages`)).body as {
      stages: { status: string }[];
    };
    expect(afterFirst.stages.map((s) => s.status)).toEqual(["COMPLETED", "ACTIVE"]);
    const crossed = [pairKey(seat("A", 1), seat("B", 2)), pairKey(seat("B", 1), seat("A", 2))].sort();
    expect(await pairsOf(driver, tid, 4)).toEqual(crossed);
    expect((await driver.getRound(tid, 4)) as { pairingSystem?: string }).toMatchObject({ pairingSystem: "KNOCKOUT" });

    // Deleted before any result and generated again: the same seeds, the same games.
    const del = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/4`);
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    expect((await postRound(driver, tid)).status).toBe(201);
    expect(await pairsOf(driver, tid, 4)).toEqual(crossed);

    await playStrongerWins(driver, tid, 4, rankOf);
    const decided = await playBracket(driver, tid, rankOf);
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);

    // The Endstand: four by the bracket, then the group thirds, then the fourths.
    const final = await driver.rawRequest("GET", `/api/tournaments/${tid}/standings?view=final`);
    const entries = (final.body as { status: string; entries: { rank: number; entrantId: string }[] }).entries;
    expect((final.body as { status: string }).status).toBe("FINAL");
    expect(entries).toHaveLength(8);
    expect(new Set(entries.slice(0, 4).map((e) => e.entrantId))).toEqual(
      new Set([seat("A", 1), seat("A", 2), seat("B", 1), seat("B", 2)]),
    );
    expect(new Set(entries.slice(4, 6).map((e) => e.entrantId))).toEqual(new Set([seat("A", 3), seat("B", 3)]));
    expect(new Set(entries.slice(6, 8).map((e) => e.entrantId))).toEqual(new Set([seat("A", 4), seat("B", 4)]));
  });

  test("a withdrawn group second: the group's third takes the seat", async ({ driver }) => {
    const { tid, seat } = await wamPlayed(driver);
    const out = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${seat("A", 2)}`, { active: false });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect((await convert(driver, tid, 4)).status).toBe(200);
    expect((await postRound(driver, tid)).status).toBe(201);
    expect(await pairsOf(driver, tid, 4)).toEqual(
      [pairKey(seat("A", 1), seat("B", 2)), pairKey(seat("B", 1), seat("A", 3))].sort(),
    );
  });

  for (const mode of ["SINGLE_FINAL", "BRACKET_RESET"] as const) {
    test(`double elimination (${mode}): the winner bracket opens crossed and runs to its decision`, async ({ driver }) => {
      const { tid, rankOf, seat } = await wamPlayed(driver);
      expect((await convert(driver, tid, 4)).status).toBe(200);
      // The appended stage reads the tournament's bracket settings (as Swiss → KO).
      const settings = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
        koBracketFormat: "DOUBLE_ELIMINATION",
        koGrandFinalMode: mode,
      });
      expect(settings.status, JSON.stringify(settings.body)).toBe(200);
      expect((await postRound(driver, tid)).status).toBe(201);
      expect(await pairsOf(driver, tid, 4)).toEqual(
        [pairKey(seat("A", 1), seat("B", 2)), pairKey(seat("B", 1), seat("A", 2))].sort(),
      );
      await playStrongerWins(driver, tid, 4, rankOf);
      const decided = await playBracket(driver, tid, rankOf);
      expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    });
  }
});
