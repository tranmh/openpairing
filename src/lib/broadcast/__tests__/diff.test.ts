import { describe, expect, it } from "vitest";
import { gameChanged, type GameDiffFields } from "../diff";

const base: GameDiffFields = {
  pgn: '[Result "*"]\n\n1. e4 *',
  currentFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
  moveCount: 1,
  resultTag: null,
  whiteClockSec: 5400,
  blackClockSec: 5400,
};

describe("gameChanged", () => {
  it("identical snapshots cause zero writes", () => {
    expect(gameChanged(base, { ...base })).toBe(false);
  });

  it("detects a new move", () => {
    expect(gameChanged(base, { ...base, moveCount: 2, currentFen: "other" })).toBe(true);
  });

  it("detects a clock-only update", () => {
    expect(gameChanged(base, { ...base, whiteClockSec: 5340 })).toBe(true);
    expect(gameChanged(base, { ...base, blackClockSec: null })).toBe(true);
  });

  it("detects a result-tag-only update", () => {
    expect(gameChanged(base, { ...base, resultTag: "1-0" })).toBe(true);
  });

  it("detects a comment/PGN-only change", () => {
    expect(gameChanged(base, { ...base, pgn: base.pgn + " " })).toBe(true);
  });
});
