/**
 * Double elimination (KNOCKOUT, both grand-final modes) through the real
 * planner and persist: the decisions of D4 (docs: the D4 decision record).
 * Q4: a double forfeit (neither player appeared, FIDE Laws Art. 6.7.1) leaves
 * a match 0–0 — no tiebreak game is paired between two absent players; the
 * arbiter decides who goes through (KO_MATCH_TIED → the manual pick).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", async () => (await import("./persist-characterization/mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => (await import("./persist-characterization/mocks")).auditMock());
vi.mock("@/lib/notify/round-published", async () =>
  (await import("./persist-characterization/mocks")).roundPublishedMock(),
);
vi.mock("@/lib/pairing/engine", async () => (await import("./persist-characterization/mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./persist-characterization/mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./persist-characterization/mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { addPlayers, generate, newWorld } from "./persist-characterization/harness";
import type { World } from "./persist-characterization/world";

function deWorld(n: number, fields: Record<string, unknown> = {}): World {
  const world = newWorld("KNOCKOUT", { koBracketFormat: "DOUBLE_ELIMINATION", ...fields }, { rounds: 0 });
  addPlayers(world, n);
  return world;
}
const nextNumber = (world: World) => Math.max(0, ...world.rounds.map((r) => r.roundNumber)) + 1;
const gen = (world: World) => generate(world, { nextRoundNumber: nextNumber(world) });

describe.each(["SINGLE_FINAL", "BRACKET_RESET"])("DOUBLE_ELIMINATION (%s): a double-forfeited match", (mode) => {
  it.each(["ARMAGEDDON", "FIDE_FULL"])("%s policy: 409 KO_MATCH_TIED for the winner-bracket match, no tiebreak round", async (policy) => {
    const world = deWorld(4, { koTiebreakPolicy: policy, koGrandFinalMode: mode });
    expect((await gen(world)).status).toBe(201);
    const r1 = world.rounds[0];
    for (const p of r1.pairings) {
      if (p.blackPlayerId === null) continue;
      p.result = p.koBracketSlot === 1 ? "DOUBLE_FORFEIT" : "WHITE_WIN";
    }
    r1.status = "COMPLETED";
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
    expect((r.body as { tiedMatches: { slotNumber: number; bracketType: string }[] }).tiedMatches).toEqual([
      expect.objectContaining({ slotNumber: 1, bracketType: "WINNER" }),
    ]);
    expect((r.body as { error: string }).error).toContain("koMatchDoubleForfeit");
    expect(world.rounds).toHaveLength(1);
  });

  it("a played draw under ARMAGEDDON still gets its Armageddon game", async () => {
    const world = deWorld(4, { koTiebreakPolicy: "ARMAGEDDON", koGrandFinalMode: mode });
    await gen(world);
    const r1 = world.rounds[0];
    for (const p of r1.pairings) {
      if (p.blackPlayerId === null) continue;
      p.result = p.koBracketSlot === 1 ? "DRAW" : "WHITE_WIN";
    }
    r1.status = "COMPLETED";
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(world.rounds.some((x) => x.koTiebreakStage === "ARMAGEDDON")).toBe(true);
  });
});
