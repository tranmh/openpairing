/**
 * A stage pipeline that ends in a team knockout with a third-place match and
 * level matches broken by tiebreak (D3.5, docs/plans/arbiter-case-decisions.md),
 * end to end as the arbiter runs it — the team twin of the WAM → knockout
 * lifecycle (persist-characterization/wam-knockout-lifecycle.test.ts):
 *
 * a Swiss team stage (stage 0, played and closed) → its four qualifiers seeded
 * into a KNOCKOUT_TEAM stage (one slot per team, `entryRank`) → the stage's
 * rounds through the existing team knockout generator (`generateRounds`) →
 * decided: the stage COMPLETED, the tournament COMPLETED (terminal stage),
 * the stage ranking and the pipeline's final ranking with places 1–4.
 *
 * Settings: 4 boards, `koThirdPlaceMatch`, `koTiebreakPolicy` BLITZ_ARMAGEDDON.
 * Expected by hand:
 * - semi-finals seed 1–4 (t1–t4) and 2–3 (t2–t3);
 * - t1–t4 level 2–2 → a BLITZ sub-round (two team matches, every board, home
 *   reversed) → level again → an ARMAGEDDON on board 1, t1 (the classical
 *   game-1 home team) White → drawn → t4 (Black, draw odds) goes through;
 * - t2 beats t3; the final t2–t4 and the third-place match t1–t3 are created
 *   together;
 * - t2 wins the final; the third-place match is level 2–2 → a BLITZ sub-round
 *   t3 wins both matches → t3 third, t1 fourth;
 * - final ranking: t2 1, t4 2, t3 3, t1 4, then the Swiss stage's t5 5, t6 6.
 */
import { describe, expect, test, vi } from "vitest";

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

import { buildBracketRanking, singleEliminationEndUndecided, teamBracketRounds } from "@/lib/knockout/bracket-ranking";
import { computeFinalRanking } from "@/lib/stages/final-ranking";
import { addTeams, generate, newWorld, type Recording } from "./persist-characterization/harness";
import { roundRow, type RoundRow, type TeamPairingRow, type World } from "./persist-characterization/world";

const KO = { stageIndex: 1, isMultiStage: true, nextStageId: null } as const;

/** A board outcome from the home team's side. */
type Board = "H" | "A" | "D";
const WHITE_FOR_HOME: Record<Board, string> = { H: "WHITE_WIN", A: "BLACK_WIN", D: "DRAW" };
const BLACK_FOR_HOME: Record<Board, string> = { H: "BLACK_WIN", A: "WHITE_WIN", D: "DRAW" };
const POINTS: Record<string, [number, number]> = { WHITE_WIN: [1, 0], BLACK_WIN: [0, 1], DRAW: [0.5, 0.5] };

function playMatch(match: TeamPairingRow, board: Board) {
  let home = 0;
  let away = 0;
  for (const b of match.boardPairings) {
    if (b.blackPlayerId === null) continue;
    b.result = (b.whiteIsHome === false ? BLACK_FOR_HOME : WHITE_FOR_HOME)[board];
    const [w, k] = POINTS[b.result];
    home += b.whiteIsHome === false ? k : w;
    away += b.whiteIsHome === false ? w : k;
  }
  match.homeScore = home;
  match.awayScore = away;
}

/** Play every open round: `decide` names the winning team of a match, or null for every board drawn. */
function playOpen(world: World, decide: (round: RoundRow, m: TeamPairingRow) => string | null) {
  for (const round of world.rounds) {
    if (round.status !== "PAIRED" && round.status !== "IN_PROGRESS") continue;
    for (const m of round.teamPairings.filter((tp) => tp.awayTeamId !== null)) {
      const winner = decide(round, m);
      playMatch(m, winner === null ? "D" : winner === m.homeTeamId ? "H" : "A");
    }
    round.status = "COMPLETED";
  }
}

/** A closed Swiss team stage (three rounds) of six teams, t1–t4 qualified, and the team knockout stage seeded. */
function pipeline(): World {
  const world = newWorld(
    "SWISS_TEAM",
    {
      status: "IN_PROGRESS",
      rounds: 3,
      boardCount: 4,
      koBracketFormat: "SINGLE_ELIMINATION",
      koThirdPlaceMatch: true,
      koTiebreakPolicy: "BLITZ_ARMAGEDDON",
    },
    { status: "COMPLETED", rounds: 3 },
  );
  addTeams(world, 6, 4);
  for (let n = 1; n <= 3; n++) {
    world.rounds.push(roundRow({ id: `round-${n}`, roundNumber: n, status: "COMPLETED", pairingSystem: "SWISS_TEAM" } as never));
  }
  world.stages.push({
    id: "stage-1",
    tournamentId: "t1",
    index: 1,
    name: "K.-o.",
    pairingSystem: "KNOCKOUT_TEAM",
    status: "PENDING",
    rounds: 0,
    config: { pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION", thirdPlaceMatch: true },
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
  });
  ["t1", "t2", "t3", "t4"].forEach((teamId, i) =>
    world.stageSlots.push({ id: `slot-${i + 1}`, stageId: "stage-1", seed: i + 1, entryRank: i + 1, playerId: null, teamId, groupId: null }),
  );
  return world;
}

const nextNumber = (world: World) => Math.max(...world.rounds.map((r) => r.roundNumber)) + 1;
const gen = (world: World): Promise<Recording> => generate(world, { nextRoundNumber: nextNumber(world), ...KO });
const roundNo = (world: World, n: number) => world.rounds.find((r) => r.roundNumber === n)!;
const pairs = (r: RoundRow) =>
  r.teamPairings.filter((tp) => tp.awayTeamId !== null).map((tp) => `${tp.homeTeamId}-${tp.awayTeamId}`);
const unordered = (p: string) => p.split("-").sort().join("–");
const stageRounds = (world: World) => world.rounds.filter((r) => r.stageId === "stage-1");

describe("Swiss team stage → team knockout with third place and tiebreaks", () => {
  test("the whole knockout stage, round by round", async () => {
    const world = pipeline();

    // Semi-finals in the knockout stage.
    expect((await gen(world)).status).toBe(201);
    const semis = roundNo(world, 4);
    expect(semis).toMatchObject({ stageId: "stage-1", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null });
    expect(pairs(semis).map(unordered).sort()).toEqual(["t1–t4", "t2–t3"]);
    const sideA = semis.teamPairings.find((tp) => tp.homeTeamId === "t1" || tp.awayTeamId === "t1")!.homeTeamId;
    // t1–t4 level 2–2, t2 beats t3.
    playOpen(world, (_r, m) => (m.homeTeamId === "t2" || m.awayTeamId === "t2" ? "t2" : null));

    // BLITZ sub-round: two matches on all four boards, home reversed.
    expect((await gen(world)).status).toBe(201);
    const blitz = roundNo(world, 5);
    expect(blitz).toMatchObject({ stageId: "stage-1", koBracketType: "WINNER", koTiebreakStage: "BLITZ", koParentRoundNumber: 4 });
    expect(blitz.teamPairings).toHaveLength(2);
    expect(blitz.teamPairings.map((tp) => tp.boardPairings.length)).toEqual([4, 4]);
    expect(blitz.teamPairings.map((tp) => tp.homeTeamId).sort()).toEqual(["t1", "t4"]);
    playOpen(world, () => null);

    // ARMAGEDDON on board 1: side A White.
    expect((await gen(world)).status).toBe(201);
    const arm = roundNo(world, 6);
    expect(arm).toMatchObject({ koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 5 });
    expect(arm.teamPairings).toHaveLength(1);
    expect(arm.teamPairings[0].homeTeamId).toBe(sideA);
    expect(arm.teamPairings[0].boardPairings).toHaveLength(1);
    expect(arm.teamPairings[0].boardPairings[0]).toMatchObject({ boardNumber: 1, whiteIsHome: true, whitePlayerId: `${sideA}.1` });
    playOpen(world, () => null); // drawn: Black (the away team) goes through

    const blackSide = sideA === "t1" ? "t4" : "t1";

    // Final and third-place match together.
    const finalGen = await gen(world);
    expect(finalGen.status).toBe(201);
    const final = roundNo(world, 7);
    const third = roundNo(world, 8);
    expect(final).toMatchObject({ stageId: "stage-1", koBracketType: "WINNER", koRoundIndex: 1 });
    expect(third).toMatchObject({ stageId: "stage-1", koBracketType: "THIRD_PLACE", koRoundIndex: 0 });
    expect(pairs(final).map(unordered)).toEqual([[blackSide, "t2"].sort().join("–")]);
    expect(pairs(third).map(unordered)).toEqual([[sideA, "t3"].sort().join("–")]);
    // t2 wins the final; the third-place match is level.
    playOpen(world, (r) => (r.koBracketType === "WINNER" ? "t2" : null));

    // The level third-place match: its own BLITZ sub-round.
    expect((await gen(world)).status).toBe(201);
    const thirdBlitz = roundNo(world, 9);
    expect(thirdBlitz).toMatchObject({ koBracketType: "THIRD_PLACE", koTiebreakStage: "BLITZ", koParentRoundNumber: 8 });
    expect(thirdBlitz.teamPairings).toHaveLength(2);
    playOpen(world, () => "t3");

    // Decided: the stage and (terminal stage) the tournament complete.
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.stages[1].status).toBe("COMPLETED");
    expect(world.tournament.status).toBe("COMPLETED");
    expect(stageRounds(world)).toHaveLength(6);
    // Stage 0 untouched.
    expect(world.rounds.filter((r) => r.stageId === "stage-0").map((r) => r.roundNumber)).toEqual([1, 2, 3]);

    // The stage's ranking (the knockout stage engine's `buildBracketRanking`).
    const rounds = teamBracketRounds(stageRounds(world) as never);
    expect(singleEliminationEndUndecided(rounds, { thirdPlaceMatch: true })).toBe(false);
    const stageRanking = buildBracketRanking({
      rounds,
      koTotalRounds: (world.tournament.koTotalRounds as number | null) ?? null,
      doubleElimination: false,
      grandFinalMode: null,
      withdrawn: new Set(),
    });
    const rank = new Map(stageRanking.map((e) => [e.playerId, e.rank]));
    expect(rank.get("t2")).toBe(1);
    expect(rank.get(blackSide)).toBe(2);
    expect(rank.get("t3")).toBe(3);
    expect(rank.get(sideA)).toBe(4);

    // The pipeline's Endstand: the knockout decides 1–4, the Swiss stage the rest.
    const finalRanking = computeFinalRanking({
      kind: "team",
      stages: [
        {
          id: "stage-0",
          index: 0,
          name: "Swiss",
          pairingSystem: "SWISS_TEAM",
          status: "COMPLETED",
          isPlayoff: false,
          parentStageId: null,
          ranking: ["t1", "t2", "t3", "t4", "t5", "t6"].map((teamId, i) => ({ teamId, rank: i + 1, score: 6 - i, tiebreaks: [] })),
        },
        {
          id: "stage-1",
          index: 1,
          name: "K.-o.",
          pairingSystem: "KNOCKOUT_TEAM",
          status: "COMPLETED",
          isPlayoff: false,
          parentStageId: null,
          ranking: stageRanking.map((e) => ({ teamId: e.playerId, rank: e.rank, score: 0, tiebreaks: [] })),
          roster: ["t1", "t2", "t3", "t4"],
        },
      ],
    });
    expect(finalRanking.status).toBe("FINAL");
    expect(finalRanking.entries.map((e) => [e.entrantId, e.rank])).toEqual([
      ["t2", 1],
      [blackSide, 2],
      ["t3", 3],
      [sideA, 4],
      ["t5", 5],
      ["t6", 6],
    ]);
  });

  test("without the third-place match: the semi-final losers share place 3 in the Endstand", async () => {
    const world = pipeline();
    world.tournament.koThirdPlaceMatch = false;
    for (let i = 0; i < 10; i++) {
      const r = await gen(world);
      if (r.status !== 201) {
        expect(r.status).toBe(200);
        break;
      }
      // The better seed wins every match.
      playOpen(world, (_r, m) => (Number(m.homeTeamId.slice(1)) < Number(m.awayTeamId!.slice(1)) ? m.homeTeamId : m.awayTeamId));
    }
    expect(world.rounds.some((r) => r.koBracketType === "THIRD_PLACE")).toBe(false);
    expect(world.stages[1].status).toBe("COMPLETED");
    const rank = new Map(
      buildBracketRanking({
        rounds: teamBracketRounds(stageRounds(world) as never),
        koTotalRounds: (world.tournament.koTotalRounds as number | null) ?? null,
        doubleElimination: false,
        grandFinalMode: null,
        withdrawn: new Set(),
      }).map((e) => [e.playerId, e.rank]),
    );
    expect([rank.get("t1"), rank.get("t2"), rank.get("t3"), rank.get("t4")]).toEqual([1, 2, 3, 3]);
  });
});
