import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

/**
 * Stage CRUD API (Phase 3 — docs/plans/multi-stage-pipeline.md §API surface).
 * Every tournament (including a freshly created classic single-type one) has
 * exactly one Stage from the Phase-1 backfill, so these specs exercise the
 * pipeline as "the synthetic stage 0, plus whatever this test adds".
 */

const swissConfig = { pairingSystem: "SWISS" as const };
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

async function firstStageId(request: import("@playwright/test").APIRequestContext, tid: string) {
  const list = await (await request.get(`/api/tournaments/${tid}/stages`)).json();
  return list.stages[0].id as string;
}

test.describe("Stage CRUD API", () => {
  test("list returns the Phase-1 backfilled stage for a fresh tournament", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );

    const res = await request.get(`/api/tournaments/${tournament.id}/stages`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.stages)).toBe(true);
    expect(body.stages.length).toBe(1);
    expect(body.stages[0].pairingSystem).toBe("SWISS");
    expect(body.stages[0].index).toBe(0);
  });

  test("full CRUD lifecycle: create, patch, delete (auto-clears the new terminal)", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    const stage0Id = await firstStageId(request, tournament.id);

    // The backfilled stage 0 is terminal (transitionRule null). Give it a
    // TOP_K rule so a second (terminal) KO stage can be appended after it.
    const patchRes = await request.patch(
      `/api/tournaments/${tournament.id}/stages/${stage0Id}`,
      { data: { transitionRule: topK(4) } },
    );
    expect(patchRes.status(), await patchRes.text()).toBe(200);
    const patched = await patchRes.json();
    expect(patched.transitionRule).toMatchObject({ kind: "TOP_K", k: 4 });

    const createRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "K.o.-Runde",
        rounds: 2,
        config: knockoutConfig,
        transitionRule: null,
      },
    });
    expect(createRes.status(), await createRes.text()).toBe(201);
    const created = await createRes.json();
    expect(created.index).toBe(1);
    expect(created.pairingSystem).toBe("KNOCKOUT");

    const afterCreate = await (
      await request.get(`/api/tournaments/${tournament.id}/stages`)
    ).json();
    expect(afterCreate.stages.length).toBe(2);

    // Delete the (terminal) KO stage. Stage 0's transitionRule targeted it,
    // so once it's gone stage 0 is the new terminal stage and DELETE must
    // clear its now-dangling transitionRule automatically.
    const deleteRes = await request.delete(
      `/api/tournaments/${tournament.id}/stages/${created.id}`,
    );
    expect(deleteRes.status(), await deleteRes.text()).toBe(200);

    const afterDelete = await (
      await request.get(`/api/tournaments/${tournament.id}/stages`)
    ).json();
    expect(afterDelete.stages.length).toBe(1);
    expect(afterDelete.stages[0].id).toBe(stage0Id);
    expect(afterDelete.stages[0].transitionRule).toBeNull();
  });

  test("reorder accepts a permutation that keeps the pipeline valid", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const stageAId = await firstStageId(request, tournament.id);

    await request.patch(`/api/tournaments/${tournament.id}/stages/${stageAId}`, {
      data: { transitionRule: topK(8) },
    });
    const stageB = await (
      await request.post(`/api/tournaments/${tournament.id}/stages`, {
        data: { name: "B", rounds: 3, config: swissConfig, transitionRule: topK(4) },
      })
    ).json();
    const stageC = await (
      await request.post(`/api/tournaments/${tournament.id}/stages`, {
        data: { name: "C", rounds: 0, config: knockoutConfig, transitionRule: null },
      })
    ).json();

    // A and B are both non-terminal SWISS stages with a transitionRule —
    // swapping them keeps every invariant intact (C stays last and terminal).
    const reorderRes = await request.put(`/api/tournaments/${tournament.id}/stages/reorder`, {
      data: { orderedStageIds: [stageB.id, stageAId, stageC.id] },
    });
    expect(reorderRes.status(), await reorderRes.text()).toBe(200);
    const reordered = await reorderRes.json();
    const indexById = new Map(
      (reordered.stages as Array<{ id: string; index: number }>).map((s) => [s.id, s.index]),
    );
    expect(indexById.get(stageB.id)).toBe(0);
    expect(indexById.get(stageAId)).toBe(1);
    expect(indexById.get(stageC.id)).toBe(2);
  });

  test("reorder rejects a permutation that breaks the pipeline (400 pipelineInvalid)", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const stage0Id = await firstStageId(request, tournament.id);
    await request.patch(`/api/tournaments/${tournament.id}/stages/${stage0Id}`, {
      data: { transitionRule: topK(4) },
    });
    const ko = await (
      await request.post(`/api/tournaments/${tournament.id}/stages`, {
        data: { name: "K.o.", rounds: 0, config: knockoutConfig, transitionRule: null },
      })
    ).json();

    // Swapping these two is invalid: KO would become non-terminal with a
    // null transitionRule, and SWISS would become terminal while still
    // carrying one.
    const res = await request.put(`/api/tournaments/${tournament.id}/stages/reorder`, {
      data: { orderedStageIds: [ko.id, stage0Id] },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toBeTruthy();
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("reorder rejects an id list that isn't a permutation of existing stages (400)", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());

    const res = await request.put(`/api/tournaments/${tournament.id}/stages/reorder`, {
      data: { orderedStageIds: ["not-a-real-stage-id"] },
    });
    expect(res.status()).toBe(400);
  });

  test("POST rejects a stage whose config doesn't validate", async ({ driver, request }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());

    const res = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: { name: "Bad", rounds: 0, config: { pairingSystem: "KNOCKOUT" }, transitionRule: null },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.details).toBeDefined();
  });

  // A knockout stage pairs byes, so a cut of 6 into it is valid; a placement
  // bracket configured REJECT refuses it (review finding 7, WAM knockout on stages).
  test("POST rejects a pipeline-invalid stage (non-power-of-two entry into a REJECT placement bracket)", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const stage0Id = await firstStageId(request, tournament.id);

    await request.patch(`/api/tournaments/${tournament.id}/stages/${stage0Id}`, {
      data: { transitionRule: topK(6) }, // not a power of two
    });

    const res = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: {
        name: "Platzierung",
        rounds: 0,
        config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" },
        transitionRule: null,
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(
      (body.details as Array<{ messageKey: string }>).some(
        (i) => i.messageKey === "entryNotPowerOfTwo",
      ),
    ).toBe(true);
  });

  test("stage mutations are rejected once a round exists (409)", async ({ driver, request }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const stage0Id = await firstStageId(request, tournament.id);

    const postRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
      data: { name: "K.o.", rounds: 0, config: knockoutConfig, transitionRule: null },
    });
    expect(postRes.status()).toBe(409);

    const patchRes = await request.patch(`/api/tournaments/${tournament.id}/stages/${stage0Id}`, {
      data: { name: "Renamed" },
    });
    expect(patchRes.status()).toBe(409);

    const deleteRes = await request.delete(
      `/api/tournaments/${tournament.id}/stages/${stage0Id}`,
    );
    expect(deleteRes.status()).toBe(409);

    const reorderRes = await request.put(`/api/tournaments/${tournament.id}/stages/reorder`, {
      data: { orderedStageIds: [stage0Id] },
    });
    expect(reorderRes.status()).toBe(409);

    const presetRes = await request.post(
      `/api/tournaments/${tournament.id}/stages/from-preset`,
      { data: { preset: "SWISS_TO_KO" } },
    );
    expect(presetRes.status()).toBe(409);
  });

  test("DELETE refuses to remove the last remaining stage (409)", async ({ driver, request }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const stage0Id = await firstStageId(request, tournament.id);

    const res = await request.delete(`/api/tournaments/${tournament.id}/stages/${stage0Id}`);
    expect(res.status()).toBe(409);
  });

  test("PATCH rejects changing a stage's pairing system", async ({ driver, request }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const stage0Id = await firstStageId(request, tournament.id);

    const res = await request.patch(`/api/tournaments/${tournament.id}/stages/${stage0Id}`, {
      data: { config: knockoutConfig },
    });
    expect(res.status()).toBe(400);
  });

  test("from-preset expands SWISS_TO_KO into a 2-stage pipeline, replacing existing stages", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());

    const res = await request.post(`/api/tournaments/${tournament.id}/stages/from-preset`, {
      data: { preset: "SWISS_TO_KO", registrationCount: 16 },
    });
    expect(res.status(), await res.text()).toBe(201);
    const body = await res.json();
    expect(body.stages.length).toBe(2);
    expect(body.stages[0].pairingSystem).toBe("SWISS");
    expect(body.stages[1].pairingSystem).toBe("KNOCKOUT");
    expect(body.stages[0].transitionRule).toMatchObject({ kind: "TOP_K" });
    expect(body.stages[1].transitionRule).toBeNull();

    const list = await (await request.get(`/api/tournaments/${tournament.id}/stages`)).json();
    expect(list.stages.length).toBe(2);
  });

  test("from-preset expands GROUPS_TO_KO with StageGroup rows on the round-robin stage", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());

    const res = await request.post(`/api/tournaments/${tournament.id}/stages/from-preset`, {
      data: { preset: "GROUPS_TO_KO", registrationCount: 16 },
    });
    expect(res.status(), await res.text()).toBe(201);

    const list = await (await request.get(`/api/tournaments/${tournament.id}/stages`)).json();
    const rrStage = list.stages.find(
      (s: { pairingSystem: string }) => s.pairingSystem === "ROUND_ROBIN",
    );
    expect(rrStage).toBeDefined();
    expect(rrStage.groups.length).toBeGreaterThan(1);
  });

  test("from-preset rejects an unknown preset name with a validation error", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());

    const res = await request.post(`/api/tournaments/${tournament.id}/stages/from-preset`, {
      data: { preset: "NOT_A_PRESET" },
    });
    expect(res.status()).toBe(400);
  });

  test("unauthenticated requests are rejected", async ({ playwright, driver }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const anon = await playwright.request.newContext({
      baseURL: process.env.BASE_URL || "http://localhost:3000",
      extraHTTPHeaders: { Accept: "application/json" },
    });
    const res = await anon.get(`/api/tournaments/${tournament.id}/stages`);
    expect(res.status()).toBe(401);
    await anon.dispose();
  });
});
