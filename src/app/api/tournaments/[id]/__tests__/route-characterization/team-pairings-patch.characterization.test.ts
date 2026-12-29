/**
 * Characterization of PATCH /api/tournaments/[id]/rounds/[roundNumber]/team-pairings
 * (the team pairing editor) before Issue 3 moves its rules to src/lib
 * (docs/plans/entropy-refactoring-round-2.md, step 0): response, every write in
 * order, the transaction body and the side effects per branch.
 *
 * Complements `rounds/[roundNumber]/team-pairings/__tests__/route.test.ts`
 * (hand-mocked single facts) with the whole ordered log against the world.
 *
 * Type coverage.
 * - SWISS, ROUND_ROBIN, WAM, KNOCKOUT: refused (teamPairingsTeamTournamentOnly),
 *   one case each.
 * - SWISS_TEAM: every generic branch.
 * - RR_TEAM: the same edit as SWISS_TEAM gives the identical log (pinned as
 *   equality) — the route reads no team type beyond `isTeamSystem`.
 * - KNOCKOUT_TEAM: game rows per match, bracket slots, a knockout bye (match
 *   points, no boards), kept rows' slots. The knockout branch keys on the
 *   round's `koBracketType`, which only a knockout generator writes.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/chess960/draw", async (orig) => ({ ...(await orig()), drawSp: () => 518 }));

import { characterize, resetWorld, world } from "./harness";
import {
  auditsOf,
  indexOfLine,
  nothingWritten,
  seedPlayers,
  seedRound,
  seedTeamRound,
  seedTeams,
  seedTournament,
  type MatchSpec,
} from "./pairings-fixtures";
import { PATCH } from "../../rounds/[roundNumber]/team-pairings/route";

const LOCK_ROUND = /^SELECT "status" FROM "Round" WHERE "id" = \? FOR NO KEY UPDATE$/;

function patch(body: unknown, opts: { query?: string; roundNumber?: string } = {}) {
  const roundNumber = opts.roundNumber ?? "1";
  return characterize(PATCH, {
    method: "PATCH",
    url: `/api/tournaments/t1/rounds/${roundNumber}/team-pairings${opts.query ?? ""}`,
    body,
    params: { id: "t1", roundNumber },
  });
}

const MATCHES: MatchSpec[] = [
  ["m1", 1, "A", "B"],
  ["m2", 2, "C", "D"],
];

/** Teams A–F (2 boards each), round 1: A–B, C–D; E and F unpaired. */
function teamRound(
  type = "SWISS_TEAM",
  opts: { status?: string; matches?: MatchSpec[]; tournament?: Record<string, unknown>; inactive?: string[]; inactivePlayers?: string[] } = {},
) {
  seedTournament(type, { boardCount: 2, ...opts.tournament });
  seedTeams(["A", "B", "C", "D", "E", "F"], 2, { inactive: opts.inactive, inactivePlayers: opts.inactivePlayers });
  seedTeamRound({ status: opts.status, matches: opts.matches ?? MATCHES });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
  resetWorld();
});
afterEach(() => vi.useRealTimers());

describe("guards", () => {
  test("no such round: 404", async () => {
    teamRound();
    const res = await patch({ additions: [] }, { roundNumber: "2" });
    expect(res.status).toBe(404);
    expect(res).toMatchSnapshot();
  });

  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])("%s (individual): 400 teamPairingsTeamTournamentOnly", async (type) => {
    seedTournament(type);
    seedPlayers(2);
    seedRound({ games: [["pr1", 1, "p1", "p2"]] });
    const res = await patch({ additions: [] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test.each(["PENDING", "COMPLETED"])("a %s round: 409 ROUND_NOT_PAIRED before the body is read", async (status) => {
    teamRound("SWISS_TEAM", { status });
    const res = await patch("not json");
    expect(res.status).toBe(409);
    // Review F2: "enter results" only for a round that has results to enter.
    const ids = (res.body as { block: { workarounds: { id: string }[] } }).block.workarounds.map((w) => w.id);
    expect(ids).toEqual(status === "PENDING" ? [] : ["enterResults"]);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("a round completed while the edit waited for the lock: the same block, rolled back", async () => {
    teamRound();
    world.onSql(LOCK_ROUND, () => [{ status: "COMPLETED" }]);
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(409);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });

  test("a round deleted while the edit waited for the lock: 404, rolled back", async () => {
    teamRound();
    world.onSql(LOCK_ROUND, () => []);
    const res = await patch({ deletions: ["m2"] });
    expect(res.status).toBe(404);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });

  test("a malformed body: 400 validationFailed with the issues", async () => {
    teamRound();
    const res = await patch({ additions: [{ homeTeamId: "" }] });
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });
});

describe("structural errors (validateTeamPairingEdit), before anything is written", () => {
  test.each([
    ["teamPairingNotInRound (deletion)", { deletions: ["foreign"] }],
    ["teamPairingNotInRound (update)", { updates: [{ teamPairingId: "foreign", homeTeamId: "E", awayTeamId: "F" }] }],
    ["teamCannotPlayItself", { additions: [{ homeTeamId: "E", awayTeamId: "E" }] }],
    ["teamsNotInTournament", { additions: [{ homeTeamId: "E", awayTeamId: "Z" }] }],
    ["duplicateTeamInRound", { additions: [{ homeTeamId: "E", awayTeamId: "A" }] }],
  ])("%s: 400", async (_code, body) => {
    teamRound();
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("under the lock: a team another edit paired meanwhile → 400 duplicateTeamInRound, rolled back", async () => {
    teamRound();
    world.onSql(LOCK_ROUND, (_v, w) => {
      w.seed("teamPairing", [{ id: "other", roundId: "r1", matchNumber: 3, homeTeamId: "E", awayTeamId: null }]);
      return [{ status: "PAIRED" }];
    });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(400);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });
});

describe("matches with an entered board result are locked (PAIRING_HAS_RESULT)", () => {
  const inProgress: MatchSpec[] = [
    ["m1", 1, "A", "B", { results: ["WHITE_WIN", "NOT_PLAYED"] }],
    ["m2", 2, "C", "D"],
  ];

  test.each([
    ["deleting", { deletions: ["m1"] }],
    ["replacing", { updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "E" }] }],
  ])("%s the match with a result: 409, nothing written", async (_what, body) => {
    teamRound("SWISS_TEAM", { status: "IN_PROGRESS", matches: inProgress });
    const res = await patch(body);
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("a board result entered on the replaced match while the edit waited: 409, rolled back", async () => {
    teamRound("SWISS_TEAM", { status: "IN_PROGRESS", matches: inProgress });
    world.onSql(LOCK_ROUND, (_v, w) => {
      w.get("boardPairing", "m2-b1")!.result = "DRAW";
      return [{ status: "IN_PROGRESS" }];
    });
    const res = await patch({ updates: [{ teamPairingId: "m2", homeTeamId: "C", awayTeamId: "E" }] });
    expect(res.status).toBe(409);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });

  test("a match without results replaced in a round under way: the status rewritten, the decided match kept", async () => {
    teamRound("SWISS_TEAM", { status: "IN_PROGRESS", matches: inProgress });
    const res = await patch({ updates: [{ teamPairingId: "m2", homeTeamId: "C", awayTeamId: "E" }] });
    expect(res.status).toBe(200);
    expect(world.get("teamPairing", "m1")).toBeDefined();
    expect(res).toMatchSnapshot();
  });

  test("the final round: removing the last open match completes it, the tournament status follows", async () => {
    teamRound("SWISS_TEAM", {
      status: "IN_PROGRESS",
      tournament: { rounds: 1 },
      matches: [
        ["m1", 1, "A", "B", { results: ["WHITE_WIN", "DRAW"] }],
        ["m2", 2, "C", "D"],
      ],
    });
    const res = await patch({ deletions: ["m2"] });
    expect(res.status).toBe(200);
    expect(world.get("round", "r1")!.status).toBe("COMPLETED");
    expect(world.get("tournament", "t1")!.status).toBe("COMPLETED");
    expect(res).toMatchSnapshot();
  });
});

describe("TEAM_WITHDRAWN", () => {
  test("without the acknowledgement: 409, nothing written", async () => {
    teamRound("SWISS_TEAM", { inactive: ["E"] });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("acknowledged (?ack=): teams locked, reinstated and audited before the match writes", async () => {
    teamRound("SWISS_TEAM", { inactive: ["E"] });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] }, { query: "?ack=TEAM_WITHDRAWN" });
    expect(res.status).toBe(200);
    expect(world.get("team", "E")!.active).toBe(true);
    const reinstate = indexOfLine(res.log, 'tx.team.update {"data":{"active":true}');
    expect(reinstate).toBeGreaterThan(indexOfLine(res.log, 'tx.$queryRaw SELECT "id" FROM "Team"'));
    expect(reinstate).toBeLessThan(indexOfLine(res.log, "tx.teamPairing.create"));
    expect(auditsOf(res.log, "TEAM_UPDATED")).toHaveLength(1);
    expect(auditsOf(res.log, "BLOCK_OVERRIDDEN")[0].args.meta).toMatchObject({ block: "TEAM_WITHDRAWN", teamIds: ["E"] });
    expect(res).toMatchSnapshot();
  });
});

describe("FIDE mode (MANUAL_PAIRING)", () => {
  test("ACTIVE without breakGlass: 409 FIDE_MODE_LOCKED, no backup", async () => {
    teamRound("SWISS_TEAM", { tournament: { fideMode: "ACTIVE" } });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("ACTIVE with breakGlass: the revoke after the match and board writes, before the Chess960 stamp", async () => {
    teamRound("SWISS_TEAM", { tournament: { fideMode: "ACTIVE" } });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }], breakGlass: true });
    expect(res.status).toBe(200);
    const revoke = indexOfLine(res.log, 'tx.tournament.update {"data":{"fideMode":"REVOKED"');
    expect(revoke).toBeGreaterThan(indexOfLine(res.log, "tx.boardPairing.create"));
    expect(res).toMatchSnapshot();
  });
});

describe("the write sequence", () => {
  /** Delete C–D, replace A–B by A–C, add D–E and a bye for F. */
  const mixed = {
    deletions: ["m2"],
    updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "C" }],
    additions: [
      { homeTeamId: "D", awayTeamId: "E" },
      { homeTeamId: "F", awayTeamId: null },
    ],
  };

  test("SWISS_TEAM: backup → lock → re-read → drop → numbers → matches and boards → audit", async () => {
    teamRound();
    const res = await patch(mixed);
    expect(res.status).toBe(200);
    // auto-backup-coverage (pairings): PAIRING_EDITED backup once, before the transaction.
    expect(res.log.filter((l) => l.startsWith("createAutoBackup"))).toEqual(['createAutoBackup ["t1","PAIRING_EDITED",1]']);
    expect(indexOfLine(res.log, "createAutoBackup")).toBeLessThan(indexOfLine(res.log, "db.$transaction:begin"));
    // audit-instrumentation (pairings): PAIRING_EDITED_MANUALLY in the transaction, with the counts.
    const [audit] = auditsOf(res.log, "PAIRING_EDITED_MANUALLY");
    expect(audit.tx).toBe(true);
    expect(audit.args.meta).toMatchObject({ teamPlay: true, updatedCount: 1, deletedCount: 1, addedCount: 2 });
    expect(res).toMatchSnapshot();
  });

  test("RR_TEAM: the same edit writes the same log as SWISS_TEAM", async () => {
    teamRound();
    const swissRes = await patch(mixed);
    resetWorld();
    teamRound("RR_TEAM");
    expect(await patch(mixed)).toEqual(swissRes);
  });

  test("a short roster: the boards it cannot staff are lost by forfeit, the score written, a warning answered", async () => {
    teamRound("SWISS_TEAM", { inactivePlayers: ["E2"] });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(200);
    expect((res.body as { warnings: unknown[] }).warnings).toEqual([{ teamId: "E", name: "Team E", missingBoards: 1 }]);
    expect(res).toMatchSnapshot();
  });

  test("a deletion closes the gap: the later match is renumbered", async () => {
    teamRound("SWISS_TEAM", { matches: [...MATCHES, ["m3", 3, "E", "F"]] });
    const res = await patch({ deletions: ["m1"] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test.each(["ROUND", "GAME"])("Chess960 %s mode: the stamp after the match writes", async (mode) => {
    teamRound("SWISS_TEAM", { tournament: { chess960: true, chess960Mode: mode } });
    const res = await patch({ additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });
});

describe("KNOCKOUT_TEAM", () => {
  function koTeam(opts: { matches?: MatchSpec[]; gamesPerMatch?: number } = {}) {
    seedTournament("KNOCKOUT_TEAM", { boardCount: 2, koGamesPerMatch: opts.gamesPerMatch ?? 2, matchPointsForBye: 2 });
    seedTeams(["A", "B", "C", "D", "E", "F"], 2);
    seedTeamRound({
      koBracketType: "WINNER",
      matches: opts.matches ?? [
        ["k1", 1, "A", "B", { slot: 1, game: 1 }],
        ["k2", 2, "B", "A", { slot: 1, game: 2 }],
        ["k3", 3, "C", "D", { slot: 2, game: 1 }],
        ["k4", 4, "D", "C", { slot: 2, game: 2 }],
      ],
    });
  }

  test("an added match is koGamesPerMatch game rows sharing a slot; a bye has match points and no boards", async () => {
    koTeam();
    const res = await patch({
      additions: [
        { homeTeamId: "E", awayTeamId: null, position: 1 },
        { homeTeamId: "F", awayTeamId: null },
      ],
    });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("deleting a match removes all of its game rows; the later slot moves up", async () => {
    koTeam();
    const res = await patch({ deletions: ["k1"], additions: [{ homeTeamId: "E", awayTeamId: "F" }] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });
});
