import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { roundsToPastGames } from "../converter";
import { pairingInputToTrf } from "../trf-writer";
import type { PairingInput } from "../types";

// RISK-004 (fixed) — forfeit results reach the pairing engines as unplayed.
//
// TRF16 defines '+' (forfeit win) / '-' (forfeit loss) for a scheduled game
// that was not played. FIDE C.04.2 Art. 3.4 ("Only played games or matches
// count in situations where the colour sequence is meaningful") and Art. 3.5
// ("Two paired participants, who did not play their game or match, may be
// paired together in a future round"); C.04.1 Art. 4 bars a player who "has
// already scored in one single round, without playing, as many points as
// rewarded for a win" from the pairing-allocated bye. roundsToPastGames marks
// such games `unplayed`, and pairingInputToTrf writes '+' / '-' with the
// opponent and the scheduled colour. Checked 2026-12-15 with the bundled
// bbpPairings and JaVaFo binaries: two players whose only game was a forfeit
// (or a double forfeit, or ½–½ without play written as `0000 - H`) are paired
// again; a played game between them makes the next round impossible.
// bbpPairings' source (src/fileformats/trf.cpp) reads `+` / `-` as "game not
// played": no colour, no ban on meeting again.

function trfFor(result: string): ReturnType<typeof parse> {
  const gameHistory = roundsToPastGames([
    {
      pairings: [
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { whitePlayerId: "p1", blackPlayerId: "p2", result: result as any },
        { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
      ],
    },
  ]);
  const input: PairingInput = {
    players: [
      { id: "p1", rating: 2000 },
      { id: "p2", rating: 1900 },
      { id: "p3", rating: 1800 },
      { id: "p4", rating: 1700 },
    ],
    gameHistory,
    controls: { totalRounds: 5 },
  };
  return parse(pairingInputToTrf(input, 2));
}

describe("engine TRF encodes forfeits as unplayed (TRF16 '+'/'-') — RISK-004", () => {
  it("WHITE_WIN_FORFEIT should reach the engine as '+' for white, '-' for black", () => {
    const parsed = trfFor("WHITE_WIN_FORFEIT")!;
    const byNum = new Map(parsed.players.map((p) => [p.pairingNumber, p]));
    expect(byNum.get(1)!.results[0].result).toBe("+");
    expect(byNum.get(2)!.results[0].result).toBe("-");
  });

  it("BLACK_WIN_FORFEIT should reach the engine as '-' for white, '+' for black", () => {
    const parsed = trfFor("BLACK_WIN_FORFEIT")!;
    const byNum = new Map(parsed.players.map((p) => [p.pairingNumber, p]));
    expect(byNum.get(1)!.results[0].result).toBe("-");
    expect(byNum.get(2)!.results[0].result).toBe("+");
  });

  it("DOUBLE_FORFEIT should reach the engine as '-' for both players", () => {
    const parsed = trfFor("DOUBLE_FORFEIT")!;
    const byNum = new Map(parsed.players.map((p) => [p.pairingNumber, p]));
    expect(byNum.get(1)!.results[0].result).toBe("-");
    expect(byNum.get(2)!.results[0].result).toBe("-");
  });

  // The POINTS the engine sees (fixed in 54e1273) stay correct with the codes.
  it("forfeit points are correct", () => {
    const winForfeit = trfFor("WHITE_WIN_FORFEIT")!;
    const wfPoints = new Map(winForfeit.players.map((p) => [p.pairingNumber, p.points]));
    expect(wfPoints.get(1)).toBe(1);
    expect(wfPoints.get(2)).toBe(0);

    const doubleForfeit = trfFor("DOUBLE_FORFEIT")!;
    const dfPoints = new Map(doubleForfeit.players.map((p) => [p.pairingNumber, p.points]));
    expect(dfPoints.get(1)).toBe(0);
    expect(dfPoints.get(2)).toBe(0);
  });
});
