import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import {
  closeStage,
  listStages,
  playScoreStageRounds,
  type StageSeeding,
} from "../../../helpers/stage-helpers";

/**
 * Stage transition seeding overrides (docs/plans/multi-stage-pipeline.md
 * §Cut-tie semantics / §Schema) — the `transitionRule.seeding` variants that
 * `stage-transition.spec.ts` never exercises: `SEEDING_MAP` (an explicit
 * `[sourceRank, targetSeed]` remap), `MANUAL` (arbiter-supplied
 * `manualSeedOverrides`, validated as a full permutation), the 400s both
 * paths return for a malformed override list, and `kind: "ALL"`.
 *
 * All four pipelines share the same shape as the canonical spec's: a Swiss
 * qualifier feeding a single-elimination KO stage, played out with decisive
 * (white-wins) results so the cut is data, never chance.
 *
 * Note on ties (same caveat as stage-transition.spec.ts): a Swiss field with
 * decisive results can still leave two entrants sharing a rank at the cut
 * line, which routes qualifier resolution through `ARBITER_MUST_RESOLVE`
 * instead of a clean 200. `generatePlayers` assigns strictly descending,
 * distinct ratings, and a `k` near the TOP of a 10-player/3-round field (k=4
 * here, vs. the canonical spec's k=8 near the bottom) is the least likely
 * boundary to tie — the leaders separate out on games won long before the
 * cut. `closeStage` (e2e/helpers/stage-helpers.ts) falls through to a manual
 * confirmation on that 409 exactly like the canonical spec's own local
 * helper did, so a rare tie would not break correctness — but see the
 * ASSUMPTIONS in the final report for a latent bug in that fallback branch.
 */

const SWISS_ROUNDS = 3;
const PLAYER_COUNT = 10;
const K = 4;

const knockoutConfig = {
  pairingSystem: "KNOCKOUT" as const,
  bracketFormat: "SINGLE_ELIMINATION" as const,
};

/** Standard single-elimination bracket order for 4 seeds: 1v4, 2v3 (board order). */
const EXPECTED_SEED_PAIRS_K4: [number, number][] = [
  [1, 4],
  [2, 3],
];

interface MinimalDriver {
  createTournament: (b: unknown) => Promise<{ id: string }>;
  addPlayersBulk: (id: string, p: unknown) => Promise<unknown>;
}

/**
 * Author a Swiss(`SWISS_ROUNDS`, `PLAYER_COUNT`) → KO pipeline with a given
 * `transitionRule`, players added, nothing played yet. Mirrors
 * `createPipeline` in stage-transition.spec.ts but with a parametrized rule
 * so this file can vary `seeding` / `kind` per test.
 */
async function createPipeline(
  driver: MinimalDriver,
  request: APIRequestContext,
  transitionRule: Record<string, unknown>,
  opts: { playerCount?: number; swissRounds?: number } = {},
) {
  const playerCount = opts.playerCount ?? PLAYER_COUNT;
  const swissRounds = opts.swissRounds ?? SWISS_ROUNDS;

  const tournament = await driver.createTournament(
    new TournamentBuilder().swiss().withRounds(swissRounds).build() as never,
  );

  const stages = await (
    await request.get(`/api/tournaments/${tournament.id}/stages`)
  ).json();
  const swissStageId = stages.stages[0].id as string;

  const patch = await request.patch(
    `/api/tournaments/${tournament.id}/stages/${swissStageId}`,
    { data: { transitionRule } },
  );
  expect(patch.status(), await patch.text()).toBe(200);

  const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
    data: { name: "K.o.-Runde", rounds: 0, config: knockoutConfig, transitionRule: null },
  });
  expect(koRes.status(), await koRes.text()).toBe(201);
  const koStage = await koRes.json();

  await driver.addPlayersBulk(tournament.id, generatePlayers(playerCount));

  return { tournamentId: tournament.id, swissStageId, koStageId: koStage.id as string };
}

/**
 * GET the qualifier preview WITHOUT closing anything, and resolve it down to
 * the ids that will actually qualify — in ranking/position order — so a spec
 * can build `manualSeedOverrides` before calling `close`.
 *
 * On the clean (200) path that is simply `preview.qualified`. On the
 * undecidable (409 ARBITER_MUST_RESOLVE) path it is the top
 * `details.expectedQualifierCount` of the server's own ranking — the exact
 * list the documented manual-override path confirms. This mirrors
 * `closeStage`'s internal fallback (e2e/helpers/stage-helpers.ts) but reads
 * the count from `details.expectedQualifierCount` rather than a
 * (non-existent, on this 409 shape) top-level `k` — see the ASSUMPTIONS note
 * in the final report about that helper's own fallback branch.
 */
async function previewQualifierIds(
  request: APIRequestContext,
  tournamentId: string,
  stageId: string,
): Promise<{ previewHash: string; qualifiedIds: string[]; confirmedQualifierIds?: string[] }> {
  const res = await request.get(
    `/api/tournaments/${tournamentId}/stages/${stageId}/qualifiers`,
  );
  const body = await res.json();

  if (res.status() === 200) {
    return {
      previewHash: body.previewHash as string,
      qualifiedIds: (body.qualified as Array<{ entrantId: string }>).map((q) => q.entrantId),
    };
  }

  expect(res.status()).toBe(409);
  expect(body.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
  const k = body.details.expectedQualifierCount as number;
  const rankedIds = (body.ranking as Array<{ playerId?: string; teamId?: string }>).map(
    (r) => (r.playerId ?? r.teamId) as string,
  );
  const confirmedQualifierIds = rankedIds.slice(0, k);
  return {
    previewHash: body.details.previewHash as string,
    qualifiedIds: confirmedQualifierIds,
    confirmedQualifierIds,
  };
}

/** Raw POST to /close — used by the negative-path tests, which need the 4xx
 *  response itself rather than `closeStage`'s throw-on-non-200 contract. */
async function postClose(
  request: APIRequestContext,
  tournamentId: string,
  stageId: string,
  data: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await request.post(
    `/api/tournaments/${tournamentId}/stages/${stageId}/close`,
    { data },
  );
  return { status: res.status(), body: await res.json() };
}

/** Generate the KO stage's first round and return its real (non-bye) pairings. */
async function generateKoRoundOne(
  request: APIRequestContext,
  driver: TournamentDriver,
  tournamentId: string,
  roundNumber: number,
) {
  const koRoundRes = await request.post(`/api/tournaments/${tournamentId}/rounds`);
  expect(koRoundRes.status(), await koRoundRes.text()).toBe(201);
  const koRound = await koRoundRes.json();
  expect(koRound.roundNumber).toBe(roundNumber);

  const pairings = await driver.getPairings(tournamentId, roundNumber);
  const real = pairings.filter((p) => p.blackPlayerId !== null);
  expect(real).toHaveLength(K / 2);
  return real;
}

test.describe("Stage transition API — seeding overrides", () => {
  test("SEEDING_MAP reorders qualifiers into the next stage and drives the KO bracket", async ({
    driver,
    request,
  }) => {
    // seedingMap: [sourceRank, targetSeed] — sources are the qualifiers'
    // 1-based positions in ranking order (1 = best), so this reverses the
    // field entirely: the best qualifier enters seeded LAST (seed 4), the
    // 4th-best enters seeded FIRST (seed 1).
    const transitionRule = {
      kind: "TOP_K" as const,
      k: K,
      seeding: "SEEDING_MAP" as const,
      seedingMap: [
        [1, 4],
        [2, 3],
        [3, 2],
        [4, 1],
      ] as [number, number][],
      tieAtCut: "TIEBREAK" as const,
    };

    const { tournamentId, swissStageId, koStageId } = await createPipeline(
      driver as never,
      request,
      transitionRule,
    );
    await playScoreStageRounds(driver, tournamentId, SWISS_ROUNDS);

    const { seeding, qualifierIds, slotsCreated } = await closeStage(
      request,
      tournamentId,
      swissStageId,
    );
    expect(slotsCreated).toBe(K);
    expect(qualifierIds).toHaveLength(K);
    expect(seeding).toHaveLength(K);

    // `qualifierIds` is in ranking/position order (best first) — exactly the
    // "source rank" the seedingMap indexes by. Position i (0-based) should
    // land on seed (K - i): position 0 (best) -> seed 4, position 3 (4th
    // best) -> seed 1.
    const seedByEntrant = new Map(
      (seeding as StageSeeding[]).map((slot) => [
        (slot.playerId ?? slot.teamId) as string,
        slot.seed,
      ]),
    );
    expect(seedByEntrant.size).toBe(K);
    expect([...seedByEntrant.values()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);

    qualifierIds.forEach((entrantId, i) => {
      expect(seedByEntrant.get(entrantId)).toBe(K - i);
    });

    // The KO bracket's round 1 must follow this seed order: standard
    // single-elimination for 4 seeds is 1v4, 2v3.
    const real = await generateKoRoundOne(request, driver, tournamentId, SWISS_ROUNDS + 1);
    const seedPairs = [...real]
      .sort((a, b) => a.boardNumber - b.boardNumber)
      .map((p) =>
        [
          seedByEntrant.get(p.whitePlayerId),
          seedByEntrant.get(p.blackPlayerId as string),
        ].sort((x, y) => (x as number) - (y as number)),
      );
    expect(seedPairs).toEqual(EXPECTED_SEED_PAIRS_K4);

    const stagesAfter = await listStages(request, tournamentId);
    const byId = new Map(stagesAfter.map((s) => [s.id, s]));
    expect(byId.get(swissStageId)?.status).toBe("COMPLETED");
    expect(byId.get(koStageId)?.status).toBe("ACTIVE");
  });

  test("MANUAL seeding applies a full manualSeedOverrides permutation exactly", async ({
    driver,
    request,
  }) => {
    // No `seedingMap` here — it is only valid (and only accepted by the Zod
    // schema) when `seeding === "SEEDING_MAP"`. MANUAL's default order (what
    // the preview would show absent an override) is just ranking order; the
    // arbiter's `manualSeedOverrides` is the only thing that reseeds it.
    const transitionRule = {
      kind: "TOP_K" as const,
      k: K,
      seeding: "MANUAL" as const,
      tieAtCut: "TIEBREAK" as const,
    };

    const { tournamentId, swissStageId } = await createPipeline(
      driver as never,
      request,
      transitionRule,
    );
    await playScoreStageRounds(driver, tournamentId, SWISS_ROUNDS);

    // Read the qualifier ids WITHOUT closing, so the override list can name
    // exactly the entrants the close will accept.
    const { qualifiedIds } = await previewQualifierIds(request, tournamentId, swissStageId);
    expect(qualifiedIds).toHaveLength(K);

    // A full permutation of 1..K, deliberately NOT the identity (rotate by
    // one) so the assertion cannot pass by accident if MANUAL silently fell
    // back to preserve-rank.
    const manualSeedOverrides = qualifiedIds.map((entrantId, i) => ({
      entrantId,
      seed: ((i + 1) % K) + 1,
    }));
    expect([...manualSeedOverrides.map((o) => o.seed)].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4,
    ]);

    const { seeding, slotsCreated } = await closeStage(request, tournamentId, swissStageId, {
      manualSeedOverrides,
    });
    expect(slotsCreated).toBe(K);
    expect(seeding).toHaveLength(K);

    const seedByEntrant = new Map(
      (seeding as StageSeeding[]).map((slot) => [
        (slot.playerId ?? slot.teamId) as string,
        slot.seed,
      ]),
    );
    for (const override of manualSeedOverrides) {
      expect(seedByEntrant.get(override.entrantId)).toBe(override.seed);
    }

    // `entryRank` (provenance) survives the reseed — seeding is the
    // arbiter's call, provenance is a fact about the closed stage.
    const entryRankByEntrant = new Map(
      (seeding as StageSeeding[]).map((slot) => [
        (slot.playerId ?? slot.teamId) as string,
        slot.entryRank,
      ]),
    );
    for (const entrantId of qualifiedIds) {
      expect(entryRankByEntrant.get(entrantId)).toBeGreaterThan(0);
    }

    // And the KO bracket is built from the OVERRIDDEN seeds, not the
    // preview's default order.
    const real = await generateKoRoundOne(request, driver, tournamentId, SWISS_ROUNDS + 1);
    const seedPairs = [...real]
      .sort((a, b) => a.boardNumber - b.boardNumber)
      .map((p) =>
        [
          seedByEntrant.get(p.whitePlayerId),
          seedByEntrant.get(p.blackPlayerId as string),
        ].sort((x, y) => (x as number) - (y as number)),
      );
    expect(seedPairs).toEqual(EXPECTED_SEED_PAIRS_K4);
  });

  test("invalid manualSeedOverrides are rejected with 400 STAGE_INVALID_OVERRIDES", async ({
    driver,
    request,
  }) => {
    const transitionRule = {
      kind: "TOP_K" as const,
      k: K,
      seeding: "MANUAL" as const,
      tieAtCut: "TIEBREAK" as const,
    };

    const { tournamentId, swissStageId, koStageId } = await createPipeline(
      driver as never,
      request,
      transitionRule,
    );
    await playScoreStageRounds(driver, tournamentId, SWISS_ROUNDS);

    const { previewHash, qualifiedIds, confirmedQualifierIds } = await previewQualifierIds(
      request,
      tournamentId,
      swissStageId,
    );
    expect(qualifiedIds).toHaveLength(K);
    const baseData: Record<string, unknown> = { previewHash };
    if (confirmedQualifierIds) baseData.confirmedQualifierIds = confirmedQualifierIds;

    // ── Case 1: two entrants mapped to the same seed ──
    const duplicateSeedOverrides = qualifiedIds.map((entrantId, i) => ({
      entrantId,
      seed: i === 0 ? 1 : 1, // entrant 0 AND entrant 1 both claim seed 1
    }));
    const dup = await postClose(request, tournamentId, swissStageId, {
      ...baseData,
      manualSeedOverrides: duplicateSeedOverrides,
    });
    expect(dup.status).toBe(400);
    expect(dup.body.code).toBe("STAGE_INVALID_OVERRIDES");

    // A rejected close must not have written anything: the stage is still
    // closeable afterward (checked at the end of this test), and the KO
    // stage still holds zero slots.
    const afterDup = await listStages(request, tournamentId);
    const koAfterDup = afterDup.find((s) => s.id === koStageId);
    expect(koAfterDup?._count?.slots ?? 0).toBe(0);

    // ── Case 2: an override naming an entrant that never qualified ──
    const unknownEntrantOverrides = qualifiedIds.map((entrantId, i) => ({
      entrantId: i === 0 ? "not-a-real-entrant-id" : entrantId,
      seed: i + 1,
    }));
    const unknown = await postClose(request, tournamentId, swissStageId, {
      ...baseData,
      manualSeedOverrides: unknownEntrantOverrides,
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe("STAGE_INVALID_OVERRIDES");

    // ── Case 3: a partial override list (fewer entries than qualifiers) ──
    const partialOverrides = qualifiedIds.slice(0, K - 1).map((entrantId, i) => ({
      entrantId,
      seed: i + 1,
    }));
    const partial = await postClose(request, tournamentId, swissStageId, {
      ...baseData,
      manualSeedOverrides: partialOverrides,
    });
    expect(partial.status).toBe(400);
    expect(partial.body.code).toBe("STAGE_INVALID_OVERRIDES");

    // The stage survived three rejected closes untouched: a plain close (no
    // overrides) still succeeds and creates exactly K slots.
    const { slotsCreated } = await closeStage(request, tournamentId, swissStageId);
    expect(slotsCreated).toBe(K);
  });

  test('kind "ALL" is accepted for authoring but is NOT_IMPLEMENTED at preview/close time', async ({
    driver,
    request,
  }) => {
    // `kind: "ALL"` deliberately carries no `k` — the Zod schema
    // (transitionRuleSchema) rejects `k` for anything but TOP_K /
    // TOP_K_PER_GROUP. `validatePipeline` also does not entry-size-check it
    // (unknowable without a live roster), so authoring succeeds.
    //
    // AT RUNTIME, however, `computeQualifiers` (src/lib/stages/transition.ts
    // `assertImplementedRule`) unconditionally throws `NOT_IMPLEMENTED` for
    // `kind: "ALL"`, regardless of `tieAtCut` — it is documented as "Still
    // open" (Phase 4/5/6 implemented TOP_K / TOP_K_PER_GROUP only). This
    // means the qualifier preview and the close route both refuse the cut
    // with a clean 409 rather than silently reinterpreting it as a TOP_K
    // (the exact hazard `assertImplementedRule`'s own comment calls out).
    // This test documents that current, real behavior — NOT the "all N
    // advance" outcome a kind:"ALL" transition rule name might suggest.
    const allPlayerCount = 8;
    const allSwissRounds = 2;
    const transitionRule = {
      kind: "ALL" as const,
      seeding: "PRESERVE_RANK" as const,
      tieAtCut: "TIEBREAK" as const,
    };

    const { tournamentId, swissStageId, koStageId } = await createPipeline(
      driver as never,
      request,
      transitionRule,
      { playerCount: allPlayerCount, swissRounds: allSwissRounds },
    );
    await playScoreStageRounds(driver, tournamentId, allSwissRounds);

    const preview = await request.get(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/qualifiers`,
    );
    expect(preview.status()).toBe(409);
    expect((await preview.json()).code).toBe("STAGE_NOT_IMPLEMENTED");

    // A close attempt with a garbage previewHash never gets far enough to
    // even reach the NOT_IMPLEMENTED branch (the hash freshness check runs
    // first) — but it still must refuse, never silently transition.
    const close = await postClose(request, tournamentId, swissStageId, {
      previewHash: "0".repeat(64),
    });
    expect(close.status).toBeGreaterThanOrEqual(400);
    expect(close.status).toBeLessThan(500);

    // No partial roster was ever created on the KO stage.
    const stages = await listStages(request, tournamentId);
    const koStage = stages.find((s) => s.id === koStageId);
    expect(koStage?.status).toBe("PENDING");
    expect(koStage?._count?.slots ?? 0).toBe(0);
  });
});
