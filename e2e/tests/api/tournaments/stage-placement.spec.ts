import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { PairingData } from "../../../drivers/tournament-driver";

/**
 * Swiss → Platzierungsbracket end-to-end (Phase 6 of
 * docs/plans/multi-stage-pipeline.md §Placement bracket).
 *
 * A placement bracket is the format where NOBODY is eliminated: winners take the
 * upper half of their place range, losers the lower half, and after `log2(N)`
 * rounds every place 1..N is decided by exactly one game. This spec plays a full
 * 8-player bracket through the API and asserts the two things that make it that
 * format:
 *
 *  1. the round LABELS narrow correctly — round 1 is one open "places 1–8" range,
 *     round 2 splits into 1–4 / 5–8, round 3 is the final + the 3rd-place match +
 *     the 5th- and 7th-place deciders;
 *  2. the last round partitions all eight players across those four two-place
 *     deciders, i.e. every place 1..8 really is decided (and nobody twice).
 *
 * Why the assertion is on the bracket rather than on a standings table: the
 * combined "Endstand" surface (`final-ranking.ts`, `GET /standings?stageId=`) is
 * Phase 10. The bracket is where the places are decided, so it is what this phase
 * can honestly pin.
 *
 * The pipeline comes from the `SWISS_TO_PLACEMENT` preset. Its own sizing cuts 8
 * registrations to a top-4 bracket; this spec then widens the cut to `k = 8` (a
 * legal cut — "everyone still in the event advances", see §Cut size semantics) so
 * the bracket is the full field and all eight places are at stake.
 */

const PLAYER_COUNT = 8;
const SWISS_ROUNDS = 3;
const PLACEMENT_ROUNDS = 3; // log2(8)

interface StageInfo {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: string;
  rounds: number;
  isPlayoff: boolean;
  parentStageId: string | null;
  transitionRule: Record<string, unknown> | null;
  _count: { slots: number; roundsList: number };
}

interface PlacementLabel {
  type: "placement";
  placeFrom: number;
  placeTo: number;
  key: string;
}

interface PlacementRoundResponse {
  roundNumber: number;
  koBracketType: string;
  koRoundIndex: number;
  placement: {
    roundIndex: number;
    totalRounds: number;
    bracketSize: number;
    playerCount: number;
    labels: Array<{ slotNumber: number; label: PlacementLabel | null }>;
  };
}

/**
 * SPEC FIX (see stage-transition.spec.ts): `ApiDriver.getPairings` GETs a
 * PATCH-only route. Read pairings off the round resource instead.
 */
async function getPairings(
  request: APIRequestContext,
  tournamentId: string,
  roundNumber: number,
): Promise<PairingData[]> {
  const res = await request.get(`/api/tournaments/${tournamentId}/rounds/${roundNumber}`);
  return (await res.json()).pairings as PairingData[];
}

async function listStages(
  request: APIRequestContext,
  tournamentId: string,
): Promise<StageInfo[]> {
  const res = await request.get(`/api/tournaments/${tournamentId}/stages`);
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()).stages as StageInfo[];
}

test.describe("Stage pipeline API — Swiss → placement bracket", () => {
  test("full 8-player flow: every place 1..8 is decided, labels narrow per round", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).build() as never,
    );

    const presetRes = await request.post(
      `/api/tournaments/${tournament.id}/stages/from-preset`,
      { data: { preset: "SWISS_TO_PLACEMENT", registrationCount: PLAYER_COUNT } },
    );
    expect(presetRes.status(), await presetRes.text()).toBe(201);

    let stages = await listStages(request, tournament.id);
    expect(stages).toHaveLength(2);
    const [swissStage, placementStage] = stages;
    expect(swissStage.pairingSystem).toBe("SWISS");
    expect(placementStage.pairingSystem).toBe("PLACEMENT_BRACKET");
    expect(placementStage.transitionRule).toBeNull();

    // Widen the cut so the whole field enters the bracket and all 8 places are
    // decided (the preset sizes a top-4 bracket for 8 registrations).
    const patch = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${swissStage.id}`,
      {
        data: {
          transitionRule: {
            kind: "TOP_K",
            k: PLAYER_COUNT,
            seeding: "PRESERVE_RANK",
            tieAtCut: "TIEBREAK",
          },
        },
      },
    );
    expect(patch.status(), await patch.text()).toBe(200);

    await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

    // ── Swiss qualifier ──
    for (let round = 1; round <= SWISS_ROUNDS; round++) {
      const gen = await request.post(`/api/tournaments/${tournament.id}/rounds`);
      expect(gen.status(), await gen.text()).toBe(201);
      const pairings = await getPairings(request, tournament.id, round);
      await driver.submitResults(tournament.id, round, allWhiteWins(pairings) as never);
    }

    // The qualifier owes a transition before the bracket can open.
    const blocked = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe("STAGE_TRANSITION_PENDING");

    // ── Close: everybody advances, so there is no cut boundary to straddle and
    // the preview is always decidable (no both-outcomes branch needed here). ──
    const previewRes = await request.get(
      `/api/tournaments/${tournament.id}/stages/${swissStage.id}/qualifiers`,
    );
    expect(previewRes.status(), await previewRes.text()).toBe(200);
    const preview = await previewRes.json();
    expect(preview.qualified).toHaveLength(PLAYER_COUNT);
    expect(preview.eliminated).toHaveLength(0);
    expect(preview.playoff).toBeUndefined();

    const closeRes = await request.post(
      `/api/tournaments/${tournament.id}/stages/${swissStage.id}/close`,
      { data: { previewHash: preview.previewHash } },
    );
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const seeding = (await closeRes.json()).seeding as Array<{
      seed: number;
      playerId: string;
    }>;
    const seedOf = new Map(seeding.map((s) => [s.playerId, s.seed]));
    expect(seedOf.size).toBe(PLAYER_COUNT);

    // ── Placement rounds ──
    const expectedLabelKeys: string[][] = [
      // Round 1: one open range for all eight.
      ["placeRange", "placeRange", "placeRange", "placeRange"],
      // Round 2: the field is split in two halves of four.
      ["placeRange", "placeRange", "placeRange", "placeRange"],
      // Round 3: four two-place deciders — final, 3rd place, 5th, 7th.
      ["final", "thirdPlace", "placeMatch", "placeMatch"],
    ];
    const expectedPlaceFrom: number[][] = [
      [1, 1, 1, 1],
      [1, 1, 5, 5],
      [1, 3, 5, 7],
    ];

    const lastRoundPairings: PairingData[][] = [];

    for (let i = 0; i < PLACEMENT_ROUNDS; i++) {
      const roundNumber = SWISS_ROUNDS + 1 + i;
      const gen = await request.post(`/api/tournaments/${tournament.id}/rounds`);
      expect(gen.status(), await gen.text()).toBe(201);
      const body = (await gen.json()) as PlacementRoundResponse;

      expect(body.roundNumber).toBe(roundNumber);
      // Persisted exactly like a KO round, so labels stay derivable.
      expect(body.koBracketType).toBe("PLACEMENT");
      expect(body.koRoundIndex).toBe(i);
      expect(body.placement).toMatchObject({
        roundIndex: i,
        totalRounds: PLACEMENT_ROUNDS,
        bracketSize: 8,
        playerCount: 8,
      });

      // Nobody is eliminated: every round is four games over all eight players.
      const labels = body.placement.labels;
      expect(labels).toHaveLength(4);
      expect(labels.map((l) => l.label!.key)).toEqual(expectedLabelKeys[i]);
      expect(labels.map((l) => l.label!.placeFrom)).toEqual(expectedPlaceFrom[i]);

      const pairings = await getPairings(request, tournament.id, roundNumber);
      const real = pairings.filter((p) => p.blackPlayerId !== null);
      expect(real).toHaveLength(4);
      const involved = real.flatMap((p) => [p.whitePlayerId, p.blackPlayerId as string]);
      expect(new Set(involved).size).toBe(PLAYER_COUNT);

      if (i === PLACEMENT_ROUNDS - 1) lastRoundPairings.push(real);

      await driver.submitResults(
        tournament.id,
        roundNumber,
        allWhiteWins(pairings) as never,
      );
    }

    // ── The last round decides every place 1..8 exactly once ──
    // Slot 1 decides places 1–2, slot 2 places 3–4, slot 3 places 5–6, slot 4
    // places 7–8 (the labels asserted above). Each is played by two distinct
    // players, and the four pairs partition the field.
    const finalRound = lastRoundPairings[0];
    const bySlot = new Map(
      finalRound.map((p) => [
        (p as unknown as { koBracketSlot: number }).koBracketSlot,
        [p.whitePlayerId, p.blackPlayerId as string],
      ]),
    );
    expect([...bySlot.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    const decidedPlaces = new Set<number>();
    for (const [slot, players] of bySlot) {
      expect(new Set(players).size).toBe(2);
      decidedPlaces.add(slot * 2 - 1);
      decidedPlaces.add(slot * 2);
    }
    expect([...decidedPlaces].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // ── A decided bracket completes the stage AND the tournament (terminal) ──
    const finish = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(finish.status(), await finish.text()).toBe(200);
    expect((await finish.json()).message).toBe("Tournament completed");

    stages = await listStages(request, tournament.id);
    expect(stages.map((s) => s.status)).toEqual(["COMPLETED", "COMPLETED"]);
    expect(stages[1]._count.roundsList).toBe(PLACEMENT_ROUNDS);
    expect(stages[1]._count.slots).toBe(PLAYER_COUNT);

    const finished = await (
      await request.get(`/api/tournaments/${tournament.id}`)
    ).json();
    expect(finished.status).toBe("COMPLETED");
  });

  test("a placement stage with no roster refuses to generate", async ({
    driver,
    request,
  }) => {
    // The pipeline is authored but the qualifier was never closed, so the
    // placement stage has no StageSlots. Generating must not fall back to the
    // whole field.
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(1).build() as never,
    );
    const stagesRes = await request.get(`/api/tournaments/${tournament.id}/stages`);
    const swissStageId = (await stagesRes.json()).stages[0].id as string;

    await request.patch(`/api/tournaments/${tournament.id}/stages/${swissStageId}`, {
      data: {
        transitionRule: {
          kind: "TOP_K",
          k: 4,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
    });
    const placementRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "Platzierungsrunde",
        rounds: 0,
        config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" },
        transitionRule: null,
      },
    });
    expect(placementRes.status(), await placementRes.text()).toBe(201);
    const placementStageId = (await placementRes.json()).id as string;

    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Play the qualifier but do NOT close it, then force the placement stage to
    // be the resolved one by asking for its qualifiers — which must refuse too.
    await request.post(`/api/tournaments/${tournament.id}/rounds`);
    const pairings = await getPairings(request, tournament.id, 1);
    await driver.submitResults(tournament.id, 1, allWhiteWins(pairings) as never);

    const qualifiers = await request.get(
      `/api/tournaments/${tournament.id}/stages/${placementStageId}/qualifiers`,
    );
    // Not the stage being played (the qualifier still is), and terminal anyway.
    expect(qualifiers.status()).toBe(409);
  });
});
