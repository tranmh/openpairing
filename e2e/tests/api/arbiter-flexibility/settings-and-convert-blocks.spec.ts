import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { expectBlock } from "../../../helpers/blocks";

/**
 * The tournament route's former bare refusals as explained blocks
 * (docs/plans/arbiter-flexibility.md, final review, finding 10):
 *
 * - settings PUT: KO_BRACKET_LOCKED, CHESS960_LOCKED, ROUNDS_BELOW_EXISTING —
 *   class ii, 409 `{ error, code, block }`, the legacy `error` kept, ways out
 *   that resolve them (reset → the settings' "Other" tab, copy, pairings);
 * - convertType before round 1: a stage plan (CONVERT_REPLACES_STAGE_PLAN)
 *   and FIDE mode (CONVERT_FIDE_MODE, the FIDE break-glass) are class i —
 *   accepting replaces the plan by the new type's single stage / revokes
 *   FIDE mode, and the tournament then pairs as the new type.
 */

/** The settings form's full body for the tournament as it is now, with `changes`. */
async function settings(driver: TournamentDriver, tid: string, changes: Record<string, unknown>) {
  const t = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  const keep = [
    "name", "type", "visibility", "timeControlType", "rounds", "sortingDisplay", "colorForHome",
    "pairingsAccordingTo", "ratedFide", "ratedNational", "pointsForBye", "pointsForRequestedBye",
    "koBracketFormat", "koGamesPerMatch", "koSeedingMethod", "koThirdPlaceMatch", "koTiebreakPolicy",
    "chess960", "chess960Mode",
  ];
  const body: Record<string, unknown> = {};
  for (const k of keep) if (t[k] !== null && t[k] !== undefined) body[k] = t[k];
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, { ...body, ...changes });
}

test.describe("settings PUT — explained blocks", () => {
  test("knockout bracket shape after round 1: KO_BRACKET_LOCKED with reset and copy", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    expect((await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?force=1`)).status).toBe(201);

    const block = expectBlock(await settings(driver, t.id, { koGamesPerMatch: 3 }), "KO_BRACKET_LOCKED", false, { legacy: true });
    expect(block.workarounds.map((w) => [w.id, w.href])).toEqual([
      ["resetTournament", `/tournaments/${t.id}/edit?tab=other`],
      ["copyTournament", `/tournaments/${t.id}`],
    ]);
  });

  test("Chess960 once a round exists: CHESS960_LOCKED; rounds below an existing round: ROUNDS_BELOW_EXISTING", async ({
    driver,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    expect((await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?force=1`)).status).toBe(201);
    const r1 = await driver.getRound(t.id, 1);
    await driver.submitResults(t.id, 1, allWhiteWins((r1.pairings ?? []).filter((p) => p.result === "NOT_PLAYED")));
    expect((await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(201);

    const chess = expectBlock(
      await settings(driver, t.id, { chess960: true, chess960Mode: "ROUND" }),
      "CHESS960_LOCKED",
      false,
      { legacy: true },
    );
    expect(chess.workarounds.map((w) => w.id)).toEqual(["resetTournament", "copyTournament", "openPairings"]);

    const shrink = expectBlock(await settings(driver, t.id, { rounds: 1 }), "ROUNDS_BELOW_EXISTING", false, { legacy: true });
    expect(shrink.workarounds.map((w) => w.id)).toEqual(["openPairings", "resetTournament"]);
    expect((await driver.getTournament(t.id)).rounds).toBe(5);
  });
});

test.describe("convertType before round 1 — explained blocks to accept", () => {
  test("FIDE mode: CONVERT_FIDE_MODE (break-glass); accepted, FIDE mode is revoked and round 1 is a round robin", async ({
    driver,
  }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(5).build(), fideMode: "ACTIVE" });
    await driver.addPlayersBulk(t.id, generatePlayers(6));

    const ask = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
    });
    const block = expectBlock(ask, "CONVERT_FIDE_MODE", true, { legacy: true });
    expect(block.ack).toBe("FIDE_MODE_LOCKED");
    expect((await driver.getTournament(t.id)).type).toBe("SWISS");

    const res = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
      breakGlass: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = await driver.getTournament(t.id);
    expect(after.type).toBe("ROUND_ROBIN");
    expect(after.fideMode).toBe("REVOKED");
    const r1 = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?force=1`);
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(((await driver.getRound(t.id, 1)) as { pairingSystem?: string }).pairingSystem).toBe("ROUND_ROBIN");
  });

  test("a stage plan: CONVERT_REPLACES_STAGE_PLAN; accepted, one stage of the new type pairs round 1", async ({
    driver,
    request,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    const preset = await request.post(`/api/tournaments/${t.id}/stages/from-preset`, {
      data: { preset: "SWISS_TO_KO", registrationCount: 8 },
    });
    expect(preset.status(), await preset.text()).toBe(201);

    const ask = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
    });
    const block = expectBlock(ask, "CONVERT_REPLACES_STAGE_PLAN", true, { legacy: true });
    expect(block.ack).toBe("CONVERT_REPLACES_STAGE_PLAN");

    const res = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
      acknowledge: ["CONVERT_REPLACES_STAGE_PLAN"],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const stages = (await driver.rawRequest("GET", `/api/tournaments/${t.id}/stages`)).body as {
      stages: { pairingSystem: string; transitionRule: unknown }[];
    };
    expect(stages.stages.map((s) => s.pairingSystem)).toEqual(["ROUND_ROBIN"]);
    expect(stages.stages[0].transitionRule).toBeNull();
    const r1 = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?force=1`);
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(((await driver.getRound(t.id, 1)) as { pairingSystem?: string }).pairingSystem).toBe("ROUND_ROBIN");
  });
});
