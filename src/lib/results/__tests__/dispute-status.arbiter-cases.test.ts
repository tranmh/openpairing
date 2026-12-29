/**
 * Arbiter cases: the round status after a resolved dispute or an approved
 * player submission, and when a write "completed" a round (the trigger of
 * the next-round announcement). Team disputes run through
 * `applyDisputeFinalResult` on an in-memory tournament.
 */
import { describe, expect, it } from "vitest";
import type { GameResult, RoundStatus } from "@/generated/prisma/client";
import { applyDisputeFinalResult } from "../apply";
import { roundCompletedBy, submissionRoundStatus, type RoundStatusWrite } from "../round-status";
import { addGame, addMatch, addRound, fakeTx, matchScore, statusOf, world } from "./arbiter-fake-tx";

describe("roundCompletedBy — announce the next round only on the write that completes this one", () => {
  it.each<[RoundStatus | null | undefined, RoundStatusWrite, boolean]>([
    ["PAIRED", "COMPLETED", true],
    ["IN_PROGRESS", "COMPLETED", true],
    ["PENDING", "COMPLETED", true],
    ["COMPLETED", "COMPLETED", false], // already complete: a correction announces nothing
    ["IN_PROGRESS", "IN_PROGRESS", false],
    ["PAIRED", null, false],
    [null, "COMPLETED", false], // round row gone
    [undefined, "COMPLETED", false],
  ])("%s + %s → %s", (before, written, expected) => {
    expect(roundCompletedBy(before, written)).toBe(expected);
  });
});

describe("submissionRoundStatus — approving player submissions", () => {
  it.each<[string, GameResult[], RoundStatusWrite]>([
    ["the last open game approved", ["DRAW", "WHITE_WIN", "BYE"], "COMPLETED"],
    ["one game still open beside a bye", ["DRAW", "NOT_PLAYED", "BYE"], "IN_PROGRESS"],
    ["forfeits and double forfeits are results", ["WHITE_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"], "COMPLETED"],
    ["an approval that clears to NOT_PLAYED, no other result", ["NOT_PLAYED", "NOT_PLAYED"], null],
  ])("%s → %s", (_l, results, expected) => {
    expect(submissionRoundStatus(results.map((result) => ({ result })))).toBe(expected);
  });
});

describe("applyDisputeFinalResult", () => {
  function teamRound(status: RoundStatus) {
    const w = world("SWISS_TEAM");
    const r = addRound(w, 2, { status });
    addMatch(w, r, "m1", "H", "A", 2);
    for (const b of w.boards) b.result = "DRAW";
    w.teamPairings[0].homeScore = 1;
    w.teamPairings[0].awayScore = 1;
    return { w, r };
  }
  const dispute = (boardPairingId: string) => ({
    pairingId: null,
    boardPairingId,
    raisedByPlayerId: "H-1",
    boardPairing: { teamPairingId: "m1", teamPairing: { roundId: "r2" } },
  });
  const withHighlight = (tx: ReturnType<typeof fakeTx>) =>
    Object.assign(tx, { highlight: { updateMany: async () => ({ count: 0 }) } });

  it("a board resolved to a win on a completed round: score recomputed, round stays COMPLETED, not 'completed by' this write", async () => {
    const { w } = teamRound("COMPLETED");
    const completed = await applyDisputeFinalResult(withHighlight(fakeTx(w)), dispute("m1-b1"), "WHITE_WIN");
    expect(completed).toBe(false);
    expect(matchScore(w, "m1")).toEqual([1.5, 0.5]);
    expect(statusOf(w, 2)).toBe("COMPLETED");
  });

  it("a board resolved to NOT_PLAYED reopens a completed round and takes the half point off both teams", async () => {
    const { w } = teamRound("COMPLETED");
    await applyDisputeFinalResult(withHighlight(fakeTx(w)), dispute("m1-b2"), "NOT_PLAYED");
    expect(statusOf(w, 2)).toBe("IN_PROGRESS");
    expect(matchScore(w, "m1")).toEqual([0.5, 0.5]);
  });

  it("the dispute that decides the last open board completes the round and says so", async () => {
    const { w } = teamRound("IN_PROGRESS");
    w.boards[1].result = "NOT_PLAYED";
    // board 2: away has white; a white win goes to the away team
    expect(await applyDisputeFinalResult(withHighlight(fakeTx(w)), dispute("m1-b2"), "WHITE_WIN")).toBe(true);
    expect(statusOf(w, 2)).toBe("COMPLETED");
    expect(matchScore(w, "m1")).toEqual([0.5, 1.5]);
  });

  // Decision D7-7: a round with an open game is not complete. An individual
  // dispute decides the round status like the team branch does.
  const resolveGame = (w: ReturnType<typeof world>, pairingId: string, result: GameResult) =>
    applyDisputeFinalResult(
      withHighlight(fakeTx(w)),
      { pairingId, boardPairingId: null, raisedByPlayerId: "P2", boardPairing: null },
      result,
    );

  it.each(["SWISS", "ROUND_ROBIN", "WAM"] as const)(
    "%s: a game resolved to NOT_PLAYED reopens a completed round (IN_PROGRESS)",
    async (type) => {
      const w = world(type);
      const r = addRound(w, 1, { status: "COMPLETED", wamPhase: type === "WAM" ? "GROUP" : null });
      addGame(w, r, "g1", "P1", "P2", { result: "WHITE_WIN" });
      addGame(w, r, "g2", "P3", "P4", { result: "DRAW" });
      expect(await resolveGame(w, "g1", "NOT_PLAYED")).toBe(false);
      expect(w.games[0].result).toBe("NOT_PLAYED");
      expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    },
  );

  it("a result corrected on a completed round keeps it COMPLETED and writes no status", async () => {
    const w = world("SWISS");
    const r = addRound(w, 1, { status: "COMPLETED" });
    addGame(w, r, "g1", "P1", "P2", { result: "WHITE_WIN" });
    addGame(w, r, "bye", "P5", null, { result: "BYE", boardNumber: 2 });
    expect(await resolveGame(w, "g1", "BLACK_WIN")).toBe(false);
    expect(statusOf(w, 1)).toBe("COMPLETED");
    expect(w.log.some((l) => l.startsWith("round.update"))).toBe(false);
  });

  it("the dispute that decides the last open game completes the round and says so", async () => {
    const w = world("SWISS");
    const r = addRound(w, 1, { status: "IN_PROGRESS" });
    addGame(w, r, "g1", "P1", "P2", { result: "WHITE_WIN" });
    addGame(w, r, "g2", "P3", "P4");
    expect(await resolveGame(w, "g2", "DRAW")).toBe(true);
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });

  it("a dispute on a paired round with a bye, resolved to NOT_PLAYED, does not start the round", async () => {
    const w = world("SWISS");
    const r = addRound(w, 1, { status: "PAIRED" });
    addGame(w, r, "g1", "P1", "P2");
    addGame(w, r, "bye", "P5", null, { result: "BYE", boardNumber: 2 });
    expect(await resolveGame(w, "g1", "NOT_PLAYED")).toBe(false);
    expect(statusOf(w, 1)).toBe("PAIRED");
  });

  it("knockout (one game per match): the deciding game cleared reopens the round; a changed winner keeps it complete", async () => {
    const w = world("KNOCKOUT");
    const r = addRound(w, 1, { status: "COMPLETED", koRoundIndex: 0 });
    addGame(w, r, "g1", "A", "B", { result: "WHITE_WIN", koBracketSlot: 1, koMatchNumber: 1 });
    addGame(w, r, "g2", "C", "D", { result: "DRAW", koBracketSlot: 2, koMatchNumber: 1, boardNumber: 2 });
    // Slot 2 is tied (the arbiter resolves it), slot 1 decided: complete.
    expect(await resolveGame(w, "g1", "BLACK_WIN")).toBe(false);
    expect(statusOf(w, 1)).toBe("COMPLETED");
    // Slot 1 cleared: the match is open again.
    expect(await resolveGame(w, "g1", "NOT_PLAYED")).toBe(false);
    expect(statusOf(w, 1)).toBe("IN_PROGRESS");
    // Decided again: complete, and this write completed it.
    expect(await resolveGame(w, "g1", "WHITE_WIN_FORFEIT")).toBe(true);
    expect(statusOf(w, 1)).toBe("COMPLETED");
  });
});
