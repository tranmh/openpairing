/**
 * The team pairing editor on a team knockout tiebreak sub-round (D3.5,
 * docs/plans/arbiter-case-decisions.md), as the arbiter uses it: re-place a
 * tiebreak match (swap who is home, delete and place it again) without
 * breaking the chain the advancement aggregates.
 *
 * Rules, by hand:
 * - A tiebreak match is only played between the two teams of a match of the
 *   classical round (either home). A bye, a new pairing or a changed team is
 *   refused with `koTiebreakPairNotInMatch` (the individual editor's rule,
 *   `koSlotsAfterEdit`).
 * - A placed match takes the slot of its classical match (never a new slot).
 * - Its rows have the round's tiebreak shape, whatever `koGamesPerMatch` and
 *   `boardCount` say: RAPID / BLITZ = two matches on every board, home and
 *   away reversed; ARMAGEDDON = one match on board 1 only, the placed home
 *   team White (a draw goes to the away team).
 */
import { describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { applyTeamPairingEdit, type TeamWithRoster } from "../manual-pairings-apply";
import {
  groupTeamMatches,
  tiebreakGameRows,
  tiebreakSlotOf,
  validateTeamPairingEdit,
  type TiebreakHeadRow,
} from "../manual-pairings";

// ─── The classical round: A–D slot 1 (level), B–C slot 2 ───

const HEAD: TiebreakHeadRow[] = [
  { homeTeamId: "A", awayTeamId: "D", koBracketSlot: 1 },
  { homeTeamId: "D", awayTeamId: "A", koBracketSlot: 1 }, // game 2 of a two-game match
  { homeTeamId: "B", awayTeamId: "C", koBracketSlot: 2 },
];

describe("tiebreakSlotOf", () => {
  it.each([
    ["A", "D", 1],
    ["D", "A", 1],
    ["B", "C", 2],
    ["C", "B", 2],
    ["A", "B", null],
    ["A", "C", null],
    ["D", "B", null],
    ["A", "E", null],
  ] as const)("%s – %s → slot %s", (home, away, slot) => {
    expect(tiebreakSlotOf({ homeTeamId: home, awayTeamId: away }, HEAD)).toBe(slot);
  });

  it("a bye is never a tiebreak match", () => {
    expect(tiebreakSlotOf({ homeTeamId: "A", awayTeamId: null }, HEAD)).toBeNull();
  });

  it("a bye row of the classical round gives no slot", () => {
    expect(tiebreakSlotOf({ homeTeamId: "E", awayTeamId: "F" }, [{ homeTeamId: "E", awayTeamId: null, koBracketSlot: 3 }])).toBeNull();
  });

  it("no classical round found (empty head): nothing can be placed", () => {
    expect(tiebreakSlotOf({ homeTeamId: "A", awayTeamId: "D" }, [])).toBeNull();
  });
});

const TEAMS = ["A", "B", "C", "D", "E"].map((id) => ({ id, active: true }));
type Row = { id: string; homeTeamId: string; awayTeamId: string | null; koBracketSlot: number | null; koMatchNumber: number | null; isManual: boolean; matchNumber: number };
const row = (id: string, home: string, away: string, slot: number, game: number, matchNumber = slot): Row => ({
  id, homeTeamId: home, awayTeamId: away, koBracketSlot: slot, koMatchNumber: game, isManual: false, matchNumber,
});
/** An Armageddon sub-round of slot 1: one row, A home. */
const ARMAGEDDON_ROWS = [row("tb1", "A", "D", 1, 1)];
/** A rapid sub-round of slot 1: two rows, home reversed. */
const RAPID_ROWS = [row("tb1", "A", "D", 1, 1), row("tb2", "D", "A", 1, 2)];

describe("validateTeamPairingEdit on a tiebreak sub-round", () => {
  const verdict = (mutation: Parameters<typeof validateTeamPairingEdit>[1], rows: Row[] = ARMAGEDDON_ROWS) =>
    validateTeamPairingEdit(groupTeamMatches(rows, true), mutation, TEAMS, HEAD);
  const none = { additions: [], deletions: [], updates: [] };

  it("swapping who is home (D – A): allowed", () => {
    expect(verdict({ ...none, updates: [{ teamPairingId: "tb1", homeTeamId: "D", awayTeamId: "A" }] }).error).toBeNull();
  });

  it("delete and place the same pair again: allowed", () => {
    expect(verdict({ additions: [{ homeTeamId: "A", awayTeamId: "D" }], deletions: ["tb1"], updates: [] }).error).toBeNull();
  });

  it("deleting the tiebreak match only: allowed (the arbiter picks the winner afterwards)", () => {
    expect(verdict({ ...none, deletions: ["tb1"] }).error).toBeNull();
  });

  it("a changed team (A – B): refused, koTiebreakPairNotInMatch", () => {
    expect(verdict({ ...none, updates: [{ teamPairingId: "tb1", homeTeamId: "A", awayTeamId: "B" }] }).error).toEqual({
      code: "koTiebreakPairNotInMatch",
    });
  });

  it("a bye in a tiebreak round: refused", () => {
    expect(verdict({ ...none, updates: [{ teamPairingId: "tb1", homeTeamId: "A", awayTeamId: null }] }).error?.code).toBe(
      "koTiebreakPairNotInMatch",
    );
  });

  it("adding the decided match B – C as a tiebreak: it is a classical pair, so its slot is taken (the editor's own choice)", () => {
    expect(verdict({ ...none, additions: [{ homeTeamId: "B", awayTeamId: "C" }] }).error).toBeNull();
  });

  it("a new pairing of a team from outside the bracket match (A – E): refused", () => {
    expect(verdict({ ...none, additions: [{ homeTeamId: "A", awayTeamId: "E" }] }, RAPID_ROWS).error?.code).toBe(
      "koTiebreakPairNotInMatch",
    );
  });

  it("the same pair placed while it still plays: duplicateTeamInRound (unchanged rule)", () => {
    expect(verdict({ ...none, additions: [{ homeTeamId: "D", awayTeamId: "A" }] }).error?.code).toBe("duplicateTeamInRound");
  });

  it("a classical round (no head rows): the tiebreak rule does not apply", () => {
    expect(
      validateTeamPairingEdit(groupTeamMatches(ARMAGEDDON_ROWS, true), { ...none, updates: [{ teamPairingId: "tb1", homeTeamId: "A", awayTeamId: "B" }] }, TEAMS)
        .error,
    ).toBeNull();
  });
});

describe("tiebreakGameRows: the generator's shape", () => {
  it("ARMAGEDDON: one match, board 1 only, the placed home team White", () => {
    expect(tiebreakGameRows({ homeTeamId: "D", awayTeamId: "A" }, 1, "ARMAGEDDON")).toEqual([
      { homeTeamId: "D", awayTeamId: "A", koMatchNumber: 1, boards: { boardCount: 1, colorForHome: "WHITE", allBoardsSameColor: false } },
    ]);
  });

  it.each(["RAPID", "BLITZ"] as const)("%s: two matches on every board, home reversed", (stage) => {
    expect(tiebreakGameRows({ homeTeamId: "A", awayTeamId: "D" }, 1, stage)).toEqual([
      { homeTeamId: "A", awayTeamId: "D", koMatchNumber: 1, boards: null },
      { homeTeamId: "D", awayTeamId: "A", koMatchNumber: 2, boards: null },
    ]);
  });
});

// ─── The writes ─────────────────────────────────────────

function recordingTx() {
  const log: [string, Record<string, unknown>][] = [];
  let created = 0;
  const op = (name: string) => async (args: Record<string, unknown>) => {
    log.push([name, args]);
    return { id: name === "teamPairing.create" ? `tp${++created}` : "x" };
  };
  const tx = {
    teamPairing: {
      deleteMany: op("teamPairing.deleteMany"),
      update: op("teamPairing.update"),
      create: op("teamPairing.create"),
      // An update that keeps the match's teams reads its facts (none here).
      findMany: async () => [],
    },
    postponementRequest: { findMany: async () => [], createMany: op("postponementRequest.createMany") },
    boardPairing: { create: op("boardPairing.create") },
    broadcastGame: { deleteMany: op("broadcastGame.deleteMany") },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, log };
}

const team = (id: string, members: number): [string, TeamWithRoster] => [
  id,
  {
    name: `Team ${id}`,
    members: Array.from({ length: members }, (_, i) => ({ playerId: `${id}${i + 1}`, boardNumber: i + 1, player: { active: true } })),
  },
];

/** Four boards, a two-game classical match, home colour White on board 1. */
const T = { boardCount: 4, colorForHome: "WHITE" as const, allBoardsSameColor: false, pointsForBye: 1, matchPointsForBye: 2, koGamesPerMatch: 2 };

async function edit(rows: Row[], stage: "ARMAGEDDON" | "RAPID" | "BLITZ", mutation: { additions?: { homeTeamId: string; awayTeamId: string }[]; updates?: { teamPairingId: string; homeTeamId: string; awayTeamId: string }[]; deletions?: string[] }) {
  const { tx, log } = recordingTx();
  await applyTeamPairingEdit(tx, {
    roundId: "R",
    mutation: { additions: mutation.additions ?? [], updates: mutation.updates ?? [], deletions: mutation.deletions ?? [] },
    lockedRows: rows,
    lockedMatches: groupTeamMatches(rows, true),
    knockout: true,
    tournament: T,
    teamById: new Map([team("A", 4), team("B", 4), team("C", 4), team("D", 4)]),
    tiebreak: { stage, headRows: HEAD },
  });
  return log;
}

const creates = (log: [string, Record<string, unknown>][], name: string) =>
  log.filter(([n]) => n === name).map(([, a]) => a.data as Record<string, unknown>);

describe("applyTeamPairingEdit on an Armageddon sub-round", () => {
  it("swap who is home: one match (not koGamesPerMatch = 2), slot 1, one board (not 4), D's board-1 player White", async () => {
    const log = await edit(ARMAGEDDON_ROWS, "ARMAGEDDON", { updates: [{ teamPairingId: "tb1", homeTeamId: "D", awayTeamId: "A" }] });
    expect(log[0]).toEqual(["teamPairing.deleteMany", { where: { id: { in: ["tb1"] } } }]);
    const matches = creates(log, "teamPairing.create");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ homeTeamId: "D", awayTeamId: "A", koBracketSlot: 1, koMatchNumber: 1, isManual: true });
    const boards = creates(log, "boardPairing.create");
    expect(boards).toEqual([
      expect.objectContaining({ boardNumber: 1, whitePlayerId: "D1", blackPlayerId: "A1", whiteIsHome: true, result: "NOT_PLAYED" }),
    ]);
  });

  it("delete and place again as A – D: A's board-1 player White, slot 1", async () => {
    const log = await edit(ARMAGEDDON_ROWS, "ARMAGEDDON", { deletions: ["tb1"], additions: [{ homeTeamId: "A", awayTeamId: "D" }] });
    expect(creates(log, "teamPairing.create")[0]).toMatchObject({ homeTeamId: "A", awayTeamId: "D", koBracketSlot: 1, koMatchNumber: 1 });
    expect(creates(log, "boardPairing.create").map((b) => [b.boardNumber, b.whitePlayerId, b.blackPlayerId])).toEqual([[1, "A1", "D1"]]);
  });

  it("no slot rewrite of kept rows (the classical slot stays)", async () => {
    const rows = [row("tb1", "A", "D", 1, 1), row("tb3", "B", "C", 2, 1, 2)];
    const log = await edit(rows, "ARMAGEDDON", { updates: [{ teamPairingId: "tb1", homeTeamId: "D", awayTeamId: "A" }] });
    expect(log.filter(([n, a]) => n === "teamPairing.update" && "koBracketSlot" in (a.data as object))).toEqual([]);
  });
});

describe("applyTeamPairingEdit on a rapid / blitz sub-round", () => {
  it.each(["RAPID", "BLITZ"] as const)("%s: re-placed as D – A → two matches (D home, then A home), slot 1, four boards each", async (stage) => {
    const log = await edit(RAPID_ROWS, stage, { updates: [{ teamPairingId: "tb1", homeTeamId: "D", awayTeamId: "A" }] });
    expect(log[0]).toEqual(["teamPairing.deleteMany", { where: { id: { in: ["tb1", "tb2"] } } }]);
    const matches = creates(log, "teamPairing.create");
    expect(matches.map((m) => [m.homeTeamId, m.awayTeamId, m.koBracketSlot, m.koMatchNumber])).toEqual([
      ["D", "A", 1, 1],
      ["A", "D", 1, 2],
    ]);
    expect(creates(log, "boardPairing.create")).toHaveLength(8);
  });

  it("a one-game classical match (koGamesPerMatch 1): the rapid tiebreak still has two matches", async () => {
    const { tx, log } = recordingTx();
    await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [{ homeTeamId: "A", awayTeamId: "D" }], updates: [], deletions: ["tb1"] },
      lockedRows: RAPID_ROWS,
      lockedMatches: groupTeamMatches(RAPID_ROWS, true),
      knockout: true,
      tournament: { ...T, koGamesPerMatch: 1 },
      teamById: new Map([team("A", 4), team("D", 4)]),
      tiebreak: { stage: "RAPID", headRows: HEAD },
    });
    expect(creates(log, "teamPairing.create")).toHaveLength(2);
  });
});
