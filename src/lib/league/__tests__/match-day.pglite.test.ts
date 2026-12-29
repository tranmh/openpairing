/**
 * League WTO port, phase 4 — the match day (SVW WTO § 12 (4), § 13, § 14 (3),
 * § 15 (3); docs/plans/league-wto-port.md, rule text docs/plans/league-wto-rules.md)
 * on a real Prisma client over PGlite (every migration applied), through the
 * routes, with the real team-official guard:
 *
 * - violation mode WARN vs HOLD: a captain's lineup that breaks a rule is
 *   accepted with its findings (boards built, the director mailed) or held;
 *   an impossible lineup (a player on no list of the club) is refused in both;
 * - report modes DIRECT / DIRECTOR (CONFIRM: report-review-fixes / captain-flow);
 * - § 12 (4): one team per Spieltag — a weekend, the division's switch, a
 *   postponed match's original day;
 * - § 14 (3) Satz 4: two forfeits for the team despite being named;
 * - § 15 (3) Satz 1: fewer players than half the boards — the match lost by
 *   forfeit through the official score, the director lifts it.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-match-day-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: { user: { id: "", role: "ADMIN", email: "d@example.org", name: "Director" } }, permission: "OWNER" }));
const mails = vi.hoisted(() => ({ sent: [] as { to: string; subject: string }[] }));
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
  sendEmail: vi.fn(async (m: { to: string; subject: string }) => {
    mails.sent.push({ to: m.to, subject: m.subject });
    return true;
  }),
}));

const { db } = await import("@/lib/db");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const captainLineupRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/lineup/route");
const captainReportRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/report/route");
const captainMatchRoute = await import("@/app/api/league/teams/[teamId]/matches/[matchId]/route");
const directorReportRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/report/route");
const lineupsRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/route");
const { readFindings } = await import("@/lib/league/lineup-findings");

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

/** team id → captain user key; squad name → entry id; club letter → club id. */
const captainOf: Record<string, string> = {};
const squad: Record<string, string> = {};
const clubs: Record<string, string> = {};
let seasonId = "";

const tp = (teamId: string, matchId: string) => ({ params: Promise.resolve({ teamId, matchId }) });
const dp = (id: string, matchId: string) => ({ params: Promise.resolve({ id, matchId }) });

/** The club of a letter with its squad `<L>1..<L>4` (regulars of team 1), its captain `cap<L>`. */
async function makeClub(letter: string) {
  clubs[letter] = (await db.leagueClub.create({ data: { name: `Club ${letter}`, createdById: users.director.id } })).id;
  await makeUser(`cap${letter}`);
  for (const n of [1, 2, 3, 4]) {
    squad[`${letter}${n}`] = (
      await db.squadEntry.create({
        data: { eventId: seasonId, leagueClubId: clubs[letter], rank: n, name: `${letter}${n}`, teamNumber: 1, status: "APPROVED", birthDate: new Date("1990-01-01") },
      })
    ).id;
  }
}

/** A four-board RR_TEAM division of the season, one team per letter (team number 1 unless given). */
async function makeDivision(slug: string, letters: (string | [string, number])[], extra: object = {}) {
  as("director");
  const id = (
    await db.tournament.create({
      data: { name: slug, publicSlug: slug, type: "RR_TEAM", rounds: letters.length - 1, boardCount: 4, createdById: users.director.id, eventId: seasonId, leagueLineups: true, ...extra },
    })
  ).id;
  const teamIds: Record<string, string> = {};
  let rank = 1;
  for (const l of letters) {
    const [letter, number] = typeof l === "string" ? [l, 1] : l;
    const teamId = (await db.team.create({ data: { tournamentId: id, name: `Club ${letter} ${number}`, startingRank: rank++, leagueClubId: clubs[letter], clubTeamNumber: number } })).id;
    await db.teamOfficial.create({ data: { userId: users[`cap${letter}`].id, teamId, role: "CAPTAIN" } });
    captainOf[teamId] = `cap${letter}`;
    teamIds[`${letter}${number}`] = teamId;
  }
  const gen = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id }) });
  expect(gen.status, JSON.stringify(await json(gen.clone()))).toBeLessThan(300);
  return { id, teamIds };
}

async function roundMatches(tournamentId: string, roundNumber: number) {
  return db.teamPairing.findMany({ where: { round: { tournamentId, roundNumber }, awayTeamId: { not: null } }, orderBy: { matchNumber: "asc" } });
}
async function matchOf(tournamentId: string, roundNumber: number, teamId: string) {
  const m = (await roundMatches(tournamentId, roundNumber)).find((x) => x.homeTeamId === teamId || x.awayTeamId === teamId);
  if (!m) throw new Error("no match");
  return m;
}

/** A captain's lineup: squad names per board (null = empty). */
async function captainLineup(teamId: string, matchId: string, names: (string | null)[]) {
  as(captainOf[teamId]);
  const entries = names.flatMap((n, i) => (n ? [{ board: i + 1, squadEntryId: squad[n] }] : []));
  return captainLineupRoute.PUT(req("PUT", { entries }), tp(teamId, matchId));
}
const letterOfTeam = (teamId: string) => captainOf[teamId].slice(3);
const fullNames = (teamId: string) => [1, 2, 3, 4].map((n) => `${letterOfTeam(teamId)}${n}`);

async function boardsOf(matchId: string) {
  return db.boardPairing.findMany({ where: { teamPairingId: matchId }, orderBy: { boardNumber: "asc" } });
}
async function findingsOf(matchId: string, side: "HOME" | "AWAY") {
  const l = await db.matchLineup.findFirst({ where: { teamPairingId: matchId, side }, select: { findings: true, openBlocks: true } });
  return { findings: readFindings(l?.findings ?? null), openBlocks: l?.openBlocks ?? [] };
}
/** Every board between two players decided (a draw); a one-sided board keeps the forfeit it was built with. */
async function drawResults(matchId: string) {
  return (await boardsOf(matchId)).filter((b) => b.blackPlayerId !== null).map((b) => ({ boardPairingId: b.id, result: "DRAW" as const }));
}
async function captainReport(teamId: string, matchId: string, body: unknown) {
  as(captainOf[teamId]);
  return captainReportRoute.POST(req("POST", body), tp(teamId, matchId));
}

beforeAll(async () => {
  await makeUser("director", "ADMIN");
  as("director");
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-match-day", createdById: users.director.id, kind: "LEAGUE_SEASON" } })).id;
  for (const l of "ABCDEFGHIJKLMNOPQRSTUVWX") await makeClub(l);
}, 120_000);

describe("violation mode (SVW WTO § 13 / § 15: played, judged afterwards)", () => {
  test("WARN (default): a captain's lineup out of order is accepted with findings, the boards built, the director mailed", async () => {
    const { id } = await makeDivision("warn", ["A", "B", "C", "D"], { leagueReportMode: "CONFIRM" });
    const [m] = await roundMatches(id, 1);
    const home = letterOfTeam(m.homeTeamId);
    mails.sent.length = 0;
    const res = await captainLineup(m.homeTeamId, m.id, [`${home}2`, `${home}1`, `${home}3`, `${home}4`]);
    const body = await json(res);
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.openBlocks).toEqual([]);
    expect(body.findings.map((f: { rule: string }) => f.rule)).toContain("boardOrder");
    const stored = await findingsOf(m.id, "HOME");
    expect(stored.openBlocks).toEqual([]);
    expect(stored.findings.find((f) => f.rule === "boardOrder")).toMatchObject({ stage: "lineup", name: expect.any(String), acceptedById: null });
    // The director hears of it (fire-and-forget after the commit).
    await vi.waitFor(() => expect(mails.sent.some((s) => s.to === users.director.email)).toBe(true));
    // The finding names no contact data.
    expect(JSON.stringify(stored.findings)).not.toContain("1990");
    // The other side's lineup: the boards are built (no director needed).
    expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    expect(await boardsOf(m.id)).toHaveLength(4);

    // The director's match card and the captains' pages show them; the other team only once it sees the names.
    as("director");
    const card = await json(await directorReportRoute.GET(req("GET"), dp(id, m.id)));
    expect(card.mode).toBe("CONFIRM");
    expect(card.findings.home.map((f: { rule: string }) => f.rule)).toContain("boardOrder");
    expect(JSON.stringify(card.findings)).not.toContain(users.director.id);
    as(captainOf[m.awayTeamId!]);
    const away = await json(await captainMatchRoute.GET(req("GET"), tp(m.awayTeamId!, m.id)));
    expect(away.lineup.opponent.visible).toBe(true);
    expect(away.lineup.opponent.findings.map((f: { rule: string }) => f.rule)).toContain("boardOrder");
  });

  test("WARN: the release flag off and the boards not built — the opponent sees neither names nor findings", async () => {
    const { id } = await makeDivision("warn-hidden", ["E", "F", "G", "H"], { leagueReleaseLineups: false });
    const [m] = await roundMatches(id, 1);
    const home = letterOfTeam(m.homeTeamId);
    expect((await captainLineup(m.homeTeamId, m.id, [`${home}2`, `${home}1`, `${home}3`, `${home}4`])).status).toBe(200);
    as(captainOf[m.awayTeamId!]);
    const away = await json(await captainMatchRoute.GET(req("GET"), tp(m.awayTeamId!, m.id)));
    expect(away.lineup.opponent.visible).toBe(false);
    expect(away.lineup.opponent.findings).toBeNull();
    // The own side sees its findings.
    as(captainOf[m.homeTeamId]);
    const own = await json(await captainMatchRoute.GET(req("GET"), tp(m.homeTeamId, m.id)));
    expect(own.lineup.own.lineup.findings.map((f: { rule: string }) => f.rule)).toContain("boardOrder");
    expect(own.lineup.own.lineup.findings[0]).not.toHaveProperty("acceptedById");
  });

  test("HOLD: the same lineup waits for the director (no boards, no findings stored)", async () => {
    const { id } = await makeDivision("hold", ["I", "J", "K", "L"], { leagueLineupRules: '{"violations":"HOLD"}' });
    const [m] = await roundMatches(id, 1);
    const home = letterOfTeam(m.homeTeamId);
    const res = await captainLineup(m.homeTeamId, m.id, [`${home}2`, `${home}1`, `${home}3`, `${home}4`]);
    const body = await json(res);
    expect(res.status).toBe(200);
    expect(body.openBlocks).toContain("LINEUP_BOARD_ORDER");
    expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    expect(await boardsOf(m.id)).toHaveLength(0);
    expect((await findingsOf(m.id, "HOME")).findings).toEqual([]);
  });

  test("impossible in both modes: a player on no list of the club, the same player twice", async () => {
    for (const slug of ["warn", "hold"]) {
      const t = await db.tournament.findFirstOrThrow({ where: { publicSlug: slug } });
      const [, m] = await roundMatches(t.id, 1);
      const home = letterOfTeam(m.homeTeamId);
      const other = letterOfTeam(m.awayTeamId!);
      const res = await captainLineup(m.homeTeamId, m.id, [`${home}1`, `${other}1`, `${home}3`, `${home}4`]);
      expect(res.status, slug).toBeGreaterThanOrEqual(400);
      const twice = await captainLineup(m.homeTeamId, m.id, [`${home}1`, `${home}1`, `${home}3`, `${home}4`]);
      expect(twice.status, slug).toBeGreaterThanOrEqual(400);
      expect(await db.matchLineup.count({ where: { teamPairingId: m.id, side: "HOME" } })).toBe(0);
    }
  });
});

describe("report modes (SVW WTO § 13 (1) e)", () => {
  test("DIRECT (default): the entry counts at once, by rule; nothing to confirm; the other side may dispute, even after the round", async () => {
    const { id } = await makeDivision("direct", ["M", "N", "O", "P"]);
    const matches = await roundMatches(id, 1);
    for (const m of matches) {
      expect((await captainLineup(m.homeTeamId, m.id, fullNames(m.homeTeamId))).status).toBe(200);
      expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    }
    const [m1, m2] = matches;
    mails.sent.length = 0;
    const res = await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: await drawResults(m1.id) });
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
    let row = await db.teamPairing.findUniqueOrThrow({ where: { id: m1.id } });
    expect(row.reportStatus).toBe("CONFIRMED");
    expect(row.confirmedById).toBeNull();
    expect(row.confirmedAt).not.toBeNull();
    // The other team hears that it counts (no "please confirm").
    await vi.waitFor(() => expect(mails.sent.some((s) => s.subject.startsWith("leagueMail.reportedSubject") || s.subject.includes("reported"))).toBe(true));
    const confirm = await captainReport(m1.awayTeamId!, m1.id, { action: "confirm" });
    expect(confirm.status).toBe(409);
    expect((await json(confirm)).code).toBe("REPORT_COUNTS_AS_REPORTED");
    // The entering side may still correct it.
    expect((await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: await drawResults(m1.id) })).status).toBe(200);
    // The second match reported: nothing holds the round.
    expect((await captainReport(m2.awayTeamId!, m2.id, { action: "enter", results: await drawResults(m2.id) })).status).toBe(200);
    expect((await db.round.findFirstOrThrow({ where: { tournamentId: id, roundNumber: 1 } })).status).toBe("COMPLETED");
    as(captainOf[m1.awayTeamId!]);
    const view = await json(await captainMatchRoute.GET(req("GET"), tp(m1.awayTeamId!, m1.id)));
    expect(view.report.allowed).toEqual(["dispute"]);
    expect(view.report.confirmedByRule).toBe(true);
    const boards = await boardsOf(m1.id);
    const dispute = await captainReport(m1.awayTeamId!, m1.id, { action: "dispute", reason: "Board 1 was won by us", boards: [{ boardPairingId: boards[0].id, claimedResult: "WHITE_WIN" }] });
    expect(dispute.status, JSON.stringify(await json(dispute.clone()))).toBe(200);
    row = await db.teamPairing.findUniqueOrThrow({ where: { id: m1.id } });
    expect(row.reportStatus).toBe("DISPUTED");
    expect(row.confirmedAt).toBeNull();
  });

  test("DIRECTOR: the entry waits for the director; the other side cannot confirm, may dispute", async () => {
    const { id } = await makeDivision("director-mode", ["Q", "R", "S", "T"], { leagueReportMode: "DIRECTOR" });
    const [m] = await roundMatches(id, 1);
    expect((await captainLineup(m.homeTeamId, m.id, fullNames(m.homeTeamId))).status).toBe(200);
    expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    mails.sent.length = 0;
    expect((await captainReport(m.homeTeamId, m.id, { action: "enter", results: await drawResults(m.id) })).status).toBe(200);
    expect((await db.teamPairing.findUniqueOrThrow({ where: { id: m.id } })).reportStatus).toBe("ENTERED");
    await vi.waitFor(() => expect(mails.sent.some((s) => s.to === users.director.email)).toBe(true));
    const confirm = await captainReport(m.awayTeamId!, m.id, { action: "confirm" });
    expect(confirm.status).toBe(409);
    expect((await json(confirm)).code).toBe("REPORT_DIRECTOR_APPROVES");
    as(captainOf[m.awayTeamId!]);
    expect((await json(await captainMatchRoute.GET(req("GET"), tp(m.awayTeamId!, m.id)))).report.allowed).toEqual(["dispute"]);
    // The round stays open until the director approves.
    expect((await db.round.findFirstOrThrow({ where: { tournamentId: id, roundNumber: 1 } })).status).not.toBe("COMPLETED");
    as("director");
    expect((await directorReportRoute.POST(req("POST", { action: "approve" }), dp(id, m.id))).status).toBe(200);
    expect((await db.teamPairing.findUniqueOrThrow({ where: { id: m.id } })).reportStatus).toBe("APPROVED");
  });
});

describe("§ 12 (4): one team per Spieltag", () => {
  test("Saturday and Sunday of a weekend, the division's switch, a postponed match's original day", async () => {
    // Club U: team 1 in "day-1", team 2 in "day-2"; U5 is a regular of team 2 and a reserve of team 1.
    for (const n of [5, 6, 7, 8]) {
      squad[`U${n}`] = (
        await db.squadEntry.create({
          data: { eventId: seasonId, leagueClubId: clubs.U, rank: n, name: `U${n}`, teamNumber: 2, ...(n === 5 ? { reserveTeamNumber: 1, reserveRank: 1 } : {}), status: "APPROVED" },
        })
      ).id;
    }
    const one = await makeDivision("day-1", ["U", "V", "W", "X"], { leagueReportMode: "CONFIRM" });
    const two = await makeDivision("day-2", [["U", 2], "A", "B", "C"], { leagueReportMode: "CONFIRM" });
    const m1 = await matchOf(one.id, 1, one.teamIds.U1);
    const m2 = await matchOf(two.id, 1, two.teamIds.U2);
    await db.teamPairing.update({ where: { id: m1.id }, data: { scheduledAt: new Date("2026-10-10T12:00:00Z") } }); // Saturday
    await db.teamPairing.update({ where: { id: m2.id }, data: { scheduledAt: new Date("2026-10-11T12:00:00Z") } }); // Sunday
    expect((await captainLineup(one.teamIds.U1, m1.id, ["U1", "U2", "U3", "U5"])).status).toBe(200);
    // U5 in team 1 (Saturday) and in team 2 (Sunday): one Spieltag. Nobody has played yet → § 15 (4) Satz 3:
    // eligible only in the lower-ranked team (II) — the finding lands on team I's lineup, not on this one.
    const res = await captainLineup(two.teamIds.U2, m2.id, ["U5", "U6", "U7", "U8"]);
    const body = await json(res);
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.findings).not.toContainEqual({ rule: "sameDay", board: 1 });

    /** The director's live judgement of the side `teamId` of `matchId` in `division`: its `sameDay` violations. */
    const sameDayOf = async (division: string, matchId: string, teamId: string) => {
      as("director");
      const j = await json(await lineupsRoute.GET(req("GET"), dp(division, matchId)));
      const side = j.home.team.id === teamId ? j.home : j.away;
      return side.violations.filter((v: { rule: string }) => v.rule === "sameDay").length;
    };
    const atOne = () => sameDayOf(one.id, m1.id, one.teamIds.U1);
    const atTwo = () => sameDayOf(two.id, m2.id, two.teamIds.U2);
    // Played in neither: the higher team (I) nominated him wrongly.
    expect([await atOne(), await atTwo()]).toEqual([1, 0]);
    // Women's / youth / seniors' championships: every day its own (each division judges with its own value).
    await db.tournament.update({ where: { id: one.id }, data: { leagueLineupRules: '{"weekendIsOneDay":false}' } });
    expect(await atOne()).toBe(0);
    await db.tournament.update({ where: { id: one.id }, data: { leagueLineupRules: null } });

    // Played in one: he played his game for team I on Saturday → eligible there; team II's nomination is the wrong one.
    const opponent = m1.homeTeamId === one.teamIds.U1 ? m1.awayTeamId! : m1.homeTeamId;
    expect((await captainLineup(opponent, m1.id, fullNames(opponent))).status).toBe(200);
    await db.boardPairing.updateMany({ where: { teamPairingId: m1.id }, data: { result: "DRAW" } });
    expect([await atOne(), await atTwo()]).toEqual([0, 1]);

    // A postponement (§ 15 (3) Satz 4): team II's match moved from that Saturday to November — wrongly nominated
    // in the team playing at the later date, whatever was played.
    await db.teamPairing.update({ where: { id: m2.id }, data: { scheduledAt: new Date("2026-11-21T12:00:00Z"), postponedFrom: new Date("2026-10-10T12:00:00Z") } });
    expect([await atOne(), await atTwo()]).toEqual([0, 1]);
    // Team I's match is the later one: the finding moves there.
    await db.teamPairing.update({ where: { id: m1.id }, data: { scheduledAt: new Date("2026-12-05T12:00:00Z"), postponedFrom: new Date("2026-11-21T12:00:00Z") } });
    await db.teamPairing.update({ where: { id: m2.id }, data: { postponedFrom: null } });
    expect([await atOne(), await atTwo()]).toEqual([1, 0]);
    // No longer sharing a Spieltag: nothing.
    await db.teamPairing.update({ where: { id: m1.id }, data: { postponedFrom: null } });
    expect([await atOne(), await atTwo()]).toEqual([0, 0]);
  });

  test("a report judges again the match it shares a Spieltag nomination with (where he played is known now)", async () => {
    const one = await db.tournament.findFirstOrThrow({ where: { publicSlug: "day-1" } });
    const two = await db.tournament.findFirstOrThrow({ where: { publicSlug: "day-2" } });
    const u1 = await db.team.findFirstOrThrow({ where: { tournamentId: one.id, leagueClubId: clubs.U, clubTeamNumber: 1 } });
    const u2 = await db.team.findFirstOrThrow({ where: { tournamentId: two.id, leagueClubId: clubs.U, clubTeamNumber: 2 } });
    const m1 = await matchOf(one.id, 1, u1.id);
    const m2 = await matchOf(two.id, 1, u2.id);
    await db.teamPairing.update({ where: { id: m1.id }, data: { scheduledAt: new Date("2026-10-10T12:00:00Z"), postponedFrom: null } });
    await db.teamPairing.update({ where: { id: m2.id }, data: { scheduledAt: new Date("2026-10-11T12:00:00Z"), postponedFrom: null } });
    const sideOf = (m: { homeTeamId: string }, teamId: string) => (m.homeTeamId === teamId ? "HOME" : "AWAY");
    const sameDayStored = async (m: { id: string; homeTeamId: string }, teamId: string) =>
      (await findingsOf(m.id, sideOf(m, teamId))).findings.filter((f) => f.rule === "sameDay" && f.stage === "report").length;
    expect(await sameDayStored(m1, u1.id)).toBe(0);
    // Team II's match is played and reported: U5 played in both (Saturday for I, Sunday for II) → the higher team (I)
    // nominated him wrongly; team I's match, reported before, is judged again after this report.
    const opponent = m2.homeTeamId === u2.id ? m2.awayTeamId! : m2.homeTeamId;
    expect((await captainLineup(opponent, m2.id, fullNames(opponent))).status).toBe(200);
    const res = await captainReport(u2.id, m2.id, { action: "enter", results: await drawResults(m2.id) });
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
    expect(await sameDayStored(m2, u2.id)).toBe(0);
    expect(await sameDayStored(m1, u1.id)).toBe(1);
  });
});

describe("§ 14 (3) Satz 4: two forfeits for the team despite being named", () => {
  test("at the next nomination the player is no longer eligible for the team (a finding under WARN)", async () => {
    const { id, teamIds } = await makeDivision("forfeits", ["D", "E", "F", "G"], { leagueReportMode: "CONFIRM" });
    const team = teamIds.D1;
    for (const round of [1, 2]) {
      const m = await matchOf(id, round, team);
      for (const t of [m.homeTeamId, m.awayTeamId!]) {
        const res = await captainLineup(t, m.id, fullNames(t));
        expect(res.status).toBe(200);
        // Round 2: one forfeit before — still eligible.
        if (t === team) expect((await json(res)).findings).not.toContainEqual({ rule: "forfeitCap", board: 1 });
      }
      // D1 named on board 1 and lost it by forfeit (did not appear in time).
      const b1 = (await boardsOf(m.id))[0];
      const dIsWhite = (b1.whiteIsHome !== false) === (m.homeTeamId === team);
      await db.boardPairing.update({ where: { id: b1.id }, data: { result: dIsWhite ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT" } });
    }
    const m3 = await matchOf(id, 3, team);
    const res = await captainLineup(team, m3.id, fullNames(team));
    const body = await json(res);
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.findings).toContainEqual({ rule: "forfeitCap", board: 1 });
    const stored = (await findingsOf(m3.id, m3.homeTeamId === team ? "HOME" : "AWAY")).findings.find((f) => f.rule === "forfeitCap");
    expect(stored).toMatchObject({ name: "D1", params: { count: 2, limit: 2 } });
  });
});

describe("§ 15 (3) Satz 1: fewer than half the boards", () => {
  test("WARN: the short side loses every board by forfeit (official score), the played result stays; the director lifts it", async () => {
    const { id } = await makeDivision("short", ["H", "I", "J", "K"]);
    const [m] = await roundMatches(id, 1);
    const home = letterOfTeam(m.homeTeamId);
    // One player of four (the WTO minimum: half the boards = 2).
    const res = await captainLineup(m.homeTeamId, m.id, [`${home}1`, null, null, null]);
    const body = await json(res);
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.findings).toContainEqual({ rule: "minPlayers", board: null });
    expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    const entered = await captainReport(m.homeTeamId, m.id, { action: "enter", results: await drawResults(m.id) });
    expect(entered.status, JSON.stringify(await json(entered.clone()))).toBe(200);
    let boards = await boardsOf(m.id);
    expect(boards[0].result).toBe("DRAW");
    for (const b of boards) {
      const homeIsWhite = b.whiteIsHome !== false;
      expect(b.officialResult, `board ${b.boardNumber}`).toBe(homeIsWhite ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT");
    }
    let finding = (await findingsOf(m.id, "HOME")).findings.find((f) => f.rule === "minPlayers" && f.stage === "report");
    expect(finding).toMatchObject({ sanction: "applied", params: { count: 1, limit: 2 } });

    // The director lifts it: the official score cleared, the finding marked lifted, not applied again.
    as("director");
    const lift = await directorReportRoute.POST(req("POST", { action: "official", boards: boards.map((b) => ({ boardPairingId: b.id, officialResult: null })) }), dp(id, m.id));
    expect(lift.status, JSON.stringify(await json(lift.clone()))).toBe(200);
    boards = await boardsOf(m.id);
    expect(boards.every((b) => b.officialResult === null)).toBe(true);
    finding = (await findingsOf(m.id, "HOME")).findings.find((f) => f.rule === "minPlayers" && f.stage === "report");
    expect(finding?.sanction).toBe("lifted");
    expect((await captainReport(m.homeTeamId, m.id, { action: "enter", results: await drawResults(m.id) })).status).toBe(200);
    expect((await boardsOf(m.id)).every((b) => b.officialResult === null)).toBe(true);
  });

  test("HOLD: recorded, the director decides (no official score)", async () => {
    const { id } = await makeDivision("short-hold", ["L", "M", "N", "O"], { leagueLineupRules: '{"violations":"HOLD"}' });
    const [m] = await roundMatches(id, 1);
    const home = letterOfTeam(m.homeTeamId);
    // Held lineup accepted by the director, then the report.
    as("director");
    const lineupSideRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/[side]/route");
    const put = await lineupSideRoute.PUT(req("PUT", { entries: [{ board: 1, squadEntryId: squad[`${home}1`] }] }, "?ack=LINEUP_MIN_PLAYERS"), {
      params: Promise.resolve({ id, matchId: m.id, side: "home" }),
    });
    expect(put.status, JSON.stringify(await json(put.clone()))).toBe(200);
    expect((await findingsOf(m.id, "HOME")).findings.find((f) => f.rule === "minPlayers")).toMatchObject({ acceptedById: users.director.id });
    expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    expect((await captainReport(m.homeTeamId, m.id, { action: "enter", results: await drawResults(m.id) })).status).toBe(200);
    expect((await boardsOf(m.id)).every((b) => b.officialResult === null)).toBe(true);
    expect((await findingsOf(m.id, "HOME")).findings.find((f) => f.rule === "minPlayers" && f.stage === "report")).toMatchObject({ params: { count: 1, limit: 2 } });
  });

  test("offline push: results the push brought over unchanged lineups are judged again (recorded, no sanction)", async () => {
    const { recheckPushedLineups } = await import("@/lib/league/lineup-recheck");
    const { id } = await makeDivision("short-pushed", ["T", "U", "V", "W"]);
    const [m] = await roundMatches(id, 1);
    const home = letterOfTeam(m.homeTeamId);
    expect((await captainLineup(m.homeTeamId, m.id, [`${home}1`, null, null, null])).status).toBe(200);
    expect((await captainLineup(m.awayTeamId!, m.id, fullNames(m.awayTeamId!))).status).toBe(200);
    // The push writes the results entered offline (the lineups came back unchanged).
    for (const r of await drawResults(m.id)) await db.boardPairing.update({ where: { id: r.boardPairingId }, data: { result: r.result } });
    const reportStage = async () => (await findingsOf(m.id, "HOME")).findings.find((f) => f.rule === "minPlayers" && f.stage === "report");
    expect(await reportStage()).toBeUndefined();

    // A push that changed no result judges nothing.
    expect(await recheckPushedLineups(db, id, { matchIds: [], since: new Date(), resultMatchIds: [] })).toEqual([]);
    expect(await reportStage()).toBeUndefined();

    expect(await recheckPushedLineups(db, id, { matchIds: [], since: new Date(), resultMatchIds: [m.id] })).toEqual([]);
    const finding = await reportStage();
    expect(finding).toMatchObject({ params: { count: 1, limit: 2 } });
    expect(finding?.sanction).toBeUndefined();
    // The § 15 (3) sanction is the director's to apply after a push: no official score written.
    expect((await boardsOf(m.id)).every((b) => b.officialResult === null)).toBe(true);
  });
});

// League WTO port, phase 4 review: the director's one click (§ 15 (3) Satz 3 /
// § 15 (4) Satz 1 "Dies muss von der zuständigen Spielleitung korrigiert
// werden") — written as the official score, the played results kept.
describe("the director's sanctions", () => {
  test("§ 15 (3) Satz 3: the boards nominated too low, lifted again; § 15 (4) wins over the order (the whole match)", async () => {
    const { id } = await makeDivision("sanctions", ["P", "Q", "R", "S"], { leagueReportMode: "CONFIRM" });
    const [m1, m2] = await roundMatches(id, 1);
    const home = letterOfTeam(m1.homeTeamId);
    // Out of order: the first of the list on board 2 → too low.
    expect((await captainLineup(m1.homeTeamId, m1.id, [`${home}2`, `${home}1`, `${home}3`, `${home}4`])).status).toBe(200);
    expect((await captainLineup(m1.awayTeamId!, m1.id, fullNames(m1.awayTeamId!))).status).toBe(200);

    as("director");
    // No results yet: nothing to sanction.
    expect((await json(await directorReportRoute.GET(req("GET"), dp(id, m1.id)))).sanctions).toEqual({ home: null, away: null });
    expect((await captainReport(m1.homeTeamId, m1.id, { action: "enter", results: await drawResults(m1.id) })).status).toBe(200);
    as("director");
    let card = await json(await directorReportRoute.GET(req("GET"), dp(id, m1.id)));
    expect(card.sanctions).toEqual({ home: { kind: "order", boards: [2], applied: false }, away: null });
    // A side without a finding: refused, nothing written.
    const none = await directorReportRoute.POST(req("POST", { action: "sanction", side: "away" }), dp(id, m1.id));
    expect(none.status).toBe(409);
    expect((await json(none)).code).toBe("reportSanctionNone");

    const applied = await directorReportRoute.POST(req("POST", { action: "sanction", side: "home" }), dp(id, m1.id));
    expect(applied.status, JSON.stringify(await json(applied.clone()))).toBe(200);
    let boards = await boardsOf(m1.id);
    for (const b of boards) {
      const homeIsWhite = b.whiteIsHome !== false;
      expect(b.result, `board ${b.boardNumber}`).toBe("DRAW");
      expect(b.officialResult, `board ${b.boardNumber}`).toBe(b.boardNumber === 2 ? (homeIsWhite ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT") : null);
    }
    const row = await db.teamPairing.findUniqueOrThrow({ where: { id: m1.id } });
    expect([row.homeScore, row.awayScore]).toEqual([1.5, 2.5]);
    const order = (await findingsOf(m1.id, "HOME")).findings.find((f) => f.rule === "boardOrder");
    expect(order).toMatchObject({ sanction: "applied", sanctionById: users.director.id, sanctionBoards: [2] });
    // Audited (the trail's official step, the sanction in its meta).
    const audit = await db.tournamentAuditEvent.findFirst({ where: { tournamentId: id, entityId: m1.id, type: "RESULT_OVERRIDDEN" }, orderBy: { createdAt: "desc" } });
    expect((audit?.payload as { meta: { sanction: unknown } }).meta.sanction).toEqual({ side: "home", kind: "order", lift: false, boards: [2] });
    // The captains see it, without who applied it.
    as(captainOf[m1.homeTeamId]);
    const own = await json(await captainMatchRoute.GET(req("GET"), tp(m1.homeTeamId, m1.id)));
    const seen = own.lineup.own.lineup.findings.find((f: { rule: string }) => f.rule === "boardOrder");
    expect(seen).toMatchObject({ sanction: "applied", sanctionBoards: [2] });
    expect(JSON.stringify(own.lineup.own.lineup.findings)).not.toContain(users.director.id);
    // Twice: refused.
    as("director");
    expect((await json(await directorReportRoute.POST(req("POST", { action: "sanction", side: "home" }), dp(id, m1.id)))).code).toBe("reportSanctionApplied");

    // Lifted: the official score cleared, the findings marked.
    const lifted = await directorReportRoute.POST(req("POST", { action: "sanction", side: "home", lift: true }), dp(id, m1.id));
    expect(lifted.status).toBe(200);
    boards = await boardsOf(m1.id);
    expect(boards.every((b) => b.officialResult === null)).toBe(true);
    expect((await findingsOf(m1.id, "HOME")).findings.find((f) => f.rule === "boardOrder")?.sanction).toBe("lifted");
    card = await json(await directorReportRoute.GET(req("GET"), dp(id, m1.id)));
    expect(card.sanctions.home).toEqual({ kind: "order", boards: [2], applied: false });

    // § 15 (4) wins: out of order AND a player of another team's list (teamList) → the whole match.
    const h2 = letterOfTeam(m2.homeTeamId);
    squad[`${h2}9`] = (
      await db.squadEntry.create({ data: { eventId: seasonId, leagueClubId: clubs[h2], rank: 9, name: `${h2}9`, teamNumber: 2, status: "APPROVED" } })
    ).id;
    const lineup = await captainLineup(m2.homeTeamId, m2.id, [`${h2}2`, `${h2}1`, `${h2}9`, `${h2}4`]);
    expect((await json(lineup)).findings).toEqual(expect.arrayContaining([{ rule: "boardOrder", board: 2 }, { rule: "teamList", board: 3 }]));
    expect((await captainLineup(m2.awayTeamId!, m2.id, fullNames(m2.awayTeamId!))).status).toBe(200);
    expect((await captainReport(m2.homeTeamId, m2.id, { action: "enter", results: await drawResults(m2.id) })).status).toBe(200);
    as("director");
    expect((await json(await directorReportRoute.GET(req("GET"), dp(id, m2.id)))).sanctions.home).toEqual({ kind: "ineligible", boards: [1, 2, 3, 4], applied: false });
    expect((await directorReportRoute.POST(req("POST", { action: "sanction", side: "home" }), dp(id, m2.id))).status).toBe(200);
    const whole = await db.teamPairing.findUniqueOrThrow({ where: { id: m2.id } });
    expect([whole.homeScore, whole.awayScore]).toEqual([0, 4]);
    expect((await boardsOf(m2.id)).every((b) => b.result === "DRAW" && b.officialResult !== null)).toBe(true);
    // The other side cannot be sanctioned meanwhile.
    expect((await json(await directorReportRoute.POST(req("POST", { action: "sanction", side: "away" }), dp(id, m2.id)))).code).toBe("reportSanctionNone");
  });

  test("a board cleared again loses its official score: the sanction counts as lifted; a new lineup starts the report findings over", async () => {
    const t = await db.tournament.findFirstOrThrow({ where: { publicSlug: "sanctions" } });
    const [, m2] = await roundMatches(t.id, 1);
    as("director");
    const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
    const b1 = (await boardsOf(m2.id))[0];
    const cleared = await roundRoute.PATCH(req("PATCH", { boardResults: [{ boardPairingId: b1.id, result: "NOT_PLAYED" }] }, "?ack=RESULT_OVERRIDE"), {
      params: Promise.resolve({ id: t.id, roundNumber: "1" }),
    });
    expect(cleared.status, JSON.stringify(await json(cleared.clone()))).toBe(200);
    expect((await boardsOf(m2.id))[0].officialResult).toBeNull();
    const home = (await findingsOf(m2.id, "HOME")).findings;
    expect(home.filter((f) => f.rule === "teamList" || f.rule === "boardOrder").every((f) => f.sanction === "lifted")).toBe(true);

    // Every board open again: the away side changes its lineup, the boards are rebuilt.
    const rest = (await boardsOf(m2.id)).filter((b) => b.result !== "NOT_PLAYED").map((b) => ({ boardPairingId: b.id, result: "NOT_PLAYED" }));
    expect((await roundRoute.PATCH(req("PATCH", { boardResults: rest }, "?ack=RESULT_OVERRIDE"), { params: Promise.resolve({ id: t.id, roundNumber: "1" }) })).status).toBe(200);
    const lineupSideRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/lineups/[side]/route");
    const away = letterOfTeam(m2.awayTeamId!);
    const put = await lineupSideRoute.PUT(req("PUT", { entries: [1, 2, 3, 4].map((n) => ({ board: n, squadEntryId: squad[`${away}${n}`] })) }), {
      params: Promise.resolve({ id: t.id, matchId: m2.id, side: "away" }),
    });
    expect(put.status, JSON.stringify(await json(put.clone()))).toBe(200);
    const after = (await findingsOf(m2.id, "HOME")).findings;
    expect(after.every((f) => f.stage === "lineup" && f.sanction === undefined)).toBe(true);
    expect(after.map((f) => f.rule)).toEqual(expect.arrayContaining(["boardOrder", "teamList"]));
  });
});
