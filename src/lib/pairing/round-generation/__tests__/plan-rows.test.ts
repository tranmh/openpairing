/**
 * `writePlannedRows` numbers the team matches of a planned round in plan
 * order (final review, finding 4): `TeamPairing.matchNumber` is the order
 * every reader lists the matches in, so the round GET, the public pages,
 * exports and the kiosk show the generator's order — not whatever order the
 * database returns rows created in one transaction (same `createdAt`).
 *
 * And it writes them in batches (altbach-day FINDING-19 / FINDING-27): one
 * `createMany` for the games, one for the team matches (ids made by the
 * writer, increasing in plan order), one for their boards — not one
 * statement per row.
 */
import { describe, expect, it, vi } from "vitest";
import { createPlannedRound, isByeOnlyBracketRound, writePlannedRows, plannedRound, type PlannedTeamMatch } from "../plan";

type Args = { data: Record<string, unknown>[] };

function makeTx() {
  const createMany = () => vi.fn(async (args: Args) => ({ count: args.data.length }));
  return { pairing: { createMany: createMany() }, teamPairing: { createMany: createMany() }, boardPairing: { createMany: createMany() } };
}

const rows = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.flatMap((c) => (c[0] as Args).data);

const match = (home: string, away: string | null, extra: Partial<PlannedTeamMatch> = {}): PlannedTeamMatch => ({
  homeTeamId: home,
  awayTeamId: away,
  boards: [{ boardNumber: 1, whitePlayerId: `${home}1`, blackPlayerId: away ? `${away}1` : null, result: "NOT_PLAYED", whiteIsHome: true }],
  ...extra,
});

describe("writePlannedRows: team match numbers", () => {
  it("numbers the matches 1..n in plan order, the bye last as planned", async () => {
    const tx = makeTx();
    await writePlannedRows(tx as never, "r1", plannedRound(2, {}, [], [match("T1", "T3"), match("T4", "T2"), match("T5", null)]));
    const data = rows(tx.teamPairing.createMany);
    expect(data.map((d) => [d.homeTeamId, d.matchNumber])).toEqual([
      ["T1", 1],
      ["T4", 2],
      ["T5", 3],
    ]);
    expect(data.every((d) => d.roundId === "r1")).toBe(true);
  });

  it("numbers every game row of a knockout match (one row per game) in plan order", async () => {
    const tx = makeTx();
    await writePlannedRows(
      tx as never,
      "r1",
      plannedRound(1, {}, [], [
        match("A", "B", { koBracketSlot: 1, koMatchNumber: 1 }),
        match("B", "A", { koBracketSlot: 1, koMatchNumber: 2 }),
        match("C", null, { koBracketSlot: 2, koMatchNumber: 1 }),
      ]),
    );
    const data = rows(tx.teamPairing.createMany);
    expect(data.map((d) => d.matchNumber)).toEqual([1, 2, 3]);
  });
});

describe("writePlannedRows: batched statements", () => {
  it("one statement each for games, matches and boards; the boards name their match", async () => {
    const tx = makeTx();
    await writePlannedRows(
      tx as never,
      "r1",
      plannedRound(
        1,
        {},
        [
          { boardNumber: 1, whitePlayerId: "a", blackPlayerId: "b", result: "NOT_PLAYED" },
          { boardNumber: 2, whitePlayerId: "c", blackPlayerId: null, result: "BYE", isManual: undefined },
        ],
        [match("T1", "T2"), match("T3", null)],
      ),
    );
    expect(tx.pairing.createMany).toHaveBeenCalledTimes(1);
    expect(tx.teamPairing.createMany).toHaveBeenCalledTimes(1);
    expect(tx.boardPairing.createMany).toHaveBeenCalledTimes(1);
    expect(rows(tx.pairing.createMany)).toEqual([
      { boardNumber: 1, whitePlayerId: "a", blackPlayerId: "b", result: "NOT_PLAYED", roundId: "r1" },
      { boardNumber: 2, whitePlayerId: "c", blackPlayerId: null, result: "BYE", roundId: "r1" },
    ]);
    const matches = rows(tx.teamPairing.createMany);
    expect(matches.map((m) => m.id)).toEqual([...matches.map((m) => m.id)].sort());
    expect(rows(tx.boardPairing.createMany).map((b) => b.teamPairingId)).toEqual(matches.map((m) => m.id));
  });

  it("an empty round writes nothing; a large one is split into statements of 500 rows", async () => {
    const empty = makeTx();
    await writePlannedRows(empty as never, "r1", plannedRound(1));
    expect(empty.pairing.createMany).not.toHaveBeenCalled();
    expect(empty.teamPairing.createMany).not.toHaveBeenCalled();

    const big = makeTx();
    const games = Array.from({ length: 1001 }, (_, i) => ({
      boardNumber: i + 1,
      whitePlayerId: `w${i}`,
      blackPlayerId: `b${i}`,
      result: "NOT_PLAYED" as const,
    }));
    await writePlannedRows(big as never, "r1", plannedRound(1, {}, games));
    expect(big.pairing.createMany.mock.calls.map((c) => (c[0] as Args).data.length)).toEqual([500, 500, 1]);
  });
});

/**
 * F-A7: a bracket round of byes only (the walkovers of withdrawn opponents)
 * has no game to enter: created COMPLETED, so the next round can follow.
 */
describe("a bracket round of byes only (F-A7)", () => {
  const bye = (p: string, slot: number) => ({ boardNumber: slot, whitePlayerId: p, blackPlayerId: null, result: "BYE" as const, koBracketSlot: slot, koMatchNumber: 1 });
  const game = { boardNumber: 3, whitePlayerId: "C", blackPlayerId: "D", result: "NOT_PLAYED" as const, koBracketSlot: 3, koMatchNumber: 1 };

  it.each(["WINNER", "LOSER", "GRAND_FINAL", "GRAND_FINAL_RESET", "THIRD_PLACE"])("%s: byes only → bye-only", (koBracketType) => {
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType }, [bye("A", 1), bye("B", 2)]))).toBe(true);
  });

  it("a game among the byes, a round of another system, an empty round: not bye-only", () => {
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType: "WINNER" }, [bye("A", 1), game]))).toBe(false);
    expect(isByeOnlyBracketRound(plannedRound(3, {}, [bye("A", 1)]))).toBe(false);
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType: "WINNER" }, []))).toBe(false);
  });

  it("KNOCKOUT_TEAM: team byes only → bye-only; a match with an away team → not", () => {
    expect(isByeOnlyBracketRound(plannedRound(2, { koBracketType: "WINNER" }, [], [match("T1", null), match("T2", null)]))).toBe(true);
    expect(isByeOnlyBracketRound(plannedRound(2, { koBracketType: "WINNER" }, [], [match("T1", null), match("T2", "T3")]))).toBe(false);
  });

  it("createPlannedRound writes the bye-only round COMPLETED, any other PAIRED", async () => {
    const statuses: string[] = [];
    const tx = {
      ...makeTx(),
      round: { create: vi.fn(async (args: { data: { status: string } }) => (statuses.push(args.data.status), { id: `r${statuses.length}` })) },
    };
    const where = { tournamentId: "t1", stageId: "s1", pairingSystem: "KNOCKOUT" as never };
    await createPlannedRound(tx as never, where, plannedRound(3, { koBracketType: "WINNER", koRoundIndex: 1 }, [bye("A", 1), bye("B", 2)]));
    await createPlannedRound(tx as never, where, plannedRound(4, { koBracketType: "WINNER", koRoundIndex: 2 }, [game]));
    expect(statuses).toEqual(["COMPLETED", "PAIRED"]);
  });
});
