import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allDraws, allWhiteWins } from "../../../data/result-generators";
import type { PairingData } from "../../../drivers/tournament-driver";

/**
 * The two remaining cut-tie policies end-to-end (Phase 6 of
 * docs/plans/multi-stage-pipeline.md §Cut-tie semantics):
 *
 *  - **PLAYOFF** — an undecidable cut inserts a Stichkampf mini-stage between the
 *    two stages, which is then played and closed, and its winners join the real
 *    next stage's roster.
 *  - **ALL_ADVANCE** — the whole tied block advances, so the next stage's roster
 *    exceeds `k` and its bracket pads to the next power of two with byes to the
 *    top seeds.
 *
 * **How the tie is made deterministic.** Engineering an exact tie through the
 * pairing engine is not reliably reproducible (the existing stage-transition spec
 * therefore accepts both outcomes). A complete round-robin played out in ALL
 * DRAWS is: every entrant ends on the same score, and with the default individual
 * tiebreak chain (POINTS → BUCHHOLZ → SONNEBORN_BERGER) every tiebreak value is
 * equal too — Buchholz is the sum of the other n-1 entrants' identical scores and
 * Sonneborn-Berger is half of it. `calculateStandings` therefore gives every
 * entrant the same rank, which is exactly the "the ranking cannot separate them"
 * condition both policies key on. No both-outcomes branch is needed for the cut
 * itself; the only place a branch remains is the PLAYOFF's OWN cut, whose result
 * depends on how the engine happened to distribute colours inside the mini-stage.
 */

interface StageInfo {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: string;
  rounds: number;
  isPlayoff: boolean;
  parentStageId: string | null;
  transitionRule: { kind: string; k?: number; tieAtCut: string } | null;
  _count: { slots: number; roundsList: number };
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

/**
 * Round-robin stage 0 (all rounds created in one POST) → a second stage, with the
 * cut policy of the caller's choosing.
 */
async function createRrPipeline(
  driver: {
    createTournament: (b: unknown) => Promise<{ id: string }>;
    addPlayersBulk: (id: string, p: unknown) => Promise<unknown>;
  },
  request: APIRequestContext,
  opts: {
    playerCount: number;
    k: number;
    tieAtCut: "PLAYOFF" | "ALL_ADVANCE";
  },
) {
  const tournament = await driver.createTournament(
    new TournamentBuilder().roundRobin().withRounds(opts.playerCount - 1).build() as never,
  );

  const stages = await listStages(request, tournament.id);
  const rrStageId = stages[0].id;

  const patch = await request.patch(
    `/api/tournaments/${tournament.id}/stages/${rrStageId}`,
    {
      data: {
        transitionRule: {
          kind: "TOP_K",
          k: opts.k,
          seeding: "PRESERVE_RANK",
          tieAtCut: opts.tieAtCut,
        },
      },
    },
  );
  expect(patch.status(), await patch.text()).toBe(200);

  const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
    data: {
      name: "K.o.-Runde",
      rounds: 0,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      transitionRule: null,
    },
  });
  expect(koRes.status(), await koRes.text()).toBe(201);
  const koStageId = (await koRes.json()).id as string;

  await driver.addPlayersBulk(tournament.id, generatePlayers(opts.playerCount));

  return { tournamentId: tournament.id, rrStageId, koStageId };
}

/** Generate the whole round-robin cycle and draw every game. */
async function playAllDrawnRoundRobin(
  driver: { submitResults: (id: string, r: number, results: never) => Promise<unknown> },
  request: APIRequestContext,
  tournamentId: string,
): Promise<number> {
  const gen = await request.post(`/api/tournaments/${tournamentId}/rounds`);
  expect(gen.status(), await gen.text()).toBe(201);
  const rounds = (await gen.json()) as Array<{ roundNumber: number }>;

  for (const round of rounds) {
    const pairings = await getPairings(request, tournamentId, round.roundNumber);
    await driver.submitResults(
      tournamentId,
      round.roundNumber,
      allDraws(pairings) as never,
    );
  }
  return rounds.length;
}

test.describe("Cut-tie policy PLAYOFF — Stichkampf mini-stage", () => {
  const PLAYER_COUNT = 4;
  const K = 2;

  test("an undecidable cut inserts, plays and resolves a playoff", async ({
    driver,
    request,
  }) => {
    const { tournamentId, rrStageId, koStageId } = await createRrPipeline(
      driver as never,
      request,
      { playerCount: PLAYER_COUNT, k: K, tieAtCut: "PLAYOFF" },
    );
    const rrRounds = await playAllDrawnRoundRobin(driver as never, request, tournamentId);
    expect(rrRounds).toBe(PLAYER_COUNT - 1);

    // ── The cut is undecidable, so the preview proposes a Stichkampf ──
    const previewRes = await request.get(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/qualifiers`,
    );
    expect(previewRes.status(), await previewRes.text()).toBe(200);
    const preview = await previewRes.json();
    expect(preview.playoff).toBeTruthy();
    // Everybody drew everybody, so nobody is definite: all four play for both seats.
    expect(preview.playoff.tiedEntrantIds).toHaveLength(PLAYER_COUNT);
    expect(preview.playoff.disputedSeats).toBe(K);
    expect(preview.playoff.definiteQualifierIds).toEqual([]);
    expect(preview.playoff.expectedQualifierCount).toBe(K);
    // Four tied entrants → a single-cycle round-robin, not a bracket with a bye.
    expect(preview.playoff.pairingSystem).toBe("ROUND_ROBIN");
    // Nobody is on the eliminated side while they are still playing for the seat.
    expect(preview.eliminated).toEqual([]);

    // ── Close: the mini-stage is created between the two real stages ──
    const closeRes = await request.post(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/close`,
      { data: { previewHash: preview.previewHash } },
    );
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const closed = await closeRes.json();
    expect(closed.playoffInserted).toBe(true);
    const playoffStageId = closed.playoff.id as string;

    let stages = await listStages(request, tournamentId);
    expect(stages.map((s) => s.id)).toEqual([rrStageId, playoffStageId, koStageId]);
    expect(stages.map((s) => s.index)).toEqual([0, 1, 2]);
    const playoffStage = stages[1];
    expect(playoffStage).toMatchObject({
      isPlayoff: true,
      parentStageId: rrStageId,
      pairingSystem: "ROUND_ROBIN",
      status: "PENDING",
      // Berger length of a 4-entrant single cycle.
      rounds: 3,
    });
    expect(playoffStage._count.slots).toBe(PLAYER_COUNT);
    expect(playoffStage.transitionRule).toMatchObject({ kind: "TOP_K", k: K });
    // The qualifier is done; the KO stage holds no roster yet (nothing is definite).
    expect(stages[0].status).toBe("COMPLETED");
    expect(stages[2]._count.slots).toBe(0);

    // ── Reopening is still possible while the playoff is untouched ──
    const reopen = await request.post(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/reopen`,
    );
    expect(reopen.status(), await reopen.text()).toBe(200);
    expect((await reopen.json()).playoffRemoved).toBe(true);
    stages = await listStages(request, tournamentId);
    // The mini-stage is gone and the indexes are dense again.
    expect(stages.map((s) => s.id)).toEqual([rrStageId, koStageId]);
    expect(stages.map((s) => s.index)).toEqual([0, 1]);

    // Close again — deterministic, so the same playoff is proposed.
    const preview2 = await (
      await request.get(`/api/tournaments/${tournamentId}/stages/${rrStageId}/qualifiers`)
    ).json();
    const close2 = await request.post(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/close`,
      { data: { previewHash: preview2.previewHash } },
    );
    expect(close2.status(), await close2.text()).toBe(200);
    const playoffId2 = (await close2.json()).playoff.id as string;

    // ── Play the Stichkampf. Round numbering continues across the pipeline. ──
    const playoffGen = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(playoffGen.status(), await playoffGen.text()).toBe(201);
    const playoffRounds = (await playoffGen.json()) as Array<{ roundNumber: number }>;
    expect(playoffRounds.map((r) => r.roundNumber)).toEqual([
      rrRounds + 1,
      rrRounds + 2,
      rrRounds + 3,
    ]);

    // Only the tied entrants play in the playoff.
    const playoffPlayerIds = new Set<string>();
    for (const round of playoffRounds) {
      const pairings = await getPairings(request, tournamentId, round.roundNumber);
      for (const p of pairings) {
        playoffPlayerIds.add(p.whitePlayerId);
        if (p.blackPlayerId) playoffPlayerIds.add(p.blackPlayerId);
      }
      await driver.submitResults(
        tournamentId,
        round.roundNumber,
        allWhiteWins(pairings) as never,
      );
    }
    expect(playoffPlayerIds.size).toBe(PLAYER_COUNT);

    // Once played out, the playoff owes its own transition.
    const blocked = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe("STAGE_TRANSITION_PENDING");

    // Reopening the qualifier is refused now — the Stichkampf has been played.
    const blockedReopen = await request.post(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/reopen`,
    );
    expect(blockedReopen.status()).toBe(409);
    expect((await blockedReopen.json()).code).toBe("STAGE_REOPEN_BLOCKED");

    // ── Close the playoff: its top K join the KO roster ──
    // A 4-player mini round-robin can itself end level at the 2/3 boundary; the
    // documented manual-override path then applies, exactly as in
    // stage-transition.spec.ts. Both branches assert the same end state.
    const playoffPreviewRes = await request.get(
      `/api/tournaments/${tournamentId}/stages/${playoffId2}/qualifiers`,
    );
    const playoffPreview = await playoffPreviewRes.json();
    let playoffClose;
    if (playoffPreviewRes.status() === 200) {
      expect(playoffPreview.qualified).toHaveLength(K);
      playoffClose = await request.post(
        `/api/tournaments/${tournamentId}/stages/${playoffId2}/close`,
        { data: { previewHash: playoffPreview.previewHash } },
      );
    } else {
      expect(playoffPreviewRes.status()).toBe(409);
      expect(playoffPreview.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
      const rankedIds = (playoffPreview.ranking as Array<{ playerId: string }>).map(
        (r) => r.playerId,
      );
      playoffClose = await request.post(
        `/api/tournaments/${tournamentId}/stages/${playoffId2}/close`,
        {
          data: {
            previewHash: playoffPreview.details.previewHash,
            confirmedQualifierIds: rankedIds.slice(0, K),
          },
        },
      );
    }
    expect(playoffClose.status(), await playoffClose.text()).toBe(200);
    const playoffClosed = await playoffClose.json();
    expect(playoffClosed.slotsCreated).toBe(K);

    stages = await listStages(request, tournamentId);
    expect(stages[1].status).toBe("COMPLETED");
    // The final KO roster is exactly the playoff's winners (nobody was definite),
    // seeded 1..K.
    expect(stages[2]._count.slots).toBe(K);
    expect(
      (playoffClosed.seeding as Array<{ seed: number }>).map((s) => s.seed),
    ).toEqual([1, 2]);

    // ── The bracket opens with exactly those K entrants ──
    const koRound = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(koRound.status(), await koRound.text()).toBe(201);
    const koRoundNumber = (await koRound.json()).roundNumber as number;
    const koPairings = await getPairings(request, tournamentId, koRoundNumber);
    const koReal = koPairings.filter((p) => p.blackPlayerId !== null);
    expect(koReal).toHaveLength(1);
  });
});

test.describe("Cut-tie policy ALL_ADVANCE — adaptive bracket", () => {
  const PLAYER_COUNT = 10;
  const K = 8;

  test("the whole tied block advances and the bracket pads with byes to the top seeds", async ({
    driver,
    request,
  }) => {
    const { tournamentId, rrStageId, koStageId } = await createRrPipeline(
      driver as never,
      request,
      { playerCount: PLAYER_COUNT, k: K, tieAtCut: "ALL_ADVANCE" },
    );
    await playAllDrawnRoundRobin(driver as never, request, tournamentId);

    // ── Everybody is tied, so ALL_ADVANCE widens the roster past k ──
    const previewRes = await request.get(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/qualifiers`,
    );
    expect(previewRes.status(), await previewRes.text()).toBe(200);
    const preview = await previewRes.json();
    expect(preview.playoff).toBeUndefined();
    expect(preview.k).toBe(PLAYER_COUNT);
    expect(preview.qualified).toHaveLength(PLAYER_COUNT);
    expect(preview.eliminated).toEqual([]);
    expect(preview.tiesAtCut).toHaveLength(1);
    expect(preview.tiesAtCut[0].eliminatedEntrantIds).toEqual([]);
    expect(preview.nextStageSeeding.map((s: { seed: number }) => s.seed)).toEqual(
      Array.from({ length: PLAYER_COUNT }, (_, i) => i + 1),
    );

    const closeRes = await request.post(
      `/api/tournaments/${tournamentId}/stages/${rrStageId}/close`,
      { data: { previewHash: preview.previewHash } },
    );
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const seeding = (await closeRes.json()).seeding as Array<{
      seed: number;
      playerId: string;
    }>;
    expect(seeding).toHaveLength(PLAYER_COUNT);
    const playerBySeed = new Map(seeding.map((s) => [s.seed, s.playerId]));

    const stages = await listStages(request, tournamentId);
    expect(stages.find((s) => s.id === koStageId)!._count.slots).toBe(PLAYER_COUNT);

    // ── The bracket pads 10 → 16: six byes, and they go to the top six seeds ──
    const koRoundRes = await request.post(`/api/tournaments/${tournamentId}/rounds`);
    expect(koRoundRes.status(), await koRoundRes.text()).toBe(201);
    const koRoundNumber = (await koRoundRes.json()).roundNumber as number;

    const koPairings = await getPairings(request, tournamentId, koRoundNumber);
    const byes = koPairings.filter((p) => p.blackPlayerId === null);
    const real = koPairings.filter((p) => p.blackPlayerId !== null);
    // 16 slots → 8 pairs; the six phantom slots each pair with one of the top six
    // seeds, so those advance for free and only seeds 7–10 actually play.
    expect(byes).toHaveLength(6);
    expect(real).toHaveLength(2);

    const byeSeeds = byes
      .map((p) => [...playerBySeed.entries()].find(([, id]) => id === p.whitePlayerId)![0])
      .sort((a, b) => a - b);
    expect(byeSeeds).toEqual([1, 2, 3, 4, 5, 6]);

    const playingSeeds = real
      .flatMap((p) => [p.whitePlayerId, p.blackPlayerId as string])
      .map((id) => [...playerBySeed.entries()].find(([, pid]) => pid === id)![0])
      .sort((a, b) => a - b);
    expect(playingSeeds).toEqual([7, 8, 9, 10]);

    // Every qualifier is in the bracket — nothing was truncated to reach a power
    // of two.
    const inBracket = new Set([
      ...byes.map((p) => p.whitePlayerId),
      ...real.flatMap((p) => [p.whitePlayerId, p.blackPlayerId as string]),
    ]);
    expect(inBracket.size).toBe(PLAYER_COUNT);
  });
});
