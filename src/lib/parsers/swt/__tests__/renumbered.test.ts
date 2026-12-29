import { describe, expect, it } from "vitest";
import { GameResult } from "@/generated/prisma/client";
import { parseSwt } from "..";
import { craft, type CardSpec, type EntrySpec } from "./craft";

/**
 * A late entry that SwissChess sorted into the starting list after round 2
 * ("5. MJOT 2023 Blitzschach", LAYOUT.md "Opponent numbers after a re-sort"):
 * the records moved to their new places, but the opponent fields of rounds
 * 1-2 kept the old numbers. Old list: A1 B2 C3 D4. New list after the
 * entries E and F: A1 E2 B3 F4 C5 D6. Round 3 is paired in the new numbers.
 */
const card = (colour: number, opponent: number, result: number, board: number): CardSpec => ({ colour, opponent, result, board });

function resorted(): EntrySpec[] {
  const e = (name: string, cards: (CardSpec | null)[]): EntrySpec => ({ name, attributes: "M", cards });
  return [
    e("A,Crafted", [card(1, 2, 3, 1), card(1, 3, 2, 1), card(1, 2, 3, 1)]),
    e("E,Crafted", [null, null, card(3, 1, 1, 1)]),
    e("B,Crafted", [card(3, 1, 1, 1), card(1, 4, 0, 2), card(1, 4, 2, 2)]),
    e("F,Crafted", [null, null, card(3, 3, 2, 2)]),
    e("C,Crafted", [card(1, 4, 3, 2), card(3, 1, 2, 1), card(1, 6, 1, 3)]),
    e("D,Crafted", [card(3, 3, 1, 2), card(3, 2, 0, 2), card(3, 5, 3, 3)]),
  ];
}

function gamesOf(bytes: Uint8Array) {
  const parsed = parseSwt(bytes);
  if (!parsed.ok || parsed.kind !== "individual") throw new Error(parsed.ok ? "team" : parsed.error.code);
  const name = (pn: number) => parsed.input.players.find((p) => p.pairingNumber === pn)!.name[0];
  return {
    input: parsed.input,
    rounds: parsed.input.rounds.map((r) =>
      r.pairings.map((p) => `${name(p.whitePairingNumber)}-${p.blackPairingNumber === null ? "bye" : name(p.blackPairingNumber)} ${p.result}`),
    ),
  };
}

describe("SWT opponent numbers left from before a re-sort", () => {
  it("reads the games by board and warns OPPONENTS_RENUMBERED", () => {
    const { input, rounds } = gamesOf(craft(resorted(), 3));
    expect(rounds).toEqual([
      [`A-B ${GameResult.WHITE_WIN}`, `C-D ${GameResult.WHITE_WIN}`],
      [`A-C ${GameResult.DRAW}`, `B-D ${GameResult.NOT_PLAYED}`],
      [`A-E ${GameResult.WHITE_WIN}`, `B-F ${GameResult.DRAW}`, `C-D ${GameResult.BLACK_WIN}`],
    ]);
    const warning = input.warnings.find((w) => w.code === "OPPONENTS_RENUMBERED");
    expect(warning?.context).toEqual({ runs: [{ fromRound: 1, toRound: 2, moved: 3 }] });
  });

  it("keeps the refusal when an opponent field fits no numbering", () => {
    const es = resorted();
    es[2].cards[1] = card(1, 1, 0, 2); // B names A in round 2, but its board partner is D
    const parsed = parseSwt(craft(es, 3));
    expect(parsed.ok ? "ok" : parsed.error.code).toBe("OPPONENT_MISMATCH");
  });

  it("keeps the refusal when a board of the round holds three cards", () => {
    const es = resorted();
    es[1].cards[0] = card(3, 3, 1, 1); // E on board 1 of round 1 as well
    const parsed = parseSwt(craft(es, 3));
    expect(parsed.ok ? "ok" : parsed.error.code).toBe("OPPONENT_MISMATCH");
  });

  it("keeps the refusal when the board partners' results do not mirror", () => {
    const es = resorted();
    es[2].cards[0] = card(3, 1, 3, 1); // B claims a win against A's win
    const parsed = parseSwt(craft(es, 3));
    expect(parsed.ok ? "ok" : parsed.error.code).toBe("OPPONENT_MISMATCH");
  });

  it("a consistent file is read as it is, without the warning", () => {
    const es = resorted();
    // rewrite rounds 1-2 into the new numbers: B=3, C=5, D=6
    es[0].cards[0] = card(1, 3, 3, 1);
    es[0].cards[1] = card(1, 5, 2, 1);
    es[2].cards[1] = card(1, 6, 0, 2);
    es[4].cards[0] = card(1, 6, 3, 2);
    es[5].cards[0] = card(3, 5, 1, 2);
    es[5].cards[1] = card(3, 3, 0, 2);
    const { input, rounds } = gamesOf(craft(es, 3));
    expect(rounds[0]).toEqual([`A-B ${GameResult.WHITE_WIN}`, `C-D ${GameResult.WHITE_WIN}`]);
    expect(input.warnings.some((w) => w.code === "OPPONENTS_RENUMBERED")).toBe(false);
  });
});
