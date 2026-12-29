/**
 * D4 Q6 — FIDE C.04.2 Art. 3.2: "Participants who withdraw from the
 * tournament will no longer be paired." A withdrawn player whose approved
 * bye request (exclusion) is still on file gets no row in a round paired
 * after the withdrawal — no requested bye and so no points. Driven through
 * the real planner and persist (Swiss generation, the round made by hand).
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
import { setEngineOutput } from "./persist-characterization/mocks";
import { roundRow, type World } from "./persist-characterization/world";

function world(): World {
  const w = newWorld("SWISS", { pointsForRequestedBye: 0.5 }, { rounds: 5 });
  addPlayers(w, 6);
  // Round 1's placeholder with two approved bye requests: p5 (active) and p6 (withdrawn since).
  w.rounds.push(roundRow({ id: "rp1", roundNumber: 1, status: "PENDING", tournamentId: w.tournament.id }));
  w.excludedRounds.push({ id: "e5", roundId: "rp1", playerId: "p5", status: "APPROVED" });
  w.excludedRounds.push({ id: "e6", roundId: "rp1", playerId: "p6", status: "APPROVED" });
  w.players.find((p) => p.id === "p6")!.active = false;
  return w;
}

describe("a withdrawn player with an approved bye request", () => {
  it("Swiss generation: the active player's requested bye is written, the withdrawn player gets no row", async () => {
    const w = world();
    setEngineOutput({ pairings: [{ white: "p1", black: "p3" }, { white: "p2", black: "p4" }], byes: [] });
    const r = await generate(w, { nextRoundNumber: 1 });
    expect(r.status).toBe(201);
    const round = w.rounds.find((x) => x.roundNumber === 1)!;
    const ids = round.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]).filter(Boolean);
    expect(ids).toContain("p5");
    expect(ids).not.toContain("p6");
    expect(round.pairings.find((p) => p.whitePlayerId === "p5")!.result).toBe("HALF_POINT_BYE");
  });

  it("the round made by hand: no row for the withdrawn player either", async () => {
    const w = world();
    const r = await generate(w, { nextRoundNumber: 1, manual: true });
    expect(r.status).toBe(201);
    const round = w.rounds.find((x) => x.roundNumber === 1)!;
    expect(round.pairings.some((p) => p.whitePlayerId === "p6")).toBe(false);
    expect(round.pairings.find((p) => p.whitePlayerId === "p5")!.result).toBe("HALF_POINT_BYE");
  });
});
