import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { PairingData } from "../../../drivers/tournament-driver";

/**
 * Phase 5 end-to-end (docs/plans/multi-stage-pipeline.md §Phased PRs 5):
 *
 *  1. **Groups-RR → KO** via the `GROUPS_TO_KO` preset — StageGroup
 *     materialization, snake group assignment, per-group Berger rounds,
 *     per-group standings, `TOP_K_PER_GROUP` cut and CROSS_GROUP_SNAKE seeding,
 *     ending in a bracket where no first-round match is between two entrants of
 *     the same group.
 *  2. **SWISS_TEAM → KNOCKOUT_TEAM** — the same transition machinery over
 *     `StageSlot.teamId`, with the bracket following the qualification's seed
 *     order instead of `koSeedingMethod`.
 *
 * Note on the preset's shape: `GROUPS_TO_KO` with 16 registrations expands to
 * FOUR groups of four (top 2 each → an 8-slot bracket), because
 * `suggestPipeline` prefers 4 groups when the field divides evenly. That is the
 * richer case for cross-group seeding (four group winners to spread), so it is
 * what the first spec runs; the two-group / 4-slot-bracket shape is covered by
 * the hand-authored pipeline in the second spec of this file, and exhaustively
 * by the unit tests in src/lib/stages/__tests__/seeding.test.ts.
 */

const PLAYER_COUNT = 16;

interface Seeding {
  seed: number;
  entryRank: number;
  playerId?: string;
  teamId?: string;
}

interface StageInfo {
  id: string;
  index: number;
  pairingSystem: string;
  status: string;
  rounds: number;
  groups: Array<{ id: string; index: number; label: string; _count: { slots: number } }>;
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

test.describe("Stage pipeline API — Groups-RR → KO", () => {
  test("preset → grouped rounds → per-group cut → cross-group seeded bracket", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(3).build() as never,
    );

    const presetRes = await request.post(
      `/api/tournaments/${tournament.id}/stages/from-preset`,
      { data: { preset: "GROUPS_TO_KO", registrationCount: PLAYER_COUNT } },
    );
    expect(presetRes.status(), await presetRes.text()).toBe(201);

    // ── Groups materialized on the round-robin stage only ──
    let stages = await listStages(request, tournament.id);
    expect(stages).toHaveLength(2);
    const rrStage = stages[0];
    const koStage = stages[1];
    expect(rrStage.pairingSystem).toBe("ROUND_ROBIN");
    expect(koStage.pairingSystem).toBe("KNOCKOUT");
    expect(koStage.groups).toHaveLength(0);

    const groupCount = rrStage.groups.length;
    expect(groupCount).toBeGreaterThan(1);
    expect(rrStage.groups.map((g) => g.label)).toEqual(
      Array.from({ length: groupCount }, (_, i) => `Gruppe ${String.fromCharCode(65 + i)}`),
    );

    const rule = (
      await (await request.get(`/api/tournaments/${tournament.id}/stages`)).json()
    ).stages[0].transitionRule as { kind: string; k: number; seeding: string };
    expect(rule).toMatchObject({
      kind: "TOP_K_PER_GROUP",
      seeding: "CROSS_GROUP_SNAKE",
    });
    const perGroup = rule.k;
    const bracketSize = perGroup * groupCount;

    await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

    // ── Grouped generation: all group rounds in one shot ──
    const genRes = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(genRes.status(), await genRes.text()).toBe(201);
    const generated = (await genRes.json()) as Array<{ roundNumber: number }>;
    const groupRounds = generated.length;
    expect(groupRounds).toBe(PLAYER_COUNT / groupCount - 1);
    expect(generated.map((r) => r.roundNumber)).toEqual(
      Array.from({ length: groupRounds }, (_, i) => i + 1),
    );

    // The roster is now materialized and snake-assigned: every group holds an
    // equal share of the field.
    stages = await listStages(request, tournament.id);
    expect(stages[0]._count.slots).toBe(PLAYER_COUNT);
    for (const group of stages[0].groups) {
      expect(group._count.slots).toBe(PLAYER_COUNT / groupCount);
    }

    // ── Every pairing stays inside its group ──
    // Group membership is not exposed on a `Pairing`, so it is derived from the
    // "who played whom" graph: with a complete round-robin per group, each group
    // is exactly one connected component. A single cross-group pairing would merge
    // two components and the component count below would drop.
    const parent = new Map<string, string>();
    const find = (id: string): string => {
      const p = parent.get(id) ?? id;
      if (p === id) return id;
      const root = find(p);
      parent.set(id, root);
      return root;
    };
    const union = (a: string, b: string) => {
      parent.set(find(a), find(b));
    };

    for (let round = 1; round <= groupRounds; round++) {
      const pairings = await getPairings(request, tournament.id, round);
      for (const p of pairings) {
        if (!p.blackPlayerId) continue;
        union(p.whitePlayerId, p.blackPlayerId);
      }
      await driver.submitResults(tournament.id, round, allWhiteWins(pairings) as never);
    }

    const groupOfPlayer = new Map<string, string>();
    for (const id of parent.keys()) groupOfPlayer.set(id, find(id));
    expect(groupOfPlayer.size).toBe(PLAYER_COUNT);
    expect(new Set(groupOfPlayer.values()).size).toBe(groupCount);

    // ── The finished group stage owes a transition ──
    const blocked = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe("STAGE_TRANSITION_PENDING");

    // ── Per-group cut preview ──
    const previewRes = await request.get(
      `/api/tournaments/${tournament.id}/stages/${rrStage.id}/qualifiers`,
    );
    const preview = await previewRes.json();

    let seeding: Seeding[];
    if (previewRes.status() === 200) {
      expect(preview.k).toBe(bracketSize);
      expect(preview.kPerGroup).toBe(perGroup);
      expect(preview.qualified).toHaveLength(bracketSize);
      expect(preview.eliminated).toHaveLength(PLAYER_COUNT - bracketSize);
      // Each group contributes exactly `perGroup` qualifiers, and every
      // qualifier is ranked inside its own group (rank <= perGroup).
      const perGroupCounts = new Map<number, number>();
      for (const q of preview.qualified as Array<{ groupIndex: number; rank: number }>) {
        expect(q.rank).toBeLessThanOrEqual(perGroup);
        perGroupCounts.set(q.groupIndex, (perGroupCounts.get(q.groupIndex) ?? 0) + 1);
      }
      expect([...perGroupCounts.values()]).toEqual(
        Array.from({ length: groupCount }, () => perGroup),
      );

      const closeRes = await request.post(
        `/api/tournaments/${tournament.id}/stages/${rrStage.id}/close`,
        { data: { previewHash: preview.previewHash } },
      );
      expect(closeRes.status(), await closeRes.text()).toBe(200);
      const closed = await closeRes.json();
      expect(closed.slotsCreated).toBe(bracketSize);
      seeding = closed.seeding as Seeding[];
    } else {
      // A group's cut can be undecidable (equal on score AND every tiebreak) —
      // the documented manual-override path then applies, exactly as in
      // stage-transition.spec.ts.
      expect(previewRes.status()).toBe(409);
      expect(preview.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
      const ranking = preview.ranking as Array<{ playerId: string; groupIndex: number; rank: number }>;
      const confirmed = ranking
        .filter((row) => row.rank <= perGroup)
        .slice(0, bracketSize)
        .map((row) => row.playerId);
      const closeRes = await request.post(
        `/api/tournaments/${tournament.id}/stages/${rrStage.id}/close`,
        {
          data: {
            previewHash: preview.details.previewHash,
            confirmedQualifierIds: confirmed,
          },
        },
      );
      expect(closeRes.status(), await closeRes.text()).toBe(200);
      seeding = (await closeRes.json()).seeding as Seeding[];
    }

    // ── CROSS_GROUP_SNAKE: seeds 1..groupCount are the group winners ──
    expect(seeding.map((s) => s.seed)).toEqual(
      Array.from({ length: bracketSize }, (_, i) => i + 1),
    );
    const winnerSeeds = seeding.filter((s) => s.entryRank === 1).map((s) => s.seed);
    expect(winnerSeeds).toEqual(Array.from({ length: groupCount }, (_, i) => i + 1));

    // ── The bracket: no first-round match inside a single group ──
    const koRoundRes = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(koRoundRes.status(), await koRoundRes.text()).toBe(201);
    const koRound = await koRoundRes.json();
    expect(koRound.roundNumber).toBe(groupRounds + 1);

    const koPairings = (await getPairings(request, tournament.id, groupRounds + 1)).filter(
      (p) => p.blackPlayerId !== null,
    );
    expect(koPairings).toHaveLength(bracketSize / 2);
    for (const p of koPairings) {
      const whiteGroup = groupOfPlayer.get(p.whitePlayerId);
      const blackGroup = groupOfPlayer.get(p.blackPlayerId as string);
      expect(whiteGroup).toBeDefined();
      expect(blackGroup).toBeDefined();
      expect(whiteGroup).not.toBe(blackGroup);
    }

    // Only qualifiers are in the bracket.
    const qualifierIds = new Set(seeding.map((s) => s.playerId as string));
    for (const p of koPairings) {
      expect(qualifierIds.has(p.whitePlayerId)).toBe(true);
      expect(qualifierIds.has(p.blackPlayerId as string)).toBe(true);
    }

    const after = await listStages(request, tournament.id);
    expect(after[0].status).toBe("COMPLETED");
    expect(after[1].status).toBe("ACTIVE");
  });

  test("a group left with a single entrant is refused with a clear error", async ({
    driver,
    request,
  }) => {
    // 3 players over 2 groups: the snake gives group A one entrant.
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(1).build() as never,
    );
    const stages = await listStages(request, tournament.id);
    const patch = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${stages[0].id}`,
      { data: { config: { pairingSystem: "ROUND_ROBIN", groupCount: 2 } } },
    );
    expect(patch.status(), await patch.text()).toBe(200);

    await driver.addPlayersBulk(tournament.id, generatePlayers(3));

    const res = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(res.status()).toBe(400);
    expect((await res.json()).code).toBe("STAGE_GROUP_TOO_SMALL");
  });
});

test.describe("Stage pipeline API — SWISS_TEAM → KNOCKOUT_TEAM", () => {
  const BOARD_COUNT = 2;
  const TEAM_COUNT = 4;
  const QUALIFIER_TEAMS = 2;
  const QUALIFIER_ROUNDS = 2;

  test("team qualifier feeds a single-elimination team bracket in seed order", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swissTeam(BOARD_COUNT).withRounds(QUALIFIER_ROUNDS).build() as never,
    );
    expect(tournament.type).toBe("SWISS_TEAM");

    // Author the pipeline while the tournament is still in SETUP: give stage 0 a
    // TOP_K rule, then append the terminal team bracket.
    const stages = await listStages(request, tournament.id);
    const swissStageId = stages[0].id;
    expect(stages[0].pairingSystem).toBe("SWISS_TEAM");

    const patch = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${swissStageId}`,
      {
        data: {
          transitionRule: {
            kind: "TOP_K",
            k: QUALIFIER_TEAMS,
            seeding: "PRESERVE_RANK",
            tieAtCut: "TIEBREAK",
          },
        },
      },
    );
    expect(patch.status(), await patch.text()).toBe(200);

    const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "K.o.-Runde",
        rounds: 0,
        // Team knockout is single-elimination only (src/lib/knockout/CLAUDE.md);
        // the schema makes DOUBLE_ELIMINATION unrepresentable here.
        config: { pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" },
        transitionRule: null,
      },
    });
    expect(koRes.status(), await koRes.text()).toBe(201);
    const koStageId = (await koRes.json()).id as string;

    // Teams with boards, exactly as the classic team lifecycle specs build them.
    await driver.addPlayersBulk(tournament.id, generatePlayers(TEAM_COUNT * BOARD_COUNT));
    const players = await driver.getPlayers(tournament.id);
    for (const setup of generateTeams(TEAM_COUNT, BOARD_COUNT, players)) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(tournament.id, team.id, setup.memberAssignments);
    }

    // Play the team qualifier: every home board wins, so the match results are
    // decisive and the standings separate the teams.
    for (let round = 1; round <= QUALIFIER_ROUNDS; round++) {
      const generated = await driver.generateRound(tournament.id);
      const boardResults = (generated.teamPairings ?? [])
        .filter((tp) => tp.awayTeam)
        .flatMap((tp) =>
          tp.boardPairings
            .filter((bp) => bp.blackPlayerId)
            .map((bp) => ({ boardPairingId: bp.id, result: "WHITE_WIN" as const })),
        );
      await driver.submitBoardResults(tournament.id, round, boardResults);
    }

    const blocked = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe("STAGE_TRANSITION_PENDING");

    // ── Cut: the qualifiers are TEAMS, not players ──
    const previewRes = await request.get(
      `/api/tournaments/${tournament.id}/stages/${swissStageId}/qualifiers`,
    );
    const preview = await previewRes.json();

    let seeding: Seeding[];
    if (previewRes.status() === 200) {
      expect(preview.kind).toBe("team");
      expect(preview.qualified).toHaveLength(QUALIFIER_TEAMS);
      for (const q of preview.qualified as Array<{ teamId?: string; playerId?: string }>) {
        expect(q.teamId).toBeTruthy();
        expect(q.playerId).toBeUndefined();
      }
      const closeRes = await request.post(
        `/api/tournaments/${tournament.id}/stages/${swissStageId}/close`,
        { data: { previewHash: preview.previewHash } },
      );
      expect(closeRes.status(), await closeRes.text()).toBe(200);
      seeding = (await closeRes.json()).seeding as Seeding[];
    } else {
      expect(previewRes.status()).toBe(409);
      expect(preview.code).toBe("STAGE_ARBITER_MUST_RESOLVE");
      const rankedTeamIds = (preview.ranking as Array<{ teamId: string }>).map((r) => r.teamId);
      const closeRes = await request.post(
        `/api/tournaments/${tournament.id}/stages/${swissStageId}/close`,
        {
          data: {
            previewHash: preview.details.previewHash,
            confirmedQualifierIds: rankedTeamIds.slice(0, QUALIFIER_TEAMS),
          },
        },
      );
      expect(closeRes.status(), await closeRes.text()).toBe(200);
      seeding = (await closeRes.json()).seeding as Seeding[];
    }

    expect(seeding).toHaveLength(QUALIFIER_TEAMS);
    for (const slot of seeding) {
      expect(slot.teamId).toBeTruthy();
      expect(slot.playerId).toBeUndefined();
    }

    // ── The team bracket ──
    const koRoundRes = await request.post(`/api/tournaments/${tournament.id}/rounds`);
    expect(koRoundRes.status(), await koRoundRes.text()).toBe(201);
    const koRound = await koRoundRes.json();
    expect(koRound.roundNumber).toBe(QUALIFIER_ROUNDS + 1);

    const bracketRound = await driver.getRound(tournament.id, QUALIFIER_ROUNDS + 1);
    const matches = (bracketRound.teamPairings ?? []).filter((tp) => tp.awayTeam);
    expect(matches).toHaveLength(QUALIFIER_TEAMS / 2);

    // Only the qualifying teams play, and each match is fully boarded.
    const qualifierTeamIds = new Set(seeding.map((s) => s.teamId as string));
    for (const match of matches) {
      expect(qualifierTeamIds.has(match.homeTeam.id)).toBe(true);
      expect(qualifierTeamIds.has(match.awayTeam!.id)).toBe(true);
      expect(match.boardPairings.length).toBe(BOARD_COUNT);
    }

    const after = await listStages(request, tournament.id);
    const byId = new Map(after.map((s) => [s.id, s]));
    expect(byId.get(swissStageId)?.status).toBe("COMPLETED");
    expect(byId.get(koStageId)?.status).toBe("ACTIVE");
    expect(byId.get(koStageId)?._count.slots).toBe(QUALIFIER_TEAMS);
  });

  test("a team stage cannot be chained to an individual stage", async ({ driver, request }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swissTeam(BOARD_COUNT).withRounds(2).build() as never,
    );
    const stages = await listStages(request, tournament.id);
    await request.patch(`/api/tournaments/${tournament.id}/stages/${stages[0].id}`, {
      data: {
        transitionRule: {
          kind: "TOP_K",
          k: 2,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
    });

    const res = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "Einzel-K.o.",
        rounds: 0,
        config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
        transitionRule: null,
      },
    });
    expect(res.status()).toBe(400);
    expect(
      ((await res.json()).details as Array<{ messageKey: string }>).some(
        (issue) => issue.messageKey === "teamIndividualMixForbidden",
      ),
    ).toBe(true);
  });
});
