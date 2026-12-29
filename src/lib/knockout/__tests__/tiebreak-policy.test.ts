import { describe, it, expect } from "vitest";
import {
  nextTiebreakStage,
  gamesForStage,
  applyArmageddonScoring,
} from "../tiebreak-policy";
import type { KoTiebreakPolicy, KoTiebreakStage } from "@/generated/prisma/client";

describe("nextTiebreakStage", () => {
  // The cells of the policy × current-stage matrix from the plan.
  it("MANUAL never auto-advances to a tiebreak stage", () => {
    expect(nextTiebreakStage(null, "MANUAL")).toBeNull();
  });

  it("ARMAGEDDON: classical-tied → ARMAGEDDON; ARMAGEDDON → null", () => {
    expect(nextTiebreakStage(null, "ARMAGEDDON")).toBe("ARMAGEDDON");
    expect(nextTiebreakStage("ARMAGEDDON", "ARMAGEDDON")).toBeNull();
  });

  it("BLITZ_ARMAGEDDON: classical → BLITZ → ARMAGEDDON → null", () => {
    expect(nextTiebreakStage(null, "BLITZ_ARMAGEDDON")).toBe("BLITZ");
    expect(nextTiebreakStage("BLITZ", "BLITZ_ARMAGEDDON")).toBe("ARMAGEDDON");
    expect(nextTiebreakStage("ARMAGEDDON", "BLITZ_ARMAGEDDON")).toBeNull();
  });

  it("FIDE_FULL: classical → RAPID → BLITZ → ARMAGEDDON → null", () => {
    expect(nextTiebreakStage(null, "FIDE_FULL")).toBe("RAPID");
    expect(nextTiebreakStage("RAPID", "FIDE_FULL")).toBe("BLITZ");
    expect(nextTiebreakStage("BLITZ", "FIDE_FULL")).toBe("ARMAGEDDON");
    expect(nextTiebreakStage("ARMAGEDDON", "FIDE_FULL")).toBeNull();
  });

  // Defensive: an unreachable combination (e.g., RAPID under
  // BLITZ_ARMAGEDDON) shouldn't panic — return null so the caller
  // falls through to the manual-resolve path.
  it("returns null for unreachable (policy, stage) combinations", () => {
    expect(nextTiebreakStage("RAPID", "BLITZ_ARMAGEDDON")).toBeNull();
    expect(nextTiebreakStage("RAPID", "ARMAGEDDON")).toBeNull();
    expect(nextTiebreakStage("BLITZ", "ARMAGEDDON")).toBeNull();
  });
});

describe("gamesForStage", () => {
  it("RAPID and BLITZ are 2-game blocks; ARMAGEDDON is 1 decisive game", () => {
    expect(gamesForStage("RAPID")).toBe(2);
    expect(gamesForStage("BLITZ")).toBe(2);
    expect(gamesForStage("ARMAGEDDON")).toBe(1);
  });
});

describe("applyArmageddonScoring", () => {
  // Armageddon: white must win. A drawn game means black wins (draw odds).
  // applyArmageddonScoring rewrites a single game's score pair so that the
  // tie aggregator sees BLACK_WIN instead of DRAW.
  it("DRAW (0.5/0.5) becomes BLACK_WIN (0/1)", () => {
    expect(applyArmageddonScoring({ whiteScore: 0.5, blackScore: 0.5 })).toEqual({
      whiteScore: 0,
      blackScore: 1,
    });
  });

  it("WHITE_WIN (1/0) is unchanged", () => {
    expect(applyArmageddonScoring({ whiteScore: 1, blackScore: 0 })).toEqual({
      whiteScore: 1,
      blackScore: 0,
    });
  });

  it("BLACK_WIN (0/1) is unchanged", () => {
    expect(applyArmageddonScoring({ whiteScore: 0, blackScore: 1 })).toEqual({
      whiteScore: 0,
      blackScore: 1,
    });
  });

  // Even a NOT_PLAYED (0/0) ought not to silently award black — the caller
  // should still detect "no result entered" before this is called. But if
  // it ever is called on (0,0), document the behaviour: stays as-is, the
  // surrounding tied-match detection picks it up.
  it("NOT_PLAYED (0/0) stays (0/0) so the tied-match path catches it", () => {
    expect(applyArmageddonScoring({ whiteScore: 0, blackScore: 0 })).toEqual({
      whiteScore: 0,
      blackScore: 0,
    });
  });
});

// Type-level assertion (compile-only): the policy + stage args use the
// Prisma-generated enum types. If the enums diverge from the implementation
// the file won't compile — caught by tsc, not at runtime.
const _typeCheck: () => void = () => {
  const policy: KoTiebreakPolicy = "BLITZ_ARMAGEDDON";
  const stage: KoTiebreakStage = "BLITZ";
  void nextTiebreakStage(stage, policy);
  void gamesForStage(stage);
};
void _typeCheck;
