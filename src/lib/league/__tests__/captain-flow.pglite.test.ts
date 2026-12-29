/**
 * The captain result workflow (docs/plans/team-leagues.md, Phase 5) on a real
 * Prisma client over PGlite (every migration applied, a throwaway data
 * directory), through the routes, with the real team-official guard:
 * - captain A submits the lineup and enters the results → ENTERED (late
 *   after the entry window, flagged not refused); captain B confirms →
 *   CONFIRMED; the director approves → APPROVED; the table counts the match;
 * - the dispute path: captain C enters, captain D disputes (ResultDispute
 *   rows by the user) → DISPUTED, the table keeps the entered boards; the
 *   director decides the dispute → APPROVED with the claimed result;
 * - the official score changes the table, not the DWZ export;
 * - the guard: another team's official and a mail recipient are refused;
 *   nobody confirms their own entry; the opponent's lineup follows the
 *   release flag and never carries contact or identity data.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-captains-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: { user: { id: "", role: "ADMIN", email: "d@example.org", name: "Director" } }, permission: "OWNER" }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/auth-helpers", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth-helpers")>()),
  // The director's guard (the division's owner); the team-official guard stays real.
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
const mails = vi.hoisted(() => [] as { to: string; subject: string }[]);
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async (m: { to: string; subject: string }) => {
    mails.push({ to: m.to, subject: m.subject });
    return true;
  }),
}));

const { db } = await import("@/lib/db");
const squadsRoute = await import("@/app/api/league/seasons/[id]/squads/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const captainMatchRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/route");
const captainLineupRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/lineup/route");
const captainReportRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/report/route");
const directorReportRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/report/route");
const disputeRoute = await import("@/app/api/tournaments/[id]/disputes/[disputeId]/route");
const { calculateTeamStandings } = await import("@/lib/tiebreak/team-calculator");
const { DWZ_RATED_ROUNDS, dwzRatedGames } = await import("@/lib/dwz/rated-games");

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

let seasonId = "";
let divisionId = "";
const teams: Record<string, string> = {};
const clubs: Record<string, string> = {};
const squad: Record<string, string> = {};
/** Round 1's two matches, A–B and C–D (home first). */
const matches = {} as Record<"AB" | "CD", { id: string; homeKey: string; awayKey: string }>;

type Table = Awaited<ReturnType<typeof calculateTeamStandings>>;
const rowOf = (teamId: string, table: Table) => table.rows.find((r) => r.teamId === teamId)!;

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ADMIN"],
    ["capA", "PLAYER"],
    ["capB", "PLAYER"],
    ["capC", "PLAYER"],
    ["capD", "PLAYER"],
    ["mailB", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  as("director");
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-p5", createdById: users.director.id, kind: "LEAGUE_SEASON" } })).id;
  divisionId = (
    await db.tournament.create({
      data: {
        name: "Division",
        publicSlug: "division-p5",
        type: "RR_TEAM",
        rounds: 3,
        boardCount: 2,
        createdById: users.director.id,
        eventId: seasonId,
        leagueLineups: true,
        // League WTO port, phase 4: the flow of the report mode CONFIRM (the column's default is DIRECT).
        leagueReportMode: "CONFIRM",
        // An entry window of 0 hours after a start yesterday: every captain entry is late.
        leagueEntryWindowHours: 0,
        leagueReleaseLineups: false,
        leagueReleaseResults: false,
      },
    })
  ).id;
  let rank = 1;
  for (const k of ["A", "B", "C", "D"]) {
    clubs[k] = (await db.leagueClub.create({ data: { name: `Club ${k}`, createdById: users.director.id } })).id;
    teams[k] = (await db.team.create({ data: { tournamentId: divisionId, name: `Club ${k}`, startingRank: rank++, leagueClubId: clubs[k], clubTeamNumber: 1 } })).id;
    for (const n of [1, 2]) {
      const res = await squadsRoute.POST(req("POST", { leagueClubId: clubs[k], name: `${k}${n}`, approve: true, birthYear: 1990 + n, teamNumber: 1 }), {
        params: Promise.resolve({ id: seasonId }),
      });
      expect(res.status).toBe(201);
      squad[`${k}${n}`] = (await json(res)).id;
    }
  }
  await db.teamOfficial.createMany({
    data: [
      { userId: users.capA.id, teamId: teams.A, role: "CAPTAIN" },
      { userId: users.capB.id, teamId: teams.B, role: "CAPTAIN" },
      { userId: users.capC.id, teamId: teams.C, role: "CAPTAIN" },
      { userId: users.capD.id, teamId: teams.D, role: "DEPUTY" },
      { userId: users.mailB.id, teamId: teams.B, role: "MAIL_RECIPIENT" },
    ],
  });
  const res = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id: divisionId }) });
  expect(res.status).toBeLessThan(300);
  const round1 = await db.teamPairing.findMany({ where: { round: { tournamentId: divisionId, roundNumber: 1 } }, orderBy: { id: "asc" } });
  expect(round1).toHaveLength(2);
  // The test's pairing of round 1 (A–B, C–D): no boards exist yet, so re-pointing the teams is safe.
  const [m1, m2] = round1;
  await db.teamPairing.update({ where: { id: m1.id }, data: { homeTeamId: teams.A, awayTeamId: teams.B } });
  await db.teamPairing.update({ where: { id: m2.id }, data: { homeTeamId: teams.C, awayTeamId: teams.D } });
  matches.AB = { id: m1.id, homeKey: "A", awayKey: "B" };
  matches.CD = { id: m2.id, homeKey: "C", awayKey: "D" };
  // Both matches started yesterday: an entry today is after the window. A–B
  // by its own date, C–D by its round's day (no own date: the window counts
  // from the date the match shows, `effectiveMatchFacts`).
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
  await db.teamPairing.update({ where: { id: m1.id }, data: { scheduledAt: yesterday } });
  await db.teamPairing.update({ where: { id: m2.id }, data: { scheduledAt: null } });
  await db.roundSchedule.upsert({
    where: { tournamentId_roundNumber: { tournamentId: divisionId, roundNumber: 1 } },
    create: { tournamentId: divisionId, roundNumber: 1, dateTime: yesterday },
    update: { dateTime: yesterday },
  });
}, 120_000);

const p = (team: string, match: string) => ({ params: Promise.resolve({ teamId: teams[team], matchId: match }) });
const dp = (match: string) => ({ params: Promise.resolve({ id: divisionId, matchId: match }) });

async function lineup(cap: string, team: string, match: string) {
  as(cap);
  return captainLineupRoute.PUT(req("PUT", { entries: [{ board: 1, squadEntryId: squad[`${team}1`] }, { board: 2, squadEntryId: squad[`${team}2`] }] }), p(team, match));
}

/** The board results of a match so that its home team wins 2–0. */
async function homeWinsAll(matchId: string) {
  const boards = await db.boardPairing.findMany({ where: { teamPairingId: matchId }, orderBy: { boardNumber: "asc" } });
  return boards.map((b) => ({ boardPairingId: b.id, result: b.whiteIsHome === false ? ("BLACK_WIN" as const) : ("WHITE_WIN" as const) }));
}

describe("captain A enters, captain B confirms, the director approves", () => {
  test("lineups: the opponent's names are hidden until both are in, never with contact data", async () => {
    const m = matches.AB.id;
    expect((await lineup("capA", "A", m)).status).toBe(200);
    as("capB");
    let view = await json(await captainMatchRoute.GET(req("GET"), p("B", m)));
    expect(view.lineup.opponent.submitted).toBe(true);
    expect(view.lineup.opponent.entries).toBeNull();
    expect((await lineup("capB", "B", m)).status).toBe(200);
    as("capB");
    view = await json(await captainMatchRoute.GET(req("GET"), p("B", m)));
    expect(view.lineup.opponent.entries.map((e: { name: string }) => e.name)).toEqual(["A1", "A2"]);
    const opponentText = JSON.stringify(view.lineup.opponent);
    expect(opponentText).not.toMatch(/birthYear|birthDate|email|fideId|dsbId|nationalId/i);
  });

  test("captain B cannot report on team A's route; a mail recipient cannot act", async () => {
    as("capB");
    const other = await captainReportRoute.POST(req("POST", { action: "enter", results: await homeWinsAll(matches.AB.id) }), p("A", matches.AB.id));
    expect(other.status).toBe(403);
    as("mailB");
    const mail = await captainReportRoute.POST(req("POST", { action: "enter", results: await homeWinsAll(matches.AB.id) }), p("B", matches.AB.id));
    expect(mail.status).toBe(403);
    // Team C's captain on a match team C does not play: no access to it.
    as("capC");
    const foreign = await captainReportRoute.POST(req("POST", { action: "confirm" }), p("C", matches.AB.id));
    expect([403, 404]).toContain(foreign.status);
  });

  test("captain A enters (late, flagged); the table counts the boards; the mail goes to team B", async () => {
    as("capA");
    mails.length = 0;
    const res = await captainReportRoute.POST(req("POST", { action: "enter", results: await homeWinsAll(matches.AB.id) }), p("A", matches.AB.id));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toMatchObject({ status: "ENTERED", late: true });
    const row = await db.teamPairing.findUniqueOrThrow({ where: { id: matches.AB.id } });
    expect(row).toMatchObject({ reportStatus: "ENTERED", reportedById: users.capA.id, reportedSide: "HOME", reportLate: true });
    expect(mails.map((x) => x.to).sort()).toEqual(["capb@example.org", "mailb@example.org"]);
    const table = await calculateTeamStandings(divisionId);
    expect(rowOf(teams.A, table).gamePoints).toBe(2);
  });

  test("final review: corrections of the own entry mail the other team at most REPORT_MAILS_PER_MATCH_HOUR times an hour", async () => {
    as("capA");
    for (let i = 0; i < 3; i++) {
      mails.length = 0;
      const res = await captainReportRoute.POST(req("POST", { action: "enter", results: await homeWinsAll(matches.AB.id) }), p("A", matches.AB.id));
      expect(res.status).toBe(200);
      await new Promise((r) => setTimeout(r, 50));
      // The first entry and two corrections mail; the third correction does not.
      expect(mails.length, `correction ${i + 1}`).toBe(i < 2 ? 2 : 0);
    }
  });

  test("captain A cannot confirm the own entry; captain B confirms", async () => {
    as("capA");
    const own = await captainReportRoute.POST(req("POST", { action: "confirm" }), p("A", matches.AB.id));
    expect(own.status).toBe(409);
    expect((await json(own)).code).toBe("REPORT_OWN_ENTRY");
    as("capB");
    const res = await captainReportRoute.POST(req("POST", { action: "confirm" }), p("B", matches.AB.id));
    expect(res.status).toBe(200);
    expect((await json(res)).status).toBe("CONFIRMED");
    as("capA");
    const again = await captainReportRoute.POST(req("POST", { action: "enter", results: await homeWinsAll(matches.AB.id) }), p("A", matches.AB.id));
    expect((await json(again)).code).toBe("REPORT_LOCKED");
  });

  test("the director approves; the trail names every step; the table counts the match", async () => {
    as("director");
    const res = await directorReportRoute.POST(req("POST", { action: "approve" }), dp(matches.AB.id));
    expect(res.status).toBe(200);
    expect((await json(res)).status).toBe("APPROVED");
    const read = await json(await directorReportRoute.GET(req("GET"), dp(matches.AB.id)));
    expect(read.report.status).toBe("APPROVED");
    // (Three corrections by captain A before the confirmation: the mail-throttle case above.)
    expect(read.trail.map((e: { step: string }) => e.step)).toEqual(["entered", "corrected", "corrected", "corrected", "confirmed", "approved"]);
    const table = await calculateTeamStandings(divisionId);
    expect(rowOf(teams.A, table).matchPoints).toBe(2);
    expect(rowOf(teams.B, table).matchPoints).toBe(0);
  });
});

describe("the dispute path", () => {
  let disputedBoard = "";
  test("captain C enters, captain D disputes: the table keeps the entered boards", async () => {
    const m = matches.CD.id;
    expect((await lineup("capC", "C", m)).status).toBe(200);
    expect((await lineup("capD", "D", m)).status).toBe(200);
    as("capC");
    const results = await homeWinsAll(m);
    const entered = await captainReportRoute.POST(req("POST", { action: "enter", results }), p("C", m));
    expect(entered.status).toBe(200);
    expect((await json(entered)).late).toBe(true);
    const before = await calculateTeamStandings(divisionId);
    disputedBoard = results[1].boardPairingId;
    as("capD");
    const res = await captainReportRoute.POST(
      req("POST", { action: "dispute", reason: "Board 2 was a draw", boards: [{ boardPairingId: disputedBoard, claimedResult: "DRAW" }] }),
      p("D", m),
    );
    expect(res.status).toBe(200);
    expect((await json(res)).status).toBe("DISPUTED");
    const dispute = await db.resultDispute.findFirstOrThrow({ where: { boardPairingId: disputedBoard } });
    expect(dispute).toMatchObject({ raisedByUserId: users.capD.id, raisedByPlayerId: null, status: "PENDING", claimedResult: "DRAW" });
    const after = await calculateTeamStandings(divisionId);
    expect(after.rows.map((r) => [r.teamId, r.matchPoints, r.gamePoints])).toEqual(before.rows.map((r) => [r.teamId, r.matchPoints, r.gamePoints]));
  });

  test("the director resolves the dispute: the claimed result, the report APPROVED", async () => {
    as("director");
    const dispute = await db.resultDispute.findFirstOrThrow({ where: { boardPairingId: disputedBoard } });
    const res = await disputeRoute.PATCH(req("PATCH", { status: "RESOLVED", resolution: "Game sheet says draw", finalResult: "DRAW" }), {
      params: Promise.resolve({ id: divisionId, disputeId: dispute.id }),
    });
    expect(res.status).toBe(200);
    const row = await db.teamPairing.findUniqueOrThrow({ where: { id: matches.CD.id } });
    expect(row.reportStatus).toBe("APPROVED");
    expect(row.approvedById).toBe(users.director.id);
    expect((await db.boardPairing.findUniqueOrThrow({ where: { id: disputedBoard } })).result).toBe("DRAW");
    const table = await calculateTeamStandings(divisionId);
    expect(rowOf(teams.C, table).gamePoints).toBe(1.5);
  });
});

describe("the official score", () => {
  test("changes the table, not the DWZ export", async () => {
    const boards = await db.boardPairing.findMany({ where: { teamPairingId: matches.AB.id }, orderBy: { boardNumber: "asc" } });
    const flip = (r: string) => (r === "WHITE_WIN" ? "BLACK_WIN" : "WHITE_WIN") as "WHITE_WIN" | "BLACK_WIN";
    as("director");
    const res = await directorReportRoute.POST(
      req("POST", { action: "official", boards: boards.map((b) => ({ boardPairingId: b.id, officialResult: flip(b.result) })) }),
      dp(matches.AB.id),
    );
    expect(res.status).toBe(200);
    const table = await calculateTeamStandings(divisionId);
    expect(rowOf(teams.A, table).matchPoints).toBe(0);
    expect(rowOf(teams.B, table).matchPoints).toBe(2);
    expect(rowOf(teams.B, table).gamePoints).toBe(2);
    expect((await db.teamPairing.findUniqueOrThrow({ where: { id: matches.AB.id } })).reportStatus).toBe("APPROVED");

    // The DWZ export reads the result played (completed rounds only).
    await db.round.updateMany({ where: { tournamentId: divisionId, roundNumber: 1 }, data: { status: "COMPLETED" } });
    const t = await db.tournament.findUniqueOrThrow({ where: { id: divisionId }, select: { roundsList: DWZ_RATED_ROUNDS } });
    const ids = new Set(boards.map((b) => `${b.whitePlayerId}|${b.blackPlayerId}`));
    const games = dwzRatedGames(t.roundsList).filter((g) => ids.has(`${g.whitePlayerId}|${g.blackPlayerId}`));
    expect(games.map((g) => g.result).sort()).toEqual(boards.map((b) => b.result).sort());
  });
});
