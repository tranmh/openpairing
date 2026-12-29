/**
 * `persistTeamImportInput`: what one team import writes (a recording Proxy
 * transaction, as `persist-player-columns.test.ts`) and what runs after the
 * commit. The input comes from the `.SWT` parser on a crafted team file.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, unknown>;
const calls: { model: string; method: string; args: { data?: Row | Row[] } }[] = [];

const tx = new Proxy(
  {},
  {
    get: (_t, model: string) =>
      new Proxy(
        {},
        {
          get: (_m, method: string) => async (args: { data?: Row | Row[] }) => {
            calls.push({ model, method, args });
            if (model === "tournament") {
              const data = args.data as Row;
              return { id: "t1", publicSlug: "slug", type: data.type, status: data.status, rounds: data.rounds };
            }
            if (model === "round") return { id: `round-${(args.data as Row).roundNumber}` };
            return { count: Array.isArray(args.data) ? args.data.length : 1 };
          },
        },
      ),
  },
);

vi.mock("@/lib/db", () => ({
  db: { $transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)) },
}));
vi.mock("@/lib/validations/tournament-data", () => ({
  toTournamentDbData: (x: Row) => ({ ...x, publicSlug: "slug" }),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => "IN_PROGRESS") }));
vi.mock("@/lib/arbiter/upsert-alias", () => ({ upsertArbiterAlias: vi.fn(async () => undefined) }));
vi.mock("@/lib/backup", () => ({ healStagesAfterRestore: vi.fn(async () => undefined) }));

import { db } from "@/lib/db";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { healStagesAfterRestore } from "@/lib/backup";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { parseSwt } from "@/lib/parsers/swt";
import { TeamBuilder } from "@/lib/parsers/swt/__tests__/craft";
import { importedTeamRoundStatus, persistTeamImportInput } from "../persist-team";
import type { TeamImportInput } from "../team-import";

function input(bytes: Uint8Array, typeOverride?: "RR_TEAM"): TeamImportInput {
  const parsed = parseSwt(bytes, typeOverride ? { typeOverride } : {});
  if (!parsed.ok || parsed.kind !== "team") throw new Error("not a team file");
  return parsed.input;
}

/**
 * 3 teams (2, 3, 2 players), 2 boards, 3 rounds. R1: 1-2 (1½-½), 3 bye.
 * R2: 3-1 open, 2 bye.
 */
function crafted(): Uint8Array {
  const b = new TeamBuilder([2, 3, 2], 3, 2);
  b.match(1, 1, 2, 1, [15, 10]).bye(1, 3, 2);
  b.match(2, 3, 1, 1, [0, 0]).bye(2, 2, 2);
  return b.build({ roundsPaired: 2, roundsPlayed: 1, title: "Crafted Team Cup", chiefArbiter: "Crafted Arbiter" });
}

const of = (model: string, method: string) => calls.filter((c) => c.model === model && c.method === method);
const rows = (model: string) => of(model, "createMany").flatMap((c) => c.args.data as Row[]);

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe("persistTeamImportInput", () => {
  it("writes the tournament, players, teams, rosters, rounds, matches, boards and tiebreaks in one transaction", async () => {
    const result = await persistTeamImportInput(input(crafted()), { createdById: "u1" });
    expect(result).toMatchObject({ id: "t1", publicSlug: "slug" });
    expect(result.warnings.map((w) => w.code)).toContain("TEAM_SCORING_DEFAULTS");
    expect(vi.mocked(db.$transaction)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(db.$transaction).mock.calls[0][1]).toEqual(TOURNAMENT_WRITE_TX);

    expect(of("tournament", "create")[0].args.data).toMatchObject({
      name: "Crafted Team Cup",
      type: "SWISS_TEAM",
      status: "IN_PROGRESS",
      boardCount: 2,
      colorForHome: "BLACK",
      allBoardsSameColor: false,
      createdById: "u1",
      externalSource: null,
    });

    const players = rows("player");
    expect(players).toHaveLength(7);
    expect(players.map((p) => p.startingRank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const pid = (n: number) => players[n - 1].id;

    const teams = rows("team");
    expect(teams.map((t) => [t.name, t.startingRank, t.tournamentId])).toEqual([
      ["Crafted Team 1", 1, "t1"],
      ["Crafted Team 2", 2, "t1"],
      ["Crafted Team 3", 3, "t1"],
    ]);
    expect(rows("teamMember").map((m) => [m.teamId, m.playerId, m.boardNumber])).toEqual([
      [teams[0].id, pid(1), 1],
      [teams[0].id, pid(2), 2],
      [teams[1].id, pid(3), 1],
      [teams[1].id, pid(4), 2],
      [teams[1].id, pid(5), 3],
      [teams[2].id, pid(6), 1],
      [teams[2].id, pid(7), 2],
    ]);

    // Round 1 is complete (the bye needs no entry), round 2 open.
    expect(of("round", "create").map((c) => [(c.args.data as Row).roundNumber, (c.args.data as Row).status])).toEqual([
      [1, "COMPLETED"],
      [2, "PAIRED"],
    ]);

    const matches = rows("teamPairing");
    expect(matches.map((m) => [m.roundId, m.matchNumber, m.homeTeamId, m.awayTeamId ?? null, m.homeScore, m.awayScore])).toEqual([
      ["round-1", 1, teams[0].id, teams[1].id, 1.5, 0.5],
      // A bye scores boardCount × pointsForBye, as the generators write it.
      ["round-1", 2, teams[2].id, null, 2, 0],
      ["round-2", 1, teams[2].id, teams[0].id, 0, 0],
      ["round-2", 2, teams[1].id, null, 2, 0],
    ]);
    const boards = rows("boardPairing");
    expect(boards.filter((b) => b.teamPairingId === matches[0].id)).toEqual([
      { boardNumber: 1, whitePlayerId: pid(3), blackPlayerId: pid(1), result: "BLACK_WIN", whiteIsHome: false, teamPairingId: matches[0].id },
      { boardNumber: 2, whitePlayerId: pid(2), blackPlayerId: pid(4), result: "DRAW", whiteIsHome: true, teamPairingId: matches[0].id },
    ]);
    expect(boards.filter((b) => b.teamPairingId === matches[1].id).map((b) => [b.whitePlayerId, b.blackPlayerId, b.result])).toEqual([
      [pid(6), null, "BYE"],
      [pid(7), null, "BYE"],
    ]);
    expect(boards.filter((b) => b.teamPairingId === matches[2].id).map((b) => b.result)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);

    expect(rows("tiebreakConfig").map((t) => [t.tiebreakType, t.priority])).toEqual([
      ["TEAM_MATCH_POINTS", 1],
      ["TEAM_GAME_POINTS", 2],
      ["TEAM_BUCHHOLZ", 3],
    ]);
  });

  it("after the commit: status sync, the implicit stage with the synced status, the arbiter alias", async () => {
    await persistTeamImportInput(input(crafted()), { createdById: "u1" });
    // An import is not a finish: no completion clock, no completion hook.
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1", expect.anything(), { imported: true });
    expect(healStagesAfterRestore).toHaveBeenCalledWith({ id: "t1", type: "SWISS_TEAM", status: "IN_PROGRESS", rounds: 3 });
    expect(upsertArbiterAlias).toHaveBeenCalledWith("Crafted Arbiter");
  });

  it("a failing status sync does not fail the import; the stage gets the imported status", async () => {
    vi.mocked(syncTournamentStatus).mockRejectedValueOnce(new Error("down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(persistTeamImportInput(input(crafted()), { createdById: "u1" })).resolves.toMatchObject({ id: "t1" });
    expect(healStagesAfterRestore).toHaveBeenCalledWith(expect.objectContaining({ status: "IN_PROGRESS" }));
    warn.mockRestore();
  });

  it("a team round robin gets the round robin's recommended tiebreaks", async () => {
    await persistTeamImportInput(input(crafted(), "RR_TEAM"), { createdById: "u1" });
    expect(rows("tiebreakConfig").map((t) => t.tiebreakType)).toEqual([
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_DIRECT_ENCOUNTER",
      "TEAM_SONNEBORN_BERGER",
    ]);
  });
});

describe("importedTeamRoundStatus", () => {
  const board = (result: string, black: number | null = 2) => ({
    boardNumber: 1,
    whitePairingNumber: 1,
    blackPairingNumber: black,
    result: result as never,
    whiteIsHome: true,
  });
  const round = (...results: ReturnType<typeof board>[]) => ({
    roundNumber: 1,
    status: "PAIRED" as const,
    matches: [{ homeTeam: 1, awayTeam: 2, boards: results }],
  });

  it("the app's team rule from PAIRED", () => {
    expect(importedTeamRoundStatus(round(board("NOT_PLAYED"), board("NOT_PLAYED")))).toBe("PAIRED");
    expect(importedTeamRoundStatus(round(board("WHITE_WIN"), board("NOT_PLAYED")))).toBe("IN_PROGRESS");
    expect(importedTeamRoundStatus(round(board("WHITE_WIN"), board("DRAW")))).toBe("COMPLETED");
    // A board without a black player (bye / won by forfeit) needs no entry.
    expect(importedTeamRoundStatus(round(board("WHITE_WIN_FORFEIT", null), board("DRAW")))).toBe("COMPLETED");
    // …and its preset result is not an entered one: an open round with a bye stays PAIRED.
    expect(importedTeamRoundStatus(round(board("BYE", null), board("NOT_PLAYED")))).toBe("PAIRED");
  });
});
