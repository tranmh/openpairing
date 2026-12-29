import { describe, expect, test } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { applyTeamPairingEdit, type TeamWithRoster } from "../manual-pairings-apply";
import { groupTeamMatches } from "../manual-pairings";

/** A transaction client that records every TeamPairing / BoardPairing write in order. */
function recordingTx() {
  const log: [string, unknown][] = [];
  let created = 0;
  const op = (name: string) => async (args: unknown) => {
    log.push([name, args]);
    return { id: name === "teamPairing.create" ? `tp${++created}` : "x" };
  };
  const tx = {
    teamPairing: {
      deleteMany: op("teamPairing.deleteMany"),
      update: op("teamPairing.update"),
      create: op("teamPairing.create"),
    },
    boardPairing: { create: op("boardPairing.create") },
    broadcastGame: { deleteMany: op("broadcastGame.deleteMany") },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, log };
}

const team = (id: string, members: number, inactive: number[] = []): [string, TeamWithRoster] => [
  id,
  {
    name: `Team ${id}`,
    members: Array.from({ length: members }, (_, i) => ({
      playerId: `${id}${i + 1}`,
      boardNumber: i + 1,
      player: { active: !inactive.includes(i + 1) },
    })),
  },
];

const TOURNAMENT = {
  boardCount: 2,
  colorForHome: "WHITE" as const,
  allBoardsSameColor: false,
  pointsForBye: 1,
  matchPointsForBye: 2,
  koGamesPerMatch: 2,
};

const row = (id: string, homeTeamId: string, awayTeamId: string | null, matchNumber: number, ko: Partial<{ koBracketSlot: number; koMatchNumber: number }> = {}) => ({
  id,
  homeTeamId,
  awayTeamId,
  koBracketSlot: ko.koBracketSlot ?? null,
  koMatchNumber: ko.koMatchNumber ?? null,
  isManual: true,
  matchNumber,
});

const names = (log: [string, unknown][]) => log.map(([name]) => name);

describe("applyTeamPairingEdit (outside knockout)", () => {
  test("an update replaces its match, a deletion drops one: drop, then the new row and its boards; the placed edits are returned", async () => {
    const { tx, log } = recordingTx();
    const lockedRows = [row("m1", "A", "B", 1), row("m2", "C", "D", 2)];
    const result = await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [], updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "D" }], deletions: ["m2"] },
      lockedRows,
      lockedMatches: groupTeamMatches(lockedRows, false),
      knockout: false,
      tournament: TOURNAMENT,
      teamById: new Map([team("A", 2), team("B", 2), team("C", 2), team("D", 2)]),
    });
    expect(names(log)).toEqual(["teamPairing.deleteMany", "broadcastGame.deleteMany", "teamPairing.create", "boardPairing.create", "boardPairing.create"]);
    expect(log[0][1]).toEqual({ where: { id: { in: ["m1", "m2"] } } });
    expect(log[1][1]).toEqual({ where: { roundId: { in: ["R"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } } });
    expect(log[2][1]).toEqual({ data: { roundId: "R", homeTeamId: "A", awayTeamId: "D", isManual: true, matchNumber: 1 } });
    expect(log.slice(3).map(([, a]) => (a as { data: { teamPairingId: string; boardNumber: number } }).data)).toMatchObject([
      { teamPairingId: "tp1", boardNumber: 1, whitePlayerId: "A1", blackPlayerId: "D1", result: "NOT_PLAYED" },
      { teamPairingId: "tp1", boardNumber: 2, whitePlayerId: "D2", blackPlayerId: "A2", result: "NOT_PLAYED" },
    ]);
    expect(result).toEqual({ placed: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "D" }], warnings: [] });
  });

  test("a team bye: board points as its score, the bye boards of the active members", async () => {
    const { tx, log } = recordingTx();
    await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [{ homeTeamId: "A", awayTeamId: null }], deletions: [], updates: [] },
      lockedRows: [],
      lockedMatches: [],
      knockout: false,
      tournament: { ...TOURNAMENT, pointsForBye: 0.5 },
      teamById: new Map([team("A", 3, [1])]),
    });
    expect(log).toEqual([
      [
        "teamPairing.create",
        { data: { roundId: "R", homeTeamId: "A", awayTeamId: null, isManual: true, matchNumber: 1, homeScore: 1, awayScore: 0 } },
      ],
      [
        "boardPairing.create",
        { data: { boardNumber: 1, whitePlayerId: "A2", blackPlayerId: null, result: "HALF_POINT_BYE", whiteIsHome: true, teamPairingId: "tp1" } },
      ],
      [
        "boardPairing.create",
        { data: { boardNumber: 2, whitePlayerId: "A3", blackPlayerId: null, result: "HALF_POINT_BYE", whiteIsHome: true, teamPairingId: "tp1" } },
      ],
    ]);
  });

  test("a short roster: its board is lost by forfeit, the match starts with that score, one warning per team", async () => {
    const { tx, log } = recordingTx();
    const result = await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: {
        additions: [
          { homeTeamId: "A", awayTeamId: "B" },
          { homeTeamId: "C", awayTeamId: "D" },
        ],
        deletions: [],
        updates: [],
      },
      lockedRows: [],
      lockedMatches: [],
      knockout: false,
      tournament: TOURNAMENT,
      teamById: new Map([team("A", 2), team("B", 1), team("C", 2), team("D", 2)]),
    });
    expect(names(log)).toEqual([
      "teamPairing.create",
      "boardPairing.create",
      "boardPairing.create",
      "teamPairing.update",
      "teamPairing.create",
      "boardPairing.create",
      "boardPairing.create",
    ]);
    expect(log[3][1]).toEqual({ where: { id: "tp1" }, data: { homeScore: 1, awayScore: 0 } });
    expect(result.warnings).toEqual([{ teamId: "B", name: "Team B", missingBoards: 1 }]);
  });

  test("a kept match that moves gets its new number before the new rows are created", async () => {
    const { tx, log } = recordingTx();
    const lockedRows = [row("m1", "A", "B", 1), row("m2", "C", "D", 2)];
    await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [], deletions: ["m1"], updates: [] },
      lockedRows,
      lockedMatches: groupTeamMatches(lockedRows, false),
      knockout: false,
      tournament: TOURNAMENT,
      teamById: new Map(),
    });
    expect(log).toEqual([
      ["teamPairing.deleteMany", { where: { id: { in: ["m1"] } } }],
      ["broadcastGame.deleteMany", { where: { roundId: { in: ["R"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } } }],
      ["teamPairing.update", { where: { id: "m2" }, data: { matchNumber: 1 } }],
    ]);
  });
});

describe("applyTeamPairingEdit (knockout)", () => {
  test("a match placed by hand: koGamesPerMatch game rows in one slot, home and away alternating", async () => {
    const { tx, log } = recordingTx();
    await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [{ homeTeamId: "A", awayTeamId: "B" }], deletions: [], updates: [] },
      lockedRows: [],
      lockedMatches: [],
      knockout: true,
      tournament: TOURNAMENT,
      teamById: new Map([team("A", 2), team("B", 2)]),
    });
    const creates = log
      .filter(([name]) => name === "teamPairing.create")
      .map(([, a]) => (a as { data: Record<string, unknown> }).data);
    expect(creates).toEqual([
      { roundId: "R", homeTeamId: "A", awayTeamId: "B", isManual: true, matchNumber: 1, koBracketSlot: 1, koMatchNumber: 1 },
      // Match numbers count the rows 1..n (match-order.ts), so game 2 is row 2.
      { roundId: "R", homeTeamId: "B", awayTeamId: "A", isManual: true, matchNumber: 2, koBracketSlot: 1, koMatchNumber: 2 },
    ]);
  });

  test("a knockout bye: the bye's match points, no boards", async () => {
    const { tx, log } = recordingTx();
    await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [{ homeTeamId: "A", awayTeamId: null }], deletions: [], updates: [] },
      lockedRows: [],
      lockedMatches: [],
      knockout: true,
      tournament: TOURNAMENT,
      teamById: new Map([team("A", 2)]),
    });
    expect(log).toEqual([
      [
        "teamPairing.create",
        {
          data: {
            roundId: "R",
            homeTeamId: "A",
            awayTeamId: null,
            isManual: true,
            matchNumber: 1,
            homeScore: 2,
            koBracketSlot: 1,
            koMatchNumber: 1,
          },
        },
      ],
    ]);
  });

  test("a kept match whose slot moves is rewritten before the match numbers", async () => {
    const { tx, log } = recordingTx();
    // A round placed by hand: slots follow the editor's order, so deleting slot 1 moves slot 2 up.
    const lockedRows = [
      row("k1", "A", "B", 1, { koBracketSlot: 1, koMatchNumber: 1 }),
      row("k2", "C", "D", 2, { koBracketSlot: 2, koMatchNumber: 1 }),
    ];
    await applyTeamPairingEdit(tx, {
      roundId: "R",
      mutation: { additions: [], deletions: ["k1"], updates: [] },
      lockedRows,
      lockedMatches: groupTeamMatches(lockedRows, true),
      knockout: true,
      tournament: TOURNAMENT,
      teamById: new Map(),
    });
    expect(log).toEqual([
      ["teamPairing.deleteMany", { where: { id: { in: ["k1"] } } }],
      ["broadcastGame.deleteMany", { where: { roundId: { in: ["R"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } } }],
      ["teamPairing.update", { where: { id: "k2" }, data: { koBracketSlot: 1 } }],
      ["teamPairing.update", { where: { id: "k2" }, data: { matchNumber: 1 } }],
    ]);
  });
});
