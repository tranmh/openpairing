/**
 * The next season (league WTO port, phase 6; SVW WTO § 11) on a real Prisma
 * client over PGlite:
 * - `applySeasonRollover` carries every club's squad list as PENDING entries
 *   (rank renumbered, team / reserve numbers, guest flag, e-mail; a number the
 *   club no longer fields cleared, a rejected entry left behind), the
 *   officials, and leaves every carried team's participation unconfirmed;
 *   `sendNextSeasonMails` mails the officials once per address;
 * - the team move route: a team with its members, officials and club to
 *   another division of the season; refused (explained, class ii) once a
 *   division has a round, outside the season, and for a foreign arbiter.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-next-season-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
const mails = vi.hoisted(() => [] as { to: string; subject: string }[]);
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: vi.fn(async (m: { to: string; subject: string }) => {
    mails.push({ to: m.to, subject: m.subject });
    return true;
  }),
}));

const { db } = await import("@/lib/db");
const { planSeasonRollover } = await import("@/lib/league/rollover");
const { applySeasonRollover } = await import("@/lib/league/rollover-apply");
const { sendNextSeasonMails } = await import("@/lib/league/league-mail");
const moveRoute = await import("@/app/api/tournaments/[id]/teams/[teamId]/move/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const as = (key: string) => {
  actor.session = { user: { ...users[key] } };
};
let seasonId = "";
const ids: Record<string, string> = {};

beforeAll(async () => {
  for (const [key, role] of [
    ["director", "ARBITER"],
    ["foreign", "ARBITER"],
    ["capA", "PLAYER"],
    ["capB", "PLAYER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key.toLowerCase()}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
  seasonId = (
    await db.event.create({
      data: { name: "Season 2026/27", publicSlug: "season-ns", createdById: users.director.id, kind: "LEAGUE_SEASON", dateFrom: new Date("2026-09-01"), dateTo: new Date("2027-04-30") },
    })
  ).id;
  ids.clubA = (await db.leagueClub.create({ data: { name: "Club A", createdById: users.director.id } })).id;
  ids.clubB = (await db.leagueClub.create({ data: { name: "Club B", createdById: users.director.id } })).id;
}, 120_000);

describe("applySeasonRollover: squads, participation, officials (§ 11, phase 6)", () => {
  test("carries the squad lists PENDING with their team and reserve places, clears the participation", async () => {
    const div = (name: string, slug: string, level: number, parent: string | null) =>
      db.tournament.create({
        data: { name, publicSlug: slug, type: "RR_TEAM", status: "COMPLETED", rounds: 1, boardCount: 4, createdById: users.director.id, eventId: seasonId, leagueLevel: level, parentDivisionId: parent },
      });
    const upper = await div("Oberliga", "ol-ns", 1, null);
    const lower = await div("Landesliga", "ll-ns", 2, upper.id);
    const confirmed = new Date("2026-08-01");
    const team = (tournamentId: string, name: string, rank: number, clubId: string, number: number) =>
      db.team.create({ data: { tournamentId, name, startingRank: rank, leagueClubId: clubId, clubTeamNumber: number, participationConfirmedAt: confirmed } });
    const a1 = await team(upper.id, "Club A", 1, ids.clubA, 1);
    const o2 = await team(upper.id, "Club B", 2, ids.clubB, 1);
    const a2 = await team(lower.id, "Club A II", 1, ids.clubA, 2);
    const l2 = await team(lower.id, "Club B II", 2, ids.clubB, 2);
    await db.teamOfficial.createMany({
      data: [
        { userId: users.capA.id, teamId: a1.id, role: "CAPTAIN" },
        { userId: users.capA.id, teamId: a2.id, role: "DEPUTY" },
        { userId: users.capB.id, teamId: l2.id, role: "CAPTAIN" },
      ],
    });
    const entry = (rank: number, name: string, extra: Record<string, unknown> = {}) =>
      db.squadEntry.create({ data: { eventId: seasonId, leagueClubId: ids.clubA, rank, name, status: "APPROVED", approvedAt: confirmed, approvedById: users.director.id, ...extra } });
    await entry(1, "First", { teamNumber: 1, email: "first@example.org", ratingNational: 2100 });
    await entry(2, "Rejected", { teamNumber: 1, status: "REJECTED" });
    await entry(3, "Reserve", { teamNumber: 2, reserveTeamNumber: 1, reserveRank: 1, isGuest: true });
    await entry(4, "Third team", { teamNumber: 3 });

    const plan = planSeasonRollover({
      season: { id: seasonId, kind: "LEAGUE_SEASON", hasNextSeason: false },
      divisions: [
        {
          id: upper.id, name: upper.name, type: "RR_TEAM", status: "COMPLETED", leagueLevel: 1, promotionSlots: 0, relegationSlots: 0, parentDivisionId: null,
          teams: [a1, o2].map((t) => ({ id: t.id, name: t.name, shortName: null, leagueClubId: t.leagueClubId, clubTeamNumber: t.clubTeamNumber })),
          standings: [{ teamId: a1.id, rank: 1 }, { teamId: o2.id, rank: 2 }],
        },
        {
          id: lower.id, name: lower.name, type: "RR_TEAM", status: "COMPLETED", leagueLevel: 2, promotionSlots: 0, relegationSlots: 0, parentDivisionId: upper.id,
          teams: [a2, l2].map((t) => ({ id: t.id, name: t.name, shortName: null, leagueClubId: t.leagueClubId, clubTeamNumber: t.clubTeamNumber })),
          standings: [{ teamId: a2.id, rank: 1 }, { teamId: l2.id, rank: 2 }],
        },
      ],
    });
    expect(plan.refusals).toEqual([]);

    const applied = await db.$transaction((tx) =>
      applySeasonRollover(tx, {
        sourceEventId: seasonId,
        plan,
        next: { name: "Season 2027/28", seasonLabel: "2027/28", publicSlug: "season-ns-2027" },
        userId: users.director.id,
        carryOfficials: true,
        carrySquads: true,
      }),
    );
    expect(applied.squadEntriesCarried).toBe(3);
    expect(applied.officialsCarried).toBe(3);

    const carried = await db.squadEntry.findMany({ where: { eventId: applied.eventId }, orderBy: { rank: "asc" } });
    expect(carried.map((e) => [e.rank, e.name, e.teamNumber, e.reserveTeamNumber, e.reserveRank, e.isGuest, e.status, e.email, e.approvedAt, e.ratingNational])).toEqual([
      [1, "First", 1, null, null, false, "PENDING", "first@example.org", null, 2100],
      [2, "Reserve", 2, 1, 1, true, "PENDING", null, null, 0],
      // Club A fields no third team next season: the entry stays on the club's list without a team.
      [3, "Third team", null, null, null, false, "PENDING", null, null, 0],
    ]);

    const nextTeams = await db.team.findMany({ where: { tournament: { eventId: applied.eventId } }, select: { participationConfirmedAt: true } });
    expect(nextTeams).toHaveLength(4);
    expect(nextTeams.every((t) => t.participationConfirmedAt === null)).toBe(true);

    mails.length = 0;
    const sent = await sendNextSeasonMails({ eventId: applied.eventId, locale: "en" });
    // capA (two teams, one mail) and capB.
    expect(sent).toBe(2);
    expect(mails.map((m) => m.to).sort()).toEqual(["capa@example.org", "capb@example.org"]);
    // Rate limited per season: a second call sends nothing.
    expect(await sendNextSeasonMails({ eventId: applied.eventId, locale: "en" })).toBe(0);
  });
});

describe("POST /api/tournaments/[id]/teams/[teamId]/move", () => {
  const post = (tournamentId: string, teamId: string, body: unknown) =>
    moveRoute.POST(
      new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ id: tournamentId, teamId }) },
    );

  let source = "";
  let target = "";
  let teamId = "";
  let playerIds: string[] = [];

  beforeAll(async () => {
    const event = await db.event.create({ data: { name: "Season move", publicSlug: "season-move", createdById: users.director.id, kind: "LEAGUE_SEASON" } });
    const div = (name: string, slug: string) =>
      db.tournament.create({ data: { name, publicSlug: slug, type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: users.director.id, eventId: event.id } });
    source = (await div("Gruppe A", "move-a")).id;
    target = (await div("Gruppe B", "move-b")).id;
    await db.team.create({ data: { tournamentId: target, name: "Resident", startingRank: 1 } });
    await db.player.create({ data: { tournamentId: target, name: "Resident player", startingRank: 1 } });
    const team = await db.team.create({ data: { tournamentId: source, name: "Club A III", startingRank: 1, leagueClubId: ids.clubA, clubTeamNumber: 3, drawNumber: 1 } });
    teamId = team.id;
    playerIds = [];
    for (const [i, name] of ["Board one", "Board two"].entries()) {
      const p = await db.player.create({ data: { tournamentId: source, name, startingRank: i + 1 } });
      await db.teamMember.create({ data: { teamId, playerId: p.id, boardNumber: i + 1 } });
      playerIds.push(p.id);
    }
    await db.teamOfficial.create({ data: { userId: users.capA.id, teamId, role: "CAPTAIN" } });
  });

  test("a foreign arbiter is refused", async () => {
    as("foreign");
    expect((await post(source, teamId, { targetTournamentId: target })).status).toBe(403);
  });

  test("a tournament outside the season: TEAM_MOVE_OTHER_SEASON", async () => {
    const other = await db.tournament.create({ data: { name: "Elsewhere", publicSlug: "move-elsewhere", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: users.director.id } });
    as("director");
    const res = await post(source, teamId, { targetTournamentId: other.id });
    expect(res.status).toBe(409);
    expect((await res.json()).block).toMatchObject({ code: "TEAM_MOVE_OTHER_SEASON", overridable: false });
  });

  test("moves the team with its players, club and officials; the target's ranks follow", async () => {
    as("director");
    const res = await post(source, teamId, { targetTournamentId: target });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect(await res.json()).toMatchObject({ teamId, targetTournamentId: target, players: 2 });
    const team = await db.team.findUniqueOrThrow({ where: { id: teamId }, include: { officials: true, members: { orderBy: { boardNumber: "asc" } } } });
    expect(team).toMatchObject({ tournamentId: target, leagueClubId: ids.clubA, clubTeamNumber: 3, drawNumber: null, startingRank: 2 });
    expect(team.officials.map((o) => o.userId)).toEqual([users.capA.id]);
    expect(team.members.map((m) => m.playerId)).toEqual(playerIds);
    const players = await db.player.findMany({ where: { id: { in: playerIds } }, orderBy: { startingRank: "asc" } });
    expect(players.map((p) => [p.tournamentId, p.startingRank])).toEqual([
      [target, 2],
      [target, 3],
    ]);
    const audit = await db.tournamentAuditEvent.findMany({ where: { entityId: teamId, type: "TEAM_UPDATED" } });
    expect(audit.map((a) => a.tournamentId).sort()).toEqual([source, target].sort());
  });

  test("a division with a round: TEAM_MOVE_STARTED", async () => {
    await db.round.create({ data: { tournamentId: target, roundNumber: 1, status: "PAIRED" } });
    as("director");
    const res = await post(target, teamId, { targetTournamentId: source });
    expect(res.status).toBe(409);
    expect((await res.json()).block).toMatchObject({ code: "TEAM_MOVE_STARTED", overridable: false });
    expect((await db.team.findUniqueOrThrow({ where: { id: teamId } })).tournamentId).toBe(target);
  });
});
