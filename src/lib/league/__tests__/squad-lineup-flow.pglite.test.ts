/**
 * Squad lists and lineups (docs/plans/team-leagues.md, Phase 4) on a real
 * Prisma client over PGlite (every migration applied, a throwaway data
 * directory), through the routes:
 * - the squad list: entries per club, approval, rank order, the late entry
 *   after the deadline (an explained block accepted);
 * - a division in league mode generates its schedule without boards; a team
 *   round robin outside league mode still seats its members (unchanged);
 * - one side's lineup writes no boards; the second builds them from both
 *   lineups (materialising the squad entries as players of the division);
 * - a rule breach is an explained block (409) the director accepts, stored
 *   on the lineup; a player on two boards is refused for good (class ii);
 * - a board with a result locks the lineup (LINEUP_AFTER_RESULT);
 * - the backup carries the lineup (players by starting rank) and its
 *   restore writes it back;
 * - the push re-check reports a cross-team breach (same match day in
 *   another division) without refusing.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-lineups-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: { user: { id: "", role: "ADMIN", email: "d@league.test", name: "Director" } }, permission: "OWNER" }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/auth-helpers", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth-helpers")>()),
  requireTournamentAccess: vi.fn(async () => ({ ...actor, tournament: {} })),
  requireTournamentReadAccess: vi.fn(async () => ({ ...actor, access: "FULL" })),
  requireConfigPermission: vi.fn(async () => null),
  requireEventAccess: vi.fn(async () => ({ ...actor, event: {} })),
}));
vi.mock("@/lib/backup", async (orig) => ({
  ...(await orig<typeof import("@/lib/backup")>()),
  createAutoBackup: vi.fn(async () => undefined),
}));
vi.mock("@/lib/pairing/round-generation/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/pairing/round-generation/notify")>()),
  fireRoundPublished: vi.fn(),
  fireRoundPublishedForList: vi.fn(),
  fireRoundPublishedEmail: vi.fn(),
}));

const { db } = await import("@/lib/db");
const squadsRoute = await import("@/app/api/league/seasons/[id]/squads/route");
const squadEntryRoute = await import("@/app/api/league/seasons/[id]/squads/[entryId]/route");
const squadOrderRoute = await import("@/app/api/league/seasons/[id]/squads/order/route");
const squadSettingsRoute = await import("@/app/api/league/seasons/[id]/squad-settings/route");
const participationRoute = await import("@/app/api/tournaments/[id]/teams/[teamId]/participation/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const lineupsRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/route");
const lineupSideRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/[side]/route");
const { buildBackupJson } = await import("@/lib/backup");
const { recheckPushedLineups } = await import("@/lib/league/lineup-recheck");
const { restoreTournamentFromBackup } = await import("@/lib/backup-restore");
const { backupSchema } = await import("@/lib/validations/backup");

/** Each lineup of the division as side → the names of its players by board (checked against the Player rows). */
async function lineupNames() {
  const rows = await db.matchLineup.findMany({ where: { tournamentId: divisionId }, orderBy: { side: "asc" } });
  const out: Record<string, string[]> = {};
  for (const l of rows) {
    const list = l.entries as { board: number; playerId: string }[];
    const players = await db.player.findMany({ where: { id: { in: list.map((e) => e.playerId) } } });
    out[l.side] = list.map((e) => `${e.board}:${players.find((p) => p.id === e.playerId)?.name ?? "?"}`);
  }
  return out;
}

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown, query = "") =>
  new Request(`http://localhost/x${query}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => (res.status === 204 ? null : res.json());

let ownerId = "";
let seasonId = "";
let divisionId = "";
let plainId = "";
let clubA = "";
let clubB = "";
let teamA = "";
let teamB = "";
const entries: Record<string, string> = {};

async function addEntry(clubId: string, name: string, extra: object = {}, query = "") {
  const res = await squadsRoute.POST(req("POST", { leagueClubId: clubId, name, approve: true, teamNumber: 1, ...extra }, query), { params: Promise.resolve({ id: seasonId }) });
  return res;
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "d@league.test", name: "Director", role: "ADMIN" } });
  ownerId = owner.id;
  actor.session.user.id = owner.id;
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-p4", createdById: owner.id, kind: "LEAGUE_SEASON" } })).id;
  divisionId = (
    await db.tournament.create({
      data: { name: "Division", publicSlug: "division-p4", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: owner.id, eventId: seasonId, leagueLineups: true },
    })
  ).id;
  clubA = (await db.leagueClub.create({ data: { name: "Club A", createdById: owner.id } })).id;
  clubB = (await db.leagueClub.create({ data: { name: "Club B", createdById: owner.id } })).id;
  teamA = (await db.team.create({ data: { tournamentId: divisionId, name: "Club A", startingRank: 1, leagueClubId: clubA, clubTeamNumber: 1 } })).id;
  teamB = (await db.team.create({ data: { tournamentId: divisionId, name: "Club B", startingRank: 2, leagueClubId: clubB, clubTeamNumber: 1 } })).id;
  // A team of no club: no squad list (only its own players could be seated).
  await db.team.create({ data: { tournamentId: divisionId, name: "Clubless", startingRank: 3 } });

  // A team round robin outside league mode, with members: unchanged behaviour.
  plainId = (await db.tournament.create({ data: { name: "Plain", publicSlug: "plain-p4", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: owner.id } })).id;
  let rank = 1;
  for (const name of ["P1", "P2", "P3"]) {
    const team = await db.team.create({ data: { tournamentId: plainId, name, startingRank: rank } });
    for (let b = 1; b <= 2; b++) {
      const p = await db.player.create({ data: { tournamentId: plainId, name: `${name}-${b}`, startingRank: rank * 10 + b } });
      await db.teamMember.create({ data: { teamId: team.id, playerId: p.id, boardNumber: b } });
    }
    rank++;
  }
}, 120_000);

describe("squad lists", () => {
  test("entries per club in rank order, approved at once", async () => {
    for (const [club, names] of [
      [clubA, ["A1", "A2", "A3"]],
      [clubB, ["B1", "B2"]],
    ] as const) {
      for (const name of names) {
        const res = await addEntry(club, name);
        expect(res.status).toBe(201);
        entries[name] = (await json(res)).id;
      }
    }
    const res = await squadsRoute.GET(req("GET"), { params: Promise.resolve({ id: seasonId }) });
    const body = await json(res);
    expect(body.clubs.map((c: { name: string }) => c.name)).toEqual(["Club A", "Club B"]);
    const a = body.entries.filter((e: { leagueClubId: string }) => e.leagueClubId === clubA);
    expect(a.map((e: { name: string; rank: number; status: string }) => [e.name, e.rank, e.status])).toEqual([
      ["A1", 1, "APPROVED"],
      ["A2", 2, "APPROVED"],
      ["A3", 3, "APPROVED"],
    ]);
  });

  test("the rank order is rewritten; a list that is not the club's whole list is refused", async () => {
    const params = { params: Promise.resolve({ id: seasonId }) };
    expect((await squadOrderRoute.PUT(req("PUT", { leagueClubId: clubA, entryIds: [entries.A1, entries.A2] }), params)).status).toBe(400);
    expect((await squadOrderRoute.PUT(req("PUT", { leagueClubId: clubA, entryIds: [entries.A2, entries.A1, entries.A3] }), params)).status).toBe(200);
    expect((await squadOrderRoute.PUT(req("PUT", { leagueClubId: clubA, entryIds: [entries.A1, entries.A2, entries.A3] }), params)).status).toBe(200);
    const ranks = await db.squadEntry.findMany({ where: { leagueClubId: clubA }, orderBy: { rank: "asc" }, select: { name: true } });
    expect(ranks.map((r) => r.name)).toEqual(["A1", "A2", "A3"]);
  });

  test("after the deadline an entry is a late entry: an explained block, accepted", async () => {
    const params = { params: Promise.resolve({ id: seasonId }) };
    expect((await squadSettingsRoute.PUT(req("PUT", { squadDeadline: "2020-01-01" }), params)).status).toBe(200);
    const refused = await addEntry(clubB, "B3");
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe("SQUAD_AFTER_DEADLINE");
    const accepted = await addEntry(clubB, "B3", { acknowledge: ["SQUAD_AFTER_DEADLINE"] });
    expect(accepted.status).toBe(201);
    entries.B3 = (await json(accepted)).id;
    expect((await db.squadEntry.findUniqueOrThrow({ where: { id: entries.B3 } })).lateEntry).toBe(true);
    expect((await squadSettingsRoute.PUT(req("PUT", { squadDeadline: null }), params)).status).toBe(200);
  });

  test("an entry's approval is stamped; pending again clears the stamp", async () => {
    const params = { params: Promise.resolve({ id: seasonId, entryId: entries.B3 }) };
    expect((await squadEntryRoute.PATCH(req("PATCH", { status: "PENDING" }), params)).status).toBe(200);
    expect(await db.squadEntry.findUniqueOrThrow({ where: { id: entries.B3 }, select: { approvedAt: true, approvedById: true } })).toEqual({ approvedAt: null, approvedById: null });
    expect((await squadEntryRoute.PATCH(req("PATCH", { status: "APPROVED" }), params)).status).toBe(200);
    expect((await db.squadEntry.findUniqueOrThrow({ where: { id: entries.B3 } })).approvedById).toBe(ownerId);
  });

  test("participation confirmation of a team", async () => {
    const res = await participationRoute.PUT(req("PUT", { confirmed: true }), { params: Promise.resolve({ id: divisionId, teamId: teamA }) });
    expect(res.status).toBe(200);
    expect((await db.team.findUniqueOrThrow({ where: { id: teamA } })).participationConfirmedAt).not.toBeNull();
  });
});

let matchId = "";

describe("generation", () => {
  test("league mode: the schedule's matches have no boards yet", async () => {
    const res = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id: divisionId }) });
    expect(res.status).toBeLessThan(300);
    const matches = await db.teamPairing.findMany({ where: { round: { tournamentId: divisionId } }, include: { boardPairings: true } });
    expect(matches).toHaveLength(6); // 3 rounds: one match and one bye each
    expect(matches.every((m) => m.boardPairings.length === 0)).toBe(true);
    const played = matches.filter((m) => m.awayTeamId !== null);
    expect(played.every((m) => m.homeScore === 0 && m.awayScore === 0)).toBe(true);
    // A bye scores its full board points without rows.
    expect(matches.filter((m) => m.awayTeamId === null).every((m) => m.homeScore === 2)).toBe(true);
    matchId = played.find((m) => [m.homeTeamId, m.awayTeamId].sort().join() === [teamA, teamB].sort().join())!.id;
  });

  test("outside league mode the members are seated as before", async () => {
    const res = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id: plainId }) });
    expect(res.status).toBeLessThan(300);
    const boards = await db.boardPairing.findMany({ where: { teamPairing: { round: { tournamentId: plainId }, awayTeamId: { not: null } } } });
    expect(boards).toHaveLength(6);
    expect(boards.every((b) => b.whitePlayerId !== null && b.blackPlayerId !== null)).toBe(true);
  });
});

describe("lineups", () => {
  const params = (side: string) => ({ params: Promise.resolve({ id: divisionId, matchId, side }) });
  const homeSide = async () => {
    const m = await db.teamPairing.findUniqueOrThrow({ where: { id: matchId } });
    return m.homeTeamId === teamA ? { a: "home", b: "away" } : { a: "away", b: "home" };
  };

  test("the GET lists both squads and no lineup", async () => {
    const res = await lineupsRoute.GET(req("GET"), { params: Promise.resolve({ id: divisionId, matchId }) });
    const body = await json(res);
    expect(body.boardCount).toBe(2);
    expect(body.boardsBuilt).toBe(false);
    expect(body.crossTeamScope).toBe("season");
    const { a } = await homeSide();
    expect(body[a].squad.map((e: { name: string }) => e.name)).toEqual(["A1", "A2", "A3"]);
    expect(body[a].lineup).toBeNull();
  });

  test("one side's lineup writes no boards", async () => {
    const { a } = await homeSide();
    const res = await lineupSideRoute.PUT(req("PUT", { entries: [{ board: 1, squadEntryId: entries.A1 }, { board: 2, squadEntryId: entries.A2 }] }), params(a));
    expect(res.status).toBe(200);
    expect((await json(res)).boardsBuilt).toBe(false);
    expect(await db.boardPairing.count({ where: { teamPairingId: matchId } })).toBe(0);
    expect(await db.player.count({ where: { tournamentId: divisionId, squadEntryId: { in: [entries.A1, entries.A2] } } })).toBe(2);
  });

  test("a player on two boards is refused for good: by the schema, and as the same person (class ii)", async () => {
    const { a, b } = await homeSide();
    const twice = await lineupSideRoute.PUT(
      req("PUT", { entries: [{ board: 1, squadEntryId: entries.B1 }, { board: 2, squadEntryId: entries.B1 }] }),
      params(b),
    );
    expect(twice.status).toBe(400);
    // A1's entry and the player materialised from it are one person.
    const a1 = await db.player.findFirstOrThrow({ where: { tournamentId: divisionId, squadEntryId: entries.A1 } });
    const res = await lineupSideRoute.PUT(
      req("PUT", { entries: [{ board: 1, squadEntryId: entries.A1 }, { board: 2, playerId: a1.id }], acknowledge: ["LINEUP_DUPLICATE_PLAYER"] }),
      params(a),
    );
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.code).toBe("LINEUP_DUPLICATE_PLAYER");
    expect(body.block.overridable).toBe(false);
  });

  test("a breach is an explained block; accepted, the second lineup builds the boards", async () => {
    const { a, b } = await homeSide();
    const order = { entries: [{ board: 1, squadEntryId: entries.B2 }, { board: 2, squadEntryId: entries.B1 }] };
    const refused = await lineupSideRoute.PUT(req("PUT", order), params(b));
    expect(refused.status).toBe(409);
    const refusal = await json(refused);
    expect(refusal.code).toBe("LINEUP_BOARD_ORDER");
    const res = await lineupSideRoute.PUT(req("PUT", { ...order, acknowledge: ["LINEUP_BOARD_ORDER"] }), params(b));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.boardsBuilt).toBe(true);
    expect(body[b].lineup.acceptedRules).toEqual(["LINEUP_BOARD_ORDER"].map(() => "boardOrder"));
    const boards = await db.boardPairing.findMany({
      where: { teamPairingId: matchId },
      orderBy: { boardNumber: "asc" },
      include: { whitePlayer: { select: { name: true } }, blackPlayer: { select: { name: true } } },
    });
    const names = boards.map((x) => [x.whitePlayer?.name, x.blackPlayer?.name].sort());
    expect(names).toEqual([
      ["A1", "B2"],
      ["A2", "B1"],
    ]);
    expect(a).not.toBe(b);
  });

  test("a board with a result locks the lineups", async () => {
    const { a } = await homeSide();
    const board = await db.boardPairing.findFirstOrThrow({ where: { teamPairingId: matchId, boardNumber: 1 } });
    await db.boardPairing.update({ where: { id: board.id }, data: { result: "WHITE_WIN" } });
    const res = await lineupSideRoute.PUT(req("PUT", { entries: [{ board: 1, squadEntryId: entries.A2 }] }), params(a));
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("LINEUP_AFTER_RESULT");
    await db.boardPairing.update({ where: { id: board.id }, data: { result: "NOT_PLAYED" } });
  });

  test("a fielded squad entry cannot be deleted (end its validity instead)", async () => {
    const res = await squadEntryRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: seasonId, entryId: entries.A3 }) });
    expect(res.status).toBe(204);
    const board = await db.boardPairing.findFirstOrThrow({ where: { teamPairingId: matchId, boardNumber: 1 } });
    await db.boardPairing.update({ where: { id: board.id }, data: { result: "WHITE_WIN" } });
    const fielded = await squadEntryRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: seasonId, entryId: entries.A1 }) });
    expect(fielded.status).toBe(409);
    expect((await json(fielded)).code).toBe("SQUAD_ENTRY_FIELDED");
    await db.boardPairing.update({ where: { id: board.id }, data: { result: "NOT_PLAYED" } });
  });
});

test("a lineup block carries its ICU arguments to the legacy error and the reason", async () => {
  const { lineupBlocks } = await import("@/lib/league/lineup-apply");
  const [block] = lineupBlocks([{ rule: "boardOrder", side: "home", board: 2 }], { teamName: "Club B", names: new Map() });
  expect(block.code).toBe("LINEUP_BOARD_ORDER");
  expect(block.error).toEqual({ ns: "leagueApi", key: "lineupRuleViolated", params: { team: "Club B", boards: "2" } });
  expect(block.params).toMatchObject({ team: "Club B", boards: "2", players: "–" });
});

describe("backup and re-check", () => {
  test("the backup carries both lineups, players by starting rank; the restore writes them back", async () => {
    const backup = await buildBackupJson(divisionId);
    const shape = backup as unknown as {
      rounds: { teamPairings: { lineups?: { side: string; entries: { board: number; playerRank: number | null }[] }[] }[] }[];
    };
    const lineups = shape.rounds.flatMap((r) => r.teamPairings.flatMap((tp) => tp.lineups ?? []));
    expect(lineups.map((l) => l.side).sort()).toEqual(["AWAY", "HOME"]);
    for (const l of lineups) expect(l.entries.every((e) => typeof e.playerRank === "number")).toBe(true);

    const before = await lineupNames();
    expect(Object.values(before).flat().sort()).toEqual(["1:A1", "1:B2", "2:A2", "2:B1"]);
    await restoreTournamentFromBackup(db, divisionId, backupSchema.parse(backup) as never, { sameTournament: true });
    expect(await lineupNames()).toEqual(before);
    const match = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId: divisionId }, lineups: { some: {} } } });
    matchId = match.id;
  });

  test("a cross-team breach found after a push is a notice, not a refusal", async () => {
    // Club A's second team plays another division the same league day; A1 is in its lineup too.
    const other = await db.tournament.create({
      data: { name: "Division 2", publicSlug: "division-2-p4", type: "RR_TEAM", rounds: 1, boardCount: 2, createdById: ownerId, eventId: seasonId, leagueLineups: true },
    });
    const a2 = await db.team.create({ data: { tournamentId: other.id, name: "Club A II", startingRank: 1, leagueClubId: clubA, clubTeamNumber: 2 } });
    const c = await db.team.create({ data: { tournamentId: other.id, name: "Club C", startingRank: 2 } });
    const round = await db.round.create({ data: { tournamentId: other.id, roundNumber: 1, status: "PAIRED" } });
    const day = new Date("2026-10-11T12:00:00Z");
    const tp = await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 1, homeTeamId: a2.id, awayTeamId: c.id, scheduledAt: day } });
    await db.matchLineup.create({
      data: { tournamentId: other.id, teamPairingId: tp.id, side: "HOME", entries: [{ board: 1, playerId: null, squadEntryId: entries.A1, name: "A1", rank: 1, teamNumber: null, isGuest: false }] },
    });
    await db.teamPairing.update({ where: { id: matchId }, data: { scheduledAt: day } });

    const notices = await recheckPushedLineups(db, divisionId, { matchIds: [matchId], since: null });
    expect(notices.map((n) => n.code)).toEqual(["LINEUP_SAME_DAY"]);
    // A push that did not change the lineup (and no squad change since) reports nothing again.
    expect(await recheckPushedLineups(db, divisionId, { matchIds: [], since: new Date() })).toEqual([]);
  });
});
