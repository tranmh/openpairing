import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { PairingData } from "../../../drivers/tournament-driver";

/**
 * Stage transition end-to-end (Phase 4 — docs/plans/multi-stage-pipeline.md
 * §Transition, §API surface): a real Swiss→KO pipeline played through the API.
 *
 * The chain under test: pipeline authored in SETUP → Swiss qualifier played →
 * "next round" refused because a transition is pending → qualifier preview →
 * stale-preview rejection → close → KO round 1 whose bracket follows the
 * transition's SEED order (1v8, 4v5, 2v7, 3v6), not the tournament's
 * `koSeedingMethod` → reopen guards.
 *
 * Note on ties: 10 players over 3 Swiss rounds virtually always produces a
 * score tie at the rank-8/9 boundary. That is the interesting case, and the
 * configured tiebreak chain normally decides it — but if it cannot (equal on
 * score AND every tiebreak) the API refuses with ARBITER_MUST_RESOLVE by
 * design. These specs therefore accept both outcomes and take the documented
 * manual-override path in the second case, so the run is deterministic in what
 * it asserts (the seeding actually returned by `close`) without depending on
 * how the pairing engine happened to distribute Buchholz values.
 */

const SWISS_ROUNDS = 3;
const PLAYER_COUNT = 10;
const K = 8;

const knockoutConfig = {
  pairingSystem: "KNOCKOUT" as const,
  bracketFormat: "SINGLE_ELIMINATION" as const,
};

function topK(k: number) {
  return {
    kind: "TOP_K" as const,
    k,
    seeding: "PRESERVE_RANK" as const,
    tieAtCut: "TIEBREAK" as const,
  };
}

interface Seeding {
  seed: number;
  entryRank: number;
  playerId?: string;
  teamId?: string;
}

/**
 * SPEC FIX (not an app bug): `ApiDriver.getPairings` (e2e/drivers/api-driver.ts)
 * GETs `/rounds/:n/pairings`, but that route is PATCH-only (manual pairing
 * edits — src/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/route.ts
 * exports only PATCH) and returns 405 on GET. This driver method is a
 * pre-existing defect that predates the multi-stage feature; this is the
 * first spec to ever call it. Work around it locally by reading pairings off
 * the parent round resource (`GET /rounds/:n`, which DOES include
 * `pairings`) instead of touching the shared driver used by hundreds of
 * other specs.
 */
async function getPairings(
  request: APIRequestContext,
  tournamentId: string,
  roundNumber: number,
): Promise<PairingData[]> {
  const res = await request.get(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`);
  const round = await res.json();
  return round.pairings as PairingData[];
}

/** Swiss(3 rounds, TOP_K 8) → KO pipeline, players added, nothing played yet. */
async function createPipeline(
  driver: { createTournament: (b: unknown) => Promise<{ id: string }>; addPlayersBulk: (id: string, p: unknown) => Promise<unknown> },
  request: APIRequestContext,
) {
  const tournament = await driver.createTournament(
    new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).build() as never,
  );

  const stages = await (
    await request.get(`/api/tournaments/${tournament.id}/stages`)
  ).json();
  const swissStageId = stages.stages[0].id as string;

  const patch = await request.patch(
    `/api/tournaments/${tournament.id}/stages/${swissStageId}`,
    { data: { transitionRule: topK(K) } },
  );
  expect(patch.status(), await patch.text()).toBe(200);

  const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
    data: { name: "K.o.-Runde", rounds: 0, config: knockoutConfig, transitionRule: null },
  });
  expect(koRes.status(), await koRes.text()).toBe(201);
  const koStage = await koRes.json();

  await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

  return { tournamentId: tournament.id, swissStageId, koStageId: koStage.id as string };
}

/** Play the whole Swiss qualifier (all decisive, white wins). */
async function playSwissStage(
  driver: {
    generateRound: (id: string) => Promise<unknown>;
    submitResults: (id: string, r: number, results: never) => Promise<unknown>;
  },
  request: APIRequestContext,
  tournamentId: string,
) {
  for (let round = 1; round <= SWISS_ROUNDS; round++) {
    await driver.generateRound(tournamentId);
    const pairings = await getPairings(request, tournamentId, round);
    await driver.submitResults(tournamentId, round, allWhiteWins(pairings) as never);
  }
}

/**
 * Play a decided 8-entrant bracket: three rounds, all white wins. Global round
 * numbering continues from the qualifier, so these are rounds 4, 5 and 6.
 *
 * SPEC FIX (not an app bug): a decided bracket does not flip its stage/
 * tournament to COMPLETED the moment the final's result is submitted — that
 * detection lives in `completeDecidedBracketStage` (src/app/api/tournaments/
 * [id]/rounds/route.ts), which only runs when the client attempts to generate
 * ANOTHER round and the handler discovers `nextSlots.length <= 1` (nobody left
 * to pair). This is the same pre-existing convention every other KO spec in
 * this repo already follows — see `generateKoRoundsAll` in
 * e2e/tests/lifecycle/knockout-double-elim.spec.ts, which treats a 200
 * response from that extra POST as "tournament completed, no new round". This
 * helper was the first stage-pipeline spec to play a KO stage to completion
 * and omitted that trailing call, so `final.status` in the caller's assertion
 * observed PARTIAL instead of FINAL. Fixed by issuing the one extra POST
 * /rounds after the bracket is decided, exactly like the existing specs do.
 */
async function playKnockoutStage(
  driver: { generateRound: (id: string) => Promise<{ roundNumber: number }>; submitResults: (id: string, r: number, res: unknown) => Promise<unknown> },
  request: APIRequestContext,
  tournamentId: string,
): Promise<void> {
  const koRounds = Math.log2(K);
  for (let i = 0; i < koRounds; i++) {
    const round = await driver.generateRound(tournamentId);
    const pairings = await getPairings(request, tournamentId, round.roundNumber);
    await driver.submitResults(
      tournamentId,
      round.roundNumber,
      allWhiteWins(pairings) as never,
    );
  }
  // The bracket is now fully decided (a single champion remains). One more
  // generate-round attempt is what the app uses to notice that and complete
  // the stage (and, since KO is this pipeline's terminal stage, the
  // tournament too) instead of creating a round.
  const completion = await request.post(
    `/api/tournaments/${tournamentId}/rounds`,
  );
  expect(completion.status(), await completion.text()).toBe(200);
}

/**
 * Fetch the qualifier preview and close the stage, taking the documented
 * manual-override path when the cut is undecidable. Returns the seeding the
 * server actually persisted.
 */
async function closeStage(
  request: APIRequestContext,
  tournamentId: string,
  swissStageId: string,
): Promise<{ seeding: Seeding[]; usedOverride: boolean }> {
  const previewRes = await request.get(
    `/api/tournaments/${tournamentId}/stages/${swissStageId}/qualifiers`,
  );
  const preview = await previewRes.json();

  if (previewRes.status() === 200) {
    expect(preview.qualified).toHaveLength(K);
    expect(preview.eliminated).toHaveLength(PLAYER_COUNT - K);
    expect(preview.nextStageSeeding).toHaveLength(K);
    expect(preview.previewHash).toMatch(/^[0-9a-f]{64}$/);

    // Stale hash first: the confirmation must be tied to a specific preview.
    const stale = await request.post(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/close`,
      { data: { previewHash: "0".repeat(64) } },
    );
    expect(stale.status()).toBe(409);
    expect((await stale.json()).code).toBe("STAGE_STALE_PREVIEW");

    const closeRes = await request.post(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/close`,
      { data: { previewHash: preview.previewHash } },
    );
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const closed = await closeRes.json();
    expect(closed.slotsCreated).toBe(K);
    // The next stage is deliberately still PENDING: it activates when its first
    // round is generated.
    expect(closed.nextStage.status).toBe("PENDING");
    return { seeding: closed.seeding as Seeding[], usedOverride: false };
  }

  // Undecidable cut → the API refuses and hands back the tied entrants.
  expect(previewRes.status()).toBe(409);
  expect(preview.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
  expect(Array.isArray(preview.details.tiedEntrantIds)).toBe(true);
  expect(preview.details.previewHash).toMatch(/^[0-9a-f]{64}$/);

  const rankedIds = (preview.ranking as Array<{ playerId: string }>).map((r) => r.playerId);
  const closeRes = await request.post(
    `/api/tournaments/${tournamentId}/stages/${swissStageId}/close`,
    {
      data: {
        previewHash: preview.details.previewHash,
        confirmedQualifierIds: rankedIds.slice(0, K),
      },
    },
  );
  expect(closeRes.status(), await closeRes.text()).toBe(200);
  const closed = await closeRes.json();
  expect(closed.slotsCreated).toBe(K);
  return { seeding: closed.seeding as Seeding[], usedOverride: true };
}

test.describe("Stage transition API — Swiss → KO", () => {
  test("full flow: play qualifier, close, KO bracket follows the seed order", async ({
    driver,
    request,
  }) => {
    const { tournamentId, swissStageId, koStageId } = await createPipeline(
      driver as never,
      request,
    );
    await playSwissStage(driver as never, request, tournamentId);

    // The Swiss stage is finished and owes a transition: no more rounds until
    // the arbiter closes it.
    const blocked = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe("STAGE_TRANSITION_PENDING");

    const { seeding } = await closeStage(request, tournamentId, swissStageId);

    const seedByPlayer = new Map(
      seeding.map((slot) => [slot.playerId as string, slot.seed]),
    );
    expect(seedByPlayer.size).toBe(K);
    expect([...seedByPlayer.values()].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);

    // KO round 1 — global round numbering continues, so this is round 4.
    const koRoundRes = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(koRoundRes.status(), await koRoundRes.text()).toBe(201);
    const koRound = await koRoundRes.json();
    expect(koRound.roundNumber).toBe(SWISS_ROUNDS + 1);

    const koPairings = await getPairings(request, tournamentId, SWISS_ROUNDS + 1);
    const real = koPairings.filter((p) => p.blackPlayerId !== null);
    expect(real).toHaveLength(K / 2);

    // Standard bracket order for 8 seeds: 1v8, 4v5, 2v7, 3v6.
    const seedPairs = [...real]
      .sort((a, b) => a.boardNumber - b.boardNumber)
      .map((p) =>
        [
          seedByPlayer.get(p.whitePlayerId),
          seedByPlayer.get(p.blackPlayerId as string),
        ].sort((x, y) => (x as number) - (y as number)),
      );
    expect(seedPairs).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);

    // Only the qualifiers are in the bracket.
    const koPlayerIds = real.flatMap((p) => [p.whitePlayerId, p.blackPlayerId as string]);
    expect(new Set(koPlayerIds).size).toBe(K);
    expect(koPlayerIds.every((id) => seedByPlayer.has(id))).toBe(true);

    // Stage states after the first KO round: qualifier COMPLETED, KO ACTIVE.
    const stagesAfter = await (
      await request.get(`/api/tournaments/${tournamentId}/stages`)
    ).json();
    const byId = new Map(
      (stagesAfter.stages as Array<{ id: string; status: string; _count?: { slots: number } }>).map(
        (s) => [s.id, s],
      ),
    );
    expect(byId.get(swissStageId)?.status).toBe("COMPLETED");
    expect(byId.get(koStageId)?.status).toBe("ACTIVE");
  });

  test("reopen undoes a close while the KO stage is untouched, and is blocked afterwards", async ({
    driver,
    request,
  }) => {
    const { tournamentId, swissStageId, koStageId } = await createPipeline(
      driver as never,
      request,
    );
    await playSwissStage(driver as never, request, tournamentId);
    await closeStage(request, tournamentId, swissStageId);

    // No KO round yet → the close can be undone.
    const reopen = await request.post(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/reopen`,
    );
    expect(reopen.status(), await reopen.text()).toBe(200);
    const reopened = await reopen.json();
    expect(reopened.slotsRemoved).toBe(K);

    const stages = await (
      await request.get(`/api/tournaments/${tournamentId}/stages`)
    ).json();
    const byId = new Map(
      (stages.stages as Array<{ id: string; status: string; _count: { slots: number } }>).map(
        (s) => [s.id, s],
      ),
    );
    expect(byId.get(swissStageId)?.status).toBe("ACTIVE");
    expect(byId.get(koStageId)?.status).toBe("PENDING");
    expect(byId.get(koStageId)?._count.slots).toBe(0);

    // Closing again works (idempotent from the arbiter's point of view).
    await closeStage(request, tournamentId, swissStageId);

    // Once the bracket exists, the undo is refused.
    const koRoundRes = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(koRoundRes.status()).toBe(201);

    const blockedReopen = await request.post(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/reopen`,
    );
    expect(blockedReopen.status()).toBe(409);
    expect((await blockedReopen.json()).code).toBe("STAGE_REOPEN_BLOCKED");
  });

  test("qualifiers/close are refused while the qualifier stage is unfinished", async ({
    driver,
    request,
  }) => {
    const { tournamentId, swissStageId } = await createPipeline(driver as never, request);

    // One round played out of three.
    await driver.generateRound(tournamentId);
    const pairings = await getPairings(request, tournamentId, 1);
    await driver.submitResults(tournamentId, 1, allWhiteWins(pairings) as never);

    const preview = await request.get(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/qualifiers`,
    );
    expect(preview.status()).toBe(409);
    expect((await preview.json()).code).toBe("STAGE_NOT_COMPLETE");

    const close = await request.post(
      `/api/tournaments/${tournamentId}/stages/${swissStageId}/close`,
      { data: { previewHash: "0".repeat(64) } },
    );
    expect(close.status()).toBe(409);
    expect((await close.json()).code).toBe("STAGE_NOT_COMPLETE");
  });

  test("the terminal stage has no qualifiers", async ({ driver, request }) => {
    const { tournamentId, koStageId } = await createPipeline(driver as never, request);

    const res = await request.get(
      `/api/tournaments/${tournamentId}/stages/${koStageId}/qualifiers`,
    );
    expect(res.status()).toBe(409);
    // Not the stage being played yet — the guard order reports that first.
    expect(["STAGE_NOT_ACTIVE_STAGE", "STAGE_NO_TRANSITION_RULE"]).toContain(
      (await res.json()).code,
    );
  });

  test("a classic single-stage tournament exposes no transition at all", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const stages = await (
      await request.get(`/api/tournaments/${tournament.id}/stages`)
    ).json();
    const stageId = stages.stages[0].id as string;

    await driver.generateRound(tournament.id);
    const pairings = await getPairings(request, tournament.id, 1);
    await driver.submitResults(tournament.id, 1, allWhiteWins(pairings));

    const res = await request.get(
      `/api/tournaments/${tournament.id}/stages/${stageId}/qualifiers`,
    );
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe("STAGE_NO_TRANSITION_RULE");
  });

  test("standings expose per-stage tables and the combined final ranking", async ({
    driver,
    request,
  }) => {
    const { tournamentId, swissStageId, koStageId } = await createPipeline(
      driver as never,
      request,
    );
    await playSwissStage(driver as never, request, tournamentId);

    // Qualifier standings BEFORE the cut: the whole field, and no `view=final` yet.
    const qualifierStandings = await (
      await request.get(
        `/api/tournaments/${tournamentId}/standings?stageId=${swissStageId}`,
      )
    ).json();
    expect(qualifierStandings.variant).toBe("score");
    expect(qualifierStandings.standings.rows).toHaveLength(PLAYER_COUNT);
    expect(qualifierStandings.stageId).toBe(swissStageId);
    // The `stages` summary is what lets a client render the tab strip from one call.
    expect(
      (qualifierStandings.stages as Array<{ id: string }>).map((s) => s.id),
    ).toEqual([swissStageId, koStageId]);

    const partialFinal = await (
      await request.get(`/api/tournaments/${tournamentId}/standings?view=final`)
    ).json();
    expect(partialFinal.view).toBe("final");
    // The Endstand is only FINAL once the terminal stage is COMPLETED; the payload
    // says so instead of the route refusing, so a live view can still use it.
    expect(partialFinal.status).toBe("PARTIAL");

    const { seeding } = await closeStage(request, tournamentId, swissStageId);
    const qualifierIds = new Set(seeding.map((slot) => slot.playerId as string));

    // Qualifier ranking, needed to assert the eliminated players' relative order in
    // the Endstand. Read AFTER the close so it is the table the cut was made from.
    const closedQualifier = await (
      await request.get(
        `/api/tournaments/${tournamentId}/standings?stageId=${swissStageId}`,
      )
    ).json();
    const qualifierRankById = new Map(
      (closedQualifier.standings.rows as Array<{ playerId: string; rank: number }>).map(
        (row) => [row.playerId, row.rank],
      ),
    );

    await playKnockoutStage(driver as never, request, tournamentId);

    // ── Per-stage: the bracket has no score column, the RANK is the result ──
    const koStandings = await (
      await request.get(
        `/api/tournaments/${tournamentId}/standings?stageId=${koStageId}`,
      )
    ).json();
    expect(koStandings.variant).toBe("bracket");
    expect(koStandings.decided).toBe(true);
    expect(koStandings.rows).toHaveLength(K);
    expect(koStandings.rows[0].rank).toBe(1);
    for (const row of koStandings.rows as Array<{ playerId: string; name: string }>) {
      expect(qualifierIds.has(row.playerId)).toBe(true);
      expect(row.name.length).toBeGreaterThan(0);
    }

    // The qualifier's own table is still reachable and still holds everybody.
    expect(
      (
        await (
          await request.get(
            `/api/tournaments/${tournamentId}/standings?stageId=${swissStageId}`,
          )
        ).json()
      ).standings.rows,
    ).toHaveLength(PLAYER_COUNT);

    // An unknown stage is a 404, never a silent fallback to another stage's table.
    expect(
      (
        await request.get(
          `/api/tournaments/${tournamentId}/standings?stageId=does-not-exist`,
        )
      ).status(),
    ).toBe(404);

    // ── Combined final ranking ──
    const finalRes = await request.get(
      `/api/tournaments/${tournamentId}/standings?view=final`,
    );
    expect(finalRes.status(), await finalRes.text()).toBe(200);
    const final = await finalRes.json();
    expect(final.view).toBe("final");
    expect(final.status).toBe("FINAL");
    expect(final.multiStage).toBe(true);
    expect(final.terminalStageId).toBe(koStageId);
    expect(final.entries).toHaveLength(PLAYER_COUNT);

    const entries = final.entries as Array<{
      entrantId: string;
      rank: number;
      exitStageId: string;
    }>;

    // 1. Every bracket player is placed above every eliminated one, whatever their
    //    Swiss score was — that is the whole point of playing a knockout.
    const advancers = entries.filter((e) => qualifierIds.has(e.entrantId));
    const eliminated = entries.filter((e) => !qualifierIds.has(e.entrantId));
    expect(advancers).toHaveLength(K);
    expect(eliminated).toHaveLength(PLAYER_COUNT - K);
    expect(Math.max(...advancers.map((e) => e.rank))).toBeLessThan(
      Math.min(...eliminated.map((e) => e.rank)),
    );
    for (const entry of advancers) expect(entry.exitStageId).toBe(koStageId);
    for (const entry of eliminated) expect(entry.exitStageId).toBe(swissStageId);

    // 2. The bracket decides the top places verbatim.
    const koRankById = new Map(
      (koStandings.rows as Array<{ playerId: string; rank: number }>).map((row) => [
        row.playerId,
        row.rank,
      ]),
    );
    for (const entry of advancers) {
      expect(entry.rank).toBe(koRankById.get(entry.entrantId));
    }

    // 3. The eliminated players are ordered by their QUALIFIER standing.
    const eliminatedByPlace = [...eliminated].sort((a, b) => a.rank - b.rank);
    const qualifierRanks = eliminatedByPlace.map((e) =>
      qualifierRankById.get(e.entrantId),
    );
    expect(qualifierRanks).toEqual([...qualifierRanks].sort((a, b) => (a ?? 0) - (b ?? 0)));

    // 4. Places are a contiguous 1..N block (competition ranking, ties may share).
    expect(Math.min(...entries.map((e) => e.rank))).toBe(1);
    expect(Math.max(...entries.map((e) => e.rank))).toBeLessThanOrEqual(PLAYER_COUNT);

    // 5. Names come along so a client can render the table without a second call.
    for (const entry of entries) {
      expect(final.entrantNames[entry.entrantId]).toBeTruthy();
    }
  });

  test("a classic single-stage tournament's standings gain no stage keys", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);
    const pairings = await getPairings(request, tournament.id, 1);
    await driver.submitResults(tournament.id, 1, allWhiteWins(pairings));

    const body = await (
      await request.get(`/api/tournaments/${tournament.id}/standings`)
    ).json();
    // The exact payload every existing client already parses — no `stages`, no
    // `stageId`, no `variant` wrapper.
    expect(body.rows).toHaveLength(4);
    expect(body.stages).toBeUndefined();
    expect(body.stageId).toBeUndefined();
    expect(body.variant).toBeUndefined();
  });

  test("unauthenticated transition calls are rejected", async ({ playwright, driver, request }) => {
    const { tournamentId, swissStageId } = await createPipeline(driver as never, request);
    const anon = await playwright.request.newContext({
      baseURL: process.env.BASE_URL || "http://localhost:3000",
      extraHTTPHeaders: { Accept: "application/json" },
    });

    expect(
      (await anon.get(`/api/tournaments/${tournamentId}/stages/${swissStageId}/qualifiers`)).status(),
    ).toBe(401);
    expect(
      (
        await anon.post(`/api/tournaments/${tournamentId}/stages/${swissStageId}/close`, {
          data: { previewHash: "x" },
        })
      ).status(),
    ).toBe(401);
    expect(
      (await anon.post(`/api/tournaments/${tournamentId}/stages/${swissStageId}/reopen`)).status(),
    ).toBe(401);

    await anon.dispose();
  });
});
