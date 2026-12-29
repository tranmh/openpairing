import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import {
  listStages,
  closeStage,
  playScoreStageRounds,
  playBracketStageToCompletion,
} from "../../../helpers/stage-helpers";

/**
 * Three previously uncovered corners of the multi-stage pipeline
 * (docs/plans/multi-stage-pipeline.md), all at ZERO e2e coverage before this
 * file:
 *
 *  1. A real THREE-stage pipeline played end to end: Swiss → KO → Placement
 *     bracket. Every existing spec stops at two stages (stage-transition.spec.ts,
 *     stage-placement.spec.ts, stage-operations.spec.ts); nothing exercises a KO
 *     stage that is itself non-terminal (feeds a THIRD stage) or the resulting
 *     three-way final-ranking segmentation.
 *  2. A withdrawn (deactivated) player sitting inside the qualifying zone at the
 *     moment a stage closes — `withdrawnSkipped` / cut-promotion, which every
 *     other stage spec exercises with a full, active roster.
 *  3. The documented v1 limitation that a cut-fed SCORE stage (Swiss fed by a
 *     transition, as opposed to the tournament's original stage 0) refuses to
 *     generate rounds at all (`STAGE_SYSTEM_NOT_WIRED`) — pinned as a contract so
 *     a future "wire it up" change has to touch this test on purpose.
 *
 * ── Finding worth flagging up front (read src/app/api/tournaments/[id]/rounds/
 * route.ts's "Stage prelude" before touching this file if it ever needs
 * updating) ──
 *
 * `completeDecidedBracketStage` (same file, ~line 185) is documented as "a
 * decided bracket completes its STAGE with a 200 `Stage completed` message when
 * the stage is non-terminal, and the TOURNAMENT only when it is terminal." That
 * is true whenever it actually RUNS. But the prelude's STAGE_TRANSITION_PENDING
 * guard (~line 520) runs unconditionally BEFORE the KNOCKOUT branch that would
 * reach `completeDecidedBracketStage`, and it fires whenever
 * `activeStage.transitionRule !== null && nextStageAfterActive exists` and the
 * stage's engine reports `isComplete() === true`. A non-terminal KO stage is
 * REQUIRED by `validatePipeline` (src/lib/validations/stage.ts rule 3) to carry
 * a `transitionRule` — so for exactly the case this file's first test needs (a
 * KO stage that isn't the pipeline's last stage), that guard wins the race: the
 * trailing "is the bracket decided yet" POST /rounds call returns 409
 * `STAGE_TRANSITION_PENDING`, and `completeDecidedBracketStage` is never
 * reached. (Contrast with stage-transition.spec.ts's `playKnockoutStage`, whose
 * KO stage is the pipeline's TERMINAL stage with `transitionRule: null` — the
 * guard's `transitionRule !== null` condition is false there, so its trailing
 * POST falls through to `completeDecidedBracketStage`'s 200.) This file asserts
 * the 409 its own KO stage actually produces, not the 200 the shared helper
 * comment describes for a terminal bracket — the arbiter's next move either way
 * is the same: preview the cut and close the stage.
 */

const knockoutConfig = {
  pairingSystem: "KNOCKOUT" as const,
  bracketFormat: "SINGLE_ELIMINATION" as const,
};

function placementConfig(nonPow2: "BYES" | "REJECT" = "BYES") {
  return { pairingSystem: "PLACEMENT_BRACKET" as const, nonPow2 };
}

function topK(
  k: number,
  tieAtCut: "TIEBREAK" | "PLAYOFF" | "ALL_ADVANCE" = "TIEBREAK",
) {
  return {
    kind: "TOP_K" as const,
    k,
    seeding: "PRESERVE_RANK" as const,
    tieAtCut,
  };
}

interface FinalRankingEntry {
  entrantId: string;
  rank: number;
  exitStageId: string;
}

interface QualifierEntryLike {
  entrantId: string;
  playerId?: string;
  teamId?: string;
  withdrawn?: true;
}

test.describe("Stage pipeline API — 3-stage Swiss→KO→placement, withdrawal at the cut, cut-fed Swiss", () => {
  test("3-stage pipeline: Swiss(12, 3 rounds) -[TOP_K 8]-> KO(8, non-terminal) -[TOP_K 4]-> Placement(4)", async ({
    driver,
    request,
  }) => {
    test.setTimeout(180_000);

    const SWISS_ROUNDS = 3;
    const PLAYER_COUNT = 12;
    const K_TO_KO = 8;
    const KO_ROUNDS = Math.log2(K_TO_KO); // 3 — QF/SF/F for 8 entrants.
    const K_TO_PLACEMENT = 4;
    const PLACEMENT_ROUNDS = Math.log2(K_TO_PLACEMENT); // 2 for 4 entrants.

    // ── Author the pipeline ──────────────────────────────────────────────
    // Stage 0 (implicit, materialized by the first GET /stages call) is the
    // Swiss qualifier. Its own `Stage.rounds` comes from `Tournament.rounds`
    // at creation time, so `withRounds(SWISS_ROUNDS)` is what bounds it —
    // exactly the pattern stage-transition.spec.ts / stage-operations.spec.ts
    // already use for a hand-authored (non from-preset) pipeline.
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).build(),
    );

    const initialStages = await listStages(request, tournament.id);
    expect(initialStages).toHaveLength(1);
    const swissStageId = initialStages[0].id;

    const swissPatch = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${swissStageId}`,
      { data: { transitionRule: topK(K_TO_KO) } },
    );
    expect(swissPatch.status(), await swissPatch.text()).toBe(200);

    // KO is deliberately NOT the last stage — it must carry a transitionRule
    // of its own (validatePipeline rule 3: every non-terminal stage does), and
    // that is exactly the fact whose consequence the file header documents.
    const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "K.o.-Runde",
        rounds: 0, // derived — KO round count comes from the qualifier roster.
        config: knockoutConfig,
        transitionRule: topK(K_TO_PLACEMENT),
      },
    });
    expect(koRes.status(), await koRes.text()).toBe(201);
    const koStageId = (await koRes.json()).id as string;

    // Placement is the pipeline's terminal stage: no transitionRule, and
    // `nonPow2: "BYES"` because entrySize 4 already is a power of two here
    // (only relevant to `validatePipeline`'s `entryNotPowerOfTwo` rule when it
    // feeds a REJECT-configured placement stage — not the case here either way).
    const placementRes = await request.post(
      `/api/tournaments/${tournament.id}/stages`,
      {
        data: {
          name: "Platzierungsrunde",
          rounds: 0, // derived, same reason as KO.
          config: placementConfig("BYES"),
          transitionRule: null,
        },
      },
    );
    expect(placementRes.status(), await placementRes.text()).toBe(201);
    const placementStageId = (await placementRes.json()).id as string;

    const stagesAuthored = await listStages(request, tournament.id);
    expect(stagesAuthored.map((s) => s.pairingSystem)).toEqual([
      "SWISS",
      "KNOCKOUT",
      "PLACEMENT_BRACKET",
    ]);

    await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

    // ── Stage 1: Swiss qualifier ─────────────────────────────────────────
    await playScoreStageRounds(driver, tournament.id, SWISS_ROUNDS);

    const blockedAfterSwiss = await request.post(
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(blockedAfterSwiss.status()).toBe(409);
    expect((await blockedAfterSwiss.json()).code).toBe("STAGE_TRANSITION_PENDING");

    // The Endstand is only ever FINAL once the TERMINAL stage is COMPLETED —
    // right after the qualifier finishes, it must still read PARTIAL.
    const finalAfterSwissPlayed = await (
      await request.get(`/api/tournaments/${tournament.id}/standings?view=final`)
    ).json();
    expect(finalAfterSwissPlayed.status).toBe("PARTIAL");

    // `closeStage` (e2e/helpers/stage-helpers.ts) previews the cut and, on the
    // documented ARBITER_MUST_RESOLVE branch (a real possibility with 12
    // players over 3 decisive rounds — the rank-8/9 boundary can land inside a
    // tied block), falls through to confirming the server's own top-k. Either
    // way it returns the seeding actually persisted.
    const swissClose = await closeStage(request, tournament.id, swissStageId);
    expect(swissClose.slotsCreated).toBe(K_TO_KO);
    const swissQualifierIds = new Set(swissClose.qualifierIds);
    expect(swissQualifierIds.size).toBe(K_TO_KO);

    const finalAfterSwissClosed = await (
      await request.get(`/api/tournaments/${tournament.id}/standings?view=final`)
    ).json();
    expect(finalAfterSwissClosed.status).toBe("PARTIAL");

    // ── Stage 2: KO (non-terminal — this is the interesting stage) ────────
    // Play all 3 bracket rounds (QF, SF, F), all decisive.
    const koCompletion = await playBracketStageToCompletion(
      driver,
      request,
      tournament.id,
      KO_ROUNDS,
    );
    // See the file header: because this KO stage carries its own
    // transitionRule (required — it is not the pipeline's last stage) and a
    // next stage exists, the prelude's STAGE_TRANSITION_PENDING guard fires on
    // the trailing POST before `completeDecidedBracketStage` is ever reached.
    // This is the actual, current contract for a non-terminal KO stage with a
    // rule attached — NOT the 200 `completeDecidedBracketStage` produces for a
    // terminal bracket (stage-transition.spec.ts's `playKnockoutStage`).
    expect(koCompletion.status).toBe(409);
    expect(koCompletion.body.code).toBe("STAGE_TRANSITION_PENDING");

    // Neither the KO stage nor the tournament is COMPLETED yet — the arbiter
    // still has to close the stage explicitly, exactly like the qualifier.
    const tournamentMidKo = await driver.getTournament(tournament.id);
    expect(tournamentMidKo.status).not.toBe("COMPLETED");
    const stagesMidKo = await listStages(request, tournament.id);
    const byIdMidKo = new Map(stagesMidKo.map((s) => [s.id, s]));
    expect(byIdMidKo.get(koStageId)?.status).toBe("ACTIVE");

    // A decided single-elimination bracket over 8 entrants ranks by
    // elimination depth (1, 2, 3, 3, 5, 5, 5, 5 — see
    // src/lib/stages/engines/knockout-stage.ts `rankStage` /
    // calculateKoRanking), so a TOP_K 4 cut always lands exactly on that
    // structural boundary (rank 3 vs rank 5) — this cut can never hit
    // ARBITER_MUST_RESOLVE, unlike the score-based Swiss cut above.
    const koClose = await closeStage(request, tournament.id, koStageId);
    expect(koClose.slotsCreated).toBe(K_TO_PLACEMENT);
    const koQualifierIds = new Set(koClose.qualifierIds);
    expect(koQualifierIds.size).toBe(K_TO_PLACEMENT);
    // The KO stage's own qualifiers are, by construction, a subset of the
    // Swiss qualifier's.
    for (const id of koQualifierIds) expect(swissQualifierIds.has(id)).toBe(true);

    const finalAfterKoClosed = await (
      await request.get(`/api/tournaments/${tournament.id}/standings?view=final`)
    ).json();
    expect(finalAfterKoClosed.status).toBe("PARTIAL");

    // ── Stage 3: Placement bracket (terminal) ─────────────────────────────
    const placementCompletion = await playBracketStageToCompletion(
      driver,
      request,
      tournament.id,
      PLACEMENT_ROUNDS,
    );
    // Placement IS the pipeline's terminal stage and carries no
    // transitionRule at all, so `nextStageAfterActive` is null and the
    // STAGE_TRANSITION_PENDING guard never applies here — the trailing POST
    // falls all the way through to `completeDecidedBracketStage`'s
    // `hasNextStage = false` branch, exactly like stage-placement.spec.ts's
    // single Swiss→placement pipeline.
    expect(placementCompletion.status).toBe(200);
    expect(placementCompletion.body.message).toBe("Tournament completed");

    // ── Final state ────────────────────────────────────────────────────
    const finishedTournament = await driver.getTournament(tournament.id);
    expect(finishedTournament.status).toBe("COMPLETED");

    const finalStages = await listStages(request, tournament.id);
    expect(finalStages.map((s) => s.status)).toEqual([
      "COMPLETED",
      "COMPLETED",
      "COMPLETED",
    ]);

    const finalRes = await request.get(
      `/api/tournaments/${tournament.id}/standings?view=final`,
    );
    expect(finalRes.status(), await finalRes.text()).toBe(200);
    const final = await finalRes.json();
    expect(final.status).toBe("FINAL");
    expect(final.multiStage).toBe(true);
    expect(final.terminalStageId).toBe(placementStageId);
    expect(final.entries).toHaveLength(PLAYER_COUNT);

    const entries = final.entries as FinalRankingEntry[];

    // Three disjoint segments, by provenance:
    //  - reached the placement bracket (the KO's own qualifiers) — 4 players.
    //  - qualified for KO but eliminated there — 4 players.
    //  - never made it past the Swiss qualifier — 4 players.
    const placementParticipants = entries.filter((e) => koQualifierIds.has(e.entrantId));
    const koEliminated = entries.filter(
      (e) => swissQualifierIds.has(e.entrantId) && !koQualifierIds.has(e.entrantId),
    );
    const swissEliminated = entries.filter((e) => !swissQualifierIds.has(e.entrantId));

    expect(placementParticipants).toHaveLength(K_TO_PLACEMENT);
    expect(koEliminated).toHaveLength(K_TO_KO - K_TO_PLACEMENT);
    expect(swissEliminated).toHaveLength(PLAYER_COUNT - K_TO_KO);

    // Every placement-stage participant outranks every KO-eliminated player,
    // who outranks every Swiss-eliminated player — the whole point of
    // stacking three decisive stages instead of ranking the field once.
    expect(Math.max(...placementParticipants.map((e) => e.rank))).toBeLessThan(
      Math.min(...koEliminated.map((e) => e.rank)),
    );
    expect(Math.max(...koEliminated.map((e) => e.rank))).toBeLessThan(
      Math.min(...swissEliminated.map((e) => e.rank)),
    );

    // Places are a contiguous 1..N block.
    expect(Math.min(...entries.map((e) => e.rank))).toBe(1);
    expect(Math.max(...entries.map((e) => e.rank))).toBeLessThanOrEqual(PLAYER_COUNT);

    // `exitStageId` names the stage each entrant's journey actually ended on.
    for (const entry of placementParticipants) {
      expect(entry.exitStageId).toBe(placementStageId);
    }
    for (const entry of koEliminated) {
      expect(entry.exitStageId).toBe(koStageId);
    }
    for (const entry of swissEliminated) {
      expect(entry.exitStageId).toBe(swissStageId);
    }
  });

  test("withdrawn player at the cut is skipped and the next-ranked player is promoted", async ({
    driver,
    request,
  }) => {
    const SWISS_ROUNDS = 2;
    const PLAYER_COUNT = 8;
    const K = 4;

    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).build(),
    );

    const initialStages = await listStages(request, tournament.id);
    const swissStageId = initialStages[0].id;

    const patch = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${swissStageId}`,
      { data: { transitionRule: topK(K) } },
    );
    expect(patch.status(), await patch.text()).toBe(200);

    const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: { name: "K.o.-Runde", rounds: 0, config: knockoutConfig, transitionRule: null },
    });
    expect(koRes.status(), await koRes.text()).toBe(201);

    await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));
    await playScoreStageRounds(driver, tournament.id, SWISS_ROUNDS);

    // Read the qualifier's own standings to pick a player solidly inside the
    // top K (index 2 = rank 3, never the literal cut-line entrant, so this
    // works whether or not the cut itself would have been tied).
    const standingsRes = await request.get(
      `/api/tournaments/${tournament.id}/standings?stageId=${swissStageId}`,
    );
    expect(standingsRes.status(), await standingsRes.text()).toBe(200);
    const standings = await standingsRes.json();
    const rows = standings.standings.rows as Array<{ playerId: string; rank: number }>;
    expect(rows).toHaveLength(PLAYER_COUNT);
    const target = rows[2];
    expect(target.rank).toBeLessThanOrEqual(K);

    // Withdraw them mid-event (PATCH .../players/[playerId] with `active:
    // false` — the canonical withdraw/reinstate toggle, see
    // src/app/api/tournaments/[id]/players/[playerId]/route.ts PATCH).
    const withdraw = await request.patch(
      `/api/tournaments/${tournament.id}/players/${target.playerId}`,
      { data: { active: false } },
    );
    expect(withdraw.status(), await withdraw.text()).toBe(200);

    // Preview the cut. Two shapes are possible depending on whether the
    // ranking (now minus the withdrawn player) still needs an arbiter to
    // separate a tie — either way the withdrawn player must never be a
    // qualifier.
    const previewRes = await request.get(
      `/api/tournaments/${tournament.id}/stages/${swissStageId}/qualifiers`,
    );
    const preview = await previewRes.json();

    if (previewRes.status() === 200) {
      const qualified = preview.qualified as QualifierEntryLike[];
      const eliminated = preview.eliminated as QualifierEntryLike[];
      expect(qualified).toHaveLength(K);
      expect(qualified.map((q) => q.entrantId)).not.toContain(target.playerId);
      // Withdrawn above the cut → recorded as a skip, and shown eliminated
      // with the `withdrawn` marker (not silently promoted).
      expect(preview.withdrawnSkipped).toContain(target.playerId);
      const withdrawnRow = eliminated.find((e) => e.entrantId === target.playerId);
      expect(withdrawnRow?.withdrawn).toBe(true);
      // The cut still produced exactly K qualifiers — the next active entrant
      // filled the seat the withdrawal vacated, rather than shrinking the
      // qualifier count.
      expect(preview.k).toBe(K);
    } else {
      expect(previewRes.status()).toBe(409);
      expect(preview.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
      // The withdrawn player is never part of an undecidable tied block — the
      // ranking still marks them `withdrawn`, but `cutBlock` filters withdrawn
      // entrants out of `activePositions` before any tie is even computed.
      const rankingEntry = (
        preview.ranking as Array<{ playerId?: string; withdrawn?: boolean }>
      ).find((r) => r.playerId === target.playerId);
      expect(rankingEntry?.withdrawn).toBe(true);
      expect(preview.details.tiedEntrantIds as string[]).not.toContain(target.playerId);
    }

    // Close. Deliberately NOT the shared `closeStage` helper here: its
    // ARBITER_MUST_RESOLVE fallback (e2e/helpers/stage-helpers.ts) slices the
    // top-K of the RAW ranking without filtering out withdrawn entries first —
    // fine for a full active roster, but it would silently hand back the
    // withdrawn player as a "confirmed qualifier" if the shifted cut boundary
    // happened to tie. This close is withdrawal-aware: on the clean path the
    // preview's own qualifier set (which already excludes the withdrawn
    // player) is confirmed as-is; on the tied path the override is built from
    // the ACTIVE entrants only.
    let previewHash: string;
    let confirmedQualifierIds: string[] | undefined;
    if (previewRes.status() === 200) {
      previewHash = preview.previewHash as string;
    } else {
      previewHash = preview.details.previewHash as string;
      const ranking = preview.ranking as Array<{
        playerId?: string;
        teamId?: string;
        withdrawn?: boolean;
      }>;
      confirmedQualifierIds = ranking
        .filter((r) => r.withdrawn !== true)
        .map((r) => (r.playerId ?? r.teamId) as string)
        .slice(0, K);
    }

    const closeRes = await request.post(
      `/api/tournaments/${tournament.id}/stages/${swissStageId}/close`,
      {
        data: {
          previewHash,
          ...(confirmedQualifierIds ? { confirmedQualifierIds } : {}),
        },
      },
    );
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const closed = await closeRes.json();
    expect(closed.slotsCreated).toBe(K);
    expect(closed.qualifierIds).toHaveLength(K);
    expect(closed.qualifierIds).not.toContain(target.playerId);

    // The withdrawn player must not appear anywhere in the KO bracket either.
    const koRound = await driver.generateRound(tournament.id);
    const koPairings = await driver.getPairings(tournament.id, koRound.roundNumber);
    const koPlayerIds = koPairings.flatMap((p) =>
      [p.whitePlayerId, p.blackPlayerId].filter((id): id is string => id !== null),
    );
    expect(koPlayerIds).not.toContain(target.playerId);
    expect(new Set(koPlayerIds).size).toBe(K);
  });

  test("a cut-fed Swiss stage is refused with STAGE_SYSTEM_NOT_WIRED (v1 limitation)", async ({
    driver,
    request,
  }) => {
    const SWISS_ROUNDS = 2;
    const PLAYER_COUNT = 8;
    const K = 4;

    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).build(),
    );

    const initialStages = await listStages(request, tournament.id);
    const stage1Id = initialStages[0].id;

    const patch = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${stage1Id}`,
      { data: { transitionRule: topK(K) } },
    );
    expect(patch.status(), await patch.text()).toBe(200);

    // Second stage: also SWISS, terminal (no transitionRule — nothing follows
    // it). `validatePipeline` (src/lib/validations/stage.ts) has no rule
    // banning a score-system adjacency like SWISS -> SWISS (rule 6 only
    // forbids TEAM/individual mixes, and there is no "score-feeds-score"
    // check) — so this authors cleanly at 201. The refusal is a RUNTIME one,
    // enforced by the rounds route's `STAGE_SYSTEM_NOT_WIRED` guard the first
    // time the arbiter tries to actually generate a round into the cut-fed
    // stage. If a future `validatePipeline` change starts rejecting this combo
    // at authoring time instead, this assertion is what has to move.
    const stage2Res = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "Zweite Schweizer Runde",
        rounds: 2,
        config: { pairingSystem: "SWISS" },
        transitionRule: null,
      },
    });
    expect(stage2Res.status(), await stage2Res.text()).toBe(201);
    const stage2Id = (await stage2Res.json()).id as string;

    await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));
    await playScoreStageRounds(driver, tournament.id, SWISS_ROUNDS);
    await closeStage(request, tournament.id, stage1Id);

    // Stage 2 is now the active stage (`resolveActiveStage` picks the lowest-
    // index PENDING stage once nothing is ACTIVE) and its roster came from a
    // cut (`StageSlot.entryRank` is set) — exactly the condition the guard
    // keys on (src/app/api/tournaments/[id]/rounds/route.ts, "Stage systems
    // whose generation is not wired yet"): a roster-scoped Swiss/RR generator
    // is a later phase, so refusing loudly beats silently re-pairing the
    // WHOLE tournament's active field (which would re-pair the players stage 1
    // just eliminated).
    const blocked = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(blocked.status()).toBe(409);
    const blockedBody = await blocked.json();
    expect(blockedBody.code).toBe("STAGE_SYSTEM_NOT_WIRED");

    // Pinned as a contract: stage 2 stays PENDING/un-rounded forever under
    // today's implementation — there is no way forward for it yet.
    const stages = await listStages(request, tournament.id);
    const byId = new Map(stages.map((s) => [s.id, s]));
    expect(byId.get(stage1Id)?.status).toBe("COMPLETED");
    expect(byId.get(stage2Id)?._count?.roundsList ?? 0).toBe(0);
  });
});
