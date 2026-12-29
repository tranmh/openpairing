/**
 * League WTO port, phase 7 — SVW WTO § 14 (6) and the postponement mails
 * (docs/plans/league-wto-port.md; rule text docs/plans/league-wto-rules.md)
 * on a real Prisma client over PGlite, through the routes:
 *
 * - a direct postpone past the next round's day: POSTPONEMENT_PAST_NEXT_ROUND
 *   (class i), accepted it moves; both teams' officials and both clubs'
 *   contacts are mailed, one mail per address;
 * - a match of the last round is not moved: POSTPONEMENT_LAST_ROUND;
 * - a request names both rules (`ruleBlocks`); the other side and the
 *   directors are mailed; the consent mails the requester and the directors;
 *   the approval asks for the block and mails both teams and both clubs;
 * - a team tournament outside a league season: no § 14 (6), no mail.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-postpone-wto-"));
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
const { sendEmail } = await import("@/lib/email");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const matchRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/route");
const postponementsRoute = await import("@/app/api/tournaments/[id]/team-matches/[matchId]/postponements/route");
const requestRoute = await import("@/app/api/tournaments/[id]/postponements/[requestId]/route");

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

let directorId = "";
let seasonId = "";
const DAYS = ["2026-10-04T12:00:00.000Z", "2026-11-08T13:00:00.000Z", "2027-01-17T13:00:00.000Z"];

beforeAll(async () => {
  const u = await db.user.create({ data: { email: "director@example.org", name: "Director", role: "ADMIN" } });
  directorId = u.id;
  actor.session = { user: { id: u.id, role: "ADMIN", email: u.email, name: "Director" } };
  seasonId = (await db.event.create({ data: { name: "Season", publicSlug: "season-postpone-wto", createdById: u.id, kind: "LEAGUE_SEASON" } })).id;
}, 60_000);

/** A one-board RR_TEAM of four teams, its schedule and match days; in the season when `league`. */
async function makeDivision(slug: string, league: boolean) {
  const id = (
    await db.tournament.create({
      data: { name: slug, publicSlug: slug, type: "RR_TEAM", rounds: 3, boardCount: 1, createdById: directorId, ...(league ? { eventId: seasonId } : {}) },
    })
  ).id;
  const teams: string[] = [];
  for (let i = 0; i < 4; i++) {
    const club = await db.leagueClub.create({ data: { name: `${slug} Club ${i}`, contactEmail: `club${i}-${slug}@example.org`, createdById: directorId } });
    const team = await db.team.create({ data: { tournamentId: id, name: `${slug}-T${i}`, startingRank: i + 1, leagueClubId: club.id, clubTeamNumber: 1 } });
    const p = await db.player.create({ data: { tournamentId: id, name: `${slug}-P${i}`, startingRank: i + 1, ratingNational: 2000 - i } });
    await db.teamMember.create({ data: { teamId: team.id, playerId: p.id, boardNumber: 1 } });
    const captain = await db.user.create({ data: { email: `captain${i}-${slug}@example.org`, name: `Captain ${i}`, role: "PLAYER" } });
    await db.teamOfficial.create({ data: { teamId: team.id, userId: captain.id, role: "CAPTAIN" } });
    teams.push(team.id);
  }
  const gen = await roundsRoute.POST(req("POST", {}, "?ack=STARTING_ORDER_UNSORTED"), { params: Promise.resolve({ id }) });
  expect(gen.status, JSON.stringify(await json(gen.clone()))).toBeLessThan(300);
  await db.roundSchedule.createMany({ data: DAYS.map((d, i) => ({ tournamentId: id, roundNumber: i + 1, dateTime: new Date(d) })) });
  return { id, teams };
}

const matchOf = async (tournamentId: string, roundNumber: number) =>
  db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId, roundNumber }, awayTeamId: { not: null } }, orderBy: { matchNumber: "asc" } });
const mp = (id: string, matchId: string) => ({ params: Promise.resolve({ id, matchId }) });

/** The recipients of the mails sent since `before` (the mail is sent after the commit). */
async function mailsAfter(before: number, expected: number) {
  const mock = vi.mocked(sendEmail);
  await vi.waitFor(() => expect(mock.mock.calls.length - before).toBe(expected));
  return mock.mock.calls.slice(before).map((c) => (c[0] as { to: string }).to).sort();
}

describe("SVW WTO § 14 (6) and the postponement mails", () => {
  it("a direct postpone past the next round's day asks first, then moves and mails both teams and clubs", async () => {
    const { id } = await makeDivision("pw-direct", true);
    const m = await matchOf(id, 1);
    const asked = await matchRoute.PATCH(req("PATCH", { postpone: true, scheduledAt: "2026-11-15T12:00:00.000Z" }), mp(id, m.id));
    expect(asked.status).toBe(409);
    const body = await json(asked);
    expect(body.code).toBe("POSTPONEMENT_PAST_NEXT_ROUND");
    expect(body.block.acceptable ?? true).toBeTruthy();
    expect((await db.teamPairing.findUniqueOrThrow({ where: { id: m.id } })).scheduledAt).toBeNull();

    // Exactly on the next round's day: no block (S. 1 "bis zur nächsten Runde").
    const before = vi.mocked(sendEmail).mock.calls.length;
    const sameDay = await matchRoute.PATCH(req("PATCH", { postpone: true, scheduledAt: "2026-11-08T09:00:00.000Z" }), mp(id, m.id));
    expect(sameDay.status, JSON.stringify(await json(sameDay.clone()))).toBe(200);
    const to = await mailsAfter(before, 4);
    // Two officials and two club contacts: the match's teams only.
    const teams = await db.team.findMany({ where: { id: { in: [m.homeTeamId, m.awayTeamId!] } }, orderBy: { startingRank: "asc" } });
    const nums = teams.map((t) => t.name.split("-T")[1]);
    expect(to).toEqual([...nums.map((n) => `captain${n}-pw-direct@example.org`), ...nums.map((n) => `club${n}-pw-direct@example.org`)].sort());

    // Accepted: it moves past the next round.
    const later = await matchRoute.PATCH(
      req("PATCH", { postpone: true, scheduledAt: "2026-11-15T12:00:00.000Z", acknowledge: ["POSTPONEMENT_PAST_NEXT_ROUND"] }),
      mp(id, m.id),
    );
    expect(later.status, JSON.stringify(await json(later.clone()))).toBe(200);
    expect((await db.teamPairing.findUniqueOrThrow({ where: { id: m.id } })).scheduledAt?.toISOString()).toBe("2026-11-15T12:00:00.000Z");
  });

  it("a match of the last round is not moved, earlier or later", async () => {
    const { id } = await makeDivision("pw-last", true);
    const m = await matchOf(id, 3);
    for (const at of ["2027-01-24T13:00:00.000Z", "2027-01-10T13:00:00.000Z"]) {
      const res = await matchRoute.PATCH(req("PATCH", { postpone: true, scheduledAt: at }), mp(id, m.id));
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("POSTPONEMENT_LAST_ROUND");
    }
    const accepted = await matchRoute.PATCH(req("PATCH", { postpone: true, scheduledAt: "2027-01-10T13:00:00.000Z", acknowledge: ["POSTPONEMENT_LAST_ROUND"] }), mp(id, m.id));
    expect(accepted.status).toBe(200);
  });

  it("a request names the rules and mails; the consent and the approval mail; the approval asks for the block", async () => {
    const { id } = await makeDivision("pw-request", true);
    const m = await matchOf(id, 2);
    const teams = await db.team.findMany({ where: { id: { in: [m.homeTeamId, m.awayTeamId!] } } });
    const nums = teams.map((t) => t.name.split("-T")[1]);
    let before = vi.mocked(sendEmail).mock.calls.length;
    const created = await postponementsRoute.POST(req("POST", { proposedAt: "2027-01-24T13:00:00.000Z" }), mp(id, m.id));
    expect(created.status, JSON.stringify(await json(created.clone()))).toBe(201);
    const c = await json(created);
    expect(c.ruleBlocks).toEqual(["POSTPONEMENT_PAST_NEXT_ROUND"]);
    expect(c.mail).toBeUndefined();
    // The director asked (no side): both teams' officials and the director.
    expect(await mailsAfter(before, 3)).toEqual([...nums.map((n) => `captain${n}-pw-request@example.org`), "director@example.org"].sort());

    const rp = { params: Promise.resolve({ id, requestId: c.request.id }) };
    before = vi.mocked(sendEmail).mock.calls.length;
    expect((await requestRoute.PATCH(req("PATCH", { action: "consent" }), rp)).status).toBe(200);
    // The requester (the director) — one mail per address.
    expect(await mailsAfter(before, 1)).toEqual(["director@example.org"]);

    const asked = await requestRoute.PATCH(req("PATCH", { action: "approve" }), { params: Promise.resolve({ id, requestId: c.request.id }) });
    expect(asked.status).toBe(409);
    expect((await json(asked)).code).toBe("POSTPONEMENT_PAST_NEXT_ROUND");
    before = vi.mocked(sendEmail).mock.calls.length;
    const approved = await requestRoute.PATCH(req("PATCH", { action: "approve", acknowledge: ["POSTPONEMENT_PAST_NEXT_ROUND"] }), {
      params: Promise.resolve({ id, requestId: c.request.id }),
    });
    expect(approved.status, JSON.stringify(await json(approved.clone()))).toBe(200);
    expect(await mailsAfter(before, 4)).toEqual([...nums.map((n) => `captain${n}-pw-request@example.org`), ...nums.map((n) => `club${n}-pw-request@example.org`)].sort());
  });

  it("a team tournament outside a league season: no § 14 (6), no mail", async () => {
    const { id } = await makeDivision("pw-plain", false);
    const m = await matchOf(id, 3);
    const before = vi.mocked(sendEmail).mock.calls.length;
    const res = await matchRoute.PATCH(req("PATCH", { postpone: true, scheduledAt: "2027-02-01T13:00:00.000Z" }), mp(id, m.id));
    expect(res.status, JSON.stringify(await json(res.clone()))).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(vi.mocked(sendEmail).mock.calls.length).toBe(before);
  });
});
