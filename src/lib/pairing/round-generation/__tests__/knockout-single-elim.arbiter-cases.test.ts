/**
 * Single-elimination knockout (KNOCKOUT and KNOCKOUT_TEAM) as the arbiter runs
 * it: "Generate round", enter the results, "Generate round" again, until the
 * bracket is decided. Driven end to end through the real planner and persist
 * (dispatch.ts → knockout-individual.ts / knockout-team.ts) over the in-memory
 * world of the persist characterization, so every case sees what the arbiter
 * sees: the rounds, their rows, the answer code, the tournament status.
 *
 * Expectations come from the knockout rules in src/lib/knockout/CLAUDE.md
 * (withdrawn = walkover, a finalist who withdrew loses by walkover, no third
 * place with a withdrawn semi-final loser, bye-only round created COMPLETED),
 * the tiebreak policy help texts (messages/en.json `koTiebreakPolicy*`:
 * Armageddon — black has draw odds) and the standard seeded bracket.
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

import {
  addPlayers,
  addTeams,
  generate,
  newWorld,
  playOpenRounds,
  type Recording,
  type ResultRule,
} from "./persist-characterization/harness";
import type { RoundRow, World } from "./persist-characterization/world";

// ─── Helpers ────────────────────────────────────────────

const num = (id: string) => Number(id.replace(/^\D+/, "").split(".")[0]);
const ceilLog2 = (n: number) => Math.ceil(Math.log2(n));
const pow2 = (n: number) => 2 ** ceilLog2(n);

/** The better seed (lower number) wins every game. */
const favouriteWins: ResultRule = (_r, g) =>
  num(g.whitePlayerId) < num(g.blackPlayerId!) ? "WHITE_WIN" : "BLACK_WIN";

function koWorld(n: number, fields: Record<string, unknown> = {}): World {
  const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", ...fields }, { rounds: 0 });
  addPlayers(world, n);
  return world;
}

function teamWorld(n: number, fields: Record<string, unknown> = {}): World {
  const world = newWorld("KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION", ...fields }, { rounds: 0 });
  addTeams(world, n);
  return world;
}

const nextNumber = (world: World) => Math.max(0, ...world.rounds.map((r) => r.roundNumber)) + 1;
const gen = (world: World) => generate(world, { nextRoundNumber: nextNumber(world) });
const roundNo = (world: World, n: number) => world.rounds.find((r) => r.roundNumber === n)!;
const winnerRounds = (world: World) =>
  world.rounds.filter((r) => r.koBracketType === "WINNER" && r.koTiebreakStage === null);
const games = (r: RoundRow) => r.pairings.filter((p) => p.blackPlayerId !== null);
const byes = (r: RoundRow) => r.pairings.filter((p) => p.blackPlayerId === null);
const pairsOf = (r: RoundRow) => games(r).map((p) => [p.whitePlayerId, p.blackPlayerId]);

/** Generate and play until generation stops answering 201; returns the last answer. */
async function playToEnd(world: World, rule: ResultRule = favouriteWins): Promise<Recording> {
  for (let i = 0; i < 30; i++) {
    const r = await gen(world);
    if (r.status !== 201) return r;
    playOpenRounds(world, rule);
  }
  throw new Error("bracket did not end");
}

/** The winner of a played single-game match row. */
function gameWinner(p: { whitePlayerId: string; blackPlayerId: string | null; result: string }): string {
  return p.result.startsWith("WHITE") ? p.whitePlayerId : p.blackPlayerId!;
}

function setResults(round: RoundRow, results: Record<string, string>) {
  // key: "white-black" (game 1 colours of that row)
  for (const p of round.pairings) {
    const key = `${p.whitePlayerId}-${p.blackPlayerId}`;
    if (results[key] !== undefined) p.result = results[key];
  }
}

function complete(round: RoundRow) {
  round.status = "COMPLETED";
}

// ─── KNOCKOUT: whole brackets ───────────────────────────

describe("KNOCKOUT: a whole bracket, the better seed wins every game", () => {
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 12, 16, 17])("%i players", async (n) => {
    const world = koWorld(n);
    const end = await playToEnd(world);

    // Generation after the final completes the tournament (no further round).
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
    expect(world.tournament.koTotalRounds).toBe(ceilLog2(n));

    const wr = winnerRounds(world);
    expect(wr).toHaveLength(ceilLog2(n));
    expect(wr.map((r) => r.koRoundIndex)).toEqual(wr.map((_, i) => i));
    // Byes only in round 1, to the top seeds.
    expect(byes(wr[0]).map((p) => p.whitePlayerId).sort((a, b) => num(a) - num(b))).toEqual(
      Array.from({ length: pow2(n) - n }, (_, i) => `p${i + 1}`),
    );
    for (const r of wr.slice(1)) expect(byes(r)).toHaveLength(0);
    // N-1 games find the champion; the final is p1 v p2 and p1 wins it.
    expect(wr.reduce((s, r) => s + games(r).length, 0)).toBe(n - 1);
    const final = wr[wr.length - 1];
    expect(games(final)).toHaveLength(1);
    expect(new Set(pairsOf(final)[0])).toEqual(new Set(["p1", "p2"]));
    expect(gameWinner(games(final)[0])).toBe("p1");
    // No third-place match unless asked for.
    expect(world.rounds.some((r) => r.koBracketType === "THIRD_PLACE")).toBe(false);
  });

  it("a bye row of round 1 is never open for a result (it carries the bye result, not NOT_PLAYED)", async () => {
    const world = koWorld(5);
    await gen(world);
    const r1 = roundNo(world, 1);
    expect(byes(r1)).toHaveLength(3);
    for (const b of byes(r1)) expect(b.result).not.toBe("NOT_PLAYED");
    for (const g of games(r1)) expect(g.result).toBe("NOT_PLAYED");
  });

  it("round-1 bye rows and matches never share a bracket slot (slots 1..size/2, each once)", async () => {
    for (const n of [3, 5, 6, 7, 11, 13]) {
      const world = koWorld(n);
      await gen(world);
      const r1 = roundNo(world, 1);
      const slots = r1.pairings.map((p) => p.koBracketSlot);
      expect(new Set(slots).size).toBe(slots.length);
      expect([...slots].sort((a, b) => a! - b!)).toEqual(Array.from({ length: pow2(n) / 2 }, (_, i) => i + 1));
    }
  });
});

describe("KNOCKOUT: too few players", () => {
  it("one active player: refused, no round is created", async () => {
    const world = koWorld(1);
    const r = await gen(world);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect(world.rounds).toHaveLength(0);
  });

  it("two players, one withdrawn before round 1: refused", async () => {
    const world = koWorld(2);
    world.players[1].active = false;
    const r = await gen(world);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(world.rounds).toHaveLength(0);
  });

  it("a player withdrawn before round 1 is not seeded: 5 entered, 1 withdrawn → a bracket of 4 without byes", async () => {
    const world = koWorld(5);
    world.players[0].active = false; // p1, the top seed
    await gen(world);
    const r1 = roundNo(world, 1);
    expect(byes(r1)).toHaveLength(0);
    expect(pairsOf(r1)).toEqual([
      ["p2", "p5"],
      ["p3", "p4"],
    ]);
    expect(world.tournament.koTotalRounds).toBe(2);
  });
});

// ─── Seeding methods ────────────────────────────────────

describe("KNOCKOUT: seeding", () => {
  it("BY_RATING: the highest rating is seed 1 even when its starting rank is last", async () => {
    const world = koWorld(4);
    world.players[3].ratingNational = 2800; // p4
    await gen(world);
    // Seeds by rating: p4, p1, p2, p3 → 1v4 = p4 v p3, 2v3 = p1 v p2.
    expect(pairsOf(roundNo(world, 1))).toEqual([
      ["p4", "p3"],
      ["p1", "p2"],
    ]);
  });

  it("MANUAL: the starting-rank order is the seed order, ratings ignored", async () => {
    const world = koWorld(4, { koSeedingMethod: "MANUAL" });
    world.players[3].ratingNational = 2800; // p4
    await gen(world);
    expect(pairsOf(roundNo(world, 1))).toEqual([
      ["p1", "p4"],
      ["p2", "p3"],
    ]);
  });

  it("RANDOM: every active player is placed exactly once, 1 bye for 7 players", async () => {
    const world = koWorld(7, { koSeedingMethod: "RANDOM" });
    await gen(world);
    const r1 = roundNo(world, 1);
    const seated = r1.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]).filter((x) => x !== null);
    expect(seated.sort()).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "p7"]);
    expect(byes(r1)).toHaveLength(1);
  });
});

// ─── Multi-game matches ─────────────────────────────────

describe("KNOCKOUT: matches of several games", () => {
  it("2 games per match: colours alternate, both games share the match's slot, numbered 1 and 2", async () => {
    const world = koWorld(4, { koGamesPerMatch: 2 });
    await gen(world);
    const r1 = roundNo(world, 1);
    const slot1 = r1.pairings.filter((p) => p.koBracketSlot === 1).sort((a, b) => a.koMatchNumber! - b.koMatchNumber!);
    expect(slot1.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koMatchNumber])).toEqual([
      ["p1", "p4", 1],
      ["p4", "p1", 2],
    ]);
  });

  it("2 games per match, 1.5-0.5 for the underdog: the underdog advances (scores follow the player, not the colour)", async () => {
    const world = koWorld(4, { koGamesPerMatch: 2 });
    await gen(world);
    const r1 = roundNo(world, 1);
    // p4 wins game 1 with black and draws game 2 with white: p4 1.5, p1 0.5.
    setResults(r1, { "p1-p4": "BLACK_WIN", "p4-p1": "DRAW", "p2-p3": "WHITE_WIN", "p3-p2": "BLACK_WIN" });
    complete(r1);
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = roundNo(world, 2);
    expect(new Set(games(final).map((p) => p.whitePlayerId))).toEqual(new Set(["p4", "p2"]));
  });

  it("2 games per match, each side wins with white (1-1): tied → MANUAL policy answers KO_MATCH_TIED", async () => {
    const world = koWorld(4, { koGamesPerMatch: 2, koTiebreakPolicy: "MANUAL" });
    await gen(world);
    const r1 = roundNo(world, 1);
    setResults(r1, { "p1-p4": "WHITE_WIN", "p4-p1": "WHITE_WIN", "p2-p3": "WHITE_WIN", "p3-p2": "BLACK_WIN" });
    complete(r1);
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
    expect((r.body as { tiedMatches: unknown[] }).tiedMatches).toEqual([
      { slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" },
    ]);
  });

  it("3 games per match: the final of 4 players has 3 games, colours W-B-W for the slot-A player", async () => {
    const world = koWorld(4, { koGamesPerMatch: 3 });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    await gen(world);
    const final = roundNo(world, 2);
    expect(final.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koMatchNumber])).toEqual([
      ["p1", "p2", 1],
      ["p2", "p1", 2],
      ["p1", "p2", 3],
    ]);
  });

  it("forfeits count as wins: a forfeit win for the underdog takes it through", async () => {
    const world = koWorld(4);
    await gen(world);
    const r1 = roundNo(world, 1);
    setResults(r1, { "p1-p4": "BLACK_WIN_FORFEIT", "p2-p3": "WHITE_WIN" });
    complete(r1);
    await gen(world);
    expect(pairsOf(roundNo(world, 2))).toEqual([["p4", "p2"]]);
  });
});

// ─── Third-place match ──────────────────────────────────

describe("KNOCKOUT: third-place match", () => {
  it.each([
    [4, ["p3", "p4"]],
    [5, ["p4", "p3"]],
    [8, ["p4", "p3"]],
  ] as const)("%i players: the semi-final losers %j meet in a THIRD_PLACE round created with the final", async (n, losers) => {
    const world = koWorld(n, { koThirdPlaceMatch: true });
    for (let i = 0; i < ceilLog2(n) - 1; i++) {
      await gen(world);
      playOpenRounds(world, favouriteWins);
    }
    const r = await gen(world);
    expect(r.status).toBe(201);
    const third = world.rounds.find((x) => x.koBracketType === "THIRD_PLACE")!;
    const final = winnerRounds(world).at(-1)!;
    expect(third.roundNumber).toBe(final.roundNumber + 1);
    expect(new Set(pairsOf(third)[0])).toEqual(new Set(losers));
    expect(pairsOf(final)[0]).toEqual(["p1", "p2"]);
    // Both played → the bracket is decided.
    playOpenRounds(world, favouriteWins);
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("3 players: only one semi-final is played, so no third-place match (the semi loser is third)", async () => {
    const world = koWorld(3, { koThirdPlaceMatch: true });
    await playToEnd(world);
    expect(world.rounds.some((r) => r.koBracketType === "THIRD_PLACE")).toBe(false);
  });

  it("2 players: the first round is the final, no third-place match", async () => {
    const world = koWorld(2, { koThirdPlaceMatch: true });
    const end = await playToEnd(world);
    expect(end.status).toBe(200);
    expect(world.rounds).toHaveLength(1);
  });

  it("a semi-final loser withdrew: no third-place match, the final is still paired", async () => {
    const world = koWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p4")!.active = false;
    await gen(world);
    expect(world.rounds.some((r) => r.koBracketType === "THIRD_PLACE")).toBe(false);
    expect(pairsOf(roundNo(world, 2))).toEqual([["p1", "p2"]]);
  });

  it("a third-place match of 2 games per match alternates colours like any match", async () => {
    const world = koWorld(4, { koThirdPlaceMatch: true, koGamesPerMatch: 2 });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    await gen(world);
    const third = world.rounds.find((x) => x.koBracketType === "THIRD_PLACE")!;
    // Slot A is the loser of the upper semi-final (p4, lost to p1).
    expect(third.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koMatchNumber])).toEqual([
      ["p4", "p3", 1],
      ["p3", "p4", 2],
    ]);
  });
});

// ─── Withdrawals inside the bracket ─────────────────────

describe("KNOCKOUT: withdrawals after a round (walkovers)", () => {
  it("8 players, p1 withdraws after round 1: its quarter-final opponent p4 gets a bye row, p2 v p3 is played", async () => {
    const world = koWorld(8);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p1")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(201);
    const r2 = roundNo(world, 2);
    expect(byes(r2).map((p) => p.whitePlayerId)).toEqual(["p4"]);
    expect(byes(r2)[0].result).not.toBe("NOT_PLAYED");
    expect(pairsOf(r2)).toEqual([["p2", "p3"]]);
    expect(r2.status).toBe("PAIRED");
  });

  it("8 players, p3 and p4 withdraw after round 1: round 2 is byes only and created COMPLETED; the final p1 v p2 follows", async () => {
    const world = koWorld(8);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    for (const id of ["p3", "p4"]) world.players.find((p) => p.id === id)!.active = false;
    await gen(world);
    const r2 = roundNo(world, 2);
    expect(games(r2)).toHaveLength(0);
    expect(byes(r2).map((p) => p.whitePlayerId).sort()).toEqual(["p1", "p2"]);
    expect(r2.status).toBe("COMPLETED");
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(pairsOf(roundNo(world, 3))).toEqual([["p1", "p2"]]);
  });

  it("4 players, a semi-final winner withdraws: no final is paired, the bracket is decided and the tournament completed", async () => {
    const world = koWorld(4);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p2")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(world.rounds).toHaveLength(1);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("4 players, both semi-final winners withdraw: decided as well (nobody left to play the final)", async () => {
    const world = koWorld(4);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    for (const id of ["p1", "p2"]) world.players.find((p) => p.id === id)!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(world.rounds).toHaveLength(1);
  });

  // D4 Q9: the third-place match does not depend on the final being played.
  it("third-place match on, a semi-final winner withdraws: no final, the third-place match p4 v p3 is still paired; after it the bracket is decided", async () => {
    const world = koWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p2")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(world.rounds).toHaveLength(2);
    const third = roundNo(world, 2);
    expect(third.koBracketType).toBe("THIRD_PLACE");
    expect(new Set(pairsOf(third)[0])).toEqual(new Set(["p3", "p4"]));
    expect(world.rounds.some((x) => x.koBracketType === "WINNER" && x.roundNumber > 1)).toBe(false);
    expect(world.tournament.status).not.toBe("COMPLETED");
    playOpenRounds(world, favouriteWins);
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.rounds).toHaveLength(2);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("third-place match on, a semi-final winner withdraws and the third-place match is level (Armageddon policy): its tiebreak first, then decided", async () => {
    const world = koWorld(4, { koThirdPlaceMatch: true, koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p1")!.active = false;
    await gen(world);
    const third = roundNo(world, 2);
    expect(third.koBracketType).toBe("THIRD_PLACE");
    for (const p of third.pairings) p.result = "DRAW";
    complete(third);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(roundNo(world, 3).koTiebreakStage).toBe("ARMAGEDDON");
  });

  it("third-place match on, a semi-final winner and a semi-final loser withdraw: nothing left to play, decided", async () => {
    const world = koWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    for (const id of ["p2", "p4"]) world.players.find((p) => p.id === id)!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(world.rounds).toHaveLength(1);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("third-place match on, 8 players, a semi-final winner withdraws: the third-place match is the only round paired", async () => {
    const world = koWorld(8, { koThirdPlaceMatch: true });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p1")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(201);
    const third = roundNo(world, 3);
    expect(third.koBracketType).toBe("THIRD_PLACE");
    expect(new Set(pairsOf(third)[0])).toEqual(new Set(["p3", "p4"]));
    expect(world.rounds).toHaveLength(3);
  });

  it("a player who lost and then withdrew changes nothing: the next round is paired as usual", async () => {
    const world = koWorld(8);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p8")!.active = false;
    await gen(world);
    expect(pairsOf(roundNo(world, 2))).toEqual([
      ["p1", "p4"],
      ["p2", "p3"],
    ]);
  });

  it("a bye holder withdraws before round 2 (6 players, p1): the round-1 winner p4 walks over", async () => {
    const world = koWorld(6);
    await gen(world);
    playOpenRounds(world, favouriteWins);
    world.players.find((p) => p.id === "p1")!.active = false;
    await gen(world);
    const r2 = roundNo(world, 2);
    expect(byes(r2).map((p) => p.whitePlayerId)).toEqual(["p4"]);
    expect(pairsOf(r2)).toEqual([["p2", "p3"]]);
  });
});

// ─── Tied matches and the tiebreak policies ─────────────

/** 4 players, round 1 generated; p1 v p4 drawn, p2 beats p3. */
async function tiedSemi(policy: string, extra: Record<string, unknown> = {}) {
  const world = koWorld(4, { koTiebreakPolicy: policy, ...extra });
  await gen(world);
  const r1 = roundNo(world, 1);
  setResults(r1, { "p1-p4": "DRAW", "p2-p3": "WHITE_WIN" });
  complete(r1);
  return world;
}

describe("KNOCKOUT: a tied match and the tiebreak policy", () => {
  it("MANUAL: 409 KO_MATCH_TIED naming only the level match; nothing is created", async () => {
    const world = await tiedSemi("MANUAL");
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
    expect((r.body as { tiedMatches: unknown[] }).tiedMatches).toEqual([
      { slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" },
    ]);
    expect(world.rounds).toHaveLength(1);
  });

  it("MANUAL + a stored resolution for the tied slot: the picked player (p4) advances to the final", async () => {
    const world = await tiedSemi("MANUAL");
    roundNo(world, 1).koManualResolutions = [{ slotNumber: 1, winnerId: "p4" }];
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(pairsOf(roundNo(world, 2))).toEqual([["p4", "p2"]]);
  });

  it("MANUAL + a resolution naming somebody not in the match: still tied, nobody advances by mistake", async () => {
    const world = await tiedSemi("MANUAL");
    roundNo(world, 1).koManualResolutions = [{ slotNumber: 1, winnerId: "p2" }];
    const r = await gen(world);
    expect(r.status).toBe(409);
  });

  it("MANUAL + a resolution for the wrong slot: still tied", async () => {
    const world = await tiedSemi("MANUAL");
    roundNo(world, 1).koManualResolutions = [{ slotNumber: 2, winnerId: "p4" }];
    expect((await gen(world)).status).toBe(409);
  });

  it("ARMAGEDDON: one Armageddon game for the tied slot only, same colours as game 1, parent = round 1", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    const r = await gen(world);
    expect(r.status).toBe(201);
    const tb = roundNo(world, 2);
    expect(tb.koTiebreakStage).toBe("ARMAGEDDON");
    expect(tb.koParentRoundNumber).toBe(1);
    expect(tb.koRoundIndex).toBe(0);
    expect(tb.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koBracketSlot, p.koMatchNumber])).toEqual([
      ["p1", "p4", 1, 1],
    ]);
  });

  it("ARMAGEDDON drawn: black (draw odds) goes through to the final, which is bracket round index 1", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    await gen(world);
    setResults(roundNo(world, 2), { "p1-p4": "DRAW" });
    complete(roundNo(world, 2));
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = roundNo(world, 3);
    expect(final.koBracketType).toBe("WINNER");
    expect(final.koTiebreakStage).toBeNull();
    expect(final.koRoundIndex).toBe(1);
    expect(pairsOf(final)).toEqual([["p4", "p2"]]);
  });

  it("ARMAGEDDON won by white: white goes through", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    await gen(world);
    setResults(roundNo(world, 2), { "p1-p4": "WHITE_WIN" });
    complete(roundNo(world, 2));
    await gen(world);
    expect(pairsOf(roundNo(world, 3))).toEqual([["p1", "p2"]]);
  });

  it("ARMAGEDDON with a forfeit win for black: black goes through", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    await gen(world);
    setResults(roundNo(world, 2), { "p1-p4": "BLACK_WIN_FORFEIT" });
    complete(roundNo(world, 2));
    await gen(world);
    expect(pairsOf(roundNo(world, 3))).toEqual([["p4", "p2"]]);
  });

  it("BLITZ_ARMAGEDDON: a 2-game blitz block first (colours alternate), then Armageddon when the blitz is 1-1", async () => {
    const world = await tiedSemi("BLITZ_ARMAGEDDON");
    await gen(world);
    const blitz = roundNo(world, 2);
    expect(blitz.koTiebreakStage).toBe("BLITZ");
    expect(blitz.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koMatchNumber])).toEqual([
      ["p1", "p4", 1],
      ["p4", "p1", 2],
    ]);
    setResults(blitz, { "p1-p4": "WHITE_WIN", "p4-p1": "WHITE_WIN" });
    complete(blitz);
    await gen(world);
    const arm = roundNo(world, 3);
    expect(arm.koTiebreakStage).toBe("ARMAGEDDON");
    expect(arm.koParentRoundNumber).toBe(2);
    expect(arm.pairings).toHaveLength(1);
    setResults(arm, { "p1-p4": "DRAW" });
    complete(arm);
    await gen(world);
    expect(pairsOf(roundNo(world, 4))).toEqual([["p4", "p2"]]);
    expect(roundNo(world, 4).koRoundIndex).toBe(1);
  });

  it("BLITZ_ARMAGEDDON: a decisive blitz block (p4 1.5-0.5) ends it, no Armageddon", async () => {
    const world = await tiedSemi("BLITZ_ARMAGEDDON");
    await gen(world);
    const blitz = roundNo(world, 2);
    setResults(blitz, { "p1-p4": "BLACK_WIN", "p4-p1": "DRAW" });
    complete(blitz);
    const r = await gen(world);
    expect(r.status).toBe(201);
    const next = roundNo(world, 3);
    expect(next.koTiebreakStage).toBeNull();
    expect(pairsOf(next)).toEqual([["p4", "p2"]]);
  });

  it("FIDE_FULL: rapid → blitz → Armageddon, each a child of the one before", async () => {
    const world = await tiedSemi("FIDE_FULL");
    await gen(world);
    const rapid = roundNo(world, 2);
    expect(rapid.koTiebreakStage).toBe("RAPID");
    expect(rapid.pairings).toHaveLength(2);
    setResults(rapid, { "p1-p4": "DRAW", "p4-p1": "DRAW" });
    complete(rapid);
    await gen(world);
    const blitz = roundNo(world, 3);
    expect(blitz.koTiebreakStage).toBe("BLITZ");
    expect(blitz.koParentRoundNumber).toBe(2);
    setResults(blitz, { "p1-p4": "BLACK_WIN", "p4-p1": "BLACK_WIN" });
    complete(blitz);
    await gen(world);
    const arm = roundNo(world, 4);
    expect(arm.koTiebreakStage).toBe("ARMAGEDDON");
    expect(arm.koParentRoundNumber).toBe(3);
    setResults(arm, { "p1-p4": "WHITE_WIN" });
    complete(arm);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(pairsOf(roundNo(world, 5))).toEqual([["p1", "p2"]]);
  });

  it("FIDE_FULL: a decisive rapid block (2-0 for p1) advances p1 straight away", async () => {
    const world = await tiedSemi("FIDE_FULL");
    await gen(world);
    const rapid = roundNo(world, 2);
    setResults(rapid, { "p1-p4": "WHITE_WIN", "p4-p1": "BLACK_WIN" });
    complete(rapid);
    await gen(world);
    expect(roundNo(world, 3).koTiebreakStage).toBeNull();
    expect(pairsOf(roundNo(world, 3))).toEqual([["p1", "p2"]]);
  });

  it("both matches tied: one tiebreak round holds both slots", async () => {
    const world = koWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    const r1 = roundNo(world, 1);
    setResults(r1, { "p1-p4": "DRAW", "p2-p3": "DRAW" });
    complete(r1);
    await gen(world);
    const tb = roundNo(world, 2);
    expect(tb.pairings.map((p) => p.koBracketSlot).sort()).toEqual([1, 2]);
    // Both Armageddons drawn: both blacks (p4, p3) meet in the final.
    setResults(tb, { "p1-p4": "DRAW", "p2-p3": "DRAW" });
    complete(tb);
    await gen(world);
    expect(new Set(pairsOf(roundNo(world, 3))[0])).toEqual(new Set(["p4", "p3"]));
  });

  it("a tied final under ARMAGEDDON: the Armageddon decides the champion and the tournament completes", async () => {
    const world = koWorld(2, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    setResults(roundNo(world, 1), { "p1-p2": "DRAW" });
    complete(roundNo(world, 1));
    await gen(world);
    expect(roundNo(world, 2).koTiebreakStage).toBe("ARMAGEDDON");
    setResults(roundNo(world, 2), { "p1-p2": "DRAW" });
    complete(roundNo(world, 2));
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("a tied semi-final with the third-place match on: the third-place match waits until the tiebreak is decided", async () => {
    const world = await tiedSemi("ARMAGEDDON", { koThirdPlaceMatch: true });
    await gen(world);
    expect(world.rounds.some((r) => r.koBracketType === "THIRD_PLACE")).toBe(false);
    setResults(roundNo(world, 2), { "p1-p4": "DRAW" });
    complete(roundNo(world, 2));
    await gen(world);
    const third = world.rounds.find((r) => r.koBracketType === "THIRD_PLACE")!;
    // p4 won the Armageddon; p1 (its loser) and p3 play for third.
    expect(new Set(pairsOf(third)[0])).toEqual(new Set(["p1", "p3"]));
  });
});

// D4 Q4: a double forfeit (neither player appeared, FIDE Laws Art. 6.7.1:
// each loses the game) leaves the match 0–0. Nobody advances automatically
// and no tiebreak game is paired between two absent players: the arbiter
// decides with the manual pick, as the event's regulations say.
describe("KNOCKOUT: a double-forfeited match (D4 Q4)", () => {
  async function doubleForfeitSemi(policy: string) {
    const world = koWorld(4, { koTiebreakPolicy: policy });
    await gen(world);
    const r1 = roundNo(world, 1);
    setResults(r1, { "p1-p4": "DOUBLE_FORFEIT", "p2-p3": "DRAW" });
    complete(r1);
    return world;
  }

  it.each(["ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL"])(
    "%s: 409 KO_MATCH_TIED naming only the double-forfeited match; nothing is created",
    async (policy) => {
      const world = await doubleForfeitSemi(policy);
      const r = await gen(world);
      expect(r.status).toBe(409);
      expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
      expect((r.body as { tiedMatches: unknown[] }).tiedMatches).toEqual([
        { slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" },
      ]);
      // The error says that no game was played and the arbiter picks who advances.
      expect((r.body as { error: string }).error).toContain("koMatchDoubleForfeit");
      expect(world.rounds).toHaveLength(1);
    },
  );

  it("ARMAGEDDON: once the arbiter picked p4, the drawn p2-p3 gets its Armageddon game", async () => {
    const world = await doubleForfeitSemi("ARMAGEDDON");
    roundNo(world, 1).koManualResolutions = [{ slotNumber: 1, winnerId: "p4" }];
    const r = await gen(world);
    expect(r.status).toBe(201);
    const tb = roundNo(world, 2);
    expect(tb.koTiebreakStage).toBe("ARMAGEDDON");
    expect(pairsOf(tb)).toEqual([["p2", "p3"]]);
  });

  it("a played draw is still broken by its tiebreak (only no game at all goes to the arbiter)", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(roundNo(world, 2).koTiebreakStage).toBe("ARMAGEDDON");
  });

  it("MANUAL: both level matches go to the arbiter, the double-forfeited one included", async () => {
    const world = await doubleForfeitSemi("MANUAL");
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { tiedMatches: { slotNumber: number }[] }).tiedMatches.map((m) => m.slotNumber)).toEqual([1, 2]);
    expect((r.body as { error: string }).error).toContain("koMatchDoubleForfeit");
  });

  it("a double forfeit in a tiebreak game (FIDE_FULL, rapid stage): KO_MATCH_TIED for that tiebreak round", async () => {
    const world = await tiedSemi("FIDE_FULL");
    await gen(world);
    const tb = roundNo(world, 2);
    expect(tb.koTiebreakStage).toBe("RAPID");
    for (const p of tb.pairings) if (p.koBracketSlot === 1) p.result = "DOUBLE_FORFEIT";
    complete(tb);
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
    expect((r.body as { roundNumber: number }).roundNumber).toBe(2);
  });
});

describe("KNOCKOUT: a level match whose player withdrew (withdrawn = walkover, D4 Q3)", () => {
  const withdraw = (world: World, id: string) => {
    world.players.find((p) => p.id === id)!.active = false;
  };

  it.each(["ARMAGEDDON", "FIDE_FULL", "MANUAL"])(
    "%s: p1-p4 drawn, p4 withdrawn → no tiebreak game, p1 advances to the final against p2",
    async (policy) => {
      const world = await tiedSemi(policy);
      withdraw(world, "p4");
      const r = await gen(world);
      expect(r.status).toBe(201);
      expect(world.rounds.some((x) => x.koTiebreakStage !== null)).toBe(false);
      const final = roundNo(world, 2);
      expect(final.koBracketType).toBe("WINNER");
      expect(final.koRoundIndex).toBe(1);
      expect(new Set(pairsOf(final)[0])).toEqual(new Set(["p1", "p2"]));
    },
  );

  it("the white player of the level match withdrew: black advances", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    withdraw(world, "p1");
    await gen(world);
    expect(new Set(pairsOf(roundNo(world, 2))[0])).toEqual(new Set(["p4", "p2"]));
  });

  it("both players of the level match withdrew: nobody advances, the other finalist is champion", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    withdraw(world, "p1");
    withdraw(world, "p4");
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
    expect(world.rounds.some((x) => x.koTiebreakStage !== null)).toBe(false);
  });

  it("a withdrawal after the tiebreak sub-round was paired: that sub-round stays (the arbiter scores the forfeit)", async () => {
    const world = await tiedSemi("ARMAGEDDON");
    await gen(world);
    const tb = roundNo(world, 2);
    expect(tb.koTiebreakStage).toBe("ARMAGEDDON");
    withdraw(world, "p4");
    expect(pairsOf(tb)).toEqual([["p1", "p4"]]);
  });

  it("a level final, one finalist withdrawn: the other is champion, no tiebreak", async () => {
    const world = koWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpenRounds(world, favouriteWins);
    await gen(world);
    const final = roundNo(world, 2);
    setResults(final, { "p1-p2": "DRAW" });
    complete(final);
    withdraw(world, "p1");
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
    expect(world.rounds).toHaveLength(2);
  });

  it("the level match of the players still active is still broken by its tiebreak", async () => {
    const world = koWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    setResults(roundNo(world, 1), { "p1-p4": "DRAW", "p2-p3": "DRAW" });
    complete(roundNo(world, 1));
    withdraw(world, "p4");
    await gen(world);
    const tb = roundNo(world, 2);
    expect(tb.koTiebreakStage).toBe("ARMAGEDDON");
    expect(pairsOf(tb)).toEqual([["p2", "p3"]]);
  });
});

// ─── A level third-place match ──────────────────────────

/** 4 players, third place on: semis played (favourites win), final + third-place match generated. */
async function finalAndThirdPlace(policy: string) {
  const world = koWorld(4, { koThirdPlaceMatch: true, koTiebreakPolicy: policy });
  await gen(world);
  playOpenRounds(world, favouriteWins);
  await gen(world);
  return { world, final: roundNo(world, 2), third: roundNo(world, 3) };
}

describe("KNOCKOUT: a level third-place match is broken like any knockout match", () => {
  it("ARMAGEDDON: a drawn third-place match gets its Armageddon (a THIRD_PLACE tiebreak round), the tournament stays open", async () => {
    const { world, final, third } = await finalAndThirdPlace("ARMAGEDDON");
    setResults(final, { "p1-p2": "WHITE_WIN" });
    complete(final);
    setResults(third, { "p4-p3": "DRAW" });
    complete(third);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(world.tournament.status).not.toBe("COMPLETED");
    const tb = roundNo(world, 4);
    expect(tb.koBracketType).toBe("THIRD_PLACE");
    expect(tb.koTiebreakStage).toBe("ARMAGEDDON");
    expect(tb.koParentRoundNumber).toBe(3);
    expect(tb.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koMatchNumber])).toEqual([["p4", "p3", 1]]);
    // The Armageddon is drawn: black (p3) is third; now the bracket is decided.
    setResults(tb, { "p4-p3": "DRAW" });
    complete(tb);
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("FIDE_FULL: rapid, then blitz for a third-place match still level after the rapid", async () => {
    const { world, final, third } = await finalAndThirdPlace("FIDE_FULL");
    setResults(final, { "p1-p2": "WHITE_WIN" });
    complete(final);
    setResults(third, { "p4-p3": "DRAW" });
    complete(third);
    await gen(world);
    const rapid = roundNo(world, 4);
    expect([rapid.koBracketType, rapid.koTiebreakStage]).toEqual(["THIRD_PLACE", "RAPID"]);
    expect(rapid.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.koMatchNumber])).toEqual([
      ["p4", "p3", 1],
      ["p3", "p4", 2],
    ]);
    setResults(rapid, { "p4-p3": "WHITE_WIN", "p3-p4": "WHITE_WIN" });
    complete(rapid);
    await gen(world);
    const blitz = roundNo(world, 5);
    expect([blitz.koBracketType, blitz.koTiebreakStage, blitz.koParentRoundNumber]).toEqual(["THIRD_PLACE", "BLITZ", 4]);
    setResults(blitz, { "p4-p3": "WHITE_WIN", "p3-p4": "DRAW" });
    complete(blitz);
    expect((await gen(world)).status).toBe(200);
  });

  it("MANUAL: a drawn third-place match answers KO_MATCH_TIED for the third-place round instead of completing", async () => {
    const { world, final, third } = await finalAndThirdPlace("MANUAL");
    setResults(final, { "p1-p2": "WHITE_WIN" });
    complete(final);
    setResults(third, { "p4-p3": "DRAW" });
    complete(third);
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
    expect((r.body as { roundNumber: number }).roundNumber).toBe(3);
    expect(world.tournament.status).not.toBe("COMPLETED");
    // The arbiter picks p3: the bracket is decided.
    third.koManualResolutions = [{ slotNumber: 1, winnerId: "p3" }];
    expect((await gen(world)).status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("a decided third-place match and a decided final: completed at once", async () => {
    const { world, final, third } = await finalAndThirdPlace("ARMAGEDDON");
    setResults(final, { "p1-p2": "BLACK_WIN" });
    complete(final);
    setResults(third, { "p4-p3": "BLACK_WIN" });
    complete(third);
    expect((await gen(world)).status).toBe(200);
  });

  it("final and third-place match both drawn: the final's tiebreak comes first, then the third-place one", async () => {
    const { world, final, third } = await finalAndThirdPlace("ARMAGEDDON");
    setResults(final, { "p1-p2": "DRAW" });
    complete(final);
    setResults(third, { "p4-p3": "DRAW" });
    complete(third);
    await gen(world);
    const finalTb = roundNo(world, 4);
    expect([finalTb.koBracketType, finalTb.koTiebreakStage, finalTb.koParentRoundNumber]).toEqual(["WINNER", "ARMAGEDDON", 2]);
    setResults(finalTb, { "p1-p2": "WHITE_WIN" });
    complete(finalTb);
    await gen(world);
    const thirdTb = roundNo(world, 5);
    expect([thirdTb.koBracketType, thirdTb.koTiebreakStage, thirdTb.koParentRoundNumber]).toEqual(["THIRD_PLACE", "ARMAGEDDON", 3]);
    setResults(thirdTb, { "p4-p3": "WHITE_WIN" });
    complete(thirdTb);
    expect((await gen(world)).status).toBe(200);
  });
});

// ─── KNOCKOUT_TEAM ──────────────────────────────────────

const teamGames = (r: RoundRow) => r.teamPairings.filter((m) => m.awayTeamId !== null);
const teamByes = (r: RoundRow) => r.teamPairings.filter((m) => m.awayTeamId === null);

describe("KNOCKOUT_TEAM: a whole bracket, the home team (the better seed) wins every match", () => {
  it.each([2, 3, 4, 5, 6, 7, 8, 9])("%i teams", async (n) => {
    const world = teamWorld(n);
    const end = await playToEnd(world);
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
    expect(world.tournament.koTotalRounds).toBe(ceilLog2(n));
    const wr = winnerRounds(world);
    expect(wr).toHaveLength(ceilLog2(n));
    expect(teamByes(wr[0]).map((m) => m.homeTeamId).sort()).toEqual(
      Array.from({ length: pow2(n) - n }, (_, i) => `t${i + 1}`).sort(),
    );
    expect(wr.reduce((s, r) => s + teamGames(r).length, 0)).toBe(n - 1);
    const final = teamGames(wr.at(-1)!);
    expect(final).toHaveLength(1);
    expect([final[0].homeTeamId, final[0].awayTeamId]).toEqual(["t1", "t2"]);
  });
});

describe("KNOCKOUT_TEAM: tied matches, withdrawals, too few teams", () => {
  async function tiedTeamSemi() {
    const world = teamWorld(4, { koTiebreakPolicy: "MANUAL" });
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of teamGames(r1)) {
      if (m.homeTeamId === "t1") {
        m.homeScore = 1;
        m.awayScore = 1;
      } else {
        m.homeScore = 2;
        m.awayScore = 0;
      }
    }
    complete(r1);
    return world;
  }

  it("a level team match (1-1 on two boards): 409 KO_MATCH_TIED naming the two teams", async () => {
    const world = await tiedTeamSemi();
    const r = await gen(world);
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("KO_MATCH_TIED");
    // D3.5: each tied team match carries its Berlin count (0:0 here: the
    // scores were set without board results).
    expect((r.body as { tiedMatches: unknown[] }).tiedMatches).toEqual([
      { slotNumber: 1, whitePlayerId: "t1", blackPlayerId: "t4", berlin: { white: 0, black: 0 } },
    ]);
  });

  it("a level team match resolved by the arbiter for the away team: it plays the final", async () => {
    const world = await tiedTeamSemi();
    roundNo(world, 1).koManualResolutions = [{ slotNumber: 1, winnerId: "t4" }];
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = teamGames(roundNo(world, 2));
    expect([final[0].homeTeamId, final[0].awayTeamId]).toEqual(["t4", "t2"]);
  });

  it("a team that won and then withdrew: its next opponent advances by a bye match", async () => {
    const world = teamWorld(8);
    await gen(world);
    playOpenRounds(world);
    world.teams.find((t) => t.id === "t2")!.active = false;
    await gen(world);
    const r2 = roundNo(world, 2);
    expect(teamByes(r2).map((m) => m.homeTeamId)).toEqual(["t3"]);
    expect(teamGames(r2).map((m) => [m.homeTeamId, m.awayTeamId])).toEqual([["t1", "t4"]]);
  });

  it("a team finalist withdraws: no final, the bracket is decided", async () => {
    const world = teamWorld(4);
    await gen(world);
    playOpenRounds(world);
    world.teams.find((t) => t.id === "t1")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(world.rounds).toHaveLength(1);
    expect(world.tournament.status).toBe("COMPLETED");
  });

  it("a team withdrawn before round 1 is not seeded: 3 entered, 1 withdrawn → a single final", async () => {
    const world = teamWorld(3);
    world.teams[0].active = false;
    await gen(world);
    const r1 = roundNo(world, 1);
    expect(teamByes(r1)).toHaveLength(0);
    expect(teamGames(r1).map((m) => [m.homeTeamId, m.awayTeamId])).toEqual([["t2", "t3"]]);
    expect(world.tournament.koTotalRounds).toBe(1);
  });

  it("one active team: refused", async () => {
    const world = teamWorld(2);
    world.teams[1].active = false;
    const r = await gen(world);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(world.rounds).toHaveLength(0);
  });

  it("2 games per team match: the second game swaps home and away", async () => {
    const world = teamWorld(2, { koGamesPerMatch: 2 });
    await gen(world);
    const r1 = roundNo(world, 1);
    expect(
      teamGames(r1)
        .sort((a, b) => a.koMatchNumber! - b.koMatchNumber!)
        .map((m) => [m.homeTeamId, m.awayTeamId, m.koMatchNumber]),
    ).toEqual([
      ["t1", "t2", 1],
      ["t2", "t1", 2],
    ]);
  });

  it("2 games per team match won 2-0 and 1-1 by the away team of game 1: home/away swap is scored per team", async () => {
    const world = teamWorld(4, { koGamesPerMatch: 2 });
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of teamGames(r1)) {
      // t4 wins game 1 away 2-0, game 2 (t4 home) 1-1 → t4 3, t1 1.
      if (m.homeTeamId === "t1") [m.homeScore, m.awayScore] = [0, 2];
      else if (m.homeTeamId === "t4") [m.homeScore, m.awayScore] = [1, 1];
      else [m.homeScore, m.awayScore] = m.homeTeamId === "t2" ? [2, 0] : [0, 2];
    }
    complete(r1);
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = teamGames(roundNo(world, 2)).find((m) => m.koMatchNumber === 1)!;
    expect([final.homeTeamId, final.awayTeamId]).toEqual(["t4", "t2"]);
  });

  it.todo(
    "KNOCKOUT_TEAM with koThirdPlaceMatch: the form offers the checkbox, but the team generator never creates a THIRD_PLACE round (open question)",
  );
  it.todo(
    "KNOCKOUT_TEAM with a tiebreak policy other than MANUAL: a level team match answers KO_MATCH_TIED instead of a tiebreak round (open question)",
  );
});
