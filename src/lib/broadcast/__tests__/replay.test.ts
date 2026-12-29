import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseMultiGamePgn } from "../parse";
import { replayGame } from "../replay";

const CRAFTED = join(__dirname, "fixtures/crafted");

describe("replayGame", () => {
  it("replays a stored game ply by ply with squares and clocks", () => {
    const stored = parseMultiGamePgn(readFileSync(join(CRAFTED, "two-games-clk.pgn"), "utf-8"))[0];
    const replay = replayGame(stored.pgn);
    expect(replay.startFen).toBe(stored.startFen);
    expect(replay.plies.map((p) => p.san)).toEqual(stored.sanMoves);
    expect(replay.plies[0]).toMatchObject({ san: "e4", from: "e2", to: "e4", clockSec: 5400 });
    expect(replay.plies.at(-1)!.fen).toBe(stored.currentFen);
  });

  it("replays Chess960 FRC castling with correct king/rook squares", () => {
    const stored = parseMultiGamePgn(
      readFileSync(join(CRAFTED, "chess960-frc-castling.pgn"), "utf-8"),
    )[0];
    const replay = replayGame(stored.pgn);
    expect(replay.plies.map((p) => p.san)).toEqual(stored.sanMoves);
    expect(replay.plies.at(-1)!.fen).toBe(stored.currentFen);
    const castle = replay.plies.find((p) => p.san === "O-O")!;
    expect(castle.from).toBe("f1"); // king square in SP 192
  });

  it("stops at an illegal move instead of throwing", () => {
    const stored = parseMultiGamePgn(readFileSync(join(CRAFTED, "illegal-move.pgn"), "utf-8"))[0];
    const replay = replayGame(stored.pgn);
    expect(replay.plies.map((p) => p.san)).toEqual(["e4", "e5"]);
  });

  it("handles a 0-move game and empty input", () => {
    const stored = parseMultiGamePgn(readFileSync(join(CRAFTED, "zero-move.pgn"), "utf-8"))[0];
    expect(replayGame(stored.pgn).plies).toEqual([]);
    expect(replayGame("").plies).toEqual([]);
  });
});
