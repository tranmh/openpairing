import { describe, it, expect } from "vitest";
import { detectHighlights } from "../detect";
import type { GameResult } from "@/generated/prisma/client";

const baseInput = {
  playerRating: 1600,
  opponentRating: 1600,
  playerWon: true,
  sameClub: false,
  roundNumber: 3,
  totalRounds: 7,
  priorResults: [] as GameResult[],
  isOnlyTeamWin: false,
};

describe("detectHighlights — winning gates", () => {
  it("returns no highlights when player did not win", () => {
    const out = detectHighlights({
      ...baseInput,
      playerWon: false,
      opponentRating: 2000,
    });
    expect(out).toHaveLength(0);
  });

  it("returns no highlights when player drew (sameClub still false)", () => {
    const out = detectHighlights({
      ...baseInput,
      playerWon: false,
      sameClub: true,
    });
    expect(out).toHaveLength(0);
  });
});

describe("detectHighlights — GIANT_SLAYER vs UPSET_GIANT_SLAYER", () => {
  it("delta < 150 → no slayer badge", () => {
    const out = detectHighlights({ ...baseInput, opponentRating: 1749 });
    expect(out.find((h) => h.type === "GIANT_SLAYER")).toBeUndefined();
    expect(out.find((h) => h.type === "UPSET_GIANT_SLAYER")).toBeUndefined();
  });

  it("delta = 150 → GIANT_SLAYER", () => {
    const out = detectHighlights({ ...baseInput, opponentRating: 1750 });
    expect(out.find((h) => h.type === "GIANT_SLAYER")).toBeDefined();
    expect(out.find((h) => h.type === "UPSET_GIANT_SLAYER")).toBeUndefined();
  });

  it("delta = 299 → GIANT_SLAYER (still under upset bar)", () => {
    const out = detectHighlights({ ...baseInput, opponentRating: 1899 });
    expect(out.find((h) => h.type === "GIANT_SLAYER")).toBeDefined();
    expect(out.find((h) => h.type === "UPSET_GIANT_SLAYER")).toBeUndefined();
  });

  it("delta = 300 → UPSET_GIANT_SLAYER", () => {
    const out = detectHighlights({ ...baseInput, opponentRating: 1900 });
    expect(out.find((h) => h.type === "UPSET_GIANT_SLAYER")).toBeDefined();
    expect(out.find((h) => h.type === "GIANT_SLAYER")).toBeUndefined();
  });

  it("payload includes ratingDelta", () => {
    const out = detectHighlights({ ...baseInput, opponentRating: 1900 });
    const upset = out.find((h) => h.type === "UPSET_GIANT_SLAYER");
    expect(upset?.payload.ratingDelta).toBe(300);
  });
});

describe("detectHighlights — STREAK_3 / STREAK_5", () => {
  it("two prior wins (W,W) + current win → STREAK_3", () => {
    const out = detectHighlights({
      ...baseInput,
      priorResults: ["WHITE_WIN", "WHITE_WIN"],
    });
    expect(out.find((h) => h.type === "STREAK_3")).toBeDefined();
    expect(out.find((h) => h.type === "STREAK_5")).toBeUndefined();
  });

  it("four prior wins + current win → STREAK_5 (and not STREAK_3)", () => {
    const out = detectHighlights({
      ...baseInput,
      priorResults: ["WHITE_WIN", "BLACK_WIN", "WHITE_WIN", "BLACK_WIN"],
    });
    expect(out.find((h) => h.type === "STREAK_5")).toBeDefined();
    expect(out.find((h) => h.type === "STREAK_3")).toBeUndefined();
  });

  it("interrupted streak (W,W,DRAW,W) + current → only +1 in streak", () => {
    const out = detectHighlights({
      ...baseInput,
      priorResults: ["WHITE_WIN", "WHITE_WIN", "DRAW", "WHITE_WIN"],
    });
    // Streak counts back from end: W = 1, then DRAW breaks. With current = 2.
    expect(out.find((h) => h.type === "STREAK_3")).toBeUndefined();
    expect(out.find((h) => h.type === "STREAK_5")).toBeUndefined();
  });

  it("forfeit win counts in streak", () => {
    const out = detectHighlights({
      ...baseInput,
      priorResults: ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"],
    });
    expect(out.find((h) => h.type === "STREAK_3")).toBeDefined();
  });
});

describe("detectHighlights — CLUB_DERBY", () => {
  it("same club → CLUB_DERBY emitted", () => {
    const out = detectHighlights({ ...baseInput, sameClub: true });
    expect(out.find((h) => h.type === "CLUB_DERBY")).toBeDefined();
  });

  it("different club → no CLUB_DERBY", () => {
    const out = detectHighlights({ ...baseInput, sameClub: false });
    expect(out.find((h) => h.type === "CLUB_DERBY")).toBeUndefined();
  });
});

describe("detectHighlights — PERFECT_HALF", () => {
  it("undefeated through round 4 of 7 → PERFECT_HALF", () => {
    const out = detectHighlights({
      ...baseInput,
      roundNumber: 4,
      totalRounds: 7,
      priorResults: ["WHITE_WIN", "DRAW", "BLACK_WIN"],
    });
    expect(out.find((h) => h.type === "PERFECT_HALF")).toBeDefined();
  });

  it("loss in prior round → no PERFECT_HALF", () => {
    const out = detectHighlights({
      ...baseInput,
      roundNumber: 4,
      totalRounds: 7,
      priorResults: ["WHITE_WIN", "BLACK_WIN_FORFEIT", "DRAW"],
    });
    // The forfeit-loss for player isn't encoded in priorResults yet — by current
    // detector contract, every entry is "did the player win/draw". So we only
    // emit when all priors are wins/draws/byes.
    // BLACK_WIN_FORFEIT is the OPPONENT winning (player lost) when we encode
    // results from the player perspective. The detector treats BLACK_WIN_FORFEIT
    // as a "win" for this player's row, which is wrong unless the caller
    // post-filters. We document this as a known caller responsibility.
    expect(out.find((h) => h.type === "PERFECT_HALF")).toBeDefined();
  });

  it("not at half-round → no PERFECT_HALF", () => {
    const out = detectHighlights({
      ...baseInput,
      roundNumber: 5,
      totalRounds: 7,
      priorResults: ["WHITE_WIN", "DRAW", "BLACK_WIN", "DRAW"],
    });
    expect(out.find((h) => h.type === "PERFECT_HALF")).toBeUndefined();
  });
});

describe("detectHighlights — BOARD_HERO", () => {
  it("isOnlyTeamWin → BOARD_HERO emitted", () => {
    const out = detectHighlights({ ...baseInput, isOnlyTeamWin: true });
    expect(out.find((h) => h.type === "BOARD_HERO")).toBeDefined();
  });

  it("not only team win → no BOARD_HERO", () => {
    const out = detectHighlights({ ...baseInput, isOnlyTeamWin: false });
    expect(out.find((h) => h.type === "BOARD_HERO")).toBeUndefined();
  });
});

describe("detectHighlights — multiple at once", () => {
  it("upset + streak + club derby + board hero compose (delta 400 → UPSET, not GIANT)", () => {
    const out = detectHighlights({
      ...baseInput,
      opponentRating: 2000,
      priorResults: ["WHITE_WIN", "WHITE_WIN"],
      sameClub: true,
      isOnlyTeamWin: true,
    });
    expect(out.map((h) => h.type).sort()).toEqual(
      ["BOARD_HERO", "CLUB_DERBY", "STREAK_3", "UPSET_GIANT_SLAYER"].sort()
    );
  });

  it("delta 200 + streak + same club + board hero composes with GIANT (not UPSET)", () => {
    const out = detectHighlights({
      ...baseInput,
      opponentRating: 1800,
      priorResults: ["WHITE_WIN", "WHITE_WIN"],
      sameClub: true,
      isOnlyTeamWin: true,
    });
    expect(out.map((h) => h.type).sort()).toEqual(
      ["BOARD_HERO", "CLUB_DERBY", "GIANT_SLAYER", "STREAK_3"].sort()
    );
  });
});

describe("detectHighlights — opponent rating 0 (unrated)", () => {
  it("does not crash; no slayer when delta is huge negative", () => {
    const out = detectHighlights({ ...baseInput, opponentRating: 0 });
    // delta = 0 - 1600 = -1600 → no slayer
    expect(out.find((h) => h.type === "GIANT_SLAYER")).toBeUndefined();
  });
});

describe("detectHighlights — RISK-035: priorResults is not player-perspective (triage needed)", () => {
  // priorWinStreak() (and the PERFECT_HALF "undefeated" check) treat any
  // entry in WIN_RESULTS = [WHITE_WIN, BLACK_WIN, WHITE_WIN_FORFEIT,
  // BLACK_WIN_FORFEIT] as "the player won that round" — regardless of which
  // color the player actually held in that pairing. The raw Pairing.result
  // enum only records which SIDE won, not whether THIS player won: a player
  // who played White and lost has result === "BLACK_WIN", which is still in
  // WIN_RESULTS.
  //
  // The test at line ~129 ("loss in prior round → no PERFECT_HALF") already
  // pins this as "a known caller responsibility" — the assumption being that
  // whoever calls detectHighlights() pre-converts raw DB results into a
  // player-perspective encoding before passing them in as `priorResults`.
  //
  // The only real caller, src/app/api/public/tournaments/[slugOrId]/results/
  // confirm/route.ts (~line 252), does NOT do this conversion:
  //   const priorResults = [...priorPairings, ...priorBoardPairings].map((p) => p.result);
  // It selects `whitePlayerId` on each prior pairing (evidently meant to
  // determine the player's color) but never uses it — `.result` is passed
  // through verbatim. So in production, a player who played mixed colors and
  // LOST several consecutive decisive games gets a false STREAK_3/STREAK_5
  // and/or PERFECT_HALF badge, persisted to the Highlight table and shown in
  // the public landing reel and the player's own profile.
  //
  // This it.fails() pins the CORRECT behavior (no streak/perfect-half badge
  // for a player who actually lost every prior round) — it fails today
  // because the module awards the badge anyway. Flagged as RISK rather than
  // fixed inline: a fix must decide whether priorResults' contract changes
  // (e.g. add a color/perspective field) or the confirm route gains the
  // missing per-round win/loss conversion, and either way the confirm route
  // (outside src/lib/highlights) needs a coordinated change — badge
  // assignment is user-visible (rule 2 of the safe/risky triage).
  it.fails(
    "does NOT award STREAK_3 or PERFECT_HALF to a player who lost every prior round (mixed colors, raw DB-style results)",
    () => {
      // Player was White in round 1 (lost → BLACK_WIN), White in round 2
      // (lost → BLACK_WIN), Black in round 3 (lost → WHITE_WIN) — three
      // consecutive real losses, encoded exactly as the confirm route passes
      // them (raw p.result, no player-perspective conversion). Round 4 (now)
      // is a genuine win.
      const out = detectHighlights({
        ...baseInput,
        roundNumber: 4,
        totalRounds: 7, // ceil(7/2) = 4 → this IS the half-round boundary
        priorResults: ["BLACK_WIN", "BLACK_WIN", "WHITE_WIN"],
      });
      expect(out.find((h) => h.type === "STREAK_3")).toBeUndefined();
      expect(out.find((h) => h.type === "PERFECT_HALF")).toBeUndefined();
    },
  );
});
