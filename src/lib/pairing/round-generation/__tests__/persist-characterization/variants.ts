/**
 * Every round-creating transaction of the generators, as scenarios
 * (docs/plans/entropy-refactoring-round-2.md, Issue 2, step 0).
 *
 * Each variant builds its tournament, plays any earlier rounds (unrecorded)
 * and records one generation through `generateRounds` — the entry point the
 * rounds POST calls after its prelude. The family files snapshot the
 * recordings (the contract the move onto `persistGeneratedRound` must keep);
 * invariants.test.ts checks the cross-cutting intents on every one of them.
 *
 * `tx` names the transaction a variant drives, as `file#n` in source order
 * (n-th `db.$transaction` of the file at step 0), or null when the plan
 * writes outside a transaction (a decided bracket).
 */
import { vi } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import { setEngineOutput } from "./mocks";
import {
  addPlayers,
  addTeams,
  generate,
  newWorld,
  withAcknowledged,
  withTournamentFields,
  playOpenRounds,
  type Recording,
  type ResultRule,
} from "./harness";
import { pairingRow, roundRow, type World } from "./world";

export type Family =
  | "swiss"
  | "swiss-team"
  | "round-robin"
  | "rr-team"
  | "wam"
  | "knockout"
  | "knockout-team"
  | "double-elimination"
  | "manual"
  | "stage";

export interface Variant {
  name: string;
  family: Family;
  /** The tournament type the variant is (a pipeline stage: the tournament's type). */
  type: TournamentType;
  /** The transaction it drives: `knockout-individual.ts#2`; null = no transaction. */
  tx: string | null;
  /** True when the recorded generation creates round 1 of the tournament. */
  roundOne: boolean;
  run: () => Promise<Recording>;
}

const variants: Variant[] = [];
function variant(v: Variant): void {
  variants.push(v);
}

/** One completed Swiss round 1 of `ids` (1–2, 3–4, …; an odd one out gets a bye). */
function playedSwissRound(world: World, ids: string[], roundNumber = 1): void {
  const round = roundRow({ id: `round-${roundNumber}`, roundNumber, status: "COMPLETED", pairingSystem: "SWISS" });
  for (let i = 0; i + 1 < ids.length; i += 2) {
    round.pairings.push(
      pairingRow(round.id, { boardNumber: i / 2 + 1, whitePlayerId: ids[i], blackPlayerId: ids[i + 1], result: "WHITE_WIN" }),
    );
  }
  if (ids.length % 2 === 1) {
    round.pairings.push(
      pairingRow(round.id, { boardNumber: Math.ceil(ids.length / 2), whitePlayerId: ids[ids.length - 1], result: "FULL_POINT_BYE" }),
    );
  }
  world.rounds.push(round);
}

// ─── SWISS (swiss.ts) ───────────────────────────────────────────────

variant({
  name: "swiss: round 1 from SETUP, rating snapshot, engine bye",
  family: "swiss",
  type: "SWISS",
  tx: "swiss.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("SWISS");
    addPlayers(world, 5);
    setEngineOutput({ pairings: [{ white: "p1", black: "p3" }, { white: "p4", black: "p2" }], byes: [{ player: "p5" }] });
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "swiss: round 1 forced over an unsorted start (the override rides on ROUND_GENERATED)",
  family: "swiss",
  type: "SWISS",
  tx: "swiss.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("SWISS");
    addPlayers(world, 4);
    setEngineOutput({ pairings: [{ white: "p1", black: "p3" }, { white: "p4", black: "p2" }], byes: [] });
    return generate(world, {
      nextRoundNumber: 1,
      startingOrderOverride: {
        criterion: "NATIONAL_RATING",
        fideRatingType: "FIDE_STANDARD",
        fideRelevant: true,
        violations: { players: true },
      },
    });
  },
});

variant({
  name: "swiss: round 2 reuses the PENDING placeholder that carries an approved bye request",
  family: "swiss",
  type: "SWISS",
  tx: "swiss.ts#1",
  roundOne: false,
  run: async () => {
    const world = newWorld("SWISS", { status: "IN_PROGRESS" }, { status: "ACTIVE" });
    const ids = addPlayers(world, 5);
    playedSwissRound(world, ids);
    world.rounds.push(roundRow({ id: "round-pending", roundNumber: 2, status: "PENDING" }));
    world.excludedRounds.push({ id: "ex-1", roundId: "round-pending", playerId: "p5", status: "APPROVED" });
    setEngineOutput({ pairings: [{ white: "p3", black: "p1" }, { white: "p2", black: "p4" }], byes: [] });
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "swiss: round 2 over a completed tournament and the round budget, both accepted",
  family: "swiss",
  type: "SWISS",
  tx: "swiss.ts#1",
  roundOne: false,
  run: async () => {
    const world = newWorld("SWISS", { status: "COMPLETED", rounds: 1 }, { status: "COMPLETED", rounds: 1 });
    const ids = addPlayers(world, 4);
    playedSwissRound(world, ids);
    setEngineOutput({ pairings: [{ white: "p3", black: "p1" }, { white: "p2", black: "p4" }], byes: [] });
    return generate(world, { nextRoundNumber: 2, acknowledged: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] });
  },
});

variant({
  name: "swiss: round 2 with Chess960 (one position per game)",
  family: "swiss",
  type: "SWISS",
  tx: "swiss.ts#1",
  roundOne: false,
  run: async () => {
    const world = newWorld("SWISS", { status: "IN_PROGRESS", chess960: true, chess960Mode: "GAME" }, { status: "ACTIVE" });
    const ids = addPlayers(world, 5);
    playedSwissRound(world, ids);
    setEngineOutput({ pairings: [{ white: "p3", black: "p1" }, { white: "p2", black: "p5" }], byes: [{ player: "p4" }] });
    return generate(world, { nextRoundNumber: 2 });
  },
});

// ─── SWISS_TEAM (swiss-team.ts) ─────────────────────────────────────

variant({
  name: "swiss-team: round 1 from SETUP with a team bye",
  family: "swiss-team",
  type: "SWISS_TEAM",
  tx: "swiss-team.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("SWISS_TEAM");
    addTeams(world, 3);
    setEngineOutput({ pairings: [{ white: "t1", black: "t2" }], byes: [{ player: "t3" }] });
    return generate(world, { nextRoundNumber: 1 });
  },
});

/** A Swiss-team tournament of four teams with round 1 generated and played. */
async function swissTeamAfterRoundOne(fields: Record<string, unknown> = {}): Promise<World> {
  const world = newWorld("SWISS_TEAM", fields);
  addTeams(world, 4);
  setEngineOutput({ pairings: [{ white: "t1", black: "t3" }, { white: "t4", black: "t2" }], byes: [] });
  await generate(world, { nextRoundNumber: 1 });
  playOpenRounds(world);
  setEngineOutput({ pairings: [{ white: "t2", black: "t1" }, { white: "t3", black: "t4" }], byes: [] });
  return world;
}

variant({
  name: "swiss-team: round 2 with Chess960 (one position per round)",
  family: "swiss-team",
  type: "SWISS_TEAM",
  tx: "swiss-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await swissTeamAfterRoundOne({ chess960: true, chess960Mode: "ROUND" });
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  // MARKED PIN (entropy round 2, differences to verify): the Swiss-team
  // generator DELETES a PENDING placeholder of the round (its ExcludedRound
  // rows go with it, cascade); the individual Swiss generator reuses it.
  name: "swiss-team: round 2 deletes the PENDING placeholder (its exclusions with it)",
  family: "swiss-team",
  type: "SWISS_TEAM",
  tx: "swiss-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await swissTeamAfterRoundOne();
    world.rounds.push(roundRow({ id: "round-pending", roundNumber: 2, status: "PENDING" }));
    world.excludedRounds.push({ id: "ex-1", roundId: "round-pending", playerId: "t1.2", status: "APPROVED" });
    return generate(world, { nextRoundNumber: 2 });
  },
});

// ─── ROUND_ROBIN (round-robin.ts) ───────────────────────────────────

variant({
  name: "round-robin: standard schedule of three players (a bye every round)",
  family: "round-robin",
  type: "ROUND_ROBIN",
  tx: "round-robin.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("ROUND_ROBIN");
    addPlayers(world, 3);
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "round-robin: Scheveningen schedule (groups A and B)",
  family: "round-robin",
  type: "ROUND_ROBIN",
  tx: "round-robin.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("ROUND_ROBIN", { rrMode: "scheveningen" });
    addPlayers(world, 4, (i) => ({ group: i < 2 ? "A" : "B" }));
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "round-robin: simultaneous schedule with Chess960 (one position per tournament)",
  family: "round-robin",
  type: "ROUND_ROBIN",
  tx: "round-robin.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("ROUND_ROBIN", { rrMode: "simultaneous", rrHostPlayerId: "p1", chess960: true, chess960Mode: "TOURNAMENT" });
    addPlayers(world, 3);
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "round-robin: grouped stage (roster rebuilt, two groups)",
  family: "round-robin",
  type: "ROUND_ROBIN",
  tx: "round-robin.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("ROUND_ROBIN");
    addPlayers(world, 4);
    world.stageGroups.push(
      { id: "group-a", stageId: "stage-0", index: 0, name: "A" },
      { id: "group-b", stageId: "stage-0", index: 1, name: "B" },
    );
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "round-robin: random seed order (Math.random drawn by shuffleInPlace)",
  family: "round-robin",
  type: "ROUND_ROBIN",
  tx: "round-robin.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("ROUND_ROBIN", { rrSortOrder: "random" });
    addPlayers(world, 3);
    return withRandom([0.1, 0.9, 0.5], () => generate(world, { nextRoundNumber: 1 }));
  },
});

variant({
  name: "round-robin: manual mode, one empty round from SETUP",
  family: "round-robin",
  type: "ROUND_ROBIN",
  tx: "round-robin.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("ROUND_ROBIN", { rrMode: "manual" });
    addPlayers(world, 4);
    return generate(world, { nextRoundNumber: 1 });
  },
});

// ─── RR_TEAM (rr-team.ts) ───────────────────────────────────────────

variant({
  name: "rr-team: standard schedule of three teams (a team bye every round)",
  family: "rr-team",
  type: "RR_TEAM",
  tx: "rr-team.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("RR_TEAM");
    addTeams(world, 3);
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "rr-team: grouped stage (team roster rebuilt, two groups)",
  family: "rr-team",
  type: "RR_TEAM",
  tx: "rr-team.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("RR_TEAM");
    addTeams(world, 4);
    world.stageGroups.push(
      { id: "group-a", stageId: "stage-0", index: 0, name: "A" },
      { id: "group-b", stageId: "stage-0", index: 1, name: "B" },
    );
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  // rr-team draws a random seed order with shuffleInPlace, as the individual
  // round robin (its inline Fisher-Yates of step 0 went in 153d371a);
  // invariants.test.ts shows the two draw the same order from the same
  // Math.random values.
  name: "rr-team: random seed order (Math.random drawn by shuffleInPlace)",
  family: "rr-team",
  type: "RR_TEAM",
  tx: "rr-team.ts#2",
  roundOne: true,
  run: async () => {
    const world = newWorld("RR_TEAM", { rrSortOrder: "random" });
    addTeams(world, 3);
    return withRandom([0.1, 0.9, 0.5], () => generate(world, { nextRoundNumber: 1 }));
  },
});

variant({
  name: "rr-team: manual mode, one empty round from SETUP",
  family: "rr-team",
  type: "RR_TEAM",
  tx: "rr-team.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("RR_TEAM", { rrMode: "manual" });
    addTeams(world, 4);
    return generate(world, { nextRoundNumber: 1 });
  },
});

// ─── WAM (wam.ts) ───────────────────────────────────────────────────

variant({
  name: "wam: group phase of two groups (a bye in the odd group)",
  family: "wam",
  type: "WAM",
  tx: "wam.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("WAM");
    addPlayers(world, 5, (i) => ({ group: i < 3 ? "A" : "B" }));
    return generate(world, { nextRoundNumber: 1 });
  },
});

// ─── KNOCKOUT, single elimination (knockout-individual.ts) ──────────

variant({
  name: "knockout: first round from SETUP (a bye for the top seed), Chess960 per round",
  family: "knockout",
  type: "KNOCKOUT",
  tx: "knockout-individual.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", chess960: true, chess960Mode: "ROUND" }, { rounds: 0 });
    addPlayers(world, 3);
    return generate(world, { nextRoundNumber: 1 });
  },
});

variant({
  name: "knockout: first round forced over an unsorted start (the override rides on ROUND_GENERATED)",
  family: "knockout",
  type: "KNOCKOUT",
  tx: "knockout-individual.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
    addPlayers(world, 4);
    return generate(world, {
      nextRoundNumber: 1,
      startingOrderOverride: { criterion: "NATIONAL_RATING", fideRelevant: false, violations: { players: true } },
    });
  },
});

/** A single-elimination bracket of `n` players with its first round generated. */
async function knockoutAfterRoundOne(n: number, fields: Record<string, unknown> = {}): Promise<World> {
  const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", ...fields }, { rounds: 0 });
  addPlayers(world, n);
  await generate(world, { nextRoundNumber: 1 });
  return world;
}

variant({
  name: "knockout: advance to the final",
  family: "knockout",
  type: "KNOCKOUT",
  tx: "knockout-individual.ts#3",
  roundOne: false,
  run: async () => {
    const world = await knockoutAfterRoundOne(4);
    playOpenRounds(world);
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout: advance to the final and the third-place match",
  family: "knockout",
  type: "KNOCKOUT",
  tx: "knockout-individual.ts#3",
  roundOne: false,
  run: async () => {
    const world = await knockoutAfterRoundOne(4, { koThirdPlaceMatch: true });
    playOpenRounds(world);
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout: tiebreak sub-round for a drawn match (FIDE_FULL: rapid)",
  family: "knockout",
  type: "KNOCKOUT",
  tx: "knockout-individual.ts#2",
  roundOne: false,
  run: async () => {
    const world = await knockoutAfterRoundOne(4, { koTiebreakPolicy: "FIDE_FULL" });
    playOpenRounds(world, (_round, game) => (game.whitePlayerId === "p1" ? "DRAW" : "WHITE_WIN"));
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout: decided bracket completes the tournament (no transaction)",
  family: "knockout",
  type: "KNOCKOUT",
  tx: null,
  roundOne: false,
  run: async () => {
    const world = await knockoutAfterRoundOne(4);
    playOpenRounds(world);
    await generate(world, { nextRoundNumber: 2 });
    playOpenRounds(world);
    return generate(world, { nextRoundNumber: 3 });
  },
});

// ─── KNOCKOUT, double elimination (knockout-double-elim.ts) ─────────

/**
 * The grand-final rule: whoever did not win the winner bracket wins every
 * grand-final game (under BRACKET_RESET that forces the reset); every other
 * game goes to white.
 */
export function lbChampionWinsGrandFinal(world: World): ResultRule {
  return (round, game) => {
    if (round.koBracketType !== "GRAND_FINAL" && round.koBracketType !== "GRAND_FINAL_RESET") return "WHITE_WIN";
    const winnerRounds = world.rounds
      .filter((r) => r.koBracketType === "WINNER" && r.status === "COMPLETED")
      .sort((a, b) => b.roundNumber - a.roundNumber);
    const wbChampion = winnerRounds[0].pairings.find((p) => p.blackPlayerId !== null)!.whitePlayerId;
    return game.whitePlayerId === wbChampion ? "BLACK_WIN" : "WHITE_WIN";
  };
}

/**
 * A double-elimination bracket of four players played up to (not including)
 * generation `step` (1 = the first round): every round generated, then played
 * with `lbChampionWinsGrandFinal`. Returns the world and the next round number.
 */
export async function doubleElimBefore(step: number, mode: "SINGLE_FINAL" | "BRACKET_RESET", fields: Record<string, unknown> = {}) {
  const world = newWorld(
    "KNOCKOUT",
    { koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: mode, ...fields },
    { rounds: 0 },
  );
  addPlayers(world, 4);
  let next = 1;
  for (let s = 1; s < step; s++) {
    const recorded = await generate(world, { nextRoundNumber: next });
    if (recorded.status !== 201) throw new Error(`double elimination step ${s}: ${JSON.stringify(recorded.body)}`);
    playOpenRounds(world, lbChampionWinsGrandFinal(world));
    next = Math.max(...world.rounds.map((r) => r.roundNumber)) + 1;
  }
  return { world, next };
}

for (const [mode, steps] of [
  ["SINGLE_FINAL", 5],
  ["BRACKET_RESET", 6],
] as const) {
  for (let step = 2; step <= steps; step++) {
    variant({
      name: `double elimination (${mode}): generation ${step}`,
      family: "double-elimination",
      type: "KNOCKOUT",
      tx: step === steps ? null : "knockout-double-elim.ts#1",
      roundOne: false,
      run: async () => {
        const { world, next } = await doubleElimBefore(step, mode);
        return generate(world, { nextRoundNumber: next });
      },
    });
  }
}

variant({
  name: "double elimination: tiebreak sub-round for a drawn winner-bracket match (ARMAGEDDON)",
  family: "double-elimination",
  type: "KNOCKOUT",
  tx: "knockout-double-elim.ts#1",
  roundOne: false,
  run: async () => {
    const { world, next } = await doubleElimBefore(2, "SINGLE_FINAL", { koTiebreakPolicy: "ARMAGEDDON" });
    const lastRound = world.rounds.find((r) => r.roundNumber === next - 1)!;
    lastRound.pairings[0].result = "DRAW";
    return generate(world, { nextRoundNumber: next });
  },
});

// ─── KNOCKOUT_TEAM (knockout-team.ts) ───────────────────────────────

variant({
  name: "knockout-team: first round from SETUP (a bye for the top seed)",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: "knockout-team.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
    addTeams(world, 3);
    return generate(world, { nextRoundNumber: 1 });
  },
});

/** A team bracket of `n` teams with its first round generated and played. */
async function teamKnockoutAfterRoundOne(n: number, fields: Record<string, unknown> = {}): Promise<World> {
  const world = newWorld("KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION", ...fields }, { rounds: 0 });
  addTeams(world, n);
  await generate(world, { nextRoundNumber: 1 });
  playOpenRounds(world);
  return world;
}

variant({
  name: "knockout-team: advance to the final",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: "knockout-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(4);
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout-team: advance past a withdrawn team (its opponent advances by a bye)",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: "knockout-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(8);
    const winner = world.rounds[0].teamPairings[0].homeTeamId;
    world.teams.find((t) => t.id === winner)!.active = false;
    return generate(world, { nextRoundNumber: 2 });
  },
});

/** Level the first team match of round 1: every board drawn, the score shared (D3.5). */
function levelFirstTeamMatch(world: World): void {
  const match = world.rounds[0].teamPairings.find((tp) => tp.awayTeamId !== null)!;
  for (const board of match.boardPairings) board.result = "DRAW";
  match.homeScore = match.boardPairings.length / 2;
  match.awayScore = match.boardPairings.length / 2;
}

variant({
  name: "knockout-team: advance to the final and the third-place match",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: "knockout-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(4, { koThirdPlaceMatch: true });
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout-team: tiebreak sub-round for a level match (FIDE_FULL: rapid, two matches on every board)",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: "knockout-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(4, { koTiebreakPolicy: "FIDE_FULL" });
    levelFirstTeamMatch(world);
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout-team: tiebreak sub-round for a level match (ARMAGEDDON: board 1 only)",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: "knockout-team.ts#1",
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(4, { koTiebreakPolicy: "ARMAGEDDON" });
    levelFirstTeamMatch(world);
    return generate(world, { nextRoundNumber: 2 });
  },
});

variant({
  name: "knockout-team: decided bracket completes the tournament (no transaction)",
  family: "knockout-team",
  type: "KNOCKOUT_TEAM",
  tx: null,
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(4);
    await generate(world, { nextRoundNumber: 2 });
    playOpenRounds(world);
    return generate(world, { nextRoundNumber: 3 });
  },
});

// ─── Rounds made by hand (manual.ts) ────────────────────────────────

variant({
  name: "manual: Swiss round 1 from SETUP (a bye row per player, no placeholder)",
  family: "manual",
  type: "SWISS",
  tx: "manual.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("SWISS");
    addPlayers(world, 3);
    return generate(world, { nextRoundNumber: 1, manual: true });
  },
});

variant({
  name: "manual: Swiss round 2 reuses the PENDING placeholder with an approved bye request",
  family: "manual",
  type: "SWISS",
  tx: "manual.ts#1",
  roundOne: false,
  run: async () => {
    const world = newWorld("SWISS", { status: "IN_PROGRESS" }, { status: "ACTIVE" });
    const ids = addPlayers(world, 4);
    playedSwissRound(world, ids);
    world.rounds.push(roundRow({ id: "round-pending", roundNumber: 2, status: "PENDING" }));
    world.excludedRounds.push({ id: "ex-1", roundId: "round-pending", playerId: "p4", status: "APPROVED" });
    return generate(world, { nextRoundNumber: 2, manual: true });
  },
});

variant({
  name: "manual: Swiss-team round 2, empty",
  family: "manual",
  type: "SWISS_TEAM",
  tx: "manual.ts#1",
  roundOne: false,
  run: async () => {
    const world = await swissTeamAfterRoundOne();
    return generate(world, { nextRoundNumber: 2, manual: true });
  },
});

variant({
  name: "manual: round robin, an extra round after the schedule (SCHEDULE_ALREADY_GENERATED accepted)",
  family: "manual",
  type: "ROUND_ROBIN",
  tx: "manual.ts#1",
  roundOne: false,
  run: async () => {
    const world = newWorld("ROUND_ROBIN");
    addPlayers(world, 3);
    await generate(world, { nextRoundNumber: 1 });
    playOpenRounds(world);
    return generate(world, { nextRoundNumber: 4, manual: true, acknowledged: ["SCHEDULE_ALREADY_GENERATED"] });
  },
});

variant({
  name: "manual: knockout first bracket round (sets koTotalRounds)",
  family: "manual",
  type: "KNOCKOUT",
  tx: "manual.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION" }, { rounds: 0 });
    addPlayers(world, 5);
    return generate(world, { nextRoundNumber: 1, manual: true });
  },
});

variant({
  name: "manual: double elimination, loser side round by hand",
  family: "manual",
  type: "KNOCKOUT",
  tx: "manual.ts#1",
  roundOne: false,
  run: async () => {
    const { world, next } = await doubleElimBefore(2, "SINGLE_FINAL");
    return generate(world, { nextRoundNumber: next, manual: true, manualBracketSide: "LOSER" });
  },
});

variant({
  name: "manual: knockout-team round 2, empty",
  family: "manual",
  type: "KNOCKOUT_TEAM",
  tx: "manual.ts#1",
  roundOne: false,
  run: async () => {
    const world = await teamKnockoutAfterRoundOne(4);
    return generate(world, { nextRoundNumber: 2, manual: true });
  },
});

variant({
  name: "manual: WAM round 1, empty (GROUP phase)",
  family: "manual",
  type: "WAM",
  tx: "manual.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("WAM");
    addPlayers(world, 4, (i) => ({ group: i < 2 ? "A" : "B" }));
    return generate(world, { nextRoundNumber: 1, manual: true });
  },
});

variant({
  name: "manual: rr-team round 1, empty",
  family: "manual",
  type: "RR_TEAM",
  tx: "manual.ts#1",
  roundOne: true,
  run: async () => {
    const world = newWorld("RR_TEAM", { rrMode: "manual" });
    addTeams(world, 4);
    return generate(world, { nextRoundNumber: 1, manual: true });
  },
});

// ─── Pipeline stages (placement.ts, playoff-round-robin.ts) ─────────

/**
 * A Swiss qualification of four players (three rounds played) followed by a
 * stage of `system` whose roster the transition wrote: the four players, or
 * the first three for a playoff.
 */
export function pipeline(system: "PLACEMENT_BRACKET" | "ROUND_ROBIN", playoff = false): World {
  const world = newWorld("SWISS", { status: "IN_PROGRESS", rounds: 6 }, { status: "COMPLETED", rounds: 3 });
  const ids = addPlayers(world, 4);
  for (let n = 1; n <= 3; n++) playedSwissRound(world, ids, n);
  world.stages.push({
    id: "stage-1",
    tournamentId: "t1",
    index: 1,
    name: "Final stage",
    pairingSystem: system,
    status: "PENDING",
    rounds: 0,
    config: {},
    transitionRule: null,
    isPlayoff: playoff,
    parentStageId: null,
  });
  (playoff ? ids.slice(0, 3) : ids).forEach((playerId, i) =>
    world.stageSlots.push({ id: `slot-${i + 1}`, stageId: "stage-1", seed: i + 1, entryRank: i + 1, playerId, teamId: null, groupId: null }),
  );
  return world;
}

variant({
  name: "placement: first placement round of a pipeline stage",
  family: "stage",
  type: "SWISS",
  tx: "placement.ts#1",
  roundOne: false,
  run: async () => generate(pipeline("PLACEMENT_BRACKET"), { nextRoundNumber: 4, stageIndex: 1, isMultiStage: true }),
});

variant({
  name: "placement: second placement round",
  family: "stage",
  type: "SWISS",
  tx: "placement.ts#1",
  roundOne: false,
  run: async () => {
    const world = pipeline("PLACEMENT_BRACKET");
    await generate(world, { nextRoundNumber: 4, stageIndex: 1, isMultiStage: true });
    playOpenRounds(world);
    return generate(world, { nextRoundNumber: 5, stageIndex: 1, isMultiStage: true });
  },
});

variant({
  name: "playoff round robin: one cycle over the tied entrants of a pipeline stage",
  family: "stage",
  type: "SWISS",
  tx: "playoff-round-robin.ts#1",
  roundOne: false,
  run: async () => generate(pipeline("ROUND_ROBIN", true), { nextRoundNumber: 4, stageIndex: 1, isMultiStage: true }),
});

/** Run `fn` with `Math.random` answering `values` in turn (then the last one). */
async function withRandom<T>(values: number[], fn: () => Promise<T>): Promise<T> {
  let i = 0;
  const spy = vi.spyOn(Math, "random").mockImplementation(() => values[Math.min(i++, values.length - 1)]);
  try {
    return await fn();
  } finally {
    spy.mockRestore();
  }
}

export const VARIANTS: readonly Variant[] = variants;

export function variantsOf(family: Family): Variant[] {
  return variants.filter((v) => v.family === family);
}

/**
 * The block every probe run accepts on top of the variant's own: it changes
 * no planned state, so its only trace is the BLOCK_OVERRIDDEN entry
 * `writeAcceptedOverrides` writes, wherever the generator calls it.
 */
export const PROBE_BLOCK = "PARTICIPANTS_NOT_SORTED";
/** Chess960 on, one position per round: every created round gets a stamp. */
export const PROBE_CHESS960 = { chess960: true, chess960Mode: "ROUND", chess960Sp: null };

/** A variant recorded as it is, with the probe block accepted, and with Chess960 on. */
export interface VariantRecordings {
  plain: Recording;
  acceptedBlock: Recording;
  chess960: Recording;
}

export async function recordVariant(v: Variant): Promise<VariantRecordings> {
  return {
    plain: await v.run(),
    acceptedBlock: await withAcknowledged([PROBE_BLOCK], v.run),
    chess960: await withTournamentFields(PROBE_CHESS960, v.run),
  };
}

/** The statements from `db.$transaction:begin` to `:commit`, both included ([] without one). */
export function transactionOf(log: readonly string[]): string[] {
  const begin = log.indexOf("db.$transaction:begin");
  return begin < 0 ? [] : log.slice(begin, log.indexOf("db.$transaction:commit") + 1);
}

/**
 * What a family file pins per variant: the whole plain recording, and the
 * transaction of the two probe runs (where the accepted blocks and the
 * Chess960 stamp are written, which the plain run of most variants does not
 * show).
 */
export async function characterize(v: Variant) {
  const { plain, acceptedBlock, chess960 } = await recordVariant(v);
  return {
    ...plain,
    acceptedBlockTransaction: transactionOf(acceptedBlock.log),
    chess960Transaction: transactionOf(chess960.log),
  };
}
