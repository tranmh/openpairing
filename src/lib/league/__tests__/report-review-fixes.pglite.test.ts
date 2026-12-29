/**
 * Phase 5 review fixes of the match report (docs/plans/team-leagues.md,
 * "Phase 5 review fixes") on a real Prisma client over PGlite (every
 * migration applied), through the routes, with the real team-official guard:
 *
 * - M1: one captain's unconfirmed entry never completes a round (nor the
 *   tournament); the answer (confirm), the director's approval and a dispute
 *   decided complete it; a captain may correct the own entry meanwhile.
 * - M2: a captain never enters over results the director entered.
 * - M4: once both lineups are in, a captain no longer changes the own; the
 *   release flag shows the opponent's lineup only after the own is in.
 * - M6: a lineup rebuilt by the director resets a CONFIRMED report.
 * - m1: a knockout tiebreak sub-round has no captain report; the regular
 *   knockout match runs the workflow (and does not advance before an answer).
 * - m12 / m13: the disputes page moves the report (a changed board, the last
 *   dispute, a player's dispute beside a captain's); resolutions are codes.
 * - m17: a cleared board loses its official score.
 * - Route-level refusals: REPORT_INCOMPLETE, REPORT_AWAITS_YOUR_ANSWER,
 *   reportRoundCompleted; the openBlocks lineup path and a class-ii refusal.
 * - The workflow on SWISS_TEAM: the next round is not paired from an
 *   unconfirmed entry.
 *
 * League WTO port, phase 4: these cases are of the report mode CONFIRM (the
 * other side confirms), set on every division here; the column's default is
 * DIRECT since phase 1 (`match-day.pglite.test.ts` covers DIRECT / DIRECTOR),
 * and of the violation mode HOLD (a captain's lineup with a rule violation
 * waits for the director; WARN, the WTO default, is covered there too).
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** The pairing engine binary (gitignored, `npm run install-bbp`): Swiss generation is skipped without it. */
const haveBbp = existsSync(process.env.BBP_PAIRINGS_PATH || path.join(process.cwd(), "bin", "bbpPairings"));

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-report-fixes-"));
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
const squadsRoute = await import("@/app/api/league/seasons/[id]/squads/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const captainMatchRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/route");
const captainLineupRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/lineup/route");
const captainReportRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/report/route");
const directorReportRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/report/route");
const lineupSideRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/[side]/route");
const disputeRoute = await import("@/app/api/tournaments/[id]/disputes/[disputeId]/route");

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

const teams: Record<string, string> = {};
const clubs: Record<string, string> = {};
const squad: Record<string, string> = {};
let seasonId = "";

const letterOf = (teamId: string | null) => (Object.entries(teams).find(([, id]) => id === teamId)?.[0] ?? "?").split("@")[0];
const capOf = (teamId: string | null) => `cap${letterOf(teamId)}`;

async function makeUser(key: string, role: "PLAYER" | "ADMIN" = "PLAYER") {
  const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
  users[key] = { id: u.id, role, email: u.email, name: key };
}

/** A division of the season with the given teams (letters; their clubs and squads are shared across divisions). */
async function makeDivision(slug: string, type: "RR_TEAM" | "SWISS_TEAM" | "KNOCKOUT_TEAM", letters: string[], extra: object = {}) {
  as("director");
  const id = (
    await db.tournament.create({
      data: { name: slug, publicSlug: slug, type, rounds: type === "RR_TEAM" ? letters.length - 1 : 2, boardCount: 2, createdById: users.director.id, eventId: seasonId, leagueLineups: true, leagueReportMode: "CONFIRM", leagueLineupRules: '{"violations":"HOLD"}', ...extra },
    })
  ).id;
  let rank = 1;
  for (const k of letters) {
    const teamId = (await db.team.create({ data: { tournamentId: id, name: `Club ${k} ${slug}`, startingRank: rank++, leagueClubId: clubs[k], clubTeamNumber: 1 } })).id;
    teams[`${k}@${slug}`] = teamId;
    if (type === "RR_TEAM") teams[k] = teamId;
    await db.teamOfficial.create({ data: { userId: users[`cap${k}`].id, teamId, role: "CAPTAIN" } });
  }
  // The squads (a club needs a team in the season first).
  for (const k of letters) {
    for (const n of [1, 2]) {
      if (squad[`${k}${n}`]) continue;
      const res = await squadsRoute.POST(req("POST", { leagueClubId: clubs[k], name: `${k}${n}`, approve: true, birthYear: 1990 + n, teamNumber: 1 }), {
        params: Promise.resolve({ id: seasonId }),
      });
      const body = await json(res);
      expect(res.status, JSON.stringify(body)).toBe(201);
      squad[`${k}${n}`] = body.id;
    }
  }
  return id;
}

async function generate(id: string) {
  as("director");
  const res = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id }) });
  return res;
}

async function roundMatches(tournamentId: string, roundNumber: number) {
  return db.teamPairing.findMany({ where: { round: { tournamentId, roundNumber }, awayTeamId: { not: null } }, orderBy: { matchNumber: "asc" } });
}

const tp = (teamId: string, matchId: string) => ({ params: Promise.resolve({ teamId, matchId }) });
const dp = (id: string, matchId: string) => ({ params: Promise.resolve({ id, matchId }) });

/** A captain's lineup of the team's two squad entries (`order` reverses them: a board-order violation). */
async function captainLineup(teamId: string, matchId: string, order: "rank" | "reversed" = "rank") {
  const k = letterOf(teamId);
  as(`cap${k}`);
  const names = order === "rank" ? [`${k}1`, `${k}2`] : [`${k}2`, `${k}1`];
  return captainLineupRoute.PUT(req("PUT", { entries: names.map((n, i) => ({ board: i + 1, squadEntryId: squad[n] })) }), tp(teamId, matchId));
}

async function directorLineup(divisionId: string, matchId: string, side: "home" | "away", names: string[], ack?: string) {
  as("director");
  return lineupSideRoute.PUT(req("PUT", { entries: names.map((n, i) => ({ board: i + 1, squadEntryId: squad[n] })) }, ack ? `?ack=${ack}` : ""), {
    params: Promise.resolve({ id: divisionId, matchId, side }),
  });
}

async function boardsOf(matchId: string) {
  return db.boardPairing.findMany({ where: { teamPairingId: matchId }, orderBy: { boardNumber: "asc" } });
}

/** Every board of the match won by its home team (or drawn). */
async function results(matchId: string, outcome: "home" | "draw" = "home") {
  return (await boardsOf(matchId)).map((b) => ({
    boardPairingId: b.id,
    result: outcome === "draw" ? ("DRAW" as const) : b.whiteIsHome === false ? ("BLACK_WIN" as const) : ("WHITE_WIN" as const),
  }));
}

async function captainReport(teamId: string, matchId: string, body: unknown) {
  as(capOf(teamId));
  return captainReportRoute.POST(req("POST", body), tp(teamId, matchId));
}

async function roundStatus(tournamentId: string, roundNumber: number) {
  return (await db.round.findFirstOrThrow({ where: { tournamentId, roundNumber }, select: { status: true } })).status;
}

async function reportOf(matchId: string) {
  return db.teamPairing.findUniqueOrThrow({ where: { id: matchId }, select: { reportStatus: true, approvedById: true, confirmedById: true } });
}

beforeAll(async () => {
  await makeUser("director", "ADMIN");
  for (const k of ["A", "B", "C", "D", "E", "F", "G", "H"]) await makeUser(`cap${k}`);
  as("director");
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-p5-fixes", createdById: users.director.id, kind: "LEAGUE_SEASON" } })).id;
  for (const k of ["A", "B", "C", "D", "E", "F", "G", "H"]) {
    clubs[k] = (await db.leagueClub.create({ data: { name: `Club ${k}`, createdById: users.director.id } })).id;
  }
}, 120_000);

describe("RR_TEAM division: completion, corrections, lineups, disputes", () => {
  let divisionId = "";
  let r1: Awaited<ReturnType<typeof roundMatches>> = [];

  beforeAll(async () => {
    divisionId = await makeDivision("div-rr", "RR_TEAM", ["A", "B", "C", "D"], { leagueReleaseLineups: true });
    expect((await generate(divisionId)).status).toBeLessThan(300);
    r1 = await roundMatches(divisionId, 1);
    expect(r1).toHaveLength(2);
  }, 120_000);

  test("M4: with the release flag the opponent's lineup shows only once the own is in; then neither captain changes the own", async () => {
    const m = r1[0];
    expect((await captainLineup(m.awayTeamId!, m.id)).status).toBe(200);
    // The first side may still change its lineup while the other's is not in.
    expect((await captainLineup(m.awayTeamId!, m.id)).status).toBe(200);
    as(capOf(m.homeTeamId));
    let view = await json(await captainMatchRoute.GET(req("GET"), tp(m.homeTeamId, m.id)));
    expect(view.lineup.opponent.submitted).toBe(true);
    // The release flag no longer shows it before the own lineup is in.
    expect(view.lineup.opponent.visible).toBe(false);
    expect(view.lineup.opponent.entries).toBeNull();
    expect(view.lineup.lockedForCaptain).toBe(false);
    // The second side's first lineup is allowed (submitted without seeing the first).
    expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(200);
    expect(await boardsOf(m.id)).toHaveLength(2);
    view = await json(await captainMatchRoute.GET(req("GET"), tp(m.homeTeamId, m.id)));
    expect(view.lineup.opponent.visible).toBe(true);
    expect(view.lineup.lockedForCaptain).toBe(true);
    for (const teamId of [m.homeTeamId, m.awayTeamId!]) {
      const again = await captainLineup(teamId, m.id);
      expect(again.status).toBe(409);
      expect((await json(again)).code).toBe("lineupLockedForCaptain");
    }
  });

  test("M4: the director still changes a lineup after both are in", async () => {
    const m = r1[0];
    const away = letterOf(m.awayTeamId);
    expect((await directorLineup(divisionId, m.id, "away", [`${away}1`, `${away}2`])).status).toBe(200);
    expect(await boardsOf(m.id)).toHaveLength(2);
  });

  test("openBlocks: a captain's class-i violation is stored open, no boards; the director accepts it", async () => {
    const m = r1[1];
    const res = await captainLineup(m.homeTeamId, m.id, "reversed");
    expect(res.status).toBe(200);
    expect((await json(res)).openBlocks).toContain("LINEUP_BOARD_ORDER");
    expect((await captainLineup(m.awayTeamId!, m.id)).status).toBe(200);
    // One lineup waits for the director: no boards; the captain cannot fix it now (both are in).
    expect(await boardsOf(m.id)).toHaveLength(0);
    expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(409);
    const home = letterOf(m.homeTeamId);
    const refused = await directorLineup(divisionId, m.id, "home", [`${home}2`, `${home}1`]);
    expect(refused.status).toBe(409);
    expect((await directorLineup(divisionId, m.id, "home", [`${home}2`, `${home}1`], "LINEUP_BOARD_ORDER")).status).toBe(200);
    expect(await boardsOf(m.id)).toHaveLength(2);
  });

  test("M2: a captain does not enter over results the director entered outside the workflow", async () => {
    const m = r1[0];
    // Results on the boards, the report OPEN: entered before league mode / by online play / an import.
    for (const r of await results(m.id, "draw")) await db.boardPairing.update({ where: { id: r.boardPairingId }, data: { result: r.result } });
    const res = await captainReport(m.homeTeamId, m.id, { action: "enter", results: await results(m.id) });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("REPORT_RESULTS_BY_DIRECTOR");
    expect((await boardsOf(m.id)).map((b) => b.result)).toEqual(["DRAW", "DRAW"]);
    as(capOf(m.homeTeamId));
    const view = await json(await captainMatchRoute.GET(req("GET"), tp(m.homeTeamId, m.id)));
    expect(view.report.allowed).toEqual([]);
    for (const b of await boardsOf(m.id)) await db.boardPairing.update({ where: { id: b.id }, data: { result: "NOT_PLAYED" } });
  });

  test("M1: the director's entry approves one match; one captain's entry of the last match does not complete the round", async () => {
    const [m1, m2] = r1;
    as("director");
    const patch = await roundRoute.PATCH(req("PATCH", { boardResults: await results(m2.id, "draw") }), { params: Promise.resolve({ id: divisionId, roundNumber: "1" }) });
    expect(patch.status).toBe(200);
    expect((await reportOf(m2.id)).reportStatus).toBe("APPROVED");

    const incomplete = await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: (await results(m1.id)).slice(0, 1) });
    expect(incomplete.status).toBe(409);
    expect((await json(incomplete)).code).toBe("REPORT_INCOMPLETE");

    const entered = await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: await results(m1.id) });
    expect(entered.status).toBe(200);
    expect((await json(entered)).status).toBe("ENTERED");
    expect(await roundStatus(divisionId, 1)).toBe("IN_PROGRESS");
    expect((await db.tournament.findUniqueOrThrow({ where: { id: divisionId } })).status).not.toBe("COMPLETED");
  });

  test("M1: the entering captain corrects the own entry; the other side may not enter over it", async () => {
    const m1 = r1[0];
    const corrected = await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: await results(m1.id, "draw") });
    expect(corrected.status).toBe(200);
    expect((await boardsOf(m1.id)).map((b) => b.result)).toEqual(["DRAW", "DRAW"]);
    expect(await roundStatus(divisionId, 1)).toBe("IN_PROGRESS");
    const other = await captainReport(m1.awayTeamId!, m1.id, { action: "enter", results: await results(m1.id) });
    expect(other.status).toBe(409);
    expect((await json(other)).code).toBe("REPORT_AWAITS_YOUR_ANSWER");
    const trail = await json(await directorReportRoute.GET(req("GET"), dp(divisionId, m1.id)));
    expect(trail.trail.map((e: { step: string }) => e.step)).toEqual(["entered", "corrected"]);
  });

  test("M1: the other side's confirmation completes the round", async () => {
    const m1 = r1[0];
    const res = await captainReport(m1.awayTeamId!, m1.id, { action: "confirm" });
    expect(res.status).toBe(200);
    expect((await json(res)).status).toBe("CONFIRMED");
    expect(await roundStatus(divisionId, 1)).toBe("COMPLETED");
  });

  test("reportRoundCompleted: a completed round takes no captain step (the director reopens it)", async () => {
    const [, m2] = r1;
    // m2 was approved by the director; force a fresh captain state on a completed round.
    await db.teamPairing.update({ where: { id: m2.id }, data: { reportStatus: "ENTERED", reportedSide: "HOME", reportedById: users[capOf(m2.homeTeamId)].id } });
    const res = await captainReport(m2.awayTeamId!, m2.id, { action: "confirm" });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("reportRoundCompleted");
    await db.teamPairing.update({ where: { id: m2.id }, data: { reportStatus: "APPROVED" } });
  });

  describe("round 2: disputes", () => {
    let r2: Awaited<ReturnType<typeof roundMatches>> = [];
    beforeAll(async () => {
      r2 = await roundMatches(divisionId, 2);
      for (const m of r2) {
        expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(200);
        const away = letterOf(m.awayTeamId);
        expect((await directorLineup(divisionId, m.id, "away", [`${away}1`, `${away}2`])).status).toBe(200);
        expect(await boardsOf(m.id)).toHaveLength(2);
      }
    });

    test("m12: a player's dispute beside the captain's — the report stays DISPUTED until both are decided, then APPROVED, the round complete", async () => {
      const [m1, m2] = r2;
      // The other match: approved by the director, so only m1 holds the round.
      as("director");
      expect((await roundRoute.PATCH(req("PATCH", { boardResults: await results(m2.id) }), { params: Promise.resolve({ id: divisionId, roundNumber: "2" }) })).status).toBe(200);
      expect((await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: await results(m1.id) })).status).toBe(200);
      const [b1, b2] = await boardsOf(m1.id);
      const disputed = await captainReport(m1.awayTeamId!, m1.id, {
        action: "dispute",
        reason: "Board 1 was a draw",
        boards: [{ boardPairingId: b1.id, claimedResult: "DRAW" }],
      });
      expect(disputed.status).toBe(200);
      // A player's portal dispute on board 2 of the same match.
      const player = await db.player.findUniqueOrThrow({ where: { id: b2.blackPlayerId! } });
      const playerDispute = await db.resultDispute.create({ data: { boardPairingId: b2.id, claimedResult: "DRAW", reason: "draw offered", raisedByPlayerId: player.id } });
      expect(await roundStatus(divisionId, 2)).toBe("IN_PROGRESS");

      const captainDispute = await db.resultDispute.findFirstOrThrow({ where: { boardPairingId: b1.id, raisedByUserId: { not: null } } });
      as("director");
      const first = await disputeRoute.PATCH(req("PATCH", { status: "RESOLVED", resolution: "Game sheet: draw", finalResult: "DRAW" }), {
        params: Promise.resolve({ id: divisionId, disputeId: captainDispute.id }),
      });
      expect(first.status).toBe(200);
      expect((await reportOf(m1.id)).reportStatus).toBe("DISPUTED");
      expect(await roundStatus(divisionId, 2)).toBe("IN_PROGRESS");

      const second = await disputeRoute.PATCH(req("PATCH", { status: "REJECTED", resolution: "Result stands" }), {
        params: Promise.resolve({ id: divisionId, disputeId: playerDispute.id }),
      });
      expect(second.status).toBe(200);
      expect((await reportOf(m1.id))).toMatchObject({ reportStatus: "APPROVED", approvedById: users.director.id });
      expect(await roundStatus(divisionId, 2)).toBe("COMPLETED");
      // m13: the director's texts are stored as typed; no English literal is written for the report.
      const rows = await db.resultDispute.findMany({ where: { boardPairing: { teamPairingId: m1.id } }, select: { resolution: true } });
      expect(rows.map((r) => r.resolution).sort()).toEqual(["Game sheet: draw", "Result stands"]);
    });
  });

  describe("round 3: confirmed one-sided match, official score", () => {
    let r3: Awaited<ReturnType<typeof roundMatches>> = [];
    beforeAll(async () => {
      r3 = await roundMatches(divisionId, 3);
    });

    test("M6: a CONFIRMED report whose lineup the director rebuilds is OPEN again", async () => {
      const m = r3[0];
      expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(200);
      const away = letterOf(m.awayTeamId);
      expect((await directorLineup(divisionId, m.id, "away", [`${away}2`, `${away}1`], "LINEUP_BOARD_ORDER")).status).toBe(200);
      // A confirmed no-show report (one-sided boards decide nothing on their own; CONFIRMED does).
      await db.teamPairing.update({ where: { id: m.id }, data: { reportStatus: "CONFIRMED", reportedSide: "HOME", confirmedById: users[capOf(m.awayTeamId)].id } });
      // The director corrects the away lineup: the boards are new, the report starts over.
      expect((await directorLineup(divisionId, m.id, "away", [`${away}1`, `${away}2`])).status).toBe(200);
      expect(await reportOf(m.id)).toMatchObject({ reportStatus: "OPEN", confirmedById: null });
      expect((await boardsOf(m.id)).every((b) => b.result === "NOT_PLAYED")).toBe(true);
    });

    test("m17: the director clears a board with an official score — the official score goes with it, the report reopens", async () => {
      const m = r3[0];
      as("director");
      expect((await roundRoute.PATCH(req("PATCH", { boardResults: await results(m.id) }), { params: Promise.resolve({ id: divisionId, roundNumber: "3" }) })).status).toBe(200);
      expect((await reportOf(m.id)).reportStatus).toBe("APPROVED");
      const [b1] = await boardsOf(m.id);
      expect((await directorReportRoute.POST(req("POST", { action: "official", boards: [{ boardPairingId: b1.id, officialResult: "DRAW" }] }), dp(divisionId, m.id))).status).toBe(200);
      expect((await db.boardPairing.findUniqueOrThrow({ where: { id: b1.id } })).officialResult).toBe("DRAW");
      expect((await roundRoute.PATCH(req("PATCH", { boardResults: [{ boardPairingId: b1.id, result: "NOT_PLAYED" }] }), { params: Promise.resolve({ id: divisionId, roundNumber: "3" }) })).status).toBe(200);
      const cleared = await db.boardPairing.findUniqueOrThrow({ where: { id: b1.id } });
      expect(cleared).toMatchObject({ result: "NOT_PLAYED", officialResult: null });
      expect((await reportOf(m.id)).reportStatus).toBe("OPEN");
      const scores = await db.teamPairing.findUniqueOrThrow({ where: { id: m.id }, select: { homeScore: true, awayScore: true } });
      expect(scores.homeScore + scores.awayScore).toBe(1);
    });

    test("approve with corrections: written, approved, the captain's dispute settled with a code", async () => {
      const m = r3[1];
      expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(200);
      const away = letterOf(m.awayTeamId);
      expect((await directorLineup(divisionId, m.id, "away", [`${away}1`, `${away}2`])).status).toBe(200);
      expect((await captainReport(m.homeTeamId, m.id, { action: "enter", results: await results(m.id) })).status).toBe(200);
      const [b1] = await boardsOf(m.id);
      expect((await captainReport(m.awayTeamId!, m.id, { action: "dispute", reason: "draw", boards: [{ boardPairingId: b1.id, claimedResult: "DRAW" }] })).status).toBe(200);
      as("director");
      const res = await directorReportRoute.POST(req("POST", { action: "approve", results: [{ boardPairingId: b1.id, result: "DRAW" }] }), dp(divisionId, m.id));
      expect(res.status).toBe(200);
      expect((await json(res)).status).toBe("APPROVED");
      const dispute = await db.resultDispute.findFirstOrThrow({ where: { boardPairingId: b1.id } });
      expect(dispute).toMatchObject({ status: "RESOLVED", resolution: "report:directorCorrection" });
    });
  });
});

describe("SWISS_TEAM: the next round is not paired from an unconfirmed entry", () => {
  let divisionId = "";
  test.skipIf(!haveBbp)("generate, enter, refused; confirm, generated", async () => {
    divisionId = await makeDivision("div-swiss", "SWISS_TEAM", ["E", "F"]);
    expect((await generate(divisionId)).status).toBeLessThan(300);
    const [m] = await roundMatches(divisionId, 1);
    expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(200);
    const away = letterOf(m.awayTeamId);
    expect((await directorLineup(divisionId, m.id, "away", [`${away}1`, `${away}2`])).status).toBe(200);
    expect((await captainReport(m.homeTeamId, m.id, { action: "enter", results: await results(m.id) })).status).toBe(200);
    expect(await roundStatus(divisionId, 1)).toBe("IN_PROGRESS");
    const early = await generate(divisionId);
    expect(early.status).toBeGreaterThanOrEqual(400);
    expect((await captainReport(m.awayTeamId!, m.id, { action: "confirm" })).status).toBe(200);
    expect(await roundStatus(divisionId, 1)).toBe("COMPLETED");
  }, 120_000);
});

describe("KNOCKOUT_TEAM: the regular match runs the workflow, a tiebreak sub-round does not (m1)", () => {
  test("enter, the round stays open; a tiebreak round refuses the captain", async () => {
    const divisionId = await makeDivision("div-ko", "KNOCKOUT_TEAM", ["G", "H"]);
    expect((await generate(divisionId)).status).toBeLessThan(300);
    const [m] = await roundMatches(divisionId, 1);
    expect((await captainLineup(m.homeTeamId, m.id)).status).toBe(200);
    const away = letterOf(m.awayTeamId);
    expect((await directorLineup(divisionId, m.id, "away", [`${away}1`, `${away}2`])).status).toBe(200);
    expect((await captainReport(m.homeTeamId, m.id, { action: "enter", results: await results(m.id) })).status).toBe(200);
    expect(await roundStatus(divisionId, 1)).toBe("IN_PROGRESS");
    expect((await captainReport(m.awayTeamId!, m.id, { action: "confirm" })).status).toBe(200);
    expect(await roundStatus(divisionId, 1)).toBe("COMPLETED");

    // A tiebreak sub-round (simulated on the round row): the director's alone.
    await db.round.updateMany({ where: { tournamentId: divisionId, roundNumber: 1 }, data: { koTiebreakStage: "RAPID", status: "IN_PROGRESS" } });
    await db.teamPairing.update({ where: { id: m.id }, data: { reportStatus: "OPEN" } });
    for (const b of await boardsOf(m.id)) await db.boardPairing.update({ where: { id: b.id }, data: { result: "NOT_PLAYED" } });
    const refused = await captainReport(m.homeTeamId, m.id, { action: "enter", results: await results(m.id) });
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe("REPORT_TIEBREAK_ROUND");
    as(capOf(m.homeTeamId));
    const view = await json(await captainMatchRoute.GET(req("GET"), tp(m.homeTeamId, m.id)));
    expect(view.report.allowed).toEqual([]);
  }, 120_000);
});

describe("final review M1: a captain's lineup that waits for the director creates no player", () => {
  test("a PENDING squad entry fielded by a captain stays an entry until the director accepts the lineup", async () => {
    const divisionId = await makeDivision("div-m1", "RR_TEAM", ["A", "B", "C", "D"]);
    const gen = await generate(divisionId);
    expect(gen.status, JSON.stringify(await json(gen.clone()))).toBeLessThan(300);
    const [m] = await roundMatches(divisionId, 1);
    const k = letterOf(m.homeTeamId);
    const pending = await db.squadEntry.create({
      data: {
        eventId: seasonId,
        leagueClubId: clubs[k],
        rank: 3,
        name: `${k}3 pending`,
        teamNumber: 1,
        email: "pending-entry@example.org",
        fideId: "99999999",
        birthDate: new Date("1990-01-01"),
      },
    });
    as(`cap${k}`);
    const res = await captainLineupRoute.PUT(
      req("PUT", { entries: [{ board: 1, squadEntryId: squad[`${k}1`] }, { board: 2, squadEntryId: pending.id }] }),
      tp(m.homeTeamId, m.id),
    );
    expect(res.status).toBe(200);
    expect((await json(res)).openBlocks).toContain("LINEUP_NOT_APPROVED");
    // Nothing of the unapproved entry reaches the division's players.
    expect(await db.player.count({ where: { tournamentId: divisionId, squadEntryId: pending.id } })).toBe(0);
    expect(await db.player.count({ where: { tournamentId: divisionId, email: "pending-entry@example.org" } })).toBe(0);
    const stored = await db.matchLineup.findFirstOrThrow({ where: { teamPairingId: m.id, side: "HOME" } });
    expect((stored.entries as { squadEntryId: string; playerId: string | null }[]).find((e) => e.squadEntryId === pending.id)?.playerId).toBeNull();

    // The director accepts the lineup: the entry becomes a player then (without its e-mail).
    as("director");
    const accepted = await lineupSideRoute.PUT(
      req("PUT", { entries: [{ board: 1, squadEntryId: squad[`${k}1`] }, { board: 2, squadEntryId: pending.id }] }, "?ack=LINEUP_NOT_APPROVED"),
      { params: Promise.resolve({ id: divisionId, matchId: m.id, side: "home" }) },
    );
    expect(accepted.status).toBe(200);
    const player = await db.player.findFirstOrThrow({ where: { tournamentId: divisionId, squadEntryId: pending.id } });
    expect(player.fideId).toBe("99999999");
    expect(player.email).toBeNull();

    // Final review (minor): the captain's view names no user id of who submitted (here: the director).
    as(`cap${k}`);
    const view = await json(await captainMatchRoute.GET(req("GET"), tp(m.homeTeamId, m.id)));
    expect(view.lineup.own.lineup.submittedAt).toEqual(expect.any(String));
    expect(view.lineup.own.lineup.submittedById).toBeNull();
  }, 120_000);
});

describe("final review: a player row whose squad link is stale (a restore from another season or server)", () => {
  test("is linked by person, not duplicated", async () => {
    const divisionId = await makeDivision("div-stale", "RR_TEAM", ["A", "B", "C", "D"]);
    const gen = await generate(divisionId);
    expect(gen.status, JSON.stringify(await json(gen.clone()))).toBeLessThan(300);
    const [m] = await roundMatches(divisionId, 1);
    const k = letterOf(m.homeTeamId);
    const entry = await db.squadEntry.create({
      data: { eventId: seasonId, leagueClubId: clubs[k], rank: 4, name: `${k}4 restored`, fideId: "88776655", status: "APPROVED", teamNumber: 1 },
    });
    const restored = await db.player.create({
      data: { tournamentId: divisionId, name: `${k}4 restored`, fideId: "88776655", startingRank: 900, squadEntryId: "entry-of-another-server" },
    });
    as(`cap${k}`);
    const res = await captainLineupRoute.PUT(
      req("PUT", { entries: [{ board: 1, squadEntryId: squad[`${k}1`] }, { board: 2, squadEntryId: entry.id }] }),
      tp(m.homeTeamId, m.id),
    );
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
    expect(await db.player.count({ where: { tournamentId: divisionId, fideId: "88776655" } })).toBe(1);
    expect((await db.player.findUniqueOrThrow({ where: { id: restored.id } })).squadEntryId).toBe(entry.id);
  }, 120_000);
});
