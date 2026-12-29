import { describe, test, expect, vi } from "vitest";

/**
 * Arbiter view: when does a pipeline knockout stage count as finished?
 *
 * `isComplete` is what the close / qualifiers routes, the conversion after
 * rounds, the manage surface's "transition ready" CTA, the stage standings'
 * `decided` flag and the generation's STAGE_TRANSITION_PENDING block read. A
 * won final alone is not the end of the bracket:
 *
 * - with `koThirdPlaceMatch` on, the third-place match (its tiebreak
 *   sub-rounds included) must be decided too — the generator breaks a level
 *   one (tiebreak sub-round, or KO_MATCH_TIED under MANUAL) before it calls
 *   the bracket decided, so a stage reported complete earlier would block that
 *   very generation (STAGE_TRANSITION_PENDING) and let the arbiter close the
 *   stage with places 3 and 4 level;
 * - a level final (no tiebreak yet, or its tiebreak sub-round still open) has
 *   no winner yet either.
 *
 * The knockout library is not mocked: the real chain aggregation runs.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { getStageEngine } from "@/lib/stages/registry";
import type { StageContext } from "@/lib/stages/types";

type Pairing = {
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
};

type Row = {
  roundNumber: number;
  stageId: string;
  status: string;
  koBracketType: string;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings?: Pairing[];
  teamPairings?: unknown[];
};

const g = (slot: number, white: string, black: string, result: string, matchNumber = 1): Pairing => ({
  koBracketSlot: slot,
  koMatchNumber: matchNumber,
  whitePlayerId: white,
  blackPlayerId: black,
  result,
});

function r(
  roundNumber: number,
  koBracketType: string,
  koRoundIndex: number,
  pairings: Pairing[],
  extra: Partial<Row> = {},
): Row {
  return {
    roundNumber,
    stageId: "s1",
    status: "COMPLETED",
    koBracketType,
    koRoundIndex,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings,
    ...extra,
  };
}

/** A sub-round of `parent` (same bracket type and index). */
function sub(
  roundNumber: number,
  parent: Row,
  stage: string,
  pairings: Pairing[],
  extra: Partial<Row> = {},
): Row {
  return r(roundNumber, parent.koBracketType, parent.koRoundIndex ?? 0, pairings, {
    koTiebreakStage: stage,
    koParentRoundNumber: parent.roundNumber,
    ...extra,
  });
}

/** Honours the `where` of every round query the engine makes (stage, bracket type, status). */
function ctx(
  rounds: Row[],
  opts: {
    thirdPlace?: boolean;
    koTotalRounds?: number;
    system?: "KNOCKOUT" | "KNOCKOUT_TEAM";
    tournamentStatus?: string;
    stageStatus?: string;
  } = {},
): StageContext {
  const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
    rounds
      .filter((row) => where.stageId === undefined || row.stageId === where.stageId)
      .filter((row) => where.koBracketType === undefined || row.koBracketType === where.koBracketType)
      .filter((row) => where.status === undefined || row.status === where.status)
      .sort((a, b) => a.roundNumber - b.roundNumber),
  );
  return {
    tournament: {
      id: "t1",
      status: opts.tournamentStatus ?? "IN_PROGRESS",
      koTotalRounds: opts.koTotalRounds ?? 2,
      koBracketFormat: "SINGLE_ELIMINATION",
      koGrandFinalMode: null,
      koThirdPlaceMatch: opts.thirdPlace ?? true,
    } as never,
    stage: { id: "s1", rounds: 0, status: opts.stageStatus ?? "ACTIVE" } as never,
    slots: [],
    db: {
      round: { findMany, findFirst: vi.fn().mockResolvedValue(null), count: vi.fn() },
      player: { findMany: vi.fn(async () => []) },
      team: { findMany: vi.fn(async () => []) },
    } as never,
  };
}

const complete = (rounds: Row[], opts?: Parameters<typeof ctx>[1]) =>
  getStageEngine(opts?.system ?? "KNOCKOUT").isComplete(ctx(rounds, opts));
const ranks = async (rounds: Row[], opts?: Parameters<typeof ctx>[1]) =>
  Object.fromEntries((await getStageEngine("KNOCKOUT").rankStage(ctx(rounds, opts))).map((e) => [e.playerId, e.rank]));

// ── 4 players: semi-finals A>B, D>C; final A>D; third place B v C ──
const SEMIS = r(1, "WINNER", 0, [g(1, "A", "B", "WHITE_WIN"), g(2, "C", "D", "BLACK_WIN")]);
const FINAL = r(2, "WINNER", 1, [g(1, "A", "D", "WHITE_WIN")]);
const THIRD = (result: string, extra: Partial<Row> = {}) => r(3, "THIRD_PLACE", 0, [g(1, "B", "C", result)], extra);

describe("4 players, third-place match on", () => {
  test("final won, third-place match won → complete", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("WHITE_WIN")])).toBe(true);
  });

  test("final won, third-place match won by black → complete", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("BLACK_WIN")])).toBe(true);
  });

  test("final won, third-place match won by forfeit → complete", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("BLACK_WIN_FORFEIT")])).toBe(true);
  });

  test("final won, third-place match DRAWN, no tiebreak yet → NOT complete", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("DRAW")])).toBe(false);
  });

  test("final won, third-place match a double forfeit (0–0) → NOT complete", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("DOUBLE_FORFEIT")])).toBe(false);
  });

  test("final won, third-place match still unplayed (round paired) → NOT complete", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("NOT_PLAYED", { status: "PAIRED" })])).toBe(false);
  });

  test("third-place tiebreak sub-round paired but unfinished → NOT complete", async () => {
    const third = THIRD("DRAW");
    const rapid = sub(4, third, "RAPID", [g(1, "B", "C", "WHITE_WIN", 1), g(1, "C", "B", "NOT_PLAYED", 2)], {
      status: "IN_PROGRESS",
    });
    expect(await complete([SEMIS, FINAL, third, rapid])).toBe(false);
  });

  test("third-place tiebreak sub-round played and decisive → complete", async () => {
    const third = THIRD("DRAW");
    const rapid = sub(4, third, "RAPID", [g(1, "B", "C", "WHITE_WIN", 1), g(1, "C", "B", "DRAW", 2)]);
    expect(await complete([SEMIS, FINAL, third, rapid])).toBe(true);
    // B won 1.5–0.5: third, C fourth.
    expect(await ranks([SEMIS, FINAL, third, rapid])).toMatchObject({ A: 1, D: 2, B: 3, C: 4 });
  });

  test("third-place tiebreak sub-round played and level again → NOT complete", async () => {
    const third = THIRD("DRAW");
    const rapid = sub(4, third, "RAPID", [g(1, "B", "C", "WHITE_WIN", 1), g(1, "C", "B", "WHITE_WIN", 2)]);
    expect(await complete([SEMIS, FINAL, third, rapid])).toBe(false);
  });

  test("a drawn Armageddon decides for black (draw odds) → complete", async () => {
    const third = THIRD("DRAW");
    const arm = sub(4, third, "ARMAGEDDON", [g(1, "B", "C", "DRAW")]);
    expect(await complete([SEMIS, FINAL, third, arm])).toBe(true);
    expect(await ranks([SEMIS, FINAL, third, arm])).toMatchObject({ C: 3, B: 4 });
  });

  test("level third-place match resolved by the arbiter's pick → complete", async () => {
    const third = THIRD("DRAW", { koManualResolutions: [{ slotNumber: 1, winnerId: "C" }] });
    expect(await complete([SEMIS, FINAL, third])).toBe(true);
    expect(await ranks([SEMIS, FINAL, third])).toMatchObject({ C: 3, B: 4 });
  });

  test("a pick naming somebody outside the match resolves nothing → NOT complete", async () => {
    const third = THIRD("DRAW", { koManualResolutions: [{ slotNumber: 1, winnerId: "A" }] });
    expect(await complete([SEMIS, FINAL, third])).toBe(false);
  });

  test("a pick on the level tiebreak sub-round (KO_MATCH_TIED under the policy's last stage) → complete", async () => {
    const third = THIRD("DRAW");
    const rapid = sub(4, third, "RAPID", [g(1, "B", "C", "DRAW", 1), g(1, "C", "B", "DRAW", 2)], {
      koManualResolutions: [{ slotNumber: 1, winnerId: "B" }],
    });
    expect(await complete([SEMIS, FINAL, third, rapid])).toBe(true);
    expect(await ranks([SEMIS, FINAL, third, rapid])).toMatchObject({ B: 3, C: 4 });
  });

  test("no third-place round at all (a semi-final loser withdrew) → the won final decides", async () => {
    expect(await complete([SEMIS, FINAL])).toBe(true);
  });

  test("a level third-place match of ANOTHER stage is not this stage's", async () => {
    const foreign = r(9, "THIRD_PLACE", 0, [g(1, "X", "Y", "DRAW")], { stageId: "s0" });
    expect(await complete([SEMIS, FINAL, THIRD("WHITE_WIN"), foreign])).toBe(true);
  });

  test("a drawn third-place match leaves places 3 and 4 shared in the ranking (not mis-ordered)", async () => {
    expect(await ranks([SEMIS, FINAL, THIRD("DRAW")])).toMatchObject({ A: 1, D: 2, B: 3, C: 3 });
  });

  test("the tournament / stage COMPLETED flag (set by the generation) still wins", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("DRAW")], { tournamentStatus: "COMPLETED" })).toBe(true);
    expect(await complete([SEMIS, FINAL, THIRD("DRAW")], { stageStatus: "COMPLETED" })).toBe(true);
  });

  test("final still open, third place decided → NOT complete (unchanged)", async () => {
    const openFinal = r(2, "WINNER", 1, [g(1, "A", "D", "NOT_PLAYED")], { status: "PAIRED" });
    expect(await complete([SEMIS, openFinal, THIRD("WHITE_WIN")])).toBe(false);
  });
});

describe("4 players, third-place match OFF — behaviour unchanged", () => {
  test("won final, no third-place round → complete", async () => {
    expect(await complete([SEMIS, FINAL], { thirdPlace: false })).toBe(true);
  });

  test("a level third-place round left from before the setting was switched off is ignored", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("DRAW")], { thirdPlace: false })).toBe(true);
  });

  test("an unplayed third-place round is ignored with the setting off", async () => {
    expect(await complete([SEMIS, FINAL, THIRD("NOT_PLAYED", { status: "PAIRED" })], { thirdPlace: false })).toBe(true);
  });
});

// ── 8 players: QF, SF, final + third place ──
const QF = r(1, "WINNER", 0, [
  g(1, "P1", "P8", "WHITE_WIN"),
  g(2, "P4", "P5", "WHITE_WIN"),
  g(3, "P2", "P7", "WHITE_WIN"),
  g(4, "P3", "P6", "WHITE_WIN"),
]);
const SF = r(2, "WINNER", 1, [g(1, "P1", "P4", "WHITE_WIN"), g(2, "P2", "P3", "WHITE_WIN")]);
const F8 = r(3, "WINNER", 2, [g(1, "P1", "P2", "BLACK_WIN")]);
const T8 = (result: string, extra: Partial<Row> = {}) => r(4, "THIRD_PLACE", 0, [g(1, "P4", "P3", result)], extra);

describe("8 players, third-place match on", () => {
  test("final and third place won → complete; ranks 1–4 split, QF losers 5", async () => {
    expect(await complete([QF, SF, F8, T8("BLACK_WIN")], { koTotalRounds: 3 })).toBe(true);
    expect(await ranks([QF, SF, F8, T8("BLACK_WIN")], { koTotalRounds: 3 })).toMatchObject({
      P2: 1, P1: 2, P3: 3, P4: 4, P5: 5, P6: 5, P7: 5, P8: 5,
    });
  });

  test("final won, third place drawn → NOT complete", async () => {
    expect(await complete([QF, SF, F8, T8("DRAW")], { koTotalRounds: 3 })).toBe(false);
  });

  test("two-game third-place match 1–1 → NOT complete", async () => {
    const t = r(4, "THIRD_PLACE", 0, [g(1, "P4", "P3", "WHITE_WIN", 1), g(1, "P3", "P4", "WHITE_WIN", 2)]);
    expect(await complete([QF, SF, F8, t], { koTotalRounds: 3 })).toBe(false);
  });

  test("two-game third-place match 1.5–0.5 → complete", async () => {
    const t = r(4, "THIRD_PLACE", 0, [g(1, "P4", "P3", "WHITE_WIN", 1), g(1, "P3", "P4", "DRAW", 2)]);
    expect(await complete([QF, SF, F8, t], { koTotalRounds: 3 })).toBe(true);
  });

  test("semi-finals done, final not paired yet → NOT complete (unchanged)", async () => {
    expect(await complete([QF, SF], { koTotalRounds: 3 })).toBe(false);
  });

  test("a drawn third-place match is ignored with the setting off", async () => {
    expect(await complete([QF, SF, F8, T8("DRAW")], { koTotalRounds: 3, thirdPlace: false })).toBe(true);
  });
});

describe("a level final has no winner yet", () => {
  test("final drawn, no tiebreak yet → NOT complete", async () => {
    const final = r(2, "WINNER", 1, [g(1, "A", "D", "DRAW")]);
    expect(await complete([SEMIS, final], { thirdPlace: false })).toBe(false);
  });

  test("final tiebreak sub-round paired but unfinished → NOT complete", async () => {
    const final = r(2, "WINNER", 1, [g(1, "A", "D", "DRAW")]);
    const rapid = sub(3, final, "RAPID", [g(1, "A", "D", "NOT_PLAYED", 1), g(1, "D", "A", "NOT_PLAYED", 2)], {
      status: "PAIRED",
    });
    expect(await complete([SEMIS, final, rapid], { thirdPlace: false })).toBe(false);
  });

  test("final tiebreak sub-round decisive → complete", async () => {
    const final = r(2, "WINNER", 1, [g(1, "A", "D", "DRAW")]);
    const rapid = sub(3, final, "RAPID", [g(1, "A", "D", "BLACK_WIN", 1), g(1, "D", "A", "DRAW", 2)]);
    expect(await complete([SEMIS, final, rapid], { thirdPlace: false })).toBe(true);
    expect(await ranks([SEMIS, final, rapid], { thirdPlace: false })).toMatchObject({ D: 1, A: 2 });
  });

  test("level final resolved by the arbiter's pick → complete", async () => {
    const final = r(2, "WINNER", 1, [g(1, "A", "D", "DRAW")], {
      koManualResolutions: [{ slotNumber: 1, winnerId: "A" }],
    });
    expect(await complete([SEMIS, final], { thirdPlace: false })).toBe(true);
  });

  test("final level, third place decided → still NOT complete", async () => {
    const final = r(2, "WINNER", 1, [g(1, "A", "D", "DRAW")]);
    expect(await complete([SEMIS, final, THIRD("WHITE_WIN")])).toBe(false);
  });
});

describe("KNOCKOUT_TEAM (never a third-place round)", () => {
  const tm = (slot: number, home: string, away: string, hs: number, as: number) => ({
    koBracketSlot: slot,
    koMatchNumber: 1,
    homeTeamId: home,
    awayTeamId: away,
    homeScore: hs,
    awayScore: as,
    boardPairings: [{ result: "WHITE_WIN" }],
  });
  const teamRound = (n: number, idx: number, teamPairings: unknown[], extra: Partial<Row> = {}): Row => ({
    ...r(n, "WINNER", idx, []),
    pairings: undefined,
    teamPairings,
    ...extra,
  });
  const TSEMIS = teamRound(1, 0, [tm(1, "H1", "H2", 3, 1), tm(2, "H3", "H4", 1, 3)]);

  test("won final → complete, even with koThirdPlaceMatch set", async () => {
    const final = teamRound(2, 1, [tm(1, "H1", "H4", 2.5, 1.5)]);
    expect(await complete([TSEMIS, final], { system: "KNOCKOUT_TEAM", thirdPlace: true })).toBe(true);
  });

  test("level final without the arbiter's pick → NOT complete", async () => {
    const final = teamRound(2, 1, [tm(1, "H1", "H4", 2, 2)]);
    expect(await complete([TSEMIS, final], { system: "KNOCKOUT_TEAM" })).toBe(false);
  });

  test("level final with the arbiter's pick → complete", async () => {
    const final = teamRound(2, 1, [tm(1, "H1", "H4", 2, 2)], {
      koManualResolutions: [{ slotNumber: 1, winnerId: "H4" }],
    });
    expect(await complete([TSEMIS, final], { system: "KNOCKOUT_TEAM" })).toBe(true);
  });
});
