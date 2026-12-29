import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { setTournamentTypeDirect } from "../../../helpers/db-admin";
import { expectBlock, type BlockPayload } from "../../../helpers/blocks";

/**
 * The "Saturday state" (docs/plans/arbiter-flexibility.md, final review,
 * finding 1): a started single-stage tournament whose `tournament.type` says
 * SWISS while its implicit stage still pairs a round robin — what a type
 * conversion left behind before it learned to sync the stage, and what a
 * restore of a backup taken in that state brings back. The stage heal only
 * runs before round 1, so before the fix generation answered
 * SCHEDULE_ALREADY_GENERATED and the convert dialog SAME_TYPE: no way out.
 *
 * Built here directly: a round robin of 8 (its whole schedule paired at
 * once), rounds 1–2 played, then only `Tournament.type` rewritten in the DB.
 *
 * - Readiness, generation and the preview explain STAGE_TYPE_MISMATCH (class
 *   ii) naming both systems, with the repair link and "by hand" as ways out.
 * - "Convert to SWISS" plans from the round robin: rounds 1–2 kept, the
 *   unplayed schedule deleted, the stage becomes Swiss; round 3 is a real
 *   Swiss round over the played history (no rematch), rounds 1–2 intact.
 * - "Convert to ROUND_ROBIN" (the stage's system) keeps every round and only
 *   corrects the type.
 */

const pairKey = (a: string, b: string | null) => [a, b ?? "BYE"].sort().join("|");

async function roundNumbers(driver: TournamentDriver, tid: string): Promise<number[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}`);
  const rounds = (res.body as { roundsList: { roundNumber: number; status: string }[] }).roundsList;
  return rounds.filter((r) => r.status !== "PENDING").map((r) => r.roundNumber).sort((a, b) => a - b);
}

async function play(driver: TournamentDriver, tid: string, n: number) {
  const round = await driver.getRound(tid, n);
  const open = (round.pairings ?? []).filter((p) => p.result === "NOT_PLAYED");
  if (open.length > 0) await driver.submitResults(tid, n, allWhiteWins(open));
}

async function snapshot(driver: TournamentDriver, tid: string, n: number): Promise<string[]> {
  const round = await driver.getRound(tid, n);
  return (round.pairings ?? []).map((p) => `${p.whitePlayerId}-${p.blackPlayerId}-${p.result}`).sort();
}

function pairsOf(round: RoundData): string[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId).map((p) => pairKey(p.whitePlayerId, p.blackPlayerId));
}

/** A round robin of 8 with rounds 1–2 played, then its type rewritten to SWISS (the stage stays a round robin). */
async function saturdayState(driver: TournamentDriver): Promise<string> {
  const t = await driver.createTournament(new TournamentBuilder().roundRobin().build());
  await driver.addPlayersBulk(t.id, generatePlayers(8));
  const r1 = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?force=1`);
  expect(r1.status, JSON.stringify(r1.body)).toBe(201);
  await play(driver, t.id, 1);
  await play(driver, t.id, 2);
  expect(await roundNumbers(driver, t.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  await setTournamentTypeDirect(t.id, "SWISS");
  return t.id;
}

test.describe("type SWISS, stage still a round robin, two rounds played", () => {
  test("explained everywhere, repaired by converting to Swiss; round 3 is a Swiss round over rounds 1–2", async ({
    driver,
  }) => {
    const tid = await saturdayState(driver);
    const before = [await snapshot(driver, tid, 1), await snapshot(driver, tid, 2)];

    // The why-blocked panel: the mismatch alone, naming both systems.
    const readiness = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/next/readiness`);
    expect(readiness.status).toBe(200);
    const panel = readiness.body as {
      ready: boolean;
      pairingSystem: string;
      blocks: { code: string; block: BlockPayload }[];
      manual: { ready: boolean };
    };
    expect(panel.ready).toBe(false);
    expect(panel.pairingSystem).toBe("ROUND_ROBIN");
    expect(panel.blocks.map((b) => b.code)).toEqual(["STAGE_TYPE_MISMATCH"]);
    expect(panel.blocks[0].block.workarounds.map((w) => w.id)).toEqual(["repairTypeMismatch", "pairManually"]);
    expect(panel.blocks[0].block.workarounds[0].href).toBe(`/tournaments/${tid}?convert=repair`);
    expect(panel.manual.ready).toBe(true);

    // Generation: the same block, not SCHEDULE_ALREADY_GENERATED.
    const gen = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
    expectBlock(gen, "STAGE_TYPE_MISMATCH", false);
    expect((gen.body as { code: string }).code).toBe("STAGE_TYPE_MISMATCH");

    // The preview reports it too.
    const preview = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds?preview=1`);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const previewBody = preview.body as { ready: boolean; blocks: { code: string }[] };
    expect(previewBody.ready).toBe(false);
    expect(previewBody.blocks.map((b) => b.code)).toContain("STAGE_TYPE_MISMATCH");

    // The repair: "convert to SWISS" — planned from the round robin, not SAME_TYPE.
    const ask = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "SWISS",
      totalRounds: 5,
    });
    expectBlock(ask, "CONVERT_AFTER_ROUNDS", true);
    expect((ask.body as { conversion: unknown }).conversion).toMatchObject({
      mode: "in-place",
      keptRounds: [1, 2],
      deletedRounds: [3, 4, 5, 6, 7],
    });
    const repaired = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "SWISS",
      totalRounds: 5,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(repaired.status, JSON.stringify(repaired.body)).toBe(200);
    expect(repaired.body).toMatchObject({ type: "SWISS", rounds: 5 });
    expect(await roundNumbers(driver, tid)).toEqual([1, 2]);

    const stages = await driver.rawRequest("GET", `/api/tournaments/${tid}/stages`);
    expect((stages.body as { stages: { pairingSystem: string }[] }).stages.map((s) => s.pairingSystem)).toEqual([
      "SWISS",
    ]);
    const ready = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/next/readiness`);
    expect(ready.body).toMatchObject({ ready: true, pairingSystem: "SWISS", nextRoundNumber: 3 });

    // Round 3: a real Swiss round (bbpPairings) over the played history.
    const r3 = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
    expect(r3.status, JSON.stringify(r3.body)).toBe(201);
    const round3 = await driver.getRound(tid, 3);
    expect((round3 as RoundData & { pairingSystem?: string }).pairingSystem).toBe("SWISS");
    const met = new Set<string>();
    for (const n of [1, 2]) for (const p of pairsOf(await driver.getRound(tid, n))) met.add(p);
    expect(pairsOf(round3)).toHaveLength(4);
    for (const p of pairsOf(round3)) expect(met.has(p), `rematch ${p}`).toBe(false);

    // Rounds 1–2 intact, stamped with the system that paired them.
    expect(await snapshot(driver, tid, 1)).toEqual(before[0]);
    expect(await snapshot(driver, tid, 2)).toEqual(before[1]);
    const r1 = await driver.getRound(tid, 1);
    expect((r1 as RoundData & { pairingSystem?: string }).pairingSystem).toBe("ROUND_ROBIN");
  });

  test("converting to the stage's system keeps every round and only corrects the type", async ({ driver }) => {
    const tid = await saturdayState(driver);
    const before = await Promise.all([1, 2, 3].map((n) => snapshot(driver, tid, n)));

    const ask = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
    });
    expectBlock(ask, "CONVERT_KEEP_PAIRING_SYSTEM", true);
    const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
      acknowledge: ["CONVERT_KEEP_PAIRING_SYSTEM"],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ type: "ROUND_ROBIN", conversion: { mode: "adopt-stage", deletedRounds: [] } });
    expect(await roundNumbers(driver, tid)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const [i, n] of [1, 2, 3].entries()) expect(await snapshot(driver, tid, n)).toEqual(before[i]);

    // Back to a normal round robin: the schedule's next round is entered, no mismatch left.
    const readiness = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/next/readiness`);
    const codes = (readiness.body as { blocks: { code: string }[] }).blocks.map((b) => b.code);
    expect(codes).not.toContain("STAGE_TYPE_MISMATCH");
    expect((readiness.body as { pairingSystem: string }).pairingSystem).toBe("ROUND_ROBIN");
  });
});
