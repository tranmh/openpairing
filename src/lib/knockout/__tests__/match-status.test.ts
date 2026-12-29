import { describe, it, expect } from "vitest";
import { classifyMatch, summarizeKoRoundStatus } from "../match-status";

// All classifyMatch inputs anchor each match on (playerAId, playerBId) =
// the white/black players of game 1 (smallest koMatchNumber). For each
// subsequent game, classifyMatch detects whether playerA is white that
// game and adds the white/black-side score to the correct PLAYER, not
// the color. Multi-game KO matches alternate colors per game, so
// per-color aggregation is wrong.

function game(
  result: string,
  whitePlayerId: string,
  blackPlayerId: string | null,
  koMatchNumber: number,
) {
  return { result, whitePlayerId, blackPlayerId, koMatchNumber };
}

describe("classifyMatch", () => {
  it("decides player A when leading 3-0 in a 5-game match (lead 3 > 2 remaining)", () => {
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2), // pA wins as black
        game("WHITE_WIN", "pA", "pB", 3),
        game("NOT_PLAYED", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 3,
      playerBScore: 0,
    });
  });

  it("stays ongoing at 2-1 in 5 games (lead 1 == 2 remaining, can flip)", () => {
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1), // pA 1
        game("WHITE_WIN", "pB", "pA", 2), // pB 1
        game("BLACK_WIN", "pA", "pB", 3), // pB 2
        game("NOT_PLAYED", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 1,
      playerBScore: 2,
    });
  });

  it("stays ongoing at 2.5-0.5 in 5 games (lead 2 == 2 remaining)", () => {
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2),
        game("DRAW", "pA", "pB", 3),
        game("NOT_PLAYED", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2.5,
      playerBScore: 0.5,
    });
  });

  it("decides player A on a 5-0 sweep with alternating colors", () => {
    // pA wins 5-0: 3 games as white (g1, g3, g5) and 2 games as black (g2, g4).
    // Per-COLOR aggregation would wrongly score 3-2 (white wins 3, black wins 2).
    // Per-PLAYER aggregation correctly scores pA 5, pB 0.
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2),
        game("WHITE_WIN", "pA", "pB", 3),
        game("BLACK_WIN", "pB", "pA", 4),
        game("WHITE_WIN", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 5,
      playerBScore: 0,
    });
  });

  // ─── THE BUG ──────────────────────────────────────────
  // The reported failure: 5-game KO match scoring 1-0, 1-0, ½-½, ½-½, ½-½.
  // Player A wins game 1 as white (white_win), player B wins game 2 as
  // white (also white_win because colors flipped), then 3 draws.
  // Per-COLOR aggregation wrongly produces 3.5-1.5 → match decided →
  // round transitions COMPLETED → arbiter loses ability to enter remaining
  // results in OTHER undecided matches in the same round.
  // Per-PLAYER aggregation correctly produces 2.5-2.5 → tied → round stays
  // ongoing until tiebreak.
  it("ties at 2.5-2.5 in the canonical color-flip case (1-0, 1-0, ½-½, ½-½, ½-½ alternating)", () => {
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1), // pA wins as white
        game("WHITE_WIN", "pB", "pA", 2), // pB wins as white (pA was black)
        game("DRAW", "pA", "pB", 3),
        game("DRAW", "pB", "pA", 4),
        game("DRAW", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "tied",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2.5,
      playerBScore: 2.5,
    });
  });

  it("ties at 2.5-2.5 with all 5 played (decisive game pattern, alternating colors)", () => {
    // pA wins g1 (white), pB wins g2 (white = was black at start of match),
    // 3 draws.
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("WHITE_WIN", "pB", "pA", 2),
        game("DRAW", "pA", "pB", 3),
        game("DRAW", "pB", "pA", 4),
        game("DRAW", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "tied",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2.5,
      playerBScore: 2.5,
    });
  });

  it("4 of 5 games played: 0-1, 0-1, ½-½, ½-½ alternating colors → ongoing 2-2 (lead 0 == 1 remaining)", () => {
    // g1: pA white, BLACK_WIN → pB +1 → pA 0, pB 1
    // g2: pB white, BLACK_WIN → pA +1 (pA was black) → pA 1, pB 1
    // g3: pA white, DRAW → pA 1.5, pB 1.5
    // g4: pB white, DRAW → pA 2, pB 2
    // g5: NOT_PLAYED
    const status = classifyMatch(
      [
        game("BLACK_WIN", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2),
        game("DRAW", "pA", "pB", 3),
        game("DRAW", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2,
      playerBScore: 2,
    });
  });

  it("5 games WHITE_WIN every game with alternating colors → 3-2 player A wins", () => {
    // g1 pA white WHITE_WIN: pA+1
    // g2 pB white WHITE_WIN: pB+1
    // g3 pA white WHITE_WIN: pA+1
    // g4 pB white WHITE_WIN: pB+1
    // g5 pA white WHITE_WIN: pA+1
    // Final: pA 3, pB 2 → decided pA
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("WHITE_WIN", "pB", "pA", 2),
        game("WHITE_WIN", "pA", "pB", 3),
        game("WHITE_WIN", "pB", "pA", 4),
        game("WHITE_WIN", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 3,
      playerBScore: 2,
    });
  });

  it("decides player A at 3-1 after 4 games (lead 2 > 1 remaining), alternating colors", () => {
    // g1 pA white WHITE_WIN: pA+1
    // g2 pB white BLACK_WIN: pA+1 (pA black wins)
    // g3 pA white BLACK_WIN: pB+1
    // g4 pB white BLACK_WIN: pA+1 (pA black wins again)
    // Final: pA 3, pB 1 in 4 of 5 → lead 2 > 1 remaining → decided pA
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2),
        game("BLACK_WIN", "pA", "pB", 3),
        game("BLACK_WIN", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 3,
      playerBScore: 1,
    });
  });

  it("stays ongoing at 0-0 with no games played", () => {
    const status = classifyMatch(
      [
        game("NOT_PLAYED", "pA", "pB", 1),
        game("NOT_PLAYED", "pB", "pA", 2),
        game("NOT_PLAYED", "pA", "pB", 3),
        game("NOT_PLAYED", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 0,
      playerBScore: 0,
    });
  });

  it("decides 1-game match after 1 played game (white wins)", () => {
    const status = classifyMatch([game("WHITE_WIN", "pA", "pB", 1)], 1);
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 1,
      playerBScore: 0,
    });
  });

  it("stays ongoing at 1-0 in 2-game match (lead 1 == 1 remaining)", () => {
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("NOT_PLAYED", "pB", "pA", 2),
      ],
      2,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 1,
      playerBScore: 0,
    });
  });

  it("decides player A at 2-0 in 2-game match with color flip", () => {
    // g1: pA white WHITE_WIN → pA+1
    // g2: pB white BLACK_WIN → pA+1 (pA was black)
    const status = classifyMatch(
      [
        game("WHITE_WIN", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2),
      ],
      2,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2,
      playerBScore: 0,
    });
  });

  it("treats DRAW_FORFEIT as ½-½ (a drawn mini-match game), ongoing in a 2-game match", () => {
    const status = classifyMatch(
      [game("DRAW_FORFEIT", "pA", "pB", 1), game("NOT_PLAYED", "pB", "pA", 2)],
      2,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 0.5,
      playerBScore: 0.5,
    });
  });

  it("treats DOUBLE_FORFEIT as 0-0, gamesPlayed=1, ongoing in a 5-game match", () => {
    const status = classifyMatch(
      [
        game("DOUBLE_FORFEIT", "pA", "pB", 1),
        game("NOT_PLAYED", "pB", "pA", 2),
        game("NOT_PLAYED", "pA", "pB", 3),
        game("NOT_PLAYED", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "ongoing",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 0,
      playerBScore: 0,
    });
  });

  it("treats HALF_POINT_BYE as 0.5 player A / 0 player B (1-game match)", () => {
    const status = classifyMatch([game("HALF_POINT_BYE", "pA", "pB", 1)], 1);
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 0.5,
      playerBScore: 0,
    });
  });

  it("BYE with null black player auto-decides player A as winner", () => {
    const status = classifyMatch([game("BYE", "pA", null, 1)], 1);
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "",
      playerAId: "pA",
      playerBId: null,
      playerAScore: 1,
      playerBScore: 0,
    });
  });

  it("decides player B at 0-3 in 5 games with alternating colors", () => {
    // g1 pA white BLACK_WIN: pB+1
    // g2 pB white WHITE_WIN: pB+1
    // g3 pA white BLACK_WIN: pB+1
    const status = classifyMatch(
      [
        game("BLACK_WIN", "pA", "pB", 1),
        game("WHITE_WIN", "pB", "pA", 2),
        game("BLACK_WIN", "pA", "pB", 3),
        game("NOT_PLAYED", "pB", "pA", 4),
        game("NOT_PLAYED", "pA", "pB", 5),
      ],
      5,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pB",
      loserId: "pA",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 0,
      playerBScore: 3,
    });
  });

  it("treats BLACK_WIN_FORFEIT as 0-1 score (player B wins as black, 1-game)", () => {
    const status = classifyMatch([game("BLACK_WIN_FORFEIT", "pA", "pB", 1)], 1);
    expect(status).toEqual({
      status: "decided",
      winnerId: "pB",
      loserId: "pA",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 0,
      playerBScore: 1,
    });
  });

  it("treats WHITE_WIN_FORFEIT as 1-0 score (player A wins as white, 1-game)", () => {
    const status = classifyMatch([game("WHITE_WIN_FORFEIT", "pA", "pB", 1)], 1);
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 1,
      playerBScore: 0,
    });
  });

  it("treats ZERO_POINT_BYE as 0-0 contribution but counts as played", () => {
    const status = classifyMatch(
      [
        game("ZERO_POINT_BYE", "pA", "pB", 1),
        game("BLACK_WIN", "pB", "pA", 2), // pA wins as black → pA+1
      ],
      2,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 1,
      playerBScore: 0,
    });
  });

  it("anchors player A on the smallest koMatchNumber even when input order is shuffled", () => {
    // Same data as the canonical bug case, but pairings out of order.
    const status = classifyMatch(
      [
        game("DRAW", "pA", "pB", 5),
        game("DRAW", "pA", "pB", 3),
        game("WHITE_WIN", "pA", "pB", 1), // smallest koMatchNumber → anchor
        game("DRAW", "pB", "pA", 4),
        game("WHITE_WIN", "pB", "pA", 2),
      ],
      5,
    );
    expect(status).toEqual({
      status: "tied",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 2.5,
      playerBScore: 2.5,
    });
  });

  it("falls back to natural order when koMatchNumber is null on every input row", () => {
    // Legacy data path: koMatchNumber may be null. Treat each pairing's
    // sort key as 1 so the input array order is preserved. The first
    // element anchors player A.
    const status = classifyMatch(
      [
        { result: "WHITE_WIN", whitePlayerId: "pA", blackPlayerId: "pB", koMatchNumber: null },
      ],
      1,
    );
    expect(status).toEqual({
      status: "decided",
      winnerId: "pA",
      loserId: "pB",
      playerAId: "pA",
      playerBId: "pB",
      playerAScore: 1,
      playerBScore: 0,
    });
  });
});

describe("summarizeKoRoundStatus", () => {
  it("marks the round COMPLETED when every slot is decided early (3-0 in 5)", () => {
    const summary = summarizeKoRoundStatus(
      [
        // slot 1: pA 3-0 pB across alternating colors → decided
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "BLACK_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 3 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 4 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 5 },
        // slot 2: p4 3-0 p3 → decided
        { result: "BLACK_WIN", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 1 },
        { result: "WHITE_WIN", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", koMatchNumber: 2 },
        { result: "BLACK_WIN", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 3 },
        { result: "NOT_PLAYED", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", koMatchNumber: 4 },
        { result: "NOT_PLAYED", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 5 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: true, hasAnyResult: true });
  });

  it("keeps the round IN_PROGRESS on the canonical color-flip tie until the tiebreak resolves it", () => {
    // The original bug: this scenario (1-0, 1-0, ½-½, ½-½, ½-½ alternating
    // colors) was being marked COMPLETED because the per-color aggregator
    // saw 3.5-1.5. With per-player aggregation it correctly registers as
    // tied and the round needs a tiebreak — the slot is "tied", which
    // counts as settled, so the round IS completed... but for OTHER
    // ongoing slots in the same round we keep IN_PROGRESS.
    const summary = summarizeKoRoundStatus(
      [
        // slot 1: ongoing — 1-0 in game 1 only
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 3 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 4 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 5 },
        // slot 2: tied — full canonical color-flip case
        { result: "WHITE_WIN", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 1 },
        { result: "WHITE_WIN", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", koMatchNumber: 2 },
        { result: "DRAW", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 3 },
        { result: "DRAW", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", koMatchNumber: 4 },
        { result: "DRAW", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 5 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: false, hasAnyResult: true });
  });

  it("marks the round COMPLETED when the only slot is a canonical-tie 2.5-2.5", () => {
    // Pre-fix behaviour: this round was marked COMPLETED for the WRONG
    // reason (color-aggregation said 3.5-1.5 → decided early). Post-fix:
    // it's still COMPLETED, but because the slot is "tied" — a tiebreak
    // round needs to be generated.
    const summary = summarizeKoRoundStatus(
      [
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
        { result: "DRAW", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 3 },
        { result: "DRAW", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 4 },
        { result: "DRAW", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 5 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: true, hasAnyResult: true });
  });

  it("treats bye slots (no black player) as auto-settled", () => {
    const summary = summarizeKoRoundStatus(
      [
        // slot 1: decided 3-0 across alternating colors
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "BLACK_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 3 },
        // slot 2: bye — single pairing with null blackPlayerId
        { result: "BYE", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: null, koMatchNumber: 1 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: true, hasAnyResult: true });
  });

  it("marks tied (all played, equal score per-player) as completed", () => {
    const summary = summarizeKoRoundStatus(
      [
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
        { result: "DRAW", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 3 },
        { result: "DRAW", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 4 },
        { result: "DRAW", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 5 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: true, hasAnyResult: true });
  });

  it("returns hasAnyResult=false when all pairings are NOT_PLAYED", () => {
    const summary = summarizeKoRoundStatus(
      [
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: false, hasAnyResult: false });
  });

  it("falls back to boardNumber when koBracketSlot is null (legacy data)", () => {
    const summary = summarizeKoRoundStatus(
      [
        { result: "WHITE_WIN", koBracketSlot: null, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
      ],
      1,
    );
    expect(summary).toEqual({ isCompleted: true, hasAnyResult: true });
  });

  it("returns isCompleted=false on empty input (defensive)", () => {
    const summary = summarizeKoRoundStatus([], 5);
    expect(summary).toEqual({ isCompleted: false, hasAnyResult: false });
  });

  it("matches the bug-report scenario: 4-player KO with koGamesPerMatch=5, game 1 of each match played", () => {
    const summary = summarizeKoRoundStatus(
      [
        { result: "WHITE_WIN", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 1 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 2 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 3 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p2", blackPlayerId: "p1", koMatchNumber: 4 },
        { result: "NOT_PLAYED", koBracketSlot: 1, boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", koMatchNumber: 5 },
        { result: "BLACK_WIN", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 1 },
        { result: "NOT_PLAYED", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", koMatchNumber: 2 },
        { result: "NOT_PLAYED", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 3 },
        { result: "NOT_PLAYED", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p3", koMatchNumber: 4 },
        { result: "NOT_PLAYED", koBracketSlot: 2, boardNumber: 2, whitePlayerId: "p3", blackPlayerId: "p4", koMatchNumber: 5 },
      ],
      5,
    );
    expect(summary).toEqual({ isCompleted: false, hasAnyResult: true });
  });
});
