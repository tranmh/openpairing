/**
 * The knockout later-round guard (altbach-day FINDING-05): a result change
 * that gives a decided bracket match another winner moves the two players in
 * the later rounds while nothing was played there, and is refused once it was
 * (decision 2026-12-30; before, every such change was refused).
 */
import { describe, expect, it } from "vitest";
import {
  flippedMatches,
  koOutcomeChangeBlock,
  laterRoundOf,
  snapshotKoOutcome,
} from "../ko-later-round";

interface FakeRound {
  id: string;
  tournamentId: string;
  roundNumber: number;
  stageId: string | null;
  pairingSystem: string | null;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  wamPhase: string | null;
  pairings: { koBracketSlot: number | null; koMatchNumber: number | null; whitePlayerId: string; blackPlayerId: string | null; result: string }[];
  teamPairings: {
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    boardPairings: { result: string }[];
  }[];
}

function round(n: number, over: Partial<FakeRound> = {}): FakeRound {
  return {
    id: `r${n}`,
    tournamentId: "t1",
    roundNumber: n,
    stageId: null,
    pairingSystem: null,
    koBracketType: "WINNER",
    koRoundIndex: n - 1,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    wamPhase: null,
    pairings: [],
    teamPairings: [],
    ...over,
  };
}

function game(slot: number, white: string, black: string | null, result = "NOT_PLAYED", matchNumber = 1) {
  return { koBracketSlot: slot, koMatchNumber: matchNumber, whitePlayerId: white, blackPlayerId: black, result };
}

/** A transaction client over in-memory rounds, enough for the guard's reads. */
function fakeTx(rounds: FakeRound[], type = "KNOCKOUT", stageSystem: string | null = null) {
  const matches = (r: FakeRound, where: Record<string, unknown>) => {
    if (where.id && typeof where.id === "object") return (where.id as { in: string[] }).in.includes(r.id);
    if (where.tournamentId && r.tournamentId !== where.tournamentId) return false;
    if (where.stageId && r.stageId !== where.stageId) return false;
    return true;
  };
  return {
    round: {
      findUnique: async ({ where }: { where: { id: string } }) => rounds.find((r) => r.id === where.id) ?? null,
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        rounds.filter((r) => matches(r, where)).sort((a, b) => a.roundNumber - b.roundNumber),
    },
    pairing: {
      findMany: async ({ where }: { where: { roundId: { in: string[] }; OR: [{ whitePlayerId: { in: string[] } }, unknown] } }) => {
        const ids = where.OR[0].whitePlayerId.in;
        return rounds
          .filter((r) => where.roundId.in.includes(r.id))
          .flatMap((r) => r.pairings.map((p, i) => ({ ...p, id: `${r.id}/${i}`, onlineGame: null, broadcastGame: null, _count: { resultSubmissions: 0 } })))
          .filter((p) => ids.includes(p.whitePlayerId) || (p.blackPlayerId !== null && ids.includes(p.blackPlayerId)));
      },
      update: async ({ where, data }: { where: { id: string }; data: object }) => {
        const [roundId, i] = where.id.split("/");
        Object.assign(rounds.find((r) => r.id === roundId)!.pairings[Number(i)], data);
      },
    },
    $queryRaw: async () => [],
    tournament: { findUnique: async () => ({ type }) },
    stage: { findUnique: async () => (stageSystem ? { pairingSystem: stageSystem } : null) },
  } as never;
}

/** Writes a result into the fake rounds, as the result writers would. */
function setResult(r: FakeRound, slot: number, result: string, matchNumber = 1) {
  const p = r.pairings.find((g) => g.koBracketSlot === slot && g.koMatchNumber === matchNumber)!;
  p.result = result;
}

describe("flippedMatches / laterRoundOf", () => {
  it("counts only a decided match whose winner changed (or vanished)", () => {
    const before = [
      { slot: 1, a: "A", b: "B", winner: "A" },
      { slot: 2, a: "C", b: "D", winner: "C" },
      { slot: 3, a: "E", b: "F", winner: null },
    ];
    const after = [
      { slot: 1, a: "A", b: "B", winner: "B" },
      { slot: 2, a: "C", b: "D", winner: "C" },
      { slot: 3, a: "E", b: "F", winner: "E" },
    ];
    expect(flippedMatches(before, after).map((m) => m.slot)).toEqual([1]);
    expect(flippedMatches(before, [{ ...after[0], winner: null }, after[1]]).map((m) => m.slot)).toEqual([1]);
  });

  it("names the first later round holding a player of a flipped match", () => {
    const later = new Map([["A", 3], ["B", 4]]);
    expect(laterRoundOf([{ slot: 1, a: "A", b: "B", winner: "A" }], later)).toBe(3);
    expect(laterRoundOf([{ slot: 1, a: "X", b: "Y", winner: "X" }], later)).toBeNull();
  });
});

describe("snapshotKoOutcome + koOutcomeChangeBlock", () => {
  function bracket() {
    const r1 = round(1, { pairings: [game(1, "A", "B", "WHITE_WIN"), game(2, "C", "D", "BLACK_WIN")] });
    const r2 = round(2, { pairings: [game(1, "A", "D")] });
    return { r1, r2, tx: fakeTx([r1, r2]) };
  }

  it("the new winner takes the old one's seat while the next match is not played", async () => {
    const { r1, r2, tx } = bracket();
    const seats = () => r2.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId]);
    const [a, b] = [r1.pairings[0].whitePlayerId, r1.pairings[0].blackPlayerId];
    const before = seats();
    const snapshot = await snapshotKoOutcome(tx, "r1");
    setResult(r1, 1, "BLACK_WIN");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toBeNull();
    expect(seats()).toEqual(before.map((pair) => pair.map((id) => (id === a ? b : id))));
  });

  it("double elimination: the loser changes places too (winner and loser bracket)", async () => {
    const r1 = round(1, { pairings: [game(1, "A", "B", "WHITE_WIN"), game(2, "C", "D", "WHITE_WIN")] });
    const r2 = round(2, { pairings: [game(1, "A", "C")] });
    const r3 = round(3, { koBracketType: "LOSER", koRoundIndex: 0, pairings: [game(1, "B", "D")] });
    const tx = fakeTx([r1, r2, r3]);
    const snapshot = await snapshotKoOutcome(tx, "r1");
    setResult(r1, 2, "BLACK_WIN");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toBeNull();
    expect([r2, r3].map((r) => [r.pairings[0].whitePlayerId, r.pairings[0].blackPlayerId])).toEqual([["A", "D"], ["B", "C"]]);
  });

  it("refuses a change that gives a match another winner once the next match has a result", async () => {
    const { r1, r2, tx } = bracket();
    r2.pairings[0].result = "DRAW";
    const snapshot = await snapshotKoOutcome(tx, "r1");
    setResult(r1, 1, "BLACK_WIN");
    const block = await koOutcomeChangeBlock(tx, snapshot);
    expect(block).toMatchObject({
      code: "KO_RESULT_LATER_ROUND",
      error: { ns: "tournamentApi", key: "koResultChangesLaterRound" },
      params: { roundNumber: 1, laterRound: 2, latestRound: 2 },
      workaroundParams: { deleteRound: { roundNumber: 2 } },
    });
  });

  it("refuses clearing a decided result (the match would have no winner)", async () => {
    const { r1, tx } = bracket();
    const snapshot = await snapshotKoOutcome(tx, "r1");
    setResult(r1, 2, "NOT_PLAYED");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
  });

  it("lets a correction that keeps the winner through", async () => {
    const { r1, tx } = bracket();
    const snapshot = await snapshotKoOutcome(tx, "r1");
    setResult(r1, 1, "WHITE_WIN_FORFEIT");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toBeNull();
  });

  it("is free while no later round exists (the latest round of the bracket)", async () => {
    const { tx } = bracket();
    expect(await snapshotKoOutcome(tx, "r2")).toBeNull();
    expect(await koOutcomeChangeBlock(tx, null)).toBeNull();
  });

  it("skips score rounds (a Swiss round never feeds a bracket)", async () => {
    const r1 = round(1, { koBracketType: null, koRoundIndex: null, pairings: [game(1, "A", "B", "WHITE_WIN")] });
    const r2 = round(2, { koBracketType: null, koRoundIndex: null, pairings: [game(1, "A", "C")] });
    expect(await snapshotKoOutcome(fakeTx([r1, r2], "SWISS"), "r1")).toBeNull();
  });

  it("reads a knockout stage of a pipeline through the stage's system, and only that stage's rounds", async () => {
    const r1 = round(1, { stageId: "s1", koBracketType: null, koRoundIndex: null, pairings: [game(1, "A", "B", "WHITE_WIN")] });
    const r2 = round(2, { stageId: "s2", koBracketType: null, koRoundIndex: null, pairings: [game(1, "A", "B", "WHITE_WIN")] });
    const r3 = round(3, { stageId: "s2", koBracketType: null, koRoundIndex: null, pairings: [game(1, "A", "C", "DRAW")] });
    // Swiss stage s1: nothing.
    expect(await snapshotKoOutcome(fakeTx([r1, r2, r3], "SWISS", "SWISS"), "r1")).toBeNull();
    // Knockout stage s2: round 3 depends on round 2.
    const tx = fakeTx([r1, r2, r3], "SWISS", "KNOCKOUT");
    const snapshot = await snapshotKoOutcome(tx, "r2");
    setResult(r2, 1, "BLACK_WIN");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toMatchObject({ params: { roundNumber: 2, laterRound: 3 } });
  });

  it("double elimination: the loser bracket round counts as a later round of the winner round", async () => {
    const r1 = round(1, { pairings: [game(1, "A", "B", "WHITE_WIN"), game(2, "C", "D", "WHITE_WIN")] });
    const r2 = round(2, { pairings: [game(1, "A", "C")] });
    const r3 = round(3, { koBracketType: "LOSER", koRoundIndex: 0, pairings: [game(1, "B", "D", "WHITE_WIN")] });
    const tx = fakeTx([r1, r2, r3]);
    const snapshot = await snapshotKoOutcome(tx, "r1");
    setResult(r1, 2, "BLACK_WIN");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toMatchObject({ params: { laterRound: 2, latestRound: 3 } });
  });

  it("a level match decided by its tiebreak: the sub-round is part of the match, the next bracket round is later", async () => {
    const r1 = round(1, { pairings: [game(1, "A", "B", "DRAW"), game(2, "C", "D", "WHITE_WIN")] });
    const r2 = round(2, {
      koTiebreakStage: "ARMAGEDDON",
      koParentRoundNumber: 1,
      koRoundIndex: 0,
      pairings: [game(1, "A", "B", "DRAW")],
    });
    // Armageddon drawn: black (B) advances.
    const r3 = round(3, { koRoundIndex: 1, pairings: [game(1, "B", "C", "DRAW")] });
    const tx = fakeTx([r1, r2, r3]);
    const snapshot = await snapshotKoOutcome(tx, "r1");
    expect(snapshot?.laterRounds.get("B")).toBe(3);
    expect(snapshot?.laterRounds.has("A")).toBe(false);
    // The classical game now won by A: A wins the match, B is in round 3.
    setResult(r1, 1, "WHITE_WIN");
    expect(await koOutcomeChangeBlock(tx, snapshot)).toMatchObject({ params: { roundNumber: 1, laterRound: 3 } });
  });

  it("another pick for a level match a later round was paired from", async () => {
    const r1 = round(1, {
      koManualResolutions: [{ slotNumber: 1, winnerId: "A" }],
      pairings: [game(1, "A", "B", "DRAW"), game(2, "C", "D", "WHITE_WIN")],
    });
    const r2 = round(2, { pairings: [game(1, "A", "C", "DRAW")] });
    const tx = fakeTx([r1, r2]);
    const snapshot = await snapshotKoOutcome(tx, "r1");
    r1.koManualResolutions = [{ slotNumber: 1, winnerId: "B" }];
    expect(await koOutcomeChangeBlock(tx, snapshot)).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
    r1.koManualResolutions = [{ slotNumber: 1, winnerId: "A" }];
    expect(await koOutcomeChangeBlock(tx, snapshot)).toBeNull();
  });

  it("KNOCKOUT_TEAM: a board change that turns the match", async () => {
    const r1 = round(1, {
      teamPairings: [
        { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 2.5, awayScore: 1.5, boardPairings: [] },
        { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "T3", awayTeamId: "T4", homeScore: 3, awayScore: 1, boardPairings: [] },
      ],
    });
    const r2 = round(2, {
      teamPairings: [{ koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T3", homeScore: 0, awayScore: 0, boardPairings: [] }],
    });
    const tx = fakeTx([r1, r2], "KNOCKOUT_TEAM");
    const snapshot = await snapshotKoOutcome(tx, "r1");
    expect(snapshot?.team).toBe(true);
    r1.teamPairings[0].homeScore = 1.5;
    r1.teamPairings[0].awayScore = 2.5;
    expect(await koOutcomeChangeBlock(tx, snapshot)).toMatchObject({ params: { laterRound: 2 } });
  });
});
