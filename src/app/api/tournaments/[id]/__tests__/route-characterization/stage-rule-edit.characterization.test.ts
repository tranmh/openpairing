/**
 * Review finding 2(c) of the WAM knockout on stages: a stage's transition
 * rule (its K, per group or not, the seeding that goes with it) stays
 * editable while the FOLLOWING stage is PENDING and has no rounds — a narrow
 * exception to the SETUP-only pipeline lock, for every stage system, audited.
 * It is the way out the close's refusals name (K_EXCEEDS_ROSTER,
 * PER_GROUP_CUT_REQUIRED).
 *
 * Scenario, through the real routes on the in-memory world: a Swiss stage
 * (three rounds played) authored to send its best 4 to a knockout; six of
 * the eight players withdrew, so the close refuses (K_EXCEEDS_ROSTER) — the
 * arbiter lowers K to 2 and the close goes through.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());

import { characterize, linesOf, resetWorld, world, type Row } from "./harness";
import { seedTournament } from "./tournament-fixtures";
import { PATCH } from "../../stages/[stageId]/route";
import { GET as QUALIFIERS } from "../../stages/[stageId]/qualifiers/route";
import { POST as CLOSE } from "../../stages/[stageId]/close/route";

const STAGE_URL = "/api/tournaments/t1/stages/s0";
const PARAMS = { id: "t1", stageId: "s0" };
const RULE = { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" };

const patch = (body: Record<string, unknown>) =>
  characterize(PATCH, { method: "PATCH", url: STAGE_URL, body, params: PARAMS });
const qualifiers = () =>
  characterize(QUALIFIERS, { method: "GET", url: `${STAGE_URL}/qualifiers`, params: PARAMS });
const close = (previewHash: string) =>
  characterize(CLOSE, { method: "POST", url: `${STAGE_URL}/close`, body: { previewHash }, params: PARAMS });

beforeEach(() => {
  resetWorld();
  seedTournament({
    type: "SWISS",
    rounds: 5,
    roundsList: [3],
    stages: [
      { id: "s0", index: 0, name: "Swiss", pairingSystem: "SWISS", status: "ACTIVE", rounds: 3, transitionRule: RULE },
      { id: "s1", index: 1, name: "K.-o.", pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 2, config: { pairingSystem: "KNOCKOUT" } },
    ],
  });
  for (const round of world.rows("round") as Row[]) {
    world.seed(
      "pairing",
      Array.from({ length: 4 }, (_, k) => ({
        id: `${round.id}-g${k + 1}`,
        roundId: round.id,
        boardNumber: k + 1,
        whitePlayerId: `p${2 * k + 1}`,
        blackPlayerId: `p${2 * k + 2}`,
        result: "WHITE_WIN",
      })),
    );
  }
  for (const id of ["p2", "p4", "p5", "p6", "p7", "p8"]) world.get("player", id)!.active = false;
});

describe("the transition rule while the next stage has no rounds", () => {
  test("the refused close names the rule edit; K lowered through PATCH; the close goes through", async () => {
    const refused = await qualifiers();
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: "STAGE_K_EXCEEDS_ROSTER", error: "stagesApi.kExceedsRoster" });

    const edited = await patch({ transitionRule: { ...RULE, k: 2 } });
    expect(edited.status).toBe(200);
    expect(world.get("stage", "s0")!.transitionRule).toEqual({ ...RULE, k: 2 });
    expect(linesOf(edited.log, "logAudit").join("\n")).toContain("TOURNAMENT_SETTINGS_UPDATED");

    const preview = await qualifiers();
    expect(preview.status).toBe(200);
    const closed = await close((preview.body as { previewHash: string }).previewHash);
    expect(closed.status).toBe(200);
    expect((world.rows("stageSlot") as Row[]).filter((s) => s.stageId === "s1").map((s) => s.playerId)).toEqual(["p1", "p3"]);
  });

  test("anything but the rule stays locked (409 pipelineLocked)", async () => {
    const res = await patch({ name: "Vorrunde", transitionRule: { ...RULE, k: 2 } });
    expect(res).toMatchObject({ status: 409, body: { error: "stagesApi.pipelineLocked" } });
    expect(world.get("stage", "s0")!.transitionRule).toEqual(RULE);
  });

  test("the tie policy is not part of the exception (409 pipelineLocked)", async () => {
    const res = await patch({ transitionRule: { ...RULE, k: 2, tieAtCut: "ALL_ADVANCE" } });
    expect(res).toMatchObject({ status: 409, body: { error: "stagesApi.pipelineLocked" } });
  });

  test("once the next stage has a round, the rule is locked (409 pipelineLocked)", async () => {
    world.seed("round", [{ id: "rk1", tournamentId: "t1", stageId: "s1", roundNumber: 4, status: "PAIRED", pairingSystem: "KNOCKOUT" }]);
    const res = await patch({ transitionRule: { ...RULE, k: 2 } });
    expect(res).toMatchObject({ status: 409, body: { error: "stagesApi.pipelineLocked" } });
  });

  test("a stage whose next stage is no longer PENDING is locked (409 pipelineLocked)", async () => {
    world.get("stage", "s1")!.status = "ACTIVE";
    const res = await patch({ transitionRule: { ...RULE, k: 2 } });
    expect(res).toMatchObject({ status: 409, body: { error: "stagesApi.pipelineLocked" } });
  });

  // K 1 of the whole field (kTooSmall); K 3 into a knockout is valid since
  // review finding 7 (the bracket pairs byes).
  test("the edited pipeline must still validate (K 1 into a knockout: 400 pipelineInvalid)", async () => {
    const res = await patch({ transitionRule: { ...RULE, k: 1 } });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "stagesApi.pipelineInvalid" });
  });
});

// Review finding 2(a): authoring is checked against the facts once they are
// known — a WAM whose groups are drawn gets its rule checked against them.
describe("authoring a WAM → knockout pipeline once the groups are drawn", () => {
  beforeEach(() => {
    resetWorld();
    seedTournament({
      type: "WAM",
      status: "SETUP",
      stages: [
        { id: "s0", index: 0, name: "Gruppen", pairingSystem: "WAM", status: "PENDING", rounds: 3, transitionRule: null },
        { id: "s1", index: 1, name: "K.-o.", pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 2, config: { pairingSystem: "KNOCKOUT" } },
      ],
    });
    world.rows("player").forEach((p, i) => (p.group = i < 4 ? "A" : "B"));
  });

  test("a whole-field TOP_K over two drawn groups: 400 pipelineInvalid, groupedStageNeedsPerGroupCut", async () => {
    const res = await patch({ transitionRule: RULE });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: "stagesApi.pipelineInvalid",
      details: [{ path: [0, "transitionRule", "kind"], messageKey: "groupedStageNeedsPerGroupCut" }],
    });
  });

  test("the best two of each group: 200", async () => {
    const res = await patch({ transitionRule: { ...RULE, kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE" } });
    expect(res.status).toBe(200);
  });
});
