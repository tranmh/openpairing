/**
 * Characterization of PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings
 * (the individual pairing editor) before Issue 3 moves its rules to src/lib
 * (docs/plans/entropy-refactoring-round-2.md, step 0): the response, every
 * write in order, the transaction body (round lock, re-reads, re-checks) and
 * the side effects (auto-backup, audits, tournament status) per branch.
 *
 * Complements the hand-mocked suites in `rounds/[roundNumber]/pairings/__tests__/`
 * (in-progress-edit, ko-and-wam-edits, locked-revalidation, manual-edit-edges,
 * route, withdrawn-players): those assert single facts; these pin the whole
 * ordered log against the in-memory world.
 *
 * Type coverage. The route branches on the TOURNAMENT type only for WAM (the
 * cross-group block) and, through `isBracketRound`, for the round status of a
 * knockout round; the knockout slot logic keys on the ROUND's `koBracketType`.
 * - SWISS: every generic branch.
 * - ROUND_ROBIN: the same mutation as SWISS gives the identical log (pinned
 *   as equality) — no branch reads the type.
 * - WAM: cross-group block, its acknowledgement, within-group edit.
 * - KNOCKOUT: slot fix-ups (round made by hand, automatic round, tiebreak
 *   sub-round), every slot error code, the bracket status rule.
 * - SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM: refused (pairingsIndividualTournamentOnly),
 *   the mirror of the team editor's teamPairingsTeamTournamentOnly.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
// Chess960 positions are drawn at random: a fixed draw keeps the log stable.
vi.mock("@/lib/chess960/draw", async (orig) => ({ ...(await orig()), drawSp: () => 518 }));

import { characterize, resetWorld, world } from "./harness";
import {
  auditsOf,
  indexOfLine,
  nothingWritten,
  seedEventSibling,
  seedPlayers,
  seedRound,
  seedTournament,
  type GameSpec,
} from "./pairings-fixtures";
import { PATCH } from "../../rounds/[roundNumber]/pairings/route";

const LOCK_ROUND = /^SELECT "status" FROM "Round" WHERE "id" = \? FOR NO KEY UPDATE$/;

function patch(body: unknown, opts: { query?: string; roundNumber?: string } = {}) {
  const roundNumber = opts.roundNumber ?? "1";
  return characterize(PATCH, {
    method: "PATCH",
    url: `/api/tournaments/t1/rounds/${roundNumber}/pairings${opts.query ?? ""}`,
    body,
    params: { id: "t1", roundNumber },
  });
}

/** Two games and a bye: p1–p2, p3–p4, p5 bye; p6 unpaired. */
const SWISS_GAMES: GameSpec[] = [
  ["pr1", 1, "p1", "p2"],
  ["pr2", 2, "p3", "p4"],
  ["pr3", 3, "p5", null],
];

function swiss(type = "SWISS", opts: { status?: string; tournament?: Record<string, unknown>; inactive?: string[]; games?: GameSpec[] } = {}) {
  seedTournament(type, opts.tournament);
  seedPlayers(8, { inactive: opts.inactive });
  seedRound({ status: opts.status, games: opts.games ?? SWISS_GAMES });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-01T10:00:00Z"));
  resetWorld();
});
afterEach(() => vi.useRealTimers());

describe("status gate", () => {
  test("no such round: 404, nothing written", async () => {
    swiss();
    const res = await patch({ updates: [] }, { roundNumber: "2" });
    expect(res.status).toBe(404);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test.each(["PENDING", "COMPLETED"])("a %s round: 409 ROUND_NOT_PAIRED (as the team editor) before the body is read", async (status) => {
    swiss("SWISS", { status });
    const res = await patch("not json");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "ROUND_NOT_PAIRED", error: "tournamentApi.editPairingsOnlyWhenPaired" });
    // Review F2: "enter results" only for a round that has results to enter.
    const ids = (res.body as { block: { workarounds: { id: string }[] } }).block.workarounds.map((w) => w.id);
    expect(ids).toEqual(status === "PENDING" ? [] : ["enterResults"]);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("a round completed while the edit waited for the lock: 409 ROUND_NOT_PAIRED, rolled back after the backup", async () => {
    swiss();
    world.onSql(LOCK_ROUND, () => [{ status: "COMPLETED" }]);
    const res = await patch({ updates: [{ pairingId: "pr1", whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 1 }] });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("ROUND_NOT_PAIRED");
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });

  test("a round deleted while the edit waited for the lock: 404, rolled back, no audit", async () => {
    swiss();
    world.onSql(LOCK_ROUND, () => []);
    const res = await patch({ deletions: ["pr2"] });
    expect(res.status).toBe(404);
    expect(auditsOf(res.log, "PAIRING_EDITED_MANUALLY")).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("structural errors (pairingEditStructuralError), before anything is written", () => {
  test("a deletion of another round's game: 400 pairingNotInRound", async () => {
    swiss();
    const res = await patch({ deletions: ["foreign"] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("an update of another round's game: 400 pairingNotInRound", async () => {
    swiss();
    const res = await patch({ updates: [{ pairingId: "foreign", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("deletions are checked before updates (the first offender in that order answers)", async () => {
    swiss();
    const res = await patch({
      updates: [{ pairingId: "upd-foreign", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
      deletions: ["del-foreign"],
    });
    expect(res).toMatchSnapshot();
  });

  test("a player already seated in an unchanged game: 400 duplicatePlayerInRound", async () => {
    swiss();
    const res = await patch({ additions: [{ whitePlayerId: "p6", blackPlayerId: "p1", boardNumber: 4 }] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("one player on both colours of an addition: 400 duplicatePlayerInRound", async () => {
    swiss();
    const res = await patch({ additions: [{ whitePlayerId: "p6", blackPlayerId: "p6", boardNumber: 4 }] });
    expect(res).toMatchSnapshot();
  });

  test("a malformed body: 400 validationFailed with the issues", async () => {
    swiss();
    const res = await patch({ updates: [{ pairingId: "pr1" }] });
    expect(res.status).toBe(400);
    expect(res).toMatchSnapshot();
  });

  test("under the lock: a game another edit deleted meanwhile → 400 pairingNotInRound, rolled back", async () => {
    swiss();
    world.onSql(LOCK_ROUND, (_v, w) => {
      w.rows("pairing").splice(w.rows("pairing").findIndex((p) => p.id === "pr2"), 1);
      return [{ status: "PAIRED" }];
    });
    const res = await patch({ updates: [{ pairingId: "pr2", whitePlayerId: "p4", blackPlayerId: "p3", boardNumber: 2 }] });
    expect(res.status).toBe(400);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });

  test("under the lock: a player another edit seated meanwhile → 400 duplicatePlayerInRound, rolled back", async () => {
    swiss();
    world.onSql(LOCK_ROUND, (_v, w) => {
      w.seed("pairing", [{ id: "other", roundId: "r1", boardNumber: 4, whitePlayerId: "p6", blackPlayerId: null, result: "BYE" }]);
      return [{ status: "PAIRED" }];
    });
    const res = await patch({ additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }] });
    expect(res.status).toBe(400);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });
});

describe("games with an entered result are locked (PAIRING_HAS_RESULT)", () => {
  const inProgress: GameSpec[] = [
    ["pr1", 1, "p1", "p2", "WHITE_WIN"],
    ["pr2", 2, "p3", "p4"],
    ["pr3", 3, "p5", null],
  ];

  test("deleting the game with a result: 409, nothing written", async () => {
    swiss("SWISS", { status: "IN_PROGRESS", games: inProgress });
    const res = await patch({ deletions: ["pr1"] });
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("re-pairing the game with a result: 409", async () => {
    swiss("SWISS", { status: "IN_PROGRESS", games: inProgress });
    const res = await patch({ updates: [{ pairingId: "pr1", whitePlayerId: "p1", blackPlayerId: "p6", boardNumber: 1 }] });
    expect(res.status).toBe(409);
    expect(res).toMatchSnapshot();
  });

  test("a result entered on the edited game while the edit waited: 409, rolled back", async () => {
    swiss("SWISS", { status: "IN_PROGRESS", games: inProgress });
    world.onSql(LOCK_ROUND, (_v, w) => {
      w.get("pairing", "pr2")!.result = "DRAW";
      return [{ status: "IN_PROGRESS" }];
    });
    const res = await patch({ updates: [{ pairingId: "pr2", whitePlayerId: "p4", blackPlayerId: "p3", boardNumber: 2 }] });
    expect(res.status).toBe(409);
    expect(res.log.at(-1)).toBe("db.$transaction:rollback");
    expect(res).toMatchSnapshot();
  });

  test("the final round under way: the edit leaves every game decided → COMPLETED, tournament status follows", async () => {
    swiss("SWISS", {
      tournament: { rounds: 1 },
      status: "IN_PROGRESS",
      games: [
        ["pr1", 1, "p1", "p2", "WHITE_WIN"],
        ["pr2", 2, "p3", "p4"],
        ["pr3", 3, "p5", null],
      ],
    });
    const res = await patch({ deletions: ["pr2"], additions: [{ whitePlayerId: "p3", blackPlayerId: null, boardNumber: 2 }, { whitePlayerId: "p4", blackPlayerId: null, boardNumber: 4 }] });
    expect(res.status).toBe(200);
    expect(world.get("round", "r1")!.status).toBe("COMPLETED");
    expect(world.get("tournament", "t1")!.status).toBe("COMPLETED");
    expect(indexOfLine(res.log, 'db.tournament.update')).toBeGreaterThan(indexOfLine(res.log, "db.$transaction:commit"));
    expect(res).toMatchSnapshot();
  });

  test("the round under way, an open game left: the status is rewritten as is (no completion)", async () => {
    swiss("SWISS", { status: "IN_PROGRESS", games: inProgress });
    const res = await patch({ additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }] });
    expect(res.status).toBe(200);
    expect(world.get("round", "r1")!.status).toBe("IN_PROGRESS");
    expect(res).toMatchSnapshot();
  });
});

describe("players of the edit: foreign, withdrawn, active elsewhere", () => {
  test("a player of another tournament: 400 playersNotInTournament, nothing written", async () => {
    swiss();
    seedPlayers(1, { prefix: "x", tournamentId: "t1-other" });
    const res = await patch({ additions: [{ whitePlayerId: "p6", blackPlayerId: "x1", boardNumber: 4 }] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("a withdrawn player without the acknowledgement: 409 PLAYER_WITHDRAWN, nothing written", async () => {
    swiss("SWISS", { inactive: ["p6"] });
    const res = await patch({ additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }] });
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("acknowledged in the body: the player locked, re-read, reinstated and audited before the edit", async () => {
    swiss("SWISS", { inactive: ["p6"] });
    const res = await patch({
      additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }],
      acknowledge: ["PLAYER_WITHDRAWN"],
    });
    expect(res.status).toBe(200);
    expect(world.get("player", "p6")).toMatchObject({ active: true, withdrawnAt: null, withdrawnReason: null });
    const reinstated = indexOfLine(res.log, 'tx.player.update {"data":{"active":true');
    expect(reinstated).toBeGreaterThan(indexOfLine(res.log, "tx.$queryRaw SELECT \"id\" FROM \"Player\""));
    expect(reinstated).toBeLessThan(indexOfLine(res.log, "tx.pairing.create"));
    expect(auditsOf(res.log, "PLAYER_REINSTATED")).toHaveLength(1);
    expect(auditsOf(res.log, "BLOCK_OVERRIDDEN")[0].args.meta).toMatchObject({ block: "PLAYER_WITHDRAWN", playerIds: ["p6"] });
    expect(res).toMatchSnapshot();
  });

  test("acknowledged with ?ack= in the query: the same", async () => {
    swiss("SWISS", { inactive: ["p6"] });
    const body = { additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }] };
    const res = await patch(body, { query: "?ack=PLAYER_WITHDRAWN" });
    expect(res.status).toBe(200);
    expect(auditsOf(res.log, "PLAYER_REINSTATED")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test("acknowledged, but reinstated by another request meanwhile: no second reinstatement, no override audit", async () => {
    swiss("SWISS", { inactive: ["p6"] });
    world.onSql(LOCK_ROUND, (_v, w) => {
      w.get("player", "p6")!.active = true;
      return [{ status: "PAIRED" }];
    });
    const res = await patch({
      additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }],
      acknowledge: ["PLAYER_WITHDRAWN"],
    });
    expect(res.status).toBe(200);
    expect(auditsOf(res.log, "PLAYER_REINSTATED")).toEqual([]);
    expect(auditsOf(res.log, "BLOCK_OVERRIDDEN")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  describe("withdrawn here, active in another tournament of the event", () => {
    function seedElsewhere() {
      swiss("SWISS", { inactive: ["p6"] });
      world.get("player", "p6")!.fideId = "4100018";
      seedEventSibling();
      seedPlayers(1, { prefix: "q", tournamentId: "t2", extra: { q1: { fideId: "4100018" } } });
    }

    test("PLAYER_WITHDRAWN accepted only: 409 PLAYER_ACTIVE_ELSEWHERE, nothing written", async () => {
      seedElsewhere();
      const res = await patch({
        additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }],
        acknowledge: ["PLAYER_WITHDRAWN"],
      });
      expect(res.status).toBe(409);
      expect(nothingWritten(res.log)).toBe(true);
      expect(res).toMatchSnapshot();
    });

    test("both accepted: judged again under the lock, reinstated, both overrides audited", async () => {
      seedElsewhere();
      const res = await patch({
        additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }],
        acknowledge: ["PLAYER_WITHDRAWN", "PLAYER_ACTIVE_ELSEWHERE"],
      });
      expect(res.status).toBe(200);
      expect(auditsOf(res.log, "BLOCK_OVERRIDDEN").map((a) => (a.args.meta as { block: string }).block)).toEqual([
        "PLAYER_WITHDRAWN",
        "PLAYER_ACTIVE_ELSEWHERE",
      ]);
      expect(res).toMatchSnapshot();
    });

    test("moved meanwhile (only the check under the lock sees it): 409, rolled back", async () => {
      swiss("SWISS", { inactive: ["p6"] });
      world.get("player", "p6")!.fideId = "4100018";
      seedEventSibling();
      world.onSql(LOCK_ROUND, (_v, w) => {
        w.seed("player", [{ id: "q9", tournamentId: "t2", name: "Moved", fideId: "4100018", active: true }]);
        return [{ status: "PAIRED" }];
      });
      const res = await patch({
        additions: [{ whitePlayerId: "p6", blackPlayerId: "p7", boardNumber: 4 }],
        acknowledge: ["PLAYER_WITHDRAWN"],
      });
      expect(res.status).toBe(409);
      expect(res.log.at(-1)).toBe("db.$transaction:rollback");
      expect(res).toMatchSnapshot();
    });
  });
});

describe("FIDE mode (MANUAL_PAIRING)", () => {
  const edit = { updates: [{ pairingId: "pr1", whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 1 }] };

  test("ACTIVE without breakGlass: 409 FIDE_MODE_LOCKED, no backup, nothing written", async () => {
    swiss("SWISS", { tournament: { fideMode: "ACTIVE" } });
    const res = await patch(edit);
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("ACTIVE with breakGlass: the revoke after the pairing writes, its audit before the edit's", async () => {
    swiss("SWISS", { tournament: { fideMode: "ACTIVE" } });
    const res = await patch({ ...edit, breakGlass: true });
    expect(res.status).toBe(200);
    expect(world.get("tournament", "t1")!.fideMode).toBe("REVOKED");
    const revoke = indexOfLine(res.log, 'tx.tournament.update {"data":{"fideMode":"REVOKED"');
    expect(revoke).toBeGreaterThan(indexOfLine(res.log, "tx.pairing.update"));
    expect(revoke).toBeLessThan(res.log.findIndex((l) => l.includes('"type":"PAIRING_EDITED_MANUALLY"')));
    expect(res).toMatchSnapshot();
  });

  test("NONE: breakGlass is ignored", async () => {
    swiss();
    const res = await patch({ ...edit, breakGlass: true });
    expect(res.status).toBe(200);
    expect(auditsOf(res.log, "FIDE_MODE_REVOKED")).toEqual([]);
  });
});

describe("the write sequence", () => {
  /** A deletion, an update seating a black player on the bye row, a game and a bye added. */
  const mixed = {
    deletions: ["pr2"],
    updates: [{ pairingId: "pr3", whitePlayerId: "p5", blackPlayerId: "p3", boardNumber: 2 }],
    additions: [
      { whitePlayerId: "p4", blackPlayerId: "p6", boardNumber: 3 },
      { whitePlayerId: "p7", blackPlayerId: null, boardNumber: 4 },
    ],
  };

  test("SWISS: backup → lock → re-read → delete → update (bye result reset) → create → audit", async () => {
    swiss();
    const res = await patch(mixed);
    expect(res.status).toBe(200);
    // auto-backup-coverage (pairings): createAutoBackup(id, "PAIRING_EDITED", roundNumber)
    // once, before the mutating transaction.
    expect(res.log.filter((l) => l.startsWith("createAutoBackup"))).toEqual(['createAutoBackup ["t1","PAIRING_EDITED",1]']);
    expect(indexOfLine(res.log, "createAutoBackup")).toBeLessThan(indexOfLine(res.log, "db.$transaction:begin"));
    // audit-instrumentation (pairings): PAIRING_EDITED_MANUALLY inside the
    // transaction, with the counts of updates / deletions / additions.
    const [audit] = auditsOf(res.log, "PAIRING_EDITED_MANUALLY");
    expect(audit.tx).toBe(true);
    expect(audit.args.meta).toMatchObject({ roundNumber: 1, updatedCount: 1, deletedCount: 1, addedCount: 2 });
    const auditAt = res.log.findIndex((l) => l.includes('"type":"PAIRING_EDITED_MANUALLY"'));
    expect(auditAt).toBeGreaterThan(indexOfLine(res.log, "db.$transaction:begin"));
    expect(auditAt).toBeLessThan(indexOfLine(res.log, "db.$transaction:commit"));
    expect(world.get("pairing", "pr3")).toMatchObject({ blackPlayerId: "p3", result: "NOT_PLAYED", isManual: true });
    expect(res).toMatchSnapshot();
  });

  test("ROUND_ROBIN: the same edit writes the same log as SWISS", async () => {
    swiss();
    const swissRes = await patch(mixed);
    resetWorld();
    swiss("ROUND_ROBIN");
    const rrRes = await patch(mixed);
    expect(rrRes).toEqual(swissRes);
  });

  test("a board-only move of a decided game keeps its result (no reset for an entered result)", async () => {
    swiss("SWISS", {
      status: "IN_PROGRESS",
      games: [
        ["pr1", 1, "p1", "p2", "DRAW"],
        ["pr2", 2, "p3", "p4"],
      ],
    });
    const res = await patch({ updates: [{ pairingId: "pr1", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 2 }, { pairingId: "pr2", whitePlayerId: "p3", blackPlayerId: "p4", boardNumber: 1 }] });
    expect(res.status).toBe(200);
    expect(world.get("pairing", "pr1")!.result).toBe("DRAW");
    expect(res).toMatchSnapshot();
  });

  test.each([
    ["ROUND", null],
    ["GAME", null],
    ["TOURNAMENT", null],
    ["TOURNAMENT", 100],
  ])("Chess960 %s mode (tournament SP %s): the stamp after the pairing writes", async (mode, sp) => {
    swiss("SWISS", { tournament: { chess960: true, chess960Mode: mode, chess960Sp: sp } });
    const res = await patch(mixed);
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  // The team-pairings PATCH refuses an individual tournament
  // (teamPairingsTeamTournamentOnly); this editor mirrors it: a team round
  // gets no individual Pairing rows.
  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "%s (team): 400 pairingsIndividualTournamentOnly, nothing written",
    async (type) => {
      seedTournament(type);
      seedPlayers(4);
      seedRound({ games: [] });
      const res = await patch({ additions: [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }] });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "tournamentApi.pairingsIndividualTournamentOnly" });
      expect(nothingWritten(res.log)).toBe(true);
      expect(world.rows("pairing")).toEqual([]);
    },
  );

  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])("%s (individual): the addition is written", async (type) => {
    seedTournament(type);
    seedPlayers(4);
    seedRound({ games: [] });
    const res = await patch({ additions: [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }] });
    expect(res.status).toBe(200);
    expect(world.rows("pairing")).toHaveLength(1);
  });
});

describe("the answer: the round as the view replaces it", () => {
  // The pairing view replaces its round with this answer (use-pairing-editor:
  // setRoundData), so a game's matched broadcast game must be in it, as in
  // the round GET and the colour swap: the live badge stays after the edit.
  test("each game carries its broadcast game (null when none)", async () => {
    swiss();
    world.seed("broadcastSource", [{ id: "bs1", tournamentId: "t1", url: "https://example.org/feed", kind: "PGN_URL" }]);
    world.seed("broadcastGame", [{ id: "bg1", sourceId: "bs1", roundId: "r1", pairingId: "pr1", status: "LIVE", pgn: "", currentFen: "" }]);
    const res = await patch({ updates: [{ pairingId: "pr2", whitePlayerId: "p4", blackPlayerId: "p3", boardNumber: 2 }] });
    expect(res.status).toBe(200);
    const pairings = (res.body as { pairings: { id: string; broadcastGame?: unknown }[] }).pairings;
    expect(pairings.find((p) => p.id === "pr1")!.broadcastGame).toEqual({ id: "bg1", status: "LIVE" });
    expect(pairings.find((p) => p.id === "pr2")!.broadcastGame).toBeNull();
  });
});

describe("WAM: a game across groups", () => {
  function wam() {
    seedTournament("WAM");
    seedPlayers(6, { groups: { p1: "A", p2: "A", p3: "A", p4: "B", p5: "B", p6: "B" } });
    seedRound({ games: [["pr1", 1, "p1", "p2"], ["pr2", 2, "p4", "p5"], ["pr3", 3, "p3", null], ["pr4", 4, "p6", null]] });
  }

  test("without the acknowledgement: 409 WAM_CROSS_GROUP_GAME, nothing written", async () => {
    wam();
    const res = await patch({ deletions: ["pr3", "pr4"], additions: [{ whitePlayerId: "p3", blackPlayerId: "p6", boardNumber: 3 }] });
    expect(res.status).toBe(409);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("acknowledged: written, BLOCK_OVERRIDDEN after the pairing writes", async () => {
    wam();
    const res = await patch({
      deletions: ["pr3", "pr4"],
      additions: [{ whitePlayerId: "p3", blackPlayerId: "p6", boardNumber: 3 }],
      acknowledge: ["WAM_CROSS_GROUP_GAME"],
    });
    expect(res.status).toBe(200);
    expect(auditsOf(res.log, "BLOCK_OVERRIDDEN")[0].args.meta).toMatchObject({ block: "WAM_CROSS_GROUP_GAME", count: 1 });
    expect(res).toMatchSnapshot();
  });

  test("games within a group: no block", async () => {
    wam();
    const res = await patch({ updates: [{ pairingId: "pr1", whitePlayerId: "p3", blackPlayerId: "p2", boardNumber: 1 }, { pairingId: "pr3", whitePlayerId: "p1", blackPlayerId: null, boardNumber: 3 }] });
    expect(res.status).toBe(200);
    expect(auditsOf(res.log, "BLOCK_OVERRIDDEN")).toEqual([]);
    expect(res).toMatchSnapshot();
  });
});

describe("KNOCKOUT: bracket slots", () => {
  function ko(opts: { games: GameSpec[]; gamesPerMatch?: number; status?: string; isManual?: boolean }) {
    seedTournament("KNOCKOUT", { koGamesPerMatch: opts.gamesPerMatch ?? 1 });
    seedPlayers(8);
    seedRound({ koBracketType: "WINNER", status: opts.status, games: opts.games });
    if (opts.isManual) for (const p of world.rows("pairing")) p.isManual = true;
  }

  test("a round made by hand: slots follow the board order, untouched rows whose slot moved rewritten", async () => {
    ko({
      isManual: true,
      games: [
        ["k1", 1, "p1", "p8", undefined, { slot: 1, game: 1 }],
        ["k2", 2, "p2", "p7", undefined, { slot: 2, game: 1 }],
        ["k3", 3, "p3", "p6", undefined, { slot: 3, game: 1 }],
      ],
    });
    const res = await patch({
      deletions: ["k1"],
      additions: [{ whitePlayerId: "p1", blackPlayerId: "p8", boardNumber: 4 }],
    });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("an automatic round edited by hand keeps the slots of untouched rows", async () => {
    ko({
      games: [
        ["k1", 1, "p1", "p8", undefined, { slot: 1, game: 1 }],
        ["k2", 2, "p2", "p7", undefined, { slot: 2, game: 1 }],
      ],
    });
    const res = await patch({ updates: [{ pairingId: "k2", whitePlayerId: "p7", blackPlayerId: "p2", boardNumber: 2 }] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("a multi-game match: duplicates of the two players are allowed, the games share a slot", async () => {
    ko({
      gamesPerMatch: 2,
      isManual: true,
      games: [["k1", 1, "p1", "p8", undefined, { slot: 1, game: 1 }]],
    });
    const res = await patch({ additions: [{ whitePlayerId: "p8", blackPlayerId: "p1", boardNumber: 2 }] });
    expect(res.status).toBe(200);
    expect(res).toMatchSnapshot();
  });

  test("koPlayerInTwoMatches: 400 before anything is written", async () => {
    ko({ games: [["k1", 1, "p1", "p8", undefined, { slot: 1, game: 1 }]] });
    const res = await patch({ additions: [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 2 }] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  test("koTooManyGames: 400 before anything is written", async () => {
    ko({ games: [["k1", 1, "p1", "p8", undefined, { slot: 1, game: 1 }]] });
    const res = await patch({ additions: [{ whitePlayerId: "p8", blackPlayerId: "p1", boardNumber: 2 }] });
    expect(res.status).toBe(400);
    expect(nothingWritten(res.log)).toBe(true);
    expect(res).toMatchSnapshot();
  });

  describe("a tiebreak sub-round: games stay in their parent match", () => {
    function tiebreak() {
      seedTournament("KNOCKOUT", { koGamesPerMatch: 2 });
      seedPlayers(8);
      seedRound({
        roundNumber: 1,
        koBracketType: "WINNER",
        status: "COMPLETED",
        games: [
          ["c1", 1, "p1", "p8", "DRAW", { slot: 1, game: 1 }],
          ["c2", 2, "p8", "p1", "DRAW", { slot: 1, game: 2 }],
          ["c3", 3, "p2", "p7", "WHITE_WIN", { slot: 2, game: 1 }],
          ["c4", 4, "p7", "p2", "DRAW", { slot: 2, game: 2 }],
        ],
      });
      seedRound({
        roundNumber: 2,
        koBracketType: "WINNER",
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 1,
        games: [["t1g1", 1, "p1", "p8", undefined, { slot: 1, game: 1 }]],
      });
    }

    test("a game between the players of a parent match takes that match's slot", async () => {
      tiebreak();
      const res = await patch({ additions: [{ whitePlayerId: "p8", blackPlayerId: "p1", boardNumber: 2 }] }, { roundNumber: "2" });
      expect(res.status).toBe(200);
      expect(res).toMatchSnapshot();
    });

    test("koTiebreakPairNotInMatch: a pair that did not meet in the parent round", async () => {
      tiebreak();
      const res = await patch({ additions: [{ whitePlayerId: "p3", blackPlayerId: "p4", boardNumber: 2 }] }, { roundNumber: "2" });
      expect(res.status).toBe(400);
      expect(nothingWritten(res.log)).toBe(true);
      expect(res).toMatchSnapshot();
    });
  });

  test("an IN_PROGRESS bracket round: the status by the bracket rule (decided match → COMPLETED)", async () => {
    ko({
      status: "IN_PROGRESS",
      games: [
        ["k1", 1, "p1", "p8", "WHITE_WIN", { slot: 1, game: 1 }],
        ["k2", 2, "p2", "p7", undefined, { slot: 2, game: 1 }],
      ],
    });
    const res = await patch({ deletions: ["k2"], additions: [{ whitePlayerId: "p2", blackPlayerId: null, boardNumber: 2 }] });
    expect(res.status).toBe(200);
    expect(world.get("round", "r1")!.status).toBe("COMPLETED");
    expect(res).toMatchSnapshot();
  });
});
