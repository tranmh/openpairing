/**
 * Knockout rounds made or edited by hand (docs/plans/arbiter-flexibility.md,
 * Phase 2), single elimination: which bracket slot every match of an edited
 * round gets (`assignKoSlots`), and whether automatic advancement may continue
 * after such rounds (`checkKoContinuation`, the KO_MANUAL_LAYOUT block).
 *
 * The rule (manual-slots.ts / manual-continuation.ts headers): winners move on
 * in slot order (1 meets 2, 3 meets 4, …), so a round made by hand follows the
 * board order, an edited automatic round keeps the slots its matches carry, a
 * player in two matches or a match with more games than the tournament plays is
 * refused; advancement continues only when the latest round holds exactly the
 * players still in and a power of two of slots.
 */
import { describe, expect, it } from "vitest";
import { assignKoSlots, koMatchKey, type KoSlotRow } from "@/lib/knockout/manual-slots";
import {
  checkKoContinuation,
  countLosses,
  summarizeChain,
  type KoChainSummary,
} from "@/lib/knockout/manual-continuation";
import type { KoMatchResult } from "@/lib/knockout";

let rowSeq = 0;
function row(
  board: number,
  white: string,
  black: string | null,
  slot: number | null = null,
  isManual = true,
  id?: string,
): KoSlotRow {
  return { id: id ?? `r${++rowSeq}`, boardNumber: board, whitePlayerId: white, blackPlayerId: black, koBracketSlot: slot, isManual };
}

function slots(result: ReturnType<typeof assignKoSlots>, rows: KoSlotRow[]) {
  if ("error" in result) throw new Error(`unexpected error ${result.error.code}`);
  return rows.map((r) => {
    const a = result.assignments.get(r.id)!;
    return [r.whitePlayerId, r.blackPlayerId, a.koBracketSlot, a.koMatchNumber];
  });
}

// ─── assignKoSlots ──────────────────────────────────────

describe("assignKoSlots: a round made entirely by hand follows the board order", () => {
  it("three matches on boards 3, 1, 2: slot 1 is board 1, whatever slot was stored", () => {
    const rows = [row(3, "E", "F", 1), row(1, "A", "B", 3), row(2, "C", "D", null)];
    const r = assignKoSlots(rows);
    expect(slots(r, rows)).toEqual([
      ["E", "F", 3, 1],
      ["A", "B", 1, 1],
      ["C", "D", 2, 1],
    ]);
    expect("slotCount" in r && r.slotCount).toBe(3);
  });

  it("two games of a match (colours swapped) share a slot and are numbered by board", () => {
    const rows = [row(1, "A", "B"), row(2, "B", "A"), row(3, "C", "D")];
    expect(slots(assignKoSlots(rows, { gamesPerMatch: 2 }), rows)).toEqual([
      ["A", "B", 1, 1],
      ["B", "A", 1, 2],
      ["C", "D", 2, 1],
    ]);
  });

  it("a bye row is a slot of its own", () => {
    const rows = [row(1, "A", "B"), row(2, "C", null)];
    expect(slots(assignKoSlots(rows), rows)).toEqual([
      ["A", "B", 1, 1],
      ["C", null, 2, 1],
    ]);
  });

  it("two rows on the same board: the row id breaks the tie (stable, not array order)", () => {
    const rows = [row(1, "C", "D", null, true, "z"), row(1, "A", "B", null, true, "a")];
    expect(slots(assignKoSlots(rows), rows)).toEqual([
      ["C", "D", 2, 1],
      ["A", "B", 1, 1],
    ]);
  });

  it("no rows: no slots", () => {
    const r = assignKoSlots([]);
    expect("slotCount" in r && r.slotCount).toBe(0);
  });
});

describe("assignKoSlots: an automatic round touched by the arbiter keeps its bracket", () => {
  it("swapping two matches' boards keeps their slots", () => {
    const rows = [row(1, "C", "D", 2, false), row(2, "A", "B", 1, false)];
    expect(slots(assignKoSlots(rows), rows)).toEqual([
      ["C", "D", 2, 1],
      ["A", "B", 1, 1],
    ]);
  });

  it("a new match takes the lowest free slot (byes of round 1 keep theirs)", () => {
    const rows = [row(1, "A", null, 1, false), row(2, "B", null, 3, false), row(3, "C", "D", null, true)];
    expect(slots(assignKoSlots(rows), rows)).toEqual([
      ["A", null, 1, 1],
      ["B", null, 3, 1],
      ["C", "D", 2, 1],
    ]);
  });

  it("two matches that both carry slot 2: the first on the board list keeps it, the other gets the first free one", () => {
    const rows = [row(1, "A", "B", 2, false), row(2, "C", "D", 2, false), row(3, "E", "F", 4, false)];
    expect(slots(assignKoSlots(rows), rows)).toEqual([
      ["A", "B", 2, 1],
      ["C", "D", 1, 1],
      ["E", "F", 4, 1],
    ]);
  });

  it("a match whose second game lost its slot still joins the slot of its first game", () => {
    const rows = [row(1, "A", "B", 3, false), row(2, "B", "A", null, true)];
    expect(slots(assignKoSlots(rows, { gamesPerMatch: 2 }), rows)).toEqual([
      ["A", "B", 3, 1],
      ["B", "A", 3, 2],
    ]);
  });
});

describe("assignKoSlots: refusals that keep advancement sound", () => {
  it.each<[string, KoSlotRow[], string, string]>([
    ["a player in two different matches", [row(1, "A", "B"), row(2, "A", "C")], "koPlayerInTwoMatches", "A"],
    ["the black player of one match is white elsewhere", [row(1, "A", "B"), row(2, "B", "C")], "koPlayerInTwoMatches", "B"],
    ["a player with a bye and a game", [row(1, "A", null), row(2, "A", "B")], "koPlayerInTwoMatches", "A"],
    ["a game, then a bye for the same player", [row(1, "A", "B"), row(2, "B", null)], "koPlayerInTwoMatches", "B"],
    ["two bye rows for one player", [row(1, "A", null), row(2, "A", null)], "koPlayerInTwoMatches", "A"],
  ])("%s → %s", (_label, rows, code, playerId) => {
    expect(assignKoSlots(rows)).toEqual({ error: { code, playerId } });
  });

  it("three games of one match when the tournament plays two → koTooManyGames", () => {
    const rows = [row(1, "A", "B"), row(2, "B", "A"), row(3, "A", "B")];
    expect(assignKoSlots(rows, { gamesPerMatch: 2 })).toEqual({ error: { code: "koTooManyGames", playerId: "A" } });
  });

  it("exactly the games per match is fine; without the limit any number is accepted", () => {
    const rows = [row(1, "A", "B"), row(2, "B", "A")];
    expect("assignments" in assignKoSlots(rows, { gamesPerMatch: 2 })).toBe(true);
    expect("assignments" in assignKoSlots([...rows, row(3, "A", "B")])).toBe(true);
  });

  it("the match key is order-free: A v B and B v A are the same match, a bye is its own", () => {
    expect(koMatchKey({ whitePlayerId: "A", blackPlayerId: "B" })).toBe(koMatchKey({ whitePlayerId: "B", blackPlayerId: "A" }));
    expect(koMatchKey({ whitePlayerId: "A", blackPlayerId: null })).not.toBe(koMatchKey({ whitePlayerId: "A", blackPlayerId: "B" }));
  });
});

// ─── checkKoContinuation, single elimination ────────────

const mr = (slot: number, a: string, b: string, as: number, bs: number): KoMatchResult => ({
  slotNumber: slot,
  playerAId: a,
  playerBId: b,
  playerAScore: as,
  playerBScore: bs,
});

/** A round as [a, b|null, winner-or-null][], one slot per entry. */
function chainOf(roundNumber: number, matches: [string, string | null, string | null][]): KoChainSummary {
  return summarizeChain(
    roundNumber,
    matches.map(([a, b], i) => ({ a, b, slot: i + 1 })),
    matches
      .map(([a, b, w], i) => (b === null ? null : mr(i + 1, a, b, w === a ? 1 : w === null ? 0.5 : 0, w === b ? 1 : w === null ? 0.5 : 0)))
      .filter((m): m is KoMatchResult => m !== null),
  );
}

function check(chains: KoChainSummary[], everyone: string[], withdrawn: string[] = []) {
  const latest = chains[chains.length - 1];
  return checkKoContinuation({
    format: "single",
    winner: latest,
    loser: null,
    winnerConsumed: false,
    losses: countLosses(chains),
    bracketParticipants: new Set(everyone),
    activeIds: new Set(everyone.filter((id) => !withdrawn.includes(id))),
  });
}

const EIGHT = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

describe("checkKoContinuation: single elimination after rounds made by hand", () => {
  const r1 = chainOf(1, [
    ["p1", "p8", "p1"],
    ["p4", "p5", "p4"],
    ["p2", "p7", "p2"],
    ["p3", "p6", "p3"],
  ]);

  it("a hand-made round 1 of four matches: advancement may continue", () => {
    expect(check([r1], EIGHT)).toBeNull();
  });

  it("a hand-made quarter-final with every survivor, paired differently than the bracket: still fine", () => {
    const r2 = chainOf(2, [
      ["p1", "p2", "p1"],
      ["p3", "p4", "p4"],
    ]);
    expect(check([r1, r2], EIGHT)).toBeNull();
  });

  it("a hand-made round of three matches (6 survivors left in 3 slots): not a power of two → slots", () => {
    const r1six = chainOf(1, [
      ["p1", "p6", "p1"],
      ["p2", "p5", "p2"],
      ["p3", "p4", "p3"],
    ]);
    expect(check([r1six], ["p1", "p2", "p3", "p4", "p5", "p6"])).toEqual({ kind: "slots", roundNumber: 1, found: 3 });
  });

  it("three matches and a bye make four slots: advancement continues (5 → … with the bye on its own)", () => {
    const r1seven = chainOf(1, [
      ["p1", null, null],
      ["p4", "p5", "p4"],
      ["p2", "p7", "p2"],
      ["p3", "p6", "p3"],
    ]);
    expect(check([r1seven], ["p1", "p2", "p3", "p4", "p5", "p6", "p7"])).toBeNull();
  });

  it("an eliminated player put back into round 2 by hand (and winning) → eliminated", () => {
    const r2 = chainOf(2, [
      ["p1", "p2", "p1"],
      ["p8", "p3", "p8"],
    ]);
    expect(check([r1, r2], EIGHT)).toEqual({ kind: "eliminated", roundNumber: 2, participantIds: ["p8"] });
  });

  it("a survivor left out of the hand-made round 2 → missing", () => {
    const r2 = chainOf(2, [["p1", "p2", "p1"]]);
    expect(check([r1, r2], EIGHT)).toEqual({ kind: "missing", roundNumber: 2, participantIds: ["p3", "p4"] });
  });

  it("…unless the survivor left out withdrew: then the round is fine", () => {
    const r2 = chainOf(2, [
      ["p1", "p2", "p1"],
      ["p3", null, null],
    ]);
    expect(check([r1, r2], EIGHT, ["p4"])).toBeNull();
  });

  it("a level match in the latest round is not judged here (the tie is reported first)", () => {
    const r2 = chainOf(2, [
      ["p1", "p2", null],
      ["p3", "p4", "p3"],
    ]);
    expect(check([r1, r2], EIGHT)).toBeNull();
  });

  it("the final made by hand (one slot): nothing to check about the slot count", () => {
    const r2 = chainOf(2, [
      ["p1", "p4", "p1"],
      ["p2", "p3", "p2"],
    ]);
    const r3 = chainOf(3, [["p1", "p2", "p2"]]);
    expect(check([r1, r2, r3], EIGHT)).toBeNull();
  });
});

describe("countLosses: a level match the arbiter settled by making the next round by hand", () => {
  const level = chainOf(1, [
    ["A", "B", null],
    ["C", "D", "C"],
  ]);

  it("only A appears in the next round: B has the loss", () => {
    const next = chainOf(2, [["A", "C", "A"]]);
    expect(countLosses([level, next])).toEqual(new Map([["D", 1], ["B", 1], ["C", 1]]));
  });

  it("neither appears later: no loss for either (the tie is still open)", () => {
    const next = chainOf(2, [["C", null, null]]);
    const losses = countLosses([level, next]);
    expect(losses.has("A")).toBe(false);
    expect(losses.has("B")).toBe(false);
  });

  it("both appear later (arbiter put both through by mistake): no loss counted for either", () => {
    const next = chainOf(2, [
      ["A", "C", "A"],
      ["B", null, null],
    ]);
    const losses = countLosses([level, next]);
    expect(losses.has("A")).toBe(false);
    expect(losses.has("B")).toBe(false);
  });
});

describe("summarizeChain: slots of a round", () => {
  it("bye rows without a slot count one slot each; games of one slot count once", () => {
    const s = summarizeChain(
      1,
      [
        { a: "A", b: "B", slot: 1 },
        { a: "B", b: "A", slot: 1 },
        { a: "C", b: null, slot: null },
        { a: "D", b: null, slot: null },
      ],
      [mr(1, "A", "B", 1, 1)],
    );
    expect(s.slotCount).toBe(3);
    expect(s.tied).toBe(true);
    expect(s.losers).toEqual([]);
  });
});
