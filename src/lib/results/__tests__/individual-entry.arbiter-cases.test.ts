/**
 * Arbiter cases: entering, changing and forcing individual game results
 * (SWISS, ROUND_ROBIN, WAM, KNOCKOUT) through `enterIndividualResultsTx`,
 * `forceCompleteRoundTx` and `reopenRoundTx`, on an in-memory tournament.
 *
 * Knockout expectations are worked out by hand from the rule in
 * src/lib/knockout/match-status.ts: a match of N games is decided once one
 * side's lead exceeds the games still to play; level after all N games is
 * "tied" (the arbiter resolves it); otherwise it is still ongoing.
 */
import { describe, expect, it } from "vitest";
import type { GameResult, TournamentType } from "@/generated/prisma/client";
import { enterIndividualResultsTx } from "../entry";
import { forceCompleteRoundTx } from "../force-complete-tx";
import { FORCE_COMPLETE_RESULTS, forceCompleteTournament, type ForceCompleteResult } from "../force-complete";
import { reopenRoundTx } from "@/lib/rounds/reopen";
import { addGame, addMatch, addRound, fakeTx, matchScore, statusOf, world, type FRound, type FWorld } from "./arbiter-fake-tx";

const ENTERABLE: GameResult[] = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
];

async function enter(
  w: FWorld,
  round: FRound,
  results: [string, GameResult][],
  opts: { overridesBefore?: number; koGamesPerMatch?: number; stagePairingSystem?: string | null } = {},
) {
  return enterIndividualResultsTx(fakeTx(w), {
    round,
    stagePairingSystem: opts.stagePairingSystem ?? null,
    tournament: { type: w.tournament.type, koGamesPerMatch: opts.koGamesPerMatch ?? 1 },
    results: results.map(([pairingId, result]) => ({ pairingId, result })),
    overridesBefore: opts.overridesBefore ?? 0,
  });
}

const resultOf = (w: FWorld, id: string) => w.games.find((g) => g.id === id)!.result;

/** Five players: two games and a bye (the usual odd Swiss / RR round). */
function oddRound(type: TournamentType, byeResult: GameResult = "BYE", roundOver: Partial<FRound> = {}) {
  const w = world(type);
  const r = addRound(w, 1, roundOver);
  addGame(w, r, "g1", "P1", "P2");
  addGame(w, r, "g2", "P3", "P4");
  addGame(w, r, "bye", "P5", null, { result: byeResult });
  return { w, r };
}

const SCORE_TYPES: [TournamentType, Partial<FRound>][] = [
  ["SWISS", {}],
  ["ROUND_ROBIN", {}],
  ["WAM", { wamPhase: "GROUP" }],
];

describe.each(SCORE_TYPES)("%s: score round with a bye", (type, roundOver) => {
  it.each(ENTERABLE)("first game %s → IN_PROGRESS, the round is not complete", async (result) => {
    const { w, r } = oddRound(type, "BYE", roundOver);
    expect(await enter(w, r, [["g1", result]])).toMatchObject({ ok: true, overrideCount: 0, completed: false });
    expect(resultOf(w, "g1")).toBe(result);
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
  });

  it("the second game completes the round; the bye needs no entry", async () => {
    const { w, r } = oddRound(type, "BYE", roundOver);
    await enter(w, r, [["g1", "DRAW"]]);
    expect(await enter(w, r, [["g2", "DOUBLE_FORFEIT"]])).toMatchObject({ ok: true, completed: true });
    expect(statusOf(w, 1)).toBe("COMPLETED");
    expect(resultOf(w, "bye")).toBe("BYE");
  });

  it.each<GameResult>(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])("a %s row cannot take a result", async (bye) => {
    const { w, r } = oddRound(type, bye, roundOver);
    expect(await enter(w, r, [["g1", "WHITE_WIN"], ["bye", "DRAW"]])).toEqual({
      ok: false,
      code: "INVALID",
      error: { code: "cannotUpdateByeResult" },
    });
    expect(resultOf(w, "g1")).toBe("NOT_PLAYED");
    expect(resultOf(w, "bye")).toBe(bye);
  });

  it("NOT_PLAYED as a first entry in an even field writes but does not start the round", async () => {
    const w = world(type);
    const r = addRound(w, 1, roundOver);
    addGame(w, r, "g1", "P1", "P2");
    addGame(w, r, "g2", "P3", "P4");
    expect(await enter(w, r, [["g1", "NOT_PLAYED"]])).toMatchObject({ ok: true, completed: false });
    expect(statusOf(w, 1)).toBe("PAIRED");
    expect(w.log).not.toContain("round.update:IN_PROGRESS");
  });

  // Decision D7-8: a bye carries its result from the pairing on; only a
  // result of a game between two players starts the round.
  it.each<GameResult>(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])(
    "NOT_PLAYED as a first entry in a round with a %s row does not start the round",
    async (bye) => {
      const { w, r } = oddRound(type, bye, roundOver);
      expect(await enter(w, r, [["g1", "NOT_PLAYED"]])).toMatchObject({ ok: true, completed: false });
      expect(statusOf(w, 1)).toBe("PAIRED");
      expect(w.log).not.toContain("round.update:IN_PROGRESS");
    },
  );

  it("then the first real result starts it", async () => {
    const { w, r } = oddRound(type, "BYE", roundOver);
    await enter(w, r, [["g1", "NOT_PLAYED"]]);
    await enter(w, r, [["g2", "DRAW"]]);
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
  });
});

describe("entering a whole round of an even field at once", () => {
  it.each(ENTERABLE)("ROUND_ROBIN, every game %s → COMPLETED in one request", async (result) => {
    const w = world("ROUND_ROBIN");
    const r = addRound(w, 1);
    for (let i = 0; i < 4; i++) addGame(w, r, `g${i}`, `W${i}`, `B${i}`);
    const out = await enter(w, r, [0, 1, 2, 3].map((i) => [`g${i}`, result]));
    expect(out).toMatchObject({ ok: true, completed: true });
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });
});

describe("changing a result: reopen first, the backup gate, the audit trail", () => {
  it("a COMPLETED round refuses until reopened; the change is classified from → to", async () => {
    const { w, r } = oddRound("SWISS");
    await enter(w, r, [["g1", "WHITE_WIN"], ["g2", "BLACK_WIN"]]);
    expect(await enter(w, r, [["g1", "DRAW"]], { overridesBefore: 1 })).toEqual({ ok: false, code: "ROUND_COMPLETED" });
    expect(await reopenRoundTx(fakeTx(w), r.id)).toEqual({ ok: true });
    const out = await enter(w, r, [["g1", "DRAW"]], { overridesBefore: 1 });
    expect(out).toEqual({
      ok: true,
      overrideCount: 1,
      changes: [{ id: "g1", from: "WHITE_WIN", to: "DRAW" }],
      completed: true,
    });
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });

  it("a second reopen of the same round is refused (no second audit entry)", async () => {
    const { w, r } = oddRound("SWISS");
    await enter(w, r, [["g1", "WHITE_WIN"], ["g2", "BLACK_WIN"]]);
    expect(await reopenRoundTx(fakeTx(w), r.id)).toEqual({ ok: true });
    expect(await reopenRoundTx(fakeTx(w), r.id)).toEqual({ ok: false, code: "ROUND_NOT_COMPLETED" });
  });

  it.each(["PAIRED", "IN_PROGRESS", "PENDING"] as const)("a %s round cannot be reopened", async (status) => {
    const { w, r } = oddRound("SWISS", "BYE", { status });
    expect(await reopenRoundTx(fakeTx(w), r.id)).toEqual({ ok: false, code: "ROUND_NOT_COMPLETED" });
    expect(statusOf(w, 1)).toBe(status);
  });

  it("reopening a deleted round answers ROUND_GONE", async () => {
    const { w } = oddRound("SWISS");
    expect(await reopenRoundTx(fakeTx(w), "gone")).toEqual({ ok: false, code: "ROUND_GONE" });
  });

  it("clearing a result of a reopened round leaves it IN_PROGRESS (not completed again)", async () => {
    const { w, r } = oddRound("ROUND_ROBIN");
    await enter(w, r, [["g1", "DRAW"], ["g2", "DRAW"]]);
    await reopenRoundTx(fakeTx(w), r.id);
    const out = await enter(w, r, [["g2", "NOT_PLAYED"]], { overridesBefore: 1 });
    expect(out).toMatchObject({ ok: true, overrideCount: 1, completed: false });
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
  });

  it("a reopened round left as it was can be completed again with the same result (no override)", async () => {
    const { w, r } = oddRound("WAM", "BYE", { wamPhase: "GROUP" });
    await enter(w, r, [["g1", "DRAW"], ["g2", "DRAW"]]);
    await reopenRoundTx(fakeTx(w), r.id);
    const out = await enter(w, r, [["g2", "DRAW"]]);
    expect(out).toMatchObject({ ok: true, overrideCount: 0, completed: true });
  });

  it("a result entered by someone else while this request waited is refused, not silently overridden", async () => {
    const { w, r } = oddRound("SWISS");
    await enter(w, r, [["g1", "WHITE_WIN"]]);
    expect(await enter(w, r, [["g1", "BLACK_WIN"]])).toEqual({ ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" });
    expect(resultOf(w, "g1")).toBe("WHITE_WIN");
  });

  it("a game of another round is refused with its id", async () => {
    const { w, r } = oddRound("SWISS");
    const r2 = addRound(w, 2);
    addGame(w, r2, "x", "P1", "P3");
    expect(await enter(w, r, [["x", "DRAW"]])).toEqual({
      ok: false,
      code: "INVALID",
      error: { code: "pairingNotInRound", params: { pairingId: "x" } },
    });
  });

  it("the same game twice in one request: the last result is stored", async () => {
    const { w, r } = oddRound("SWISS");
    const out = await enter(w, r, [["g1", "WHITE_WIN"], ["g1", "BLACK_WIN"]]);
    expect(out).toMatchObject({ ok: true, overrideCount: 0 });
    expect(resultOf(w, "g1")).toBe("BLACK_WIN");
  });
});

// ── Knockout ────────────────────────────────────────────────────────────────

/**
 * A match of `n` games between A and B in slot 1, A white in odd games. The
 * sequence is from A's view: 1 A wins, 0 B wins, = draw, F A wins by forfeit,
 * f B wins by forfeit, x double forfeit, d draw by forfeit, - not played.
 */
function koResult(c: string, aWhite: boolean): GameResult {
  switch (c) {
    case "1": return aWhite ? "WHITE_WIN" : "BLACK_WIN";
    case "0": return aWhite ? "BLACK_WIN" : "WHITE_WIN";
    case "=": return "DRAW";
    case "F": return aWhite ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT";
    case "f": return aWhite ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT";
    case "x": return "DOUBLE_FORFEIT";
    case "d": return "DRAW_FORFEIT";
    default: return "NOT_PLAYED";
  }
}

function koMatch(w: FWorld, r: FRound, slot: number, a: string, b: string, n: number) {
  for (let k = 1; k <= n; k++) {
    const aWhite = k % 2 === 1;
    addGame(w, r, `s${slot}g${k}`, aWhite ? a : b, aWhite ? b : a, {
      koBracketSlot: slot,
      koMatchNumber: k,
      boardNumber: slot,
    });
  }
}

const seqResults = (slot: number, seq: string): [string, GameResult][] =>
  [...seq]
    .map((c, i) => [`s${slot}g${i + 1}`, koResult(c, i % 2 === 0)] as [string, GameResult])
    .filter(([, res]) => res !== "NOT_PLAYED");

describe("KNOCKOUT: one match, the round status after the arbiter enters games", () => {
  // [games per match, sequence, status written over PAIRED]
  it.each<[number, string, "COMPLETED" | "IN_PROGRESS"]>([
    [1, "1", "COMPLETED"],
    [1, "0", "COMPLETED"],
    [1, "=", "COMPLETED"], // level: tied, the arbiter resolves it
    [1, "F", "COMPLETED"],
    [1, "f", "COMPLETED"],
    [1, "x", "COMPLETED"], // 0–0 after the only game: tied
    [1, "d", "COMPLETED"],
    [2, "1-", "IN_PROGRESS"], // lead 1, one game left: B can level
    [2, "F-", "IN_PROGRESS"], // a forfeit is one game, not the match
    [2, "=-", "IN_PROGRESS"],
    [2, "x-", "IN_PROGRESS"],
    [2, "11", "COMPLETED"],
    [2, "10", "COMPLETED"], // 1–1: tied
    [2, "1=", "COMPLETED"], // 1½–½
    [2, "xx", "COMPLETED"], // 0–0: tied
    [2, "0f", "COMPLETED"], // B 2–0
    [3, "11-", "COMPLETED"], // 2–0, lead 2 > 1 left: decided early
    [3, "00-", "COMPLETED"],
    [3, "1=-", "IN_PROGRESS"], // 1½–½, lead 1 = 1 left
    [3, "10-", "IN_PROGRESS"],
    [3, "1--", "IN_PROGRESS"],
    [3, "===", "COMPLETED"], // tied
    [3, "1=0", "COMPLETED"], // 1½–1½ tied
    [3, "=0=", "COMPLETED"], // B 2–1
    [4, "11--", "IN_PROGRESS"], // lead 2 = 2 left
    [4, "111-", "COMPLETED"],
    [4, "1=1-", "COMPLETED"], // 2½–½, lead 2 > 1
    [4, "10=-", "IN_PROGRESS"],
    [4, "1010", "COMPLETED"], // 2–2 tied
    [5, "111--", "COMPLETED"], // 3–0, lead 3 > 2
    [5, "11=--", "IN_PROGRESS"], // 2½–½, lead 2 = 2 (the module's own example)
    [5, "11==-", "COMPLETED"], // 3–1, lead 2 > 1
  ])("best of %i, %s → %s", async (n, seq, expected) => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    koMatch(w, r, 1, "A", "B", n);
    const out = await enter(w, r, seqResults(1, seq), { koGamesPerMatch: n });
    expect(out).toMatchObject({ ok: true, completed: expected === "COMPLETED" });
    expect(statusOf(w, 1)).toBe(expected);
  });

  it("two slots: one decided, one still open → IN_PROGRESS; the second decided → COMPLETED", async () => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    koMatch(w, r, 1, "A", "B", 2);
    koMatch(w, r, 2, "C", "D", 2);
    await enter(w, r, seqResults(1, "11"), { koGamesPerMatch: 2 });
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    await enter(w, r, seqResults(2, "0="), { koGamesPerMatch: 2 });
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });

  it("a bracket bye slot (3 players) is decided without an entry", async () => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    koMatch(w, r, 1, "A", "B", 1);
    addGame(w, r, "bye", "C", null, { koBracketSlot: 2, koMatchNumber: 1, boardNumber: 2 });
    expect(await enter(w, r, seqResults(1, "0"))).toMatchObject({ ok: true, completed: true });
  });

  it.each<["RAPID" | "BLITZ" | "ARMAGEDDON", string, "COMPLETED" | "IN_PROGRESS"]>([
    ["RAPID", "1-", "IN_PROGRESS"],
    ["RAPID", "11", "COMPLETED"],
    ["RAPID", "10", "COMPLETED"],
    ["BLITZ", "=-", "IN_PROGRESS"],
    ["BLITZ", "=1", "COMPLETED"],
    ["ARMAGEDDON", "=", "COMPLETED"],
    ["ARMAGEDDON", "0", "COMPLETED"],
  ])("tiebreak sub-round %s (classical best of 4): %s → %s", async (stage, seq, expected) => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 2, { koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: stage, koParentRoundNumber: 1 });
    koMatch(w, r, 1, "A", "B", stage === "ARMAGEDDON" ? 1 : 2);
    await enter(w, r, seqResults(1, seq), { koGamesPerMatch: 4 });
    expect(statusOf(w, 2)).toBe(expected);
  });
});

describe("which rule a round follows: its own system, not the tournament type alone", () => {
  // best of 3, A leads 2–0 with game 3 open: complete under the bracket rule only.
  it.each<[string, TournamentType, Partial<FRound>, string | null, "COMPLETED" | "IN_PROGRESS"]>([
    ["SWISS tournament, stamped KNOCKOUT round", "SWISS", { pairingSystem: "KNOCKOUT" }, null, "COMPLETED"],
    ["ROUND_ROBIN tournament, stage system PLACEMENT_BRACKET", "ROUND_ROBIN", {}, "PLACEMENT_BRACKET", "COMPLETED"],
    ["WAM knockout phase", "WAM", { wamPhase: "KNOCKOUT" }, null, "COMPLETED"],
    ["WAM group phase", "WAM", { wamPhase: "GROUP" }, null, "IN_PROGRESS"],
    ["a loser-bracket round", "SWISS", { koBracketType: "LOSER" }, null, "COMPLETED"],
    ["KNOCKOUT tournament, stamped SWISS round without bracket columns", "KNOCKOUT", { pairingSystem: "SWISS" }, null, "IN_PROGRESS"],
    ["KNOCKOUT tournament, unstamped round", "KNOCKOUT", {}, null, "COMPLETED"],
    ["SWISS tournament, unstamped round, Swiss stage", "SWISS", {}, "SWISS", "IN_PROGRESS"],
  ])("%s", async (_label, type, over, stageSystem, expected) => {
    const w = world(type);
    const r = addRound(w, 1, over);
    koMatch(w, r, 1, "A", "B", 3);
    await enter(w, r, seqResults(1, "11"), { koGamesPerMatch: 3, stagePairingSystem: stageSystem });
    expect(statusOf(w, 1)).toBe(expected);
  });
});

describe("KNOCKOUT: a result changed after the next round was paired from it", () => {
  function semis() {
    const w = world("KNOCKOUT");
    const r1 = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    koMatch(w, r1, 1, "A", "B", 1);
    koMatch(w, r1, 2, "C", "D", 1);
    return { w, r1 };
  }
  async function withFinal(seq1: string, seq2: string, finalists: [string, string], finalResult: GameResult = "DRAW") {
    const { w, r1 } = semis();
    await enter(w, r1, [...seqResults(1, seq1), ...seqResults(2, seq2)]);
    const r2 = addRound(w, 2, { koBracketType: "WINNER", koRoundIndex: 1 });
    addGame(w, r2, "final", finalists[0], finalists[1], { koBracketSlot: 1, koMatchNumber: 1, result: finalResult });
    await reopenRoundTx(fakeTx(w), r1.id);
    return { w, r1 };
  }

  it.each<[string, GameResult, boolean]>([
    ["win flipped to a loss", "BLACK_WIN", true],
    ["win turned into a draw (level, no winner)", "DRAW", true],
    ["win cleared", "NOT_PLAYED", true],
    ["win turned into a double forfeit (no winner)", "DOUBLE_FORFEIT", true],
    ["loss by forfeit for the winner's opponent", "BLACK_WIN_FORFEIT", true],
    ["win into a forfeit win (same winner)", "WHITE_WIN_FORFEIT", false],
  ])("semi-final 1: %s → blocked: %s", async (_l, to, blocked) => {
    const { w, r1 } = await withFinal("1", "1", ["A", "C"]);
    const out = await enter(w, r1, [["s1g1", to]], { overridesBefore: 1 });
    if (blocked) {
      expect(out).toMatchObject({
        ok: false,
        code: "BLOCKED",
        block: { code: "KO_RESULT_LATER_ROUND", workaroundParams: { deleteRound: { roundNumber: 2 } } },
      });
    } else {
      expect(out).toMatchObject({ ok: true, overrideCount: 1 });
    }
  });

  it("the final not played yet: the new winner takes the seat (decision 2026-12-30)", async () => {
    const { w, r1 } = await withFinal("1", "1", ["A", "C"], "NOT_PLAYED");
    expect(await enter(w, r1, [["s1g1", "BLACK_WIN"]], { overridesBefore: 1 })).toMatchObject({ ok: true, overrideCount: 1 });
    expect(w.games.find((g) => g.id === "final")).toMatchObject({ whitePlayerId: "B", blackPlayerId: "C" });
  });

  it("the final not played yet, the result only cleared: refused (nobody to seat)", async () => {
    const { w, r1 } = await withFinal("1", "1", ["A", "C"], "NOT_PLAYED");
    expect(await enter(w, r1, [["s1g1", "NOT_PLAYED"]], { overridesBefore: 1 })).toMatchObject({ ok: false, code: "BLOCKED" });
  });

  it("the last round of the bracket (no later round) can be changed freely", async () => {
    const { w, r1 } = semis();
    await enter(w, r1, [...seqResults(1, "1"), ...seqResults(2, "1")]);
    await reopenRoundTx(fakeTx(w), r1.id);
    expect(await enter(w, r1, [["s1g1", "BLACK_WIN"]], { overridesBefore: 1 })).toMatchObject({ ok: true });
  });
});

// ── Force-complete ──────────────────────────────────────────────────────────

async function force(
  w: FWorld,
  round: FRound,
  forcedResult: ForceCompleteResult,
  opts: { ack?: boolean; team?: boolean; koGamesPerMatch?: number } = {},
) {
  const tournament = { type: w.tournament.type, koGamesPerMatch: opts.koGamesPerMatch ?? 1 };
  return forceCompleteRoundTx(fakeTx(w), {
    round,
    roundNumber: round.roundNumber,
    team: opts.team ?? false,
    tournament,
    individualTournament: forceCompleteTournament(tournament),
    forcedResult,
    acks: new Set(opts.ack === false ? [] : ["FORCE_COMPLETE_ROUND"]),
    resultLabel: forcedResult,
  });
}

describe("force-complete a stuck round", () => {
  it.each(FORCE_COMPLETE_RESULTS)("Swiss, two games never reported, forced to %s: the bye and entered games kept", async (res) => {
    const w = world("SWISS");
    const r = addRound(w, 1);
    addGame(w, r, "g1", "P1", "P2");
    addGame(w, r, "g2", "P3", "P4");
    addGame(w, r, "g3", "P5", "P6", { result: "DRAW" });
    addGame(w, r, "bye", "P7", null, { result: "HALF_POINT_BYE" });
    w.rounds[0].status = "IN_PROGRESS";
    const out = await force(w, r, res);
    expect(out).toEqual({ ok: true, lockedStatus: "IN_PROGRESS", afterStatus: "COMPLETED", forcedIds: ["g1", "g2"] });
    expect([resultOf(w, "g1"), resultOf(w, "g2"), resultOf(w, "g3"), resultOf(w, "bye")]).toEqual([res, res, "DRAW", "HALF_POINT_BYE"]);
  });

  it("without the acknowledgement it answers the block with the number of open games; nothing written", async () => {
    const w = world("ROUND_ROBIN");
    const r = addRound(w, 3);
    addGame(w, r, "g1", "P1", "P2");
    addGame(w, r, "g2", "P3", "P4", { result: "WHITE_WIN" });
    const out = await force(w, r, "DOUBLE_FORFEIT", { ack: false });
    expect(out).toMatchObject({
      ok: false,
      code: "BLOCKED",
      block: { code: "FORCE_COMPLETE_ROUND", params: { roundNumber: 3, openGames: 1, result: "DOUBLE_FORFEIT" } },
    });
    expect(resultOf(w, "g1")).toBe("NOT_PLAYED");
  });

  it("a round whose games are all in but whose status is stale needs no acknowledgement", async () => {
    const w = world("SWISS");
    const r = addRound(w, 1, { status: "IN_PROGRESS" });
    addGame(w, r, "g1", "P1", "P2", { result: "DRAW" });
    const out = await force(w, r, "DOUBLE_FORFEIT", { ack: false });
    expect(out).toEqual({ ok: true, lockedStatus: "IN_PROGRESS", afterStatus: "COMPLETED", forcedIds: [] });
  });

  it("a PAIRED round without a single result is forced whole", async () => {
    const w = world("WAM");
    const r = addRound(w, 1, { wamPhase: "GROUP" });
    addGame(w, r, "g1", "P1", "P2");
    addGame(w, r, "g2", "P3", "P4");
    expect(await force(w, r, "DRAW_FORFEIT")).toMatchObject({ ok: true, lockedStatus: "PAIRED", afterStatus: "COMPLETED", forcedIds: ["g1", "g2"] });
  });

  it("a COMPLETED round is refused: there is nothing to force", async () => {
    const w = world("SWISS");
    const r = addRound(w, 1, { status: "COMPLETED" });
    addGame(w, r, "g1", "P1", "P2", { result: "DRAW" });
    expect(await force(w, r, "DOUBLE_FORFEIT")).toEqual({ ok: false, code: "ROUND_COMPLETED" });
  });

  it("KNOCKOUT best of 3: a match decided 2–0 keeps game 3 unplayed; only the open match is forced", async () => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0, status: "IN_PROGRESS" });
    koMatch(w, r, 1, "A", "B", 3);
    koMatch(w, r, 2, "C", "D", 3);
    for (const [id, res] of [...seqResults(1, "11"), ...seqResults(2, "1")]) w.games.find((g) => g.id === id)!.result = res;
    const out = await force(w, r, "DOUBLE_FORFEIT", { koGamesPerMatch: 3 });
    expect(out).toMatchObject({ ok: true, afterStatus: "COMPLETED", forcedIds: ["s2g2", "s2g3"] });
    expect(resultOf(w, "s1g3")).toBe("NOT_PLAYED");
  });

  it("KNOCKOUT single game forced to a double forfeit: the match is level (tied), the round completes for the arbiter to resolve", async () => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 1, { koBracketType: "WINNER", koRoundIndex: 0 });
    koMatch(w, r, 1, "A", "B", 1);
    expect(await force(w, r, "DOUBLE_FORFEIT")).toMatchObject({ ok: true, afterStatus: "COMPLETED", forcedIds: ["s1g1"] });
  });

  it.each<[ForceCompleteResult, [number, number]]>([
    ["DOUBLE_FORFEIT", [1, 0]],
    ["DRAW_FORFEIT", [2, 1]],
    // board 2: away has white, board 3: home has white
    ["WHITE_WIN_FORFEIT", [2, 1]],
    ["BLACK_WIN_FORFEIT", [2, 1]],
  ])("team round, two boards forced to %s: scores recomputed, the bye match untouched", async (res, expected) => {
    const w = world("SWISS_TEAM");
    const r = addRound(w, 1, { status: "IN_PROGRESS" });
    addMatch(w, r, "m1", "H", "A", 3);
    addMatch(w, r, "bye", "X", null, 3, { homeScore: 3 });
    w.boards.find((b) => b.id === "m1-b1")!.result = "WHITE_WIN";
    const out = await force(w, r, res, { team: true });
    expect(out).toMatchObject({ ok: true, afterStatus: "COMPLETED", forcedIds: ["m1-b2", "m1-b3"] });
    expect(matchScore(w, "m1")).toEqual(expected);
    expect(matchScore(w, "bye")).toEqual([3, 0]);
  });
});
