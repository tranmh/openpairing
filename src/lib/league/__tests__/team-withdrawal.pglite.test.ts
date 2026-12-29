/**
 * League WTO port, phase 5 — a team withdrawn mid-season (SVW WTO § 8 (2);
 * docs/plans/league-wto-port.md, rule text docs/plans/league-wto-rules.md) on
 * a real Prisma client over PGlite (every migration applied), through the
 * routes:
 *
 * - struck (fewer than 50 % regularly finished): the treatment named first,
 *   nothing written, the struck match holds no round open and takes no
 *   result; reinstating reopens the round;
 * - forfeit rest (at least 50 %): the unfinished match written lost by
 *   forfeit (boards, flag, report APPROVED by rule), the round and the
 *   tournament complete, the table n:0, the DWZ export leaves the boards out;
 *   correcting the round re-plans (forfeit rest ↔ struck); reinstating resets
 *   exactly the flagged boards, a changed one only after the block;
 * - a lineup division: boards built from both lineups get the forfeit as
 *   their result, and § 14 (3) counts no forfeit against the players.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-withdrawal-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: { user: { id: "", role: "ADMIN", email: "d@example.org", name: "Director" } }, permission: "OWNER" }));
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
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async () => true),
}));

const { db } = await import("@/lib/db");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const teamRoute = await import("@/app/api/tournaments/[id]/teams/[teamId]/route");
const captainLineupRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/lineup/route");
const postponementsRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/postponements/route");
const { loadStruckTeamIds } = await import("@/lib/tiebreak/struck-teams");
const { calculateTeamStandings } = await import("@/lib/tiebreak/team-calculator");
const { DWZ_RATED_ROUNDS, dwzRatedGames } = await import("@/lib/dwz/rated-games");
const { loadCrossTeamRows } = await import("@/lib/league/lineup-load");
const { loadMatchDayRoundNumber } = await import("@/lib/kiosk/matchday-snapshot");
const { loadWithdrawalContext, decideFor } = await import("@/lib/league/team-withdrawal-apply");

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

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
function as(name: string) {
  const u = users[name];
  actor.session = { user: { id: u.id, role: u.role, email: u.email, name: u.name } };
}
async function makeUser(key: string, role: "PLAYER" | "ADMIN" = "PLAYER") {
  const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
  users[key] = { id: u.id, role, email: u.email, name: key };
}

let seasonId = "";

beforeAll(async () => {
  await makeUser("director", "ADMIN");
  as("director");
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-withdrawal", createdById: users.director.id, kind: "LEAGUE_SEASON" } })).id;
}, 60_000);

/** A two-board RR_TEAM division of the season (teams T0..Tn-1 with members), its whole schedule generated. */
async function makeDivision(slug: string, n: number, extra: object = {}) {
  as("director");
  const id = (
    await db.tournament.create({
      data: {
        name: slug,
        publicSlug: slug,
        type: "RR_TEAM",
        rounds: n - 1,
        boardCount: 2,
        createdById: users.director.id,
        eventId: seasonId,
        leagueStrikeWithdrawnPercent: 50,
        ...extra,
      },
    })
  ).id;
  const teams: string[] = [];
  for (let i = 0; i < n; i++) {
    const team = await db.team.create({ data: { tournamentId: id, name: `T${i}`, startingRank: i + 1 } });
    for (const b of [1, 2]) {
      const p = await db.player.create({ data: { tournamentId: id, name: `T${i}-${b}`, startingRank: i * 10 + b, ratingNational: 2000 - i * 10 - b } });
      await db.teamMember.create({ data: { teamId: team.id, playerId: p.id, boardNumber: b } });
    }
    teams.push(team.id);
  }
  const gen = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id }) });
  expect(gen.status, JSON.stringify(await json(gen.clone()))).toBeLessThan(300);
  return { id, teams };
}

const rp = (id: string, roundNumber: number) => ({ params: Promise.resolve({ id, roundNumber: String(roundNumber) }) });
const teamP = (id: string, teamId: string) => ({ params: Promise.resolve({ id, teamId }) });

async function matchesOf(tournamentId: string, roundNumber: number) {
  return db.teamPairing.findMany({
    where: { round: { tournamentId, roundNumber }, awayTeamId: { not: null } },
    orderBy: { matchNumber: "asc" },
    include: { boardPairings: { orderBy: { boardNumber: "asc" } } },
  });
}
const involves = (m: { homeTeamId: string; awayTeamId: string | null }, teamId: string) => m.homeTeamId === teamId || m.awayTeamId === teamId;

/** Every board of the matches a draw (the director's entry). */
async function play(tournamentId: string, roundNumber: number, matchIds: string[]) {
  const boards = await db.boardPairing.findMany({ where: { teamPairingId: { in: matchIds } } });
  const res = await roundRoute.PATCH(req("PATCH", { boardResults: boards.map((b) => ({ boardPairingId: b.id, result: "DRAW" })) }), rp(tournamentId, roundNumber));
  return res;
}
async function playRound(tournamentId: string, roundNumber: number, except?: string) {
  const ms = (await matchesOf(tournamentId, roundNumber)).filter((m) => !except || !involves(m, except));
  const res = await play(tournamentId, roundNumber, ms.map((m) => m.id));
  expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
}
const roundStatus = async (tournamentId: string, roundNumber: number) =>
  (await db.round.findFirstOrThrow({ where: { tournamentId, roundNumber } })).status;

async function patchTeam(tournamentId: string, teamId: string, body: object, ack: string[] = []) {
  as("director");
  const res = await teamRoute.PATCH(req("PATCH", ack.length > 0 ? { ...body, acknowledge: ack } : body), teamP(tournamentId, teamId));
  return { status: res.status, body: await json(res) };
}

describe("§ 8 (2) S. 4: fewer than 50 % regularly finished — struck", () => {
  it("names the treatment, writes nothing, never holds a round open, refuses writes; reinstating reopens", async () => {
    const { id, teams } = await makeDivision("wd-struck", 6);
    const W = teams[0];
    await playRound(id, 1);
    expect(await roundStatus(id, 1)).toBe("COMPLETED");

    // The block first (1 of 5 = 20 %): nothing written, the team still active.
    const first = await patchTeam(id, W, { active: false });
    expect(first.status).toBe(409);
    expect(first.body.code).toBe("TEAM_WITHDRAWAL_STRUCK");
    // The count the block names (the same loader and decision the route runs).
    const ctxA = (await loadWithdrawalContext(db as never, id, W))!;
    expect(decideFor(ctxA, null)).toMatchObject({ treatment: "STRUCK", finished: 1, total: 5, thresholdPercent: 50 });
    expect((await db.team.findUniqueOrThrow({ where: { id: W } })).active).toBe(true);

    const done = await patchTeam(id, W, { active: false }, ["TEAM_WITHDRAWAL_STRUCK"]);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await db.boardPairing.count({ where: { teamPairing: { round: { tournamentId: id } }, withdrawalForfeit: true } })).toBe(0);
    expect([...(await loadStruckTeamIds(id))]).toEqual([W]);

    // Round 2: the other two matches complete it — the struck match holds nothing open.
    await playRound(id, 2, W);
    expect(await roundStatus(id, 2)).toBe("COMPLETED");

    // Round 3: a result on the struck match is refused (class ii).
    const struckMatch = (await matchesOf(id, 3)).find((m) => involves(m, W))!;
    const refused = await play(id, 3, [struckMatch.id]);
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe("MATCH_STRUCK");
    // A postponement of it too.
    const post = await postponementsRoute.POST(
      req("POST", { proposedAt: "2027-03-01T10:00:00+01:00", side: "home" }),
      { params: Promise.resolve({ id, matchId: struckMatch.id }) },
    );
    expect(post.status).toBe(409);
    expect((await json(post)).code).toBe("MATCH_STRUCK");

    // The kiosk match day skips a round whose only match left is struck.
    await playRound(id, 3, W);
    expect(await roundStatus(id, 3)).toBe("COMPLETED");
    expect(await loadMatchDayRoundNumber(id)).toBe(4);

    // Reinstating: the rounds holding its now-open matches reopen.
    const back = await patchTeam(id, W, { active: true });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await roundStatus(id, 2)).toBe("IN_PROGRESS");
    expect(await roundStatus(id, 3)).toBe("IN_PROGRESS");
    expect((await loadStruckTeamIds(id)).size).toBe(0);
  }, 120_000);
});

describe("§ 8 (2) S. 6: at least 50 % — the rest lost by forfeit", () => {
  it("writes the forfeits, completes the round and the tournament; re-plans; reinstates", async () => {
    const { id, teams } = await makeDivision("wd-forfeit", 4, { leagueForfeitDeduction: true });
    const W = teams[0];
    await playRound(id, 1);
    await playRound(id, 2);
    // Round 3: the other match played, W's open.
    await playRound(id, 3, W);
    expect(await roundStatus(id, 3)).toBe("IN_PROGRESS");
    const open = (await matchesOf(id, 3)).find((m) => involves(m, W))!;

    const first = await patchTeam(id, W, { active: false });
    expect(first.status).toBe(409);
    expect(first.body.code).toBe("TEAM_WITHDRAWAL_FORFEIT_REST");
    const ctxB = (await loadWithdrawalContext(db as never, id, W))!;
    expect(decideFor(ctxB, null)).toMatchObject({ treatment: "FORFEIT_REST", finished: 2, total: 3 });

    expect((await patchTeam(id, W, { active: false }, ["TEAM_WITHDRAWAL_FORFEIT_REST"])).status).toBe(200);
    const written = (await matchesOf(id, 3)).find((m) => m.id === open.id)!;
    const wIsHome = written.homeTeamId === W;
    expect(written).toMatchObject({ withdrawalForfeit: true, reportStatus: "APPROVED", approvedById: null });
    // n:0 for the opponent (two boards).
    expect(wIsHome ? [written.homeScore, written.awayScore] : [written.awayScore, written.homeScore]).toEqual([0, 2]);
    expect(written.boardPairings.every((b) => b.withdrawalForfeit && (b.result === "WHITE_WIN_FORFEIT" || b.result === "BLACK_WIN_FORFEIT"))).toBe(true);
    expect(await roundStatus(id, 3)).toBe("COMPLETED");
    const t = await db.tournament.findUniqueOrThrow({ where: { id } });
    expect(t.status).toBe("COMPLETED");
    expect(t.completedAt).not.toBeNull();

    // The table: the opponent won the match 2:0.
    const opp = wIsHome ? written.awayTeamId! : written.homeTeamId;
    const standings = await calculateTeamStandings(id);
    const oppRow = standings.rows.find((r) => r.teamId === opp)!;
    // Two draws (1 + 1 board points) and the forfeit win (2), before § 15 (6).
    expect(oppRow.gamePoints + (oppRow.forfeitDeduction ?? 0)).toBe(4);
    expect(standings.rows.find((r) => r.teamId === W)!.withdrawal).toBe("FORFEIT_REST");

    // DWZ: the forfeits written by the withdrawal are no games of the players.
    const dwz = await db.tournament.findUniqueOrThrow({ where: { id }, select: { roundsList: DWZ_RATED_ROUNDS } });
    const games = dwzRatedGames(dwz.roundsList.map((r) => ({ ...r, pairings: r.pairings, teamPairings: r.teamPairings })));
    const flaggedIds = new Set(written.boardPairings.map((b) => b.whitePlayerId));
    expect(games.filter((g) => g.round === 3 && flaggedIds.has(g.whitePlayerId))).toEqual([]);
    expect(games.filter((g) => g.round === 3)).toHaveLength(2); // the other match's two boards

    // Correcting the round to 1: 1 of 3 — struck now; the forfeits are undone.
    const replan = await patchTeam(id, W, { withdrawnAfterRound: 1 });
    expect(replan.status).toBe(409);
    expect(replan.body.code).toBe("TEAM_WITHDRAWAL_STRUCK");
    expect((await patchTeam(id, W, { withdrawnAfterRound: 1 }, ["TEAM_WITHDRAWAL_STRUCK"])).status).toBe(200);
    const undone = (await matchesOf(id, 3)).find((m) => m.id === open.id)!;
    expect(undone).toMatchObject({ withdrawalForfeit: false, reportStatus: "OPEN", homeScore: 0, awayScore: 0 });
    expect(undone.boardPairings.every((b) => !b.withdrawalForfeit && b.result === "NOT_PLAYED")).toBe(true);
    // Struck: the round stays complete.
    expect(await roundStatus(id, 3)).toBe("COMPLETED");

    // Back to round 2: the forfeits again.
    expect((await patchTeam(id, W, { withdrawnAfterRound: 2 }, ["TEAM_WITHDRAWAL_FORFEIT_REST"])).status).toBe(200);
    expect((await db.teamPairing.findUniqueOrThrow({ where: { id: open.id } })).withdrawalForfeit).toBe(true);

    // A board changed since: reinstating asks first and keeps it.
    const [b1, b2] = (await db.boardPairing.findMany({ where: { teamPairingId: open.id }, orderBy: { boardNumber: "asc" } }));
    await db.boardPairing.update({ where: { id: b1.id }, data: { result: "DRAW" } });
    const reinstate = await patchTeam(id, W, { active: true });
    expect(reinstate.status).toBe(409);
    expect(reinstate.body.code).toBe("TEAM_REINSTATE_RESULTS_CHANGED");
    expect((await patchTeam(id, W, { active: true }, ["TEAM_REINSTATE_RESULTS_CHANGED"])).status).toBe(200);
    const after = await db.boardPairing.findMany({ where: { teamPairingId: open.id }, orderBy: { boardNumber: "asc" } });
    expect(after.map((b) => [b.id, b.result, b.withdrawalForfeit])).toEqual([
      [b1.id, "DRAW", false],
      [b2.id, "NOT_PLAYED", false],
    ]);
    // The round is open again (a board without a result), the tournament too.
    expect(await roundStatus(id, 3)).toBe("IN_PROGRESS");
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).status).not.toBe("COMPLETED");
  }, 120_000);

  it("a team Swiss keeps today's behaviour: no treatment block", async () => {
    as("director");
    const id = (
      await db.tournament.create({
        data: { name: "swiss", publicSlug: "wd-swiss", type: "SWISS_TEAM", rounds: 3, boardCount: 2, createdById: users.director.id, eventId: seasonId, leagueStrikeWithdrawnPercent: 50 },
      })
    ).id;
    const team = await db.team.create({ data: { tournamentId: id, name: "S0", startingRank: 1 } });
    const res = await patchTeam(id, team.id, { active: false });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe("a lineup division (§ 8 (2) S. 6 with § 14 (3))", () => {
  it("boards built from both lineups get the forfeit; no forfeit counted against the players", async () => {
    as("director");
    const clubs: string[] = [];
    const squads: Record<string, string[]> = {};
    for (const l of "ABCD") {
      const club = (await db.leagueClub.create({ data: { name: `Club ${l}`, createdById: users.director.id } })).id;
      clubs.push(club);
      await makeUser(`cap${l}`);
      squads[l] = [];
      for (const n of [1, 2]) {
        squads[l].push(
          (
            await db.squadEntry.create({
              data: { eventId: seasonId, leagueClubId: club, rank: n, name: `${l}${n}`, teamNumber: 1, status: "APPROVED", birthDate: new Date("1990-01-01") },
            })
          ).id,
        );
      }
    }
    const id = (
      await db.tournament.create({
        data: {
          name: "lineups",
          publicSlug: "wd-lineups",
          type: "RR_TEAM",
          rounds: 3,
          boardCount: 2,
          createdById: users.director.id,
          eventId: seasonId,
          leagueLineups: true,
          leagueStrikeWithdrawnPercent: 50,
        },
      })
    ).id;
    const teamOf: Record<string, string> = {};
    const letterOf: Record<string, string> = {};
    let rank = 1;
    for (const [i, l] of [..."ABCD"].entries()) {
      const teamId = (await db.team.create({ data: { tournamentId: id, name: `Club ${l} 1`, startingRank: rank++, leagueClubId: clubs[i], clubTeamNumber: 1 } })).id;
      await db.teamOfficial.create({ data: { userId: users[`cap${l}`].id, teamId, role: "CAPTAIN" } });
      teamOf[l] = teamId;
      letterOf[teamId] = l;
    }
    const gen = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id }) });
    expect(gen.status, JSON.stringify(await json(gen.clone()))).toBeLessThan(300);

    const lineup = async (teamId: string, matchId: string) => {
      as(`cap${letterOf[teamId]}`);
      const entries = squads[letterOf[teamId]].map((squadEntryId, i) => ({ board: i + 1, squadEntryId }));
      const res = await captainLineupRoute.PUT(req("PUT", { entries }), { params: Promise.resolve({ teamId, matchId }) });
      expect(res.status, JSON.stringify(await json(res.clone()))).toBeLessThan(300);
    };
    const W = teamOf.A;
    for (const round of [1, 2]) {
      for (const m of await matchesOf(id, round)) {
        await lineup(m.homeTeamId, m.id);
        await lineup(m.awayTeamId!, m.id);
      }
      as("director");
      await playRound(id, round);
    }
    // Round 3: W's match has both lineups (boards built, NOT_PLAYED); the other none.
    const wMatch = (await matchesOf(id, 3)).find((m) => involves(m, W))!;
    await lineup(wMatch.homeTeamId, wMatch.id);
    await lineup(wMatch.awayTeamId!, wMatch.id);
    expect(await db.boardPairing.count({ where: { teamPairingId: wMatch.id } })).toBe(2);

    expect((await patchTeam(id, W, { active: false }, ["TEAM_WITHDRAWAL_FORFEIT_REST"])).status).toBe(200);
    const boards = await db.boardPairing.findMany({ where: { teamPairingId: wMatch.id } });
    expect(boards.every((b) => b.withdrawalForfeit && b.officialResult === null && b.result !== "NOT_PLAYED")).toBe(true);
    // The other match still awaits its lineups: the round stays open.
    expect(await roundStatus(id, 3)).toBe("IN_PROGRESS");

    // § 14 (3): W's players carry no forfeit (nor an appearance) from it.
    const rows = await loadCrossTeamRows(db, { tournamentIds: [id], persons: squads.A });
    expect(rows.boards.filter((b) => b.matchId === wMatch.id)).toEqual([]);
  }, 180_000);
});
