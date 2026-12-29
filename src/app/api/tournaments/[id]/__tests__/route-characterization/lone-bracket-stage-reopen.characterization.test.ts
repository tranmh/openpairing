/**
 * A lone bracket stage under a type that is no knockout type (final review,
 * finding 8): type SWISS whose single stage pairs KNOCKOUT (a mismatched
 * implicit stage, `implicitStageTypeMismatch`, or a lone authored stage — the
 * same rows). Its bracket was decided (the generation completed the stage and
 * the tournament); a round reopened must reopen the bracket as for a KNOCKOUT
 * type — stage ACTIVE, tournament IN_PROGRESS in one transaction — decided by
 * the stage's system in effect, not the type. Then the trace: the result
 * entered again, the next generation of a lone authored stage decides the
 * bracket once more and completes both; a mismatched implicit stage's next
 * generation answers its explained STAGE_TYPE_MISMATCH (repair by a type
 * conversion), as it does for every round of such a tournament.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/notify/round-published", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["notifyRoundPublished"]),
);
vi.mock("@/lib/chess960", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["stampChess960Positions"]),
);

import { characterize, resetWorld, world, type Row } from "./harness";
import { seedPlayers, seedRound, seedTournament } from "./round-fixtures";
import { PATCH } from "../../rounds/[roundNumber]/route";
import { POST as generateRound } from "../../rounds/route";

const PARAMS = { id: "t1" };

beforeEach(() => {
  resetWorld();
});

const AUTHORED = { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" };

/** Type SWISS, one KNOCKOUT stage, its two-player bracket decided: stage and tournament COMPLETED. */
function decidedLoneBracket(config: Row) {
  seedTournament("SWISS", { rounds: 1, status: "COMPLETED", koGamesPerMatch: 1 });
  world.seed("stage", [
    { id: "s0", tournamentId: "t1", index: 0, name: "KO", pairingSystem: "KNOCKOUT", status: "COMPLETED", config },
  ]);
  seedPlayers(2);
  seedRound({ id: "r1", roundNumber: 1, status: "COMPLETED", koRoundIndex: 0, koBracketType: "WINNER", stageId: "s0", pairingSystem: "KNOCKOUT" }, [
    ["g11", "p1", "p2", "WHITE_WIN", { koBracketSlot: 1, koMatchNumber: 1 }],
  ]);
}

async function reopenFinal() {
  const reopened = await characterize(PATCH, {
    method: "PATCH",
    url: "/api/tournaments/t1/rounds/1",
    body: { action: "reopen" },
    params: { id: "t1", roundNumber: "1" },
  });
  expect(reopened.status).toBe(200);
  expect(world.get("round", "r1")?.status).toBe("IN_PROGRESS");
  expect(world.get("stage", "s0")?.status).toBe("ACTIVE");
  expect(world.get("tournament", "t1")?.status).toBe("IN_PROGRESS");
  expect(world.get("tournament", "t1")?.completedAt ?? null).toBeNull();
  // The result stands; the round is completed again (the result entry's
  // round-status rule), then the arbiter asks for the next round.
  (world.get("round", "r1") as Row).status = "COMPLETED";
  return characterize(generateRound, { method: "POST", url: "/api/tournaments/t1/rounds", body: {}, params: PARAMS });
}

describe("a lone KNOCKOUT stage under type SWISS", () => {
  test("mismatched implicit stage: its final reopened → stage ACTIVE, tournament IN_PROGRESS; the next generation explains the mismatch", async () => {
    decidedLoneBracket({});
    const next = await reopenFinal();
    expect(next.status).toBe(409);
    expect(next.body).toMatchObject({ code: "STAGE_TYPE_MISMATCH" });
    expect(world.rows("round")).toHaveLength(1);
  });

  test("lone authored stage: its final reopened → stage ACTIVE, tournament IN_PROGRESS; the next generation decides the bracket again", async () => {
    decidedLoneBracket(AUTHORED);
    const next = await reopenFinal();
    expect(next.body).toEqual({ message: "Tournament completed" });
    expect(next.status).toBe(200);
    expect(world.get("stage", "s0")?.status).toBe("COMPLETED");
    expect(world.get("tournament", "t1")?.status).toBe("COMPLETED");
    expect(world.rows("round")).toHaveLength(1);
  });
});
