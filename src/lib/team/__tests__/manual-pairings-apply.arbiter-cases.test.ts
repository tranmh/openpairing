/**
 * Arbiter cases for the writes of the team pairing editor's save
 * (`applyTeamPairingEdit`): byes worth nothing, short and empty rosters,
 * a team edited in several knockout games, an automatic knockout round
 * touched by hand.
 *
 * Rules (manual-pairings-apply.ts, team-board-generator.ts): a team bye
 * outside knockout scores `pointsForBye` × boards with a bye board per active
 * member; a board one side cannot staff is lost by that side by forfeit and
 * the match starts with that score; one warning per short team; in an
 * automatic knockout round the matches keep their slots and a new match
 * takes the first free one.
 */
import { describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { applyTeamPairingEdit, type TeamWithRoster } from "../manual-pairings-apply";
import { groupTeamMatches } from "../manual-pairings";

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

const T = { boardCount: 2, colorForHome: "WHITE" as const, allBoardsSameColor: false, pointsForBye: 1, matchPointsForBye: 2, koGamesPerMatch: 2 };

type Row = { id: string; homeTeamId: string; awayTeamId: string | null; koBracketSlot: number | null; koMatchNumber: number | null; isManual: boolean; matchNumber: number };
const row = (id: string, home: string, away: string | null, matchNumber: number, ko?: { slot: number; game: number; manual?: boolean }): Row => ({
  id,
  homeTeamId: home,
  awayTeamId: away,
  koBracketSlot: ko?.slot ?? null,
  koMatchNumber: ko?.game ?? null,
  isManual: ko?.manual ?? true,
  matchNumber,
});

const data = (entry: [string, Record<string, unknown>]) => entry[1].data as Record<string, unknown>;

async function run(opts: {
  additions?: { homeTeamId: string; awayTeamId: string | null }[];
  updates?: { teamPairingId: string; homeTeamId: string; awayTeamId: string | null }[];
  deletions?: string[];
  rows?: Row[];
  knockout?: boolean;
  tournament?: Partial<typeof T>;
  teams?: [string, TeamWithRoster][];
}) {
  const { tx, log } = recordingTx();
  const lockedRows = opts.rows ?? [];
  const knockout = opts.knockout ?? false;
  const result = await applyTeamPairingEdit(tx, {
    roundId: "R",
    mutation: { additions: opts.additions ?? [], updates: opts.updates ?? [], deletions: opts.deletions ?? [] },
    lockedRows,
    lockedMatches: groupTeamMatches(lockedRows, knockout),
    knockout,
    tournament: { ...T, ...opts.tournament },
    teamById: new Map(opts.teams ?? []),
  });
  return { log, result };
}

describe("applyTeamPairingEdit — byes", () => {
  it("a zero-point bye: 0 board points and ZERO_POINT_BYE boards", async () => {
    const { log } = await run({ additions: [{ homeTeamId: "A", awayTeamId: null }], tournament: { pointsForBye: 0 }, teams: [team("A", 2)] });
    expect(data(log[0])).toMatchObject({ homeScore: 0, awayScore: 0, awayTeamId: null });
    expect(log.slice(1).map((e) => data(e).result)).toEqual(["ZERO_POINT_BYE", "ZERO_POINT_BYE"]);
  });

  it("a bye for a team without an active player: its score, no boards", async () => {
    const { log } = await run({ additions: [{ homeTeamId: "A", awayTeamId: null }], teams: [team("A", 2, [1, 2])] });
    expect(log.map(([n]) => n)).toEqual(["teamPairing.create"]);
    expect(data(log[0])).toMatchObject({ homeScore: 2, awayScore: 0 });
  });

  it("a bye raises no short-roster warning", async () => {
    const { result } = await run({ additions: [{ homeTeamId: "A", awayTeamId: null }], teams: [team("A", 1)] });
    expect(result.warnings).toEqual([]);
  });
});

describe("applyTeamPairingEdit — short and empty rosters", () => {
  it("both teams one short on 3 boards: board 3 has no row, 0–0, two warnings", async () => {
    const { log, result } = await run({
      additions: [{ homeTeamId: "A", awayTeamId: "B" }],
      tournament: { boardCount: 3 },
      teams: [team("A", 2), team("B", 2)],
    });
    expect(log.map(([n]) => n)).toEqual(["teamPairing.create", "boardPairing.create", "boardPairing.create"]);
    expect(result.warnings).toEqual([
      { teamId: "A", name: "Team A", missingBoards: 1 },
      { teamId: "B", name: "Team B", missingBoards: 1 },
    ]);
  });

  it("a home team with nobody: every board lost by forfeit, the match starts 0–2", async () => {
    const { log, result } = await run({ additions: [{ homeTeamId: "A", awayTeamId: "B" }], teams: [team("A", 0), team("B", 2)] });
    const boards = log.filter(([n]) => n === "boardPairing.create").map(data);
    expect(boards.map((b) => [b.whitePlayerId, b.blackPlayerId, b.result, b.whiteIsHome])).toEqual([
      ["B1", null, "WHITE_WIN_FORFEIT", false],
      ["B2", null, "WHITE_WIN_FORFEIT", false],
    ]);
    expect(log.find(([n]) => n === "teamPairing.update")?.[1]).toEqual({ where: { id: "tp1" }, data: { homeScore: 0, awayScore: 2 } });
    expect(result.warnings).toEqual([{ teamId: "A", name: "Team A", missingBoards: 2 }]);
  });

  it("two teams with nobody: the match row only, no boards, no score written", async () => {
    const { log } = await run({ additions: [{ homeTeamId: "A", awayTeamId: "B" }], teams: [team("A", 0), team("B", 0)] });
    expect(log.map(([n]) => n)).toEqual(["teamPairing.create"]);
  });

  it("a team the route did not load is warned under its id", async () => {
    const { result } = await run({ additions: [{ homeTeamId: "A", awayTeamId: "Q" }], teams: [team("A", 2)] });
    expect(result.warnings).toEqual([{ teamId: "Q", name: "Q", missingBoards: 2 }]);
  });

  it("a withdrawn player's reserve plays: no forfeit, no warning", async () => {
    const { log, result } = await run({ additions: [{ homeTeamId: "A", awayTeamId: "B" }], teams: [team("A", 3, [1]), team("B", 2)] });
    expect(log.filter(([n]) => n === "boardPairing.create").map((e) => data(e).result)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);
    expect(result.warnings).toEqual([]);
  });
});

describe("applyTeamPairingEdit — knockout", () => {
  it("a short team in a two-game match is warned once; game 2's forfeit goes to the side it is home on", async () => {
    const { log, result } = await run({
      knockout: true,
      additions: [{ homeTeamId: "A", awayTeamId: "B" }],
      teams: [team("A", 2), team("B", 1)],
    });
    expect(result.warnings).toEqual([{ teamId: "B", name: "Team B", missingBoards: 1 }]);
    const updates = log.filter(([n]) => n === "teamPairing.update").map(([, a]) => a);
    // Game 1: A home → 1–0 for home. Game 2: B home → 0–1 (A, away, wins board 2).
    expect(updates).toEqual([
      { where: { id: "tp1" }, data: { homeScore: 1, awayScore: 0 } },
      { where: { id: "tp2" }, data: { homeScore: 0, awayScore: 1 } },
    ]);
  });

  it("an automatic round: the replaced slot-2 match keeps slot 2, slots 1 and 3 are not rewritten", async () => {
    const rows = [
      row("a1", "A", "B", 1, { slot: 1, game: 1, manual: false }),
      row("c1", "C", "D", 2, { slot: 2, game: 1, manual: false }),
      row("e1", "E", "F", 3, { slot: 3, game: 1, manual: false }),
    ];
    const { log } = await run({
      knockout: true,
      rows,
      tournament: { koGamesPerMatch: 1 },
      updates: [{ teamPairingId: "c1", homeTeamId: "D", awayTeamId: "C" }],
      teams: [team("C", 2), team("D", 2)],
    });
    expect(log.filter(([n]) => n === "teamPairing.update")).toEqual([]);
    const created = log.filter(([n]) => n === "teamPairing.create").map(data);
    expect(created).toEqual([
      { roundId: "R", homeTeamId: "D", awayTeamId: "C", isManual: true, matchNumber: 2, koBracketSlot: 2, koMatchNumber: 1 },
    ]);
  });

  it("a three-game match on one slot: games numbered 1..3, home alternating", async () => {
    const { log } = await run({
      knockout: true,
      tournament: { koGamesPerMatch: 3 },
      additions: [{ homeTeamId: "A", awayTeamId: "B" }],
      teams: [team("A", 2), team("B", 2)],
    });
    const created = log.filter(([n]) => n === "teamPairing.create").map(data);
    expect(created.map((c) => [c.homeTeamId, c.koBracketSlot, c.koMatchNumber, c.matchNumber])).toEqual([
      ["A", 1, 1, 1],
      ["B", 1, 2, 2],
      ["A", 1, 3, 3],
    ]);
  });
});

describe("applyTeamPairingEdit — match numbers outside knockout", () => {
  it("an update of the last match keeps number 3; the other matches are not rewritten", async () => {
    const rows = [row("m1", "A", "B", 1), row("m2", "C", "D", 2), row("m3", "E", "F", 3)];
    const { log } = await run({ rows, updates: [{ teamPairingId: "m3", homeTeamId: "F", awayTeamId: "E" }], teams: [team("E", 2), team("F", 2)] });
    expect(log.filter(([n]) => n === "teamPairing.update")).toEqual([]);
    expect(data(log.find(([n]) => n === "teamPairing.create")!).matchNumber).toBe(3);
  });

  it("deleting the only match writes the deletion and nothing else", async () => {
    const { log, result } = await run({ rows: [row("m1", "A", "B", 1)], deletions: ["m1"] });
    expect(log).toEqual([
      ["teamPairing.deleteMany", { where: { id: { in: ["m1"] } } }],
      // The online games cascaded away with the match; their mirror rows go too.
      ["broadcastGame.deleteMany", { where: { roundId: { in: ["R"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } } }],
    ]);
    expect(result).toEqual({ placed: [], warnings: [] });
  });

  it("an addition to a round of two matches is number 3", async () => {
    const rows = [row("m1", "A", "B", 1), row("m2", "C", "D", 2)];
    const { log } = await run({ rows, additions: [{ homeTeamId: "E", awayTeamId: null }], teams: [team("E", 2)] });
    expect(data(log[0]).matchNumber).toBe(3);
  });
});
