/**
 * Arbiter cases: entering board results of a team round (SWISS_TEAM, RR_TEAM,
 * KNOCKOUT_TEAM) through `enterTeamResultsTx`, on an in-memory tournament.
 * Expected match scores are worked out by hand from the board results (1 /
 * ½ / 0 per board, forfeits as their scored result, a double forfeit 0–0)
 * and the side each board's white player sits for (board 1 white = home,
 * colours alternate).
 */
import { describe, expect, it } from "vitest";
import type { GameResult, TournamentType } from "@/generated/prisma/client";
import { enterTeamResultsTx } from "../entry";
import { reopenRoundTx } from "@/lib/rounds/reopen";
import { addMatch, addRound, fakeTx, matchScore, statusOf, world, type FWorld } from "./arbiter-fake-tx";

const ENTERABLE: GameResult[] = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "NOT_PLAYED",
];

/** Points of one board for (white, black). */
const WHITE_BLACK: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
  NOT_PLAYED: [0, 0],
};

const TEAM_TYPES: TournamentType[] = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];

function oneMatch(type: TournamentType, boards = 4) {
  const w = world(type);
  const r = addRound(w, 1);
  addMatch(w, r, "m1", "H", "A", boards);
  return { w, r };
}

async function enter(w: FWorld, roundId: string, results: [string, GameResult][], overridesBefore = 0) {
  return enterTeamResultsTx(fakeTx(w), {
    roundId,
    boardResults: results.map(([boardPairingId, result]) => ({ boardPairingId, result })),
    overridesBefore,
  });
}

describe("one board result → the match score (home, away)", () => {
  describe.each([
    ["board 1 (home has white)", "m1-b1", false],
    ["board 2 (away has white)", "m1-b2", true],
  ] as const)("%s", (_label, board, awayWhite) => {
    it.each(ENTERABLE)("%s", async (result) => {
      const { w, r } = oneMatch("SWISS_TEAM");
      const out = await enter(w, r.id, [[board, result]]);
      expect(out.ok).toBe(true);
      const [white, black] = WHITE_BLACK[result];
      expect(matchScore(w, "m1")).toEqual(awayWhite ? [black, white] : [white, black]);
      // One board of four: never completes; a first result starts the round.
      expect(statusOf(w, 1)).toBe(result === "NOT_PLAYED" ? "PAIRED" : "IN_PROGRESS");
    });
  });
});

describe("a whole match entered at once (4 boards)", () => {
  it.each<[string, GameResult[], [number, number]]>([
    ["home sweeps 4–0", ["WHITE_WIN", "BLACK_WIN", "WHITE_WIN", "BLACK_WIN"], [4, 0]],
    ["away sweeps 0–4", ["BLACK_WIN", "WHITE_WIN", "BLACK_WIN", "WHITE_WIN"], [0, 4]],
    ["all draws 2–2", ["DRAW", "DRAW", "DRAW", "DRAW"], [2, 2]],
    ["white wins every board 2–2 (colours alternate)", ["WHITE_WIN", "WHITE_WIN", "WHITE_WIN", "WHITE_WIN"], [2, 2]],
    ["mixed 2½–1½", ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT"], [2.5, 1.5]],
    ["forfeits only 3–1", ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT"], [3, 1]],
    ["every board double forfeit 0–0", ["DOUBLE_FORFEIT", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT"], [0, 0]],
    ["double forfeits beside a win 1–0", ["WHITE_WIN", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT"], [1, 0]],
    ["draw by forfeit counts like a draw 2–2", ["DRAW_FORFEIT", "DRAW", "DRAW_FORFEIT", "DRAW"], [2, 2]],
    ["½ + double forfeit + 1 + 0 = 1½–1½", ["DRAW", "DOUBLE_FORFEIT", "WHITE_WIN", "WHITE_WIN"], [1.5, 1.5]],
  ])("%s", async (_label, results, expected) => {
    const { w, r } = oneMatch("SWISS_TEAM");
    const out = await enter(w, r.id, results.map((res, i) => [`m1-b${i + 1}`, res]));
    expect(out).toMatchObject({ ok: true, overrideCount: 0, completed: true });
    expect(matchScore(w, "m1")).toEqual(expected);
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });

  it("score invariant: home + away = boards decided, double forfeits excepted (8 boards)", async () => {
    const { w, r } = oneMatch("RR_TEAM", 8);
    const results: GameResult[] = ["WHITE_WIN", "DRAW", "DOUBLE_FORFEIT", "BLACK_WIN_FORFEIT", "DRAW_FORFEIT", "BLACK_WIN", "NOT_PLAYED", "WHITE_WIN"];
    await enter(w, r.id, results.map((res, i) => [`m1-b${i + 1}`, res]));
    const [h, a] = matchScore(w, "m1");
    expect(h + a).toBe(6); // 8 boards − 1 double forfeit − 1 not played
    // board by board: b1 H 1, b2 ½–½, b3 0–0, b4 white away loses → H 1,
    // b5 ½–½, b6 white away loses → H 1, b7 open, b8 white away wins → A 1.
    expect([h, a]).toEqual([4, 2]);
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
  });
});

describe.each(TEAM_TYPES)("%s round lifecycle", (type) => {
  function fiveTeams() {
    const w = world(type);
    const r = addRound(w, 1);
    addMatch(w, r, "m1", "T1", "T2", 2);
    addMatch(w, r, "m2", "T3", "T4", 2);
    const bye = addMatch(w, r, "bye", "T5", null, 2, { homeScore: 2 });
    return { w, r, bye };
  }

  it("first match entered → IN_PROGRESS, second → COMPLETED; the bye match is left as stored", async () => {
    const { w, r } = fiveTeams();
    const first = await enter(w, r.id, [["m1-b1", "WHITE_WIN"], ["m1-b2", "DRAW"]]);
    expect(first).toMatchObject({ ok: true, completed: false });
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    const second = await enter(w, r.id, [["m2-b1", "BLACK_WIN"], ["m2-b2", "BLACK_WIN"]]);
    expect(second).toMatchObject({ ok: true, completed: true });
    expect(statusOf(w, 1)).toBe("COMPLETED");
    expect(matchScore(w, "m1")).toEqual([1.5, 0.5]);
    expect(matchScore(w, "m2")).toEqual([1, 1]);
    expect(matchScore(w, "bye")).toEqual([2, 0]);
  });

  it("a board of the bye match cannot take a result; nothing is written", async () => {
    const { w, r } = fiveTeams();
    const out = await enter(w, r.id, [["m1-b1", "WHITE_WIN"], ["bye-b1", "BLACK_WIN"]]);
    expect(out).toEqual({ ok: false, code: "INVALID", error: { code: "cannotUpdateByeBoardResult" } });
    expect(w.log.filter((s) => s.endsWith(".update") || s.startsWith("round.update"))).toEqual([]);
    expect(w.boards.find((b) => b.id === "m1-b1")!.result).toBe("NOT_PLAYED");
  });

  it("a board of another round is refused with its id", async () => {
    const { w, r } = fiveTeams();
    const r2 = addRound(w, 2);
    addMatch(w, r2, "x1", "T1", "T3", 2);
    const out = await enter(w, r.id, [["x1-b1", "DRAW"]]);
    expect(out).toEqual({ ok: false, code: "INVALID", error: { code: "boardPairingNotInRound", params: { boardPairingId: "x1-b1" } } });
  });

  it("a COMPLETED round refuses a new result until it is reopened", async () => {
    const { w, r } = fiveTeams();
    await enter(w, r.id, ["m1-b1", "m1-b2", "m2-b1", "m2-b2"].map((b) => [b, "DRAW"] as [string, GameResult]));
    expect(statusOf(w, 1)).toBe("COMPLETED");
    expect(await enter(w, r.id, [["m1-b1", "WHITE_WIN"]], 1)).toEqual({ ok: false, code: "ROUND_COMPLETED" });
    expect(matchScore(w, "m1")).toEqual([1, 1]);

    expect(await reopenRoundTx(fakeTx(w), r.id)).toEqual({ ok: true });
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    const changed = await enter(w, r.id, [["m1-b1", "WHITE_WIN"]], 1);
    expect(changed).toMatchObject({
      ok: true,
      overrideCount: 1,
      changes: [{ id: "m1-b1", from: "DRAW", to: "WHITE_WIN" }],
      completed: true,
    });
    expect(matchScore(w, "m1")).toEqual([1.5, 0.5]);
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });

  it("an override the pre-read missed is refused (no backup was taken for it)", async () => {
    const { w, r } = fiveTeams();
    await enter(w, r.id, [["m1-b1", "DRAW"]]);
    expect(await enter(w, r.id, [["m1-b1", "BLACK_WIN"]], 0)).toEqual({ ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" });
    expect(w.boards.find((b) => b.id === "m1-b1")!.result).toBe("DRAW");
  });

  it("entering the same result again is not an override", async () => {
    const { w, r } = fiveTeams();
    await enter(w, r.id, [["m1-b1", "DRAW"]]);
    const again = await enter(w, r.id, [["m1-b1", "DRAW"]], 0);
    expect(again).toMatchObject({ ok: true, overrideCount: 0 });
  });

  it("clearing a board of a reopened round leaves it IN_PROGRESS and takes the point off the score", async () => {
    const { w, r } = fiveTeams();
    await enter(w, r.id, ["m1-b1", "m1-b2", "m2-b1", "m2-b2"].map((b) => [b, "WHITE_WIN"] as [string, GameResult]));
    await reopenRoundTx(fakeTx(w), r.id);
    const out = await enter(w, r.id, [["m1-b1", "NOT_PLAYED"]], 1);
    expect(out).toMatchObject({ ok: true, overrideCount: 1, completed: false });
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    expect(matchScore(w, "m1")).toEqual([0, 1]);
  });

  it("clearing the only result of an IN_PROGRESS round never sends it back to PAIRED", async () => {
    const { w, r } = fiveTeams();
    await enter(w, r.id, [["m2-b2", "DRAW"]]);
    await enter(w, r.id, [["m2-b2", "NOT_PLAYED"]], 1);
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    expect(matchScore(w, "m2")).toEqual([0, 0]);
  });

  it("the round gone under the lock (deleted meanwhile) answers ROUND_GONE", async () => {
    const { w } = fiveTeams();
    expect(await enter(w, "nope", [["m1-b1", "DRAW"]])).toEqual({ ok: false, code: "ROUND_GONE" });
  });
});

describe("boards only one side could staff (lost by forfeit at pairing)", () => {
  function shortMatch() {
    const w = world("SWISS_TEAM");
    const r = addRound(w, 1);
    addMatch(w, r, "m1", "H", "A", 4);
    // Away fielded three: board 4 is H-4's forfeit win, already entered.
    const b4 = w.boards.find((b) => b.id === "m1-b4")!;
    Object.assign(b4, { whitePlayerId: "H-4", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true });
    w.members.A = ["A-1", "A-2", "A-3"];
    w.teamPairings[0].homeScore = 1;
    return { w, r };
  }

  it("the round completes once the three played boards are in; the forfeit board needs no entry", async () => {
    const { w, r } = shortMatch();
    const out = await enter(w, r.id, [["m1-b1", "DRAW"], ["m1-b2", "DRAW"], ["m1-b3", "BLACK_WIN"]]);
    expect(out).toMatchObject({ ok: true, completed: true });
    // b1 ½–½, b2 ½–½, b3 white home loses → away 1, b4 forfeit → home 1.
    expect(matchScore(w, "m1")).toEqual([2, 2]);
  });

  it.each<GameResult>(["NOT_PLAYED", "BLACK_WIN", "BLACK_WIN_FORFEIT", "DRAW"])(
    "a result on the forfeit board (%s) is refused like a bye board: there is no opponent",
    async (result) => {
      const { w, r } = shortMatch();
      const out = await enter(w, r.id, [["m1-b4", result]]);
      expect(out).toEqual({ ok: false, code: "INVALID", error: { code: "cannotUpdateByeBoardResult" } });
      expect(w.boards.find((b) => b.id === "m1-b4")!.result).toBe("WHITE_WIN_FORFEIT");
      expect(matchScore(w, "m1")).toEqual([1, 0]);
    },
  );
});

describe("the side recorded on a board decides its point (FINDING-15)", () => {
  it("a player moved to the other roster after the game keeps the point with the team he played for", async () => {
    const { w, r } = oneMatch("SWISS_TEAM", 2);
    await enter(w, r.id, [["m1-b1", "WHITE_WIN"]]);
    // H-1 (white on board 1, for home) leaves for the away roster.
    w.members.H = w.members.H.filter((p) => p !== "H-1");
    w.members.A.push("H-1");
    await enter(w, r.id, [["m1-b2", "DRAW"]]);
    expect(matchScore(w, "m1")).toEqual([1.5, 0.5]);
  });

  it("a board without a recorded side falls back to the rosters", async () => {
    const { w, r } = oneMatch("RR_TEAM", 2);
    for (const b of w.boards) b.whiteIsHome = null;
    await enter(w, r.id, [["m1-b1", "WHITE_WIN"], ["m1-b2", "WHITE_WIN"]]);
    // b1 white H-1 (home), b2 white A-2 (away).
    expect(matchScore(w, "m1")).toEqual([1, 1]);
  });
});

describe("one request, the same board twice", () => {
  it("the last result is stored and scored; a first entry is no override", async () => {
    const { w, r } = oneMatch("SWISS_TEAM", 2);
    const out = await enter(w, r.id, [["m1-b1", "WHITE_WIN"], ["m1-b1", "BLACK_WIN"]]);
    expect(out).toMatchObject({ ok: true, overrideCount: 0 });
    expect(w.boards.find((b) => b.id === "m1-b1")!.result).toBe("BLACK_WIN");
    expect(matchScore(w, "m1")).toEqual([0, 1]);
  });
});

describe("KNOCKOUT_TEAM", () => {
  it("a level match (2–2) still completes the round: the team rule is not KO-aware, the tie is resolved separately", async () => {
    const w = world("KNOCKOUT_TEAM");
    const r = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    addMatch(w, r, "m1", "H", "A", 4, { koBracketSlot: 1, koMatchNumber: 1 });
    const out = await enter(w, r.id, [["m1-b1", "WHITE_WIN"], ["m1-b2", "WHITE_WIN"], ["m1-b3", "DRAW"], ["m1-b4", "DRAW"]]);
    expect(out).toMatchObject({ ok: true, completed: true });
    expect(matchScore(w, "m1")).toEqual([2, 2]);
  });

  function bracket() {
    // Four teams, semi-finals in round 1, the final (T1 v T3) already paired.
    const w = world("KNOCKOUT_TEAM");
    const r1 = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    addMatch(w, r1, "s1", "T1", "T2", 4, { koBracketSlot: 1, koMatchNumber: 1 });
    addMatch(w, r1, "s2", "T3", "T4", 4, { koBracketSlot: 2, koMatchNumber: 1 });
    return { w, r1 };
  }

  it("a board change that turns a semi-final after the final was paired is refused (KO_RESULT_LATER_ROUND)", async () => {
    const { w, r1 } = bracket();
    // s1: T1 wins 3–1 (b1 H, b2 white away loses → H, b3 H, b4 white away wins → A)
    await enter(w, r1.id, [["s1-b1", "WHITE_WIN"], ["s1-b2", "BLACK_WIN"], ["s1-b3", "WHITE_WIN"], ["s1-b4", "WHITE_WIN"]]);
    await enter(w, r1.id, ["s2-b1", "s2-b2", "s2-b3", "s2-b4"].map((b) => [b, "DRAW"] as [string, GameResult]));
    // pretend s2 was resolved; the final holds T1 and T3.
    w.rounds[0].status = "COMPLETED";
    const r2 = addRound(w, 2, { koBracketType: "WINNER", koRoundIndex: 1 });
    addMatch(w, r2, "f", "T1", "T3", 4, { koBracketSlot: 1, koMatchNumber: 1 });
    await reopenRoundTx(fakeTx(w), r1.id);

    // T1 now loses boards 1 and 3: 1–3, T2 would win.
    const out = await enter(w, r1.id, [["s1-b1", "BLACK_WIN"], ["s1-b3", "BLACK_WIN"]], 2);
    expect(out).toMatchObject({
      ok: false,
      code: "BLOCKED",
      block: { code: "KO_RESULT_LATER_ROUND", params: { roundNumber: 1, laterRound: 2, latestRound: 2 } },
    });
  });

  it("a correction that keeps the winner (3–1 → 2½–1½) is free", async () => {
    const { w, r1 } = bracket();
    await enter(w, r1.id, [["s1-b1", "WHITE_WIN"], ["s1-b2", "BLACK_WIN"], ["s1-b3", "WHITE_WIN"], ["s1-b4", "WHITE_WIN"]]);
    w.rounds[0].status = "COMPLETED";
    const r2 = addRound(w, 2, { koBracketType: "WINNER", koRoundIndex: 1 });
    addMatch(w, r2, "f", "T1", "T3", 4, { koBracketSlot: 1, koMatchNumber: 1 });
    await reopenRoundTx(fakeTx(w), r1.id);
    const out = await enter(w, r1.id, [["s1-b1", "DRAW"]], 1);
    expect(out).toMatchObject({ ok: true, overrideCount: 1 });
    expect(matchScore(w, "s1")).toEqual([2.5, 1.5]);
  });
});
