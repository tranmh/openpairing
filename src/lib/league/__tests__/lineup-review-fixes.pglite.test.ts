/**
 * The Phase 4 review fixes of the team leagues (docs/plans/team-leagues.md,
 * "Phase 4 review fixes") on a real Prisma client over PGlite, through the
 * routes, with four teams (two matches a round, only some with lineups):
 * - M1: a match without its two lineups keeps the round open; result entry
 *   does not complete it, the next round is not generated, force-complete
 *   names the match in an explained block and, accepted, scores it 0–0 as a
 *   double no-show (both teams lose by forfeit);
 * - M3: the team pairing editor keeps a match's lineups when it keeps its
 *   teams (sides follow the teams on a swap) and drops them otherwise;
 * - m2 / m3: the classic board edit and a tiebreak round's lineup are refused;
 *   a tiebreak round is seated from the tied match's lineups;
 * - m4: materialisation by identity, one team per division, withdrawn
 *   players and teams;
 * - m5: a player a lineup names cannot be deleted;
 * - m6: no sort / unrated refusal in league mode (team round robin and Swiss);
 * - m7: a test copy carries the lineups and the squads; fill-random keeps a
 *   round with a boardless match open;
 * - m8: the post-push re-check reports a squad change made online;
 * - M2: the lineup read carries no contact data (read-only access too), the
 *   backup's snapshot neither, and a whole-row Team read has no snapshot.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** The pairing engine binary (gitignored, `npm run install-bbp`): Swiss generation is skipped without it. */
const haveBbp = existsSync(process.env.BBP_PAIRINGS_PATH || path.join(process.cwd(), "bin", "bbpPairings"));

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-review-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({
  session: { user: { id: "", role: "ADMIN", email: "d@review.test", name: "Director" } },
  permission: "OWNER",
  access: "FULL" as string,
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/auth-helpers", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth-helpers")>()),
  requireTournamentAccess: vi.fn(async () => ({ session: actor.session, permission: actor.permission, tournament: {} })),
  requireTournamentReadAccess: vi.fn(async () => ({ session: actor.session, tournament: {}, access: actor.access })),
  requireConfigPermission: vi.fn(async () => null),
  requireEventAccess: vi.fn(async () => ({ session: actor.session, permission: actor.permission, event: {} })),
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
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const teamPairingsRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/team-pairings/route");
const fillRandomRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/fill-random/route");
const copyRoute = await import("@/app/api/tournaments/[id]/copy/route");
const playerRoute = await import("@/app/api/tournaments/[id]/players/[playerId]/route");
const playersRoute = await import("@/app/api/tournaments/[id]/players/route");
const lineupsRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/route");
const lineupSideRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/[side]/route");
const { buildBackupJson } = await import("@/lib/backup");
const { refreshSquadSnapshots } = await import("@/lib/league/squad-store");
const { fillMaterialisedPlayers, recheckPushedLineups } = await import("@/lib/league/lineup-recheck");
const { loadFieldedLineups } = await import("@/lib/league/lineup-load");
const { calculateTeamStandings } = await import("@/lib/tiebreak/team-calculator");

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
const clubs: Record<string, string> = {};
const teams: Record<string, string> = {};
const entries: Record<string, string> = {};

async function addEntry(clubId: string, name: string, extra: object = {}) {
  const res = await squadsRoute.POST(req("POST", { leagueClubId: clubId, name, approve: true, teamNumber: 1, ...extra }), { params: Promise.resolve({ id: seasonId }) });
  return res;
}

/** Submit a side's lineup (squad entries by name, boards 1..n). */
async function submit(tournamentId: string, matchId: string, side: "home" | "away", names: string[], acknowledge?: string[]) {
  return lineupSideRoute.PUT(
    req("PUT", { entries: names.map((n, i) => ({ board: i + 1, squadEntryId: entries[n] })), ...(acknowledge ? { acknowledge } : {}) }),
    { params: Promise.resolve({ id: tournamentId, matchId, side }) },
  );
}

/** The club letter of a team id. */
const clubOf = (teamId: string | null) => Object.entries(teams).find(([, id]) => id === teamId)?.[0] ?? "?";
const lineupOf = (letter: string) => [`${letter}1`, `${letter}2`];

async function roundMatches(tournamentId: string, roundNumber: number) {
  return db.teamPairing.findMany({
    where: { round: { tournamentId, roundNumber }, awayTeamId: { not: null } },
    include: { boardPairings: true, lineups: true },
    orderBy: { matchNumber: "asc" },
  });
}

/** Both lineups of a match, each side its own club's first two entries. */
async function fullLineups(tournamentId: string, m: { id: string; homeTeamId: string; awayTeamId: string | null }) {
  expect((await submit(tournamentId, m.id, "home", lineupOf(clubOf(m.homeTeamId)))).status).toBe(200);
  expect((await submit(tournamentId, m.id, "away", lineupOf(clubOf(m.awayTeamId)))).status).toBe(200);
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "d@review.test", name: "Director", role: "ADMIN" } });
  ownerId = owner.id;
  actor.session.user.id = owner.id;
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-review", createdById: owner.id, kind: "LEAGUE_SEASON" } })).id;
  // Starting ranks against the alphabet (m6: no sort warning in league mode).
  divisionId = (
    await db.tournament.create({
      data: { name: "Division", publicSlug: "division-review", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: owner.id, eventId: seasonId, leagueLineups: true },
    })
  ).id;
  let rank = 1;
  for (const letter of ["D", "C", "B", "A"]) {
    clubs[letter] = (await db.leagueClub.create({ data: { name: `Club ${letter}`, createdById: owner.id } })).id;
    teams[letter] = (
      await db.team.create({ data: { tournamentId: divisionId, name: `Club ${letter}`, startingRank: rank++, leagueClubId: clubs[letter], clubTeamNumber: 1 } })
    ).id;
  }
  for (const letter of ["A", "B", "C", "D"]) {
    for (let i = 1; i <= 3; i++) {
      const name = `${letter}${i}`;
      const res = await addEntry(clubs[letter], name, {
        email: `${name.toLowerCase()}@club.test`,
        birthDate: "1990-05-0" + i,
        fideId: `${letter.charCodeAt(0)}00${i}`,
        sex: "M",
        federation: "GER",
      });
      expect(res.status).toBe(201);
      entries[name] = (await json(res)).id;
    }
  }
}, 120_000);

describe("m10: one person, one place on a club's list", () => {
  test("the same person twice on one club's list is refused", async () => {
    const res = await addEntry(clubs.A, "A1 again", { fideId: `${"A".charCodeAt(0)}001` });
    expect(res.status).toBe(400);
    expect((await json(res)).code).toBe("squadPersonOnList");
  });
});

describe("m6: generation in league mode", () => {
  test("a team round robin generates without the sort warning (teams unrated, ranks against the alphabet)", async () => {
    const res = await roundsRoute.POST(req("POST", {}), { params: Promise.resolve({ id: divisionId }) });
    expect(res.status).toBeLessThan(300);
    const matches = await roundMatches(divisionId, 1);
    expect(matches).toHaveLength(2);
    expect(matches.every((m) => m.boardPairings.length === 0)).toBe(true);
  });

  test.skipIf(!haveBbp)("a team Swiss generates round 1 without the unrated refusal", async () => {
    const swiss = await db.tournament.create({
      data: { name: "Swiss", publicSlug: "swiss-review", type: "SWISS_TEAM", rounds: 3, boardCount: 2, createdById: ownerId, eventId: seasonId, leagueLineups: true },
    });
    for (const [i, letter] of ["A", "B", "C", "D"].entries()) {
      await db.team.create({ data: { tournamentId: swiss.id, name: `Swiss ${letter}`, startingRank: i + 1 } });
    }
    const res = await roundsRoute.POST(req("POST", {}), { params: Promise.resolve({ id: swiss.id }) });
    expect(res.status).toBeLessThan(300);
    expect(await db.teamPairing.count({ where: { round: { tournamentId: swiss.id }, awayTeamId: { not: null } } })).toBe(2);
  });
});

describe("M1: a match without its two lineups keeps the round open", () => {
  test("result entry completes no round while a match awaits its lineups", async () => {
    const [first, second] = await roundMatches(divisionId, 1);
    await fullLineups(divisionId, first);
    // The second match: one side only.
    expect((await submit(divisionId, second.id, "home", lineupOf(clubOf(second.homeTeamId)))).status).toBe(200);
    const boards = await db.boardPairing.findMany({ where: { teamPairingId: first.id }, orderBy: { boardNumber: "asc" } });
    expect(boards).toHaveLength(2);
    const res = await roundRoute.PATCH(
      req("PATCH", { boardResults: boards.map((b) => ({ boardPairingId: b.id, result: "WHITE_WIN" })) }),
      { params: Promise.resolve({ id: divisionId, roundNumber: "1" }) },
    );
    expect(res.status).toBe(200);
    const round = await db.round.findFirstOrThrow({ where: { tournamentId: divisionId, roundNumber: 1 } });
    expect(round.status).not.toBe("COMPLETED");
  });

  // A team round robin writes its whole schedule at once (every round PAIRED):
  // the next round of a Swiss is held by the round status (PREVIOUS_ROUND_INCOMPLETE).
  test("the round is the incomplete one generation reads", async () => {
    const open = await db.round.findFirst({ where: { tournamentId: divisionId, status: { notIn: ["COMPLETED", "PENDING"] } }, orderBy: { roundNumber: "asc" } });
    expect(open?.roundNumber).toBe(1);
  });

  test("force-complete names the match in an explained block; accepted, it is a double no-show", async () => {
    const [, second] = await roundMatches(divisionId, 1);
    const params = { params: Promise.resolve({ id: divisionId, roundNumber: "1" }) };
    const refused = await roundRoute.PATCH(req("PATCH", { action: "forceComplete" }), params);
    expect(refused.status).toBe(409);
    const body = await json(refused);
    expect(body.code).toBe("FORCE_COMPLETE_MISSING_LINEUPS");
    expect(body.block.ack).toBe("FORCE_COMPLETE_MISSING_LINEUPS");

    const res = await roundRoute.PATCH(req("PATCH", { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_MISSING_LINEUPS"] }), params);
    expect(res.status).toBe(200);
    const round = await db.round.findFirstOrThrow({ where: { tournamentId: divisionId, roundNumber: 1 } });
    expect(round.status).toBe("COMPLETED");
    // The accepted block is on record with the match it named.
    const audit = await db.tournamentAuditEvent.findMany({ where: { tournamentId: divisionId } });
    expect(JSON.stringify(audit)).toContain(second.id);
    const forced = await db.teamPairing.findUniqueOrThrow({ where: { id: second.id }, include: { boardPairings: true } });
    expect(forced.boardPairings).toHaveLength(0);
    expect([forced.homeScore, forced.awayScore]).toEqual([0, 0]);

    // Both teams of the forced match lose it (no match point); the first match was drawn.
    const standings = await calculateTeamStandings(divisionId);
    const points = Object.fromEntries(standings.rows.map((s) => [clubOf(s.teamId), s.matchPoints]));
    expect(points[clubOf(second.homeTeamId)]).toBe(0);
    expect(points[clubOf(second.awayTeamId)]).toBe(0);
    // The first match: White won both boards, colours alternate — a 1–1 draw.
    expect(Object.values(points).sort()).toEqual([0, 0, 1, 1]);
  });
});

describe("M3: the team pairing editor and the lineups", () => {
  test("a match that keeps its teams keeps its lineups (sides follow a swap); other teams drop them", async () => {
    // Round 2 of the schedule (written with round 1).
    const [first, second] = await roundMatches(divisionId, 2);
    await fullLineups(divisionId, first);
    const homeLetter = clubOf(first.homeTeamId);
    const params = { params: Promise.resolve({ id: divisionId, roundNumber: "2" }) };

    // Swap home and away of the first match; the second stays.
    const swap = await teamPairingsRoute.PATCH(
      req("PATCH", {
        updates: [
          { teamPairingId: first.id, homeTeamId: first.awayTeamId, awayTeamId: first.homeTeamId },
          { teamPairingId: second.id, homeTeamId: second.homeTeamId, awayTeamId: second.awayTeamId },
        ],
      }),
      params,
    );
    expect(swap.status).toBe(200);
    const swapped = await db.teamPairing.findUniqueOrThrow({ where: { id: first.id }, include: { lineups: true, boardPairings: true } });
    expect(swapped.homeTeamId).toBe(first.awayTeamId);
    const awayLineup = swapped.lineups.find((l) => l.side === "AWAY")!;
    // The old home team's lineup is now the away side's.
    expect((awayLineup.entries as { name: string }[]).map((e) => e.name)).toEqual(lineupOf(homeLetter));
    expect(swapped.boardPairings).toHaveLength(2);

    // Other teams: the two matches exchange opponents.
    const other = await teamPairingsRoute.PATCH(
      req("PATCH", {
        updates: [
          { teamPairingId: first.id, homeTeamId: swapped.homeTeamId, awayTeamId: second.homeTeamId },
          { teamPairingId: second.id, homeTeamId: swapped.awayTeamId, awayTeamId: second.awayTeamId },
        ],
      }),
      params,
    );
    expect(other.status).toBe(200);
    const after = await roundMatches(divisionId, 2);
    expect(after.every((m) => m.lineups.length === 0 && m.boardPairings.length === 0)).toBe(true);
  });
});

describe("m2: the classic board edit in league mode", () => {
  test("is refused with a pointer to the lineup dialog", async () => {
    // An open round (round 1 was force-completed above): the edit itself is refused, not the round.
    await db.round.updateMany({ where: { tournamentId: divisionId, roundNumber: 1 }, data: { status: "IN_PROGRESS" } });
    const [first] = await roundMatches(divisionId, 1);
    const [board] = first.boardPairings;
    const res = await roundRoute.PATCH(
      req("PATCH", { boardPlayerUpdates: [{ boardPairingId: board.id, whitePlayerId: board.blackPlayerId!, blackPlayerId: board.whitePlayerId! }] }),
      { params: Promise.resolve({ id: divisionId, roundNumber: "1" }) },
    );
    expect(res.status).toBe(400);
    expect((await json(res)).code).toBe("boardEditUseLineups");
    await db.round.updateMany({ where: { tournamentId: divisionId, roundNumber: 1 }, data: { status: "COMPLETED" } });
  });
});

describe("m5: deleting a player a lineup names", () => {
  test("a player named only in a one-sided lineup is refused (explained block)", async () => {
    // Round 3: the home team fields its third entry, never fielded before.
    const [m] = await roundMatches(divisionId, 3);
    expect((await submit(divisionId, m.id, "home", [`${clubOf(m.homeTeamId)}3`])).status).toBe(200);
    const lineup = await db.matchLineup.findFirstOrThrow({ where: { teamPairingId: m.id, side: "HOME" } });
    const playerId = (lineup.entries as { playerId: string }[])[0].playerId;
    // Not in a game of round 2 (no boards): the games guard alone would let it through.
    const res = await playerRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: divisionId, playerId }) });
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.code).toBe("DELETE_PLAYER_IN_LINEUP");
    expect(await db.player.count({ where: { id: playerId } })).toBe(1);
  });
});

describe("m7: a test copy of a division in league mode", () => {
  let copyId = "";
  test("carries the lineups and the squads (snapshot of the live lists)", async () => {
    const res = await copyRoute.POST(req("POST", { test: true, withRounds: true }), { params: Promise.resolve({ id: divisionId }) });
    expect(res.status).toBe(201);
    copyId = (await json(res)).id;
    expect(await db.matchLineup.count({ where: { tournamentId: copyId } })).toBe(await db.matchLineup.count({ where: { tournamentId: divisionId } }));
    // The copy's lineups name the copy's players.
    const copyLineup = await db.matchLineup.findFirstOrThrow({ where: { tournamentId: copyId } });
    const ids = (copyLineup.entries as { playerId: string }[]).map((e) => e.playerId);
    expect(await db.player.count({ where: { tournamentId: copyId, id: { in: ids } } })).toBe(ids.length);
    const snapshots = await db.team.findMany({ where: { tournamentId: copyId }, select: { squadSnapshot: true } });
    expect(snapshots.every((t) => t.squadSnapshot !== null)).toBe(true);
  });

  test("fill-random keeps a round with a match awaiting its lineups open", async () => {
    const res = await fillRandomRoute.POST(req("POST", {}), { params: Promise.resolve({ id: copyId, roundNumber: "2" }) });
    expect(res.status).toBeLessThan(300);
    const round = await db.round.findFirstOrThrow({ where: { tournamentId: copyId, roundNumber: 2 } });
    expect(round.status).not.toBe("COMPLETED");
  });
});

describe("m4 / m3 / m8: a second division of the season", () => {
  let div2 = "";
  let aOne = "";
  let aTwo = "";
  let match1 = "";
  let match2 = "";
  beforeAll(async () => {
    div2 = (
      await db.tournament.create({
        data: { name: "Division 2", publicSlug: "division-2-review", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: ownerId, eventId: seasonId, leagueLineups: true },
      })
    ).id;
    // Club A with two teams in one division, plus club B and C.
    aOne = (await db.team.create({ data: { tournamentId: div2, name: "Club A", startingRank: 1, leagueClubId: clubs.A, clubTeamNumber: 2 } })).id;
    aTwo = (await db.team.create({ data: { tournamentId: div2, name: "Club A II", startingRank: 2, leagueClubId: clubs.A, clubTeamNumber: 3 } })).id;
    const b = (await db.team.create({ data: { tournamentId: div2, name: "Club B", startingRank: 3, leagueClubId: clubs.B, clubTeamNumber: 2 } })).id;
    const c = (await db.team.create({ data: { tournamentId: div2, name: "Club C", startingRank: 4, leagueClubId: clubs.C, clubTeamNumber: 2 } })).id;
    const round = await db.round.create({ data: { tournamentId: div2, roundNumber: 1, status: "PAIRED" } });
    match1 = (await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 1, homeTeamId: aOne, awayTeamId: b } })).id;
    match2 = (await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 2, homeTeamId: aTwo, awayTeamId: c } })).id;
    // League WTO port: a team plays from its list only — A1 / A2 are reserves of
    // club team 2 (Club A here), A3 of club team 3 (Club A II).
    await db.squadEntry.update({ where: { id: entries.A1 }, data: { reserveTeamNumber: 2, reserveRank: 1 } });
    await db.squadEntry.update({ where: { id: entries.A2 }, data: { reserveTeamNumber: 2, reserveRank: 2 } });
    await db.squadEntry.update({ where: { id: entries.A3 }, data: { reserveTeamNumber: 3, reserveRank: 1 } });
  });

  test("materialisation links an existing player by identity (no second row)", async () => {
    const existing = await db.player.create({ data: { tournamentId: div2, name: "A-two", startingRank: 1, fideId: `${"A".charCodeAt(0)}002` } });
    await db.teamMember.create({ data: { teamId: aOne, playerId: existing.id, boardNumber: 1 } });
    expect((await submit(div2, match1, "home", ["A1", "A2"])).status).toBe(200);
    expect(await db.player.count({ where: { tournamentId: div2, fideId: `${"A".charCodeAt(0)}002` } })).toBe(1);
    expect((await db.player.findUniqueOrThrow({ where: { id: existing.id } })).squadEntryId).toBe(entries.A2);
  });

  test("a player of one team of the division is refused for the club's other team (class ii)", async () => {
    // A1 is not on Club A II's list either (accepted here): the class-ii block still refuses.
    const res = await submit(div2, match2, "home", ["A1", "A3"], ["LINEUP_NOT_ON_TEAM_LIST", "LINEUP_PLAYER_OTHER_TEAM"]);
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.code).toBe("LINEUP_PLAYER_OTHER_TEAM");
    expect(body.block.overridable).toBe(false);
  });

  test("a withdrawn player and a withdrawn team are refused", async () => {
    const a2 = await db.player.findFirstOrThrow({ where: { tournamentId: div2, squadEntryId: entries.A2 } });
    await db.player.update({ where: { id: a2.id }, data: { active: false } });
    const withdrawnPlayer = await submit(div2, match1, "home", ["A1", "A2"]);
    expect(withdrawnPlayer.status).toBe(400);
    expect((await json(withdrawnPlayer)).code).toBe("lineupPlayerWithdrawn");
    await db.player.update({ where: { id: a2.id }, data: { active: true } });

    await db.team.update({ where: { id: aTwo }, data: { active: false } });
    const withdrawnTeam = await submit(div2, match2, "home", ["A3"]);
    expect(withdrawnTeam.status).toBe(400);
    expect((await json(withdrawnTeam)).code).toBe("lineupTeamWithdrawn");
    await db.team.update({ where: { id: aTwo }, data: { active: true } });
  });

  test("the mass delete is refused while lineups name players", async () => {
    const res = await playersRoute.DELETE(req("DELETE"), { params: Promise.resolve({ id: div2 }) });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("DELETE_PLAYER_IN_LINEUP");
  });

  test("m8: a squad entry rejected online since the last push is reported once", async () => {
    const since = new Date(Date.now() - 1000);
    const res = await squadEntryRoute.PATCH(req("PATCH", { status: "REJECTED" }), { params: Promise.resolve({ id: seasonId, entryId: entries.A1 }) });
    expect(res.status).toBe(200);
    const notices = await recheckPushedLineups(db, div2, { matchIds: [], since });
    expect(notices.map((n) => [n.code, n.matchId, n.players])).toEqual([["LINEUP_NOT_APPROVED", match1, ["A1"]]]);
    // The next push (nothing changed since) reports nothing.
    expect(await recheckPushedLineups(db, div2, { matchIds: [], since: new Date() })).toEqual([]);
    await squadEntryRoute.PATCH(req("PATCH", { status: "APPROVED" }), { params: Promise.resolve({ id: seasonId, entryId: entries.A1 }) });
  });

  test("m3: a tiebreak round takes no lineups; it is seated from the tied match's lineups", async () => {
    const head = await db.round.findFirstOrThrow({ where: { tournamentId: div2, roundNumber: 1 } });
    await db.teamPairing.update({ where: { id: match1 }, data: { koBracketSlot: 1, koMatchNumber: 1 } });
    const fielded = await loadFieldedLineups(db, head.id);
    const a1 = await db.player.findFirstOrThrow({ where: { tournamentId: div2, squadEntryId: entries.A1 } });
    const a2 = await db.player.findFirstOrThrow({ where: { tournamentId: div2, squadEntryId: entries.A2 } });
    expect(fielded.of(1, aOne)).toEqual([
      { playerId: a1.id, boardNumber: 1 },
      { playerId: a2.id, boardNumber: 2 },
    ]);

    const tiebreak = await db.round.create({ data: { tournamentId: div2, roundNumber: 2, status: "PAIRED", koTiebreakStage: "RAPID", koParentRoundNumber: 1 } });
    const tp = await db.teamPairing.create({ data: { roundId: tiebreak.id, matchNumber: 1, homeTeamId: aOne, awayTeamId: aTwo, koBracketSlot: 1 } });
    const res = await submit(div2, tp.id, "home", ["A1", "A2"]);
    expect(res.status).toBe(400);
    expect((await json(res)).code).toBe("lineupTiebreakRound");
  });
});

describe("M2: what the lineup reads and the backup carry", () => {
  test("the lineup read (also read-only) carries no contact data or identity keys", async () => {
    const [m] = await roundMatches(divisionId, 1);
    for (const access of ["FULL", "READ_ONLY"]) {
      actor.access = access;
      const res = await lineupsRoute.GET(req("GET"), { params: Promise.resolve({ id: divisionId, matchId: m.id }) });
      expect(res.status).toBe(200);
      const body = await json(res);
      const entry = body.home.squad[0];
      expect(Object.keys(entry).sort()).toEqual(
        [
          "appearances", "id", "isGuest", "name", "rank", "ratingInternational", "ratingNational", "reserveRank", "reserveTeamNumber", "status", "teamNumber", "title", "validFrom", "validUntil",
        ].sort(),
      );
      expect(JSON.stringify(body)).not.toMatch(/@club\.test|1990-05|fideId|birthDate|email/);
    }
    actor.access = "FULL";
  });

  test("the backup's squad snapshot carries no contact data; a whole-row Team read carries no snapshot", async () => {
    await refreshSquadSnapshots(db, divisionId);
    const backup = (await buildBackupJson(divisionId)) as unknown as { teams: { squadSnapshot: { entries: Record<string, unknown>[] } | null }[] };
    const snapshotEntries = backup.teams.flatMap((t) => t.squadSnapshot?.entries ?? []);
    expect(snapshotEntries.length).toBeGreaterThan(0);
    for (const e of snapshotEntries) {
      expect(e.email).toBeNull();
      expect(e.birthDate).toBeNull();
      expect(e.sex).toBeNull();
      expect(e.federation).toBeNull();
      // The identity keys the binary's materialisation matches by stay.
      expect(e.fideId).toEqual(expect.any(String));
    }
    // The stored snapshot is the minimal one too.
    const stored = await db.team.findFirstOrThrow({ where: { tournamentId: divisionId, leagueClubId: clubs.A }, select: { squadSnapshot: true } });
    expect(JSON.stringify(stored.squadSnapshot)).not.toMatch(/@club\.test/);
    // A whole-row read (the teams page's client props, the tournament GET) has no snapshot.
    const whole = await db.team.findFirstOrThrow({ where: { tournamentId: divisionId } });
    expect("squadSnapshot" in whole).toBe(false);
  });

  test("a player the binary materialised from the minimal snapshot gets the personal facts from the live entry after a push", async () => {
    const p = await db.player.create({ data: { tournamentId: divisionId, name: "B3", startingRank: 99, squadEntryId: entries.B3, email: "kept@offline.test" } });
    await db.teamMember.create({ data: { teamId: teams.B, playerId: p.id, boardNumber: 9 } });
    expect(await fillMaterialisedPlayers(db, divisionId)).toBeGreaterThanOrEqual(1);
    const after = await db.player.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.birthDate?.toISOString().slice(0, 10)).toBe("1990-05-03");
    expect(after.federation).toBe("GER");
    // A value set offline is never overwritten.
    expect(after.email).toBe("kept@offline.test");
  });

  test("final review M3: the fill skips an erased row, an entry of another club and the e-mail", async () => {
    const erased = await db.player.create({
      data: { tournamentId: divisionId, name: "Anonym-abc123", startingRank: 100, squadEntryId: entries.C3, profileConsent: "OPT_OUT" },
    });
    await db.teamMember.create({ data: { teamId: teams.C, playerId: erased.id, boardNumber: 9 } });
    // A pushed squadEntryId of club D's entry on a club A player.
    const foreign = await db.player.create({ data: { tournamentId: divisionId, name: "Someone", startingRank: 101, squadEntryId: entries.D3 } });
    await db.teamMember.create({ data: { teamId: teams.A, playerId: foreign.id, boardNumber: 9 } });
    const own = await db.player.create({ data: { tournamentId: divisionId, name: "A3", startingRank: 102, squadEntryId: entries.A3 } });
    await db.teamMember.create({ data: { teamId: teams.A, playerId: own.id, boardNumber: 10 } });
    await fillMaterialisedPlayers(db, divisionId);
    const e = await db.player.findUniqueOrThrow({ where: { id: erased.id } });
    expect([e.birthDate, e.email, e.sex, e.federation]).toEqual([null, null, null, null]);
    const f = await db.player.findUniqueOrThrow({ where: { id: foreign.id } });
    expect([f.birthDate, f.email, f.sex, f.federation]).toEqual([null, null, null, null]);
    const o = await db.player.findUniqueOrThrow({ where: { id: own.id } });
    expect(o.birthDate?.toISOString().slice(0, 10)).toBe("1990-05-03");
    expect(o.email).toBeNull();
  });
});

describe("final review M3: a profile erasure reaches the squad list and the lineups", () => {
  test("the person's squad entries are anonymised, the lineup seats renamed, the snapshots rebuilt", async () => {
    const { executeErasure } = await import("@/lib/jobs/profile-erasure-cron");
    // A2 plays (materialised by the lineups above) and is on club A's list.
    const a2 = await db.player.findFirstOrThrow({ where: { tournamentId: divisionId, squadEntryId: entries.A2 } });
    const key = `fide-${a2.fideId}`;
    const profile = await db.playerProfile.create({ data: { profileKey: key } });
    const request = await db.profileErasureRequest.create({ data: { profileId: profile.id, executeAt: new Date(0), signature: "test" } });
    expect(await db.matchLineup.count({ where: { tournamentId: divisionId } })).toBeGreaterThan(0);

    await executeErasure(request.id, profile.id, key);

    const entry = await db.squadEntry.findUniqueOrThrow({ where: { id: entries.A2 } });
    expect(entry.name).toMatch(/^Anonym-/);
    expect([entry.fideId, entry.birthDate, entry.email]).toEqual([null, null, null]);
    const lineups = await db.matchLineup.findMany({ where: { tournamentId: divisionId } });
    const seats = lineups.flatMap((l) => l.entries as { squadEntryId: string; name: string }[]).filter((e) => e.squadEntryId === entries.A2);
    expect(seats.length).toBeGreaterThan(0);
    for (const seat of seats) expect(seat.name).toBe(entry.name);
    expect(JSON.stringify(lineups.map((l) => l.entries))).not.toContain('"A2"');
    await refreshSquadSnapshots(db, divisionId);
    const snap = await db.team.findFirstOrThrow({ where: { id: teams.A }, select: { squadSnapshot: true } });
    expect(JSON.stringify(snap.squadSnapshot)).not.toContain('"A2"');
  });
});
