/**
 * The club rating routes on a real Prisma client over PGlite, every guard
 * real (only the session is mocked): the three confirmation rules, the
 * recalculation after a correction and a settings change, a player of two
 * clubs, and club tournaments (docs/plans/club-rating.md).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-club-rating-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));

const { db } = await import("@/lib/db");
const ratingRoute = await import("@/app/api/league/clubs/[id]/rating/route");
const membersRoute = await import("@/app/api/league/clubs/[id]/members/route");
const memberRoute = await import("@/app/api/league/clubs/[id]/members/[memberId]/route");
const inviteRoute = await import("@/app/api/league/clubs/[id]/members/[memberId]/invite/route");
const joinRoute = await import("@/app/api/league/clubs/join/route");
const gamesRoute = await import("@/app/api/league/clubs/[id]/games/route");
const gameRoute = await import("@/app/api/league/clubs/[id]/games/[gameId]/route");
const decisionRoute = await import("@/app/api/league/clubs/[id]/games/[gameId]/decision/route");
const tournamentsRoute = await import("@/app/api/league/clubs/[id]/rating-tournaments/route");
const tournamentRoute = await import("@/app/api/league/clubs/[id]/rating-tournaments/[tournamentId]/route");
const clubsRoute = await import("@/app/api/league/clubs/route");
const eventsRoute = await import("@/app/api/league/clubs/[id]/tournaments/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const { loadPublicBracket } = await import("@/lib/knockout/load-public-bracket");
const { matchOfBracket } = await import("@/lib/knockout/match-view");
const { loadClubRatings } = await import("@/lib/club-rating/load");
const { loadClubEvent, loadClubEvents } = await import("@/lib/club-rating/club-events");
const { aggregateTournaments, findPlayersForProfileKey } = await import("@/lib/profile/aggregate");
const { checkPairingOrder } = await import("@/lib/pairing/preflight-sort-check");
const { loadClubRatingAccess } = await import("@/lib/auth-helpers");
const playersRoute = await import("@/app/api/league/clubs/[id]/rating-tournaments/[tournamentId]/players/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (body?: unknown) =>
  new Request("http://localhost/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });

const users: Record<string, { id: string; role: string; email: string; name: string }> = {};
const as = (key: string) => {
  actor.session = { user: { ...users[key] } };
};

const SETTINGS = { startRating: 1500, kFactor: 20, variant: "PER_MODE", weightStandard: 1, weightRapid: 1, weightBlitz: 1, gameConfirmation: "OPPONENT" };

/** A club run by `admin` with members anna and ben (accounts) and carl (none). */
async function newClub(settings: Partial<typeof SETTINGS> = {}) {
  const id = (await db.leagueClub.create({ data: { name: `Club ${Math.random()}`, createdById: users.admin.id } })).id;
  as("admin");
  expect((await ratingRoute.PUT(req({ ...SETTINGS, ...settings }), p({ id }))).status).toBe(200);
  const member: Record<string, string> = {};
  for (const name of ["anna", "ben", "carl"]) {
    as("admin");
    const res = await membersRoute.POST(req({ name }), p({ id }));
    expect(res.status).toBe(201);
    member[name] = (await res.json()).id;
    if (name === "carl") continue;
    const { url } = await (await inviteRoute.POST(req(), p({ id, memberId: member[name] }))).json();
    as(name);
    expect((await joinRoute.POST(req({ token: url.split("/").pop() }), p({}))).status).toBe(200);
  }
  return { id, member };
}
type Club = Awaited<ReturnType<typeof newClub>>;

async function enter(club: Club, who: string, opponent: string, result = "WHITE_WIN", patch: Record<string, unknown> = {}) {
  as(who);
  const res = await gamesRoute.POST(req({ opponentId: club.member[opponent], colour: "WHITE", mode: "BLITZ", result, playedAt: "2026-01-10", ...patch }), p({ id: club.id }));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}
async function decide(club: Club, who: string, gameId: string, action: string) {
  as(who);
  const { revision } = await db.clubGame.findUniqueOrThrow({ where: { id: gameId } });
  return (await decisionRoute.POST(req({ action, revision }), p({ id: club.id, gameId }))).status;
}
/** name → [rating, games] of one table. */
async function table(club: Club, scope = "BLITZ") {
  as("admin");
  const { tables } = await (await ratingRoute.GET(req(), p({ id: club.id }))).json();
  const rows = tables.find((t: { scope: string }) => t.scope === scope).rows as { name: string; rating: number; games: number }[];
  return Object.fromEntries(rows.map((r) => [r.name, [r.rating, r.games]]));
}
const UNTOUCHED = { anna: [1500, 0], ben: [1500, 0], carl: [1500, 0] };
const ANNA_WON = { anna: [1510, 1], ben: [1490, 1], carl: [1500, 0] };

beforeAll(async () => {
  for (const [key, role] of [["admin", "ARBITER"], ["anna", "PLAYER"], ["ben", "PLAYER"], ["stranger", "PLAYER"]] as const) {
    const u = await db.user.create({ data: { email: `${key}@example.org`, name: key, role } });
    users[key] = { id: u.id, role, email: u.email, name: key };
  }
}, 120_000);

describe("confirmation by the opponent", () => {
  test("counts only once the opponent confirms; not by the creator or an admin", async () => {
    const club = await newClub();
    const id = await enter(club, "anna", "ben");
    expect(await table(club)).toEqual(UNTOUCHED);
    expect(await decide(club, "anna", id, "confirm")).toBe(409);
    expect(await decide(club, "admin", id, "confirm")).toBe(409);
    expect(await decide(club, "stranger", id, "confirm")).toBe(403);
    expect(await table(club)).toEqual(UNTOUCHED);
    expect(await decide(club, "ben", id, "confirm")).toBe(200);
    expect(await table(club)).toEqual(ANNA_WON);
  });

  test("an opponent without an account: an admin confirms", async () => {
    const club = await newClub();
    const id = await enter(club, "anna", "carl");
    expect(await table(club)).toEqual(UNTOUCHED);
    expect(await decide(club, "admin", id, "confirm")).toBe(200);
    expect(await table(club)).toEqual({ anna: [1510, 1], ben: [1500, 0], carl: [1490, 1] });
  });
});

describe("counts at once", () => {
  test("an objection takes the game out until an admin decides", async () => {
    const club = await newClub({ gameConfirmation: "IMMEDIATE" });
    const id = await enter(club, "anna", "ben");
    expect(await table(club)).toEqual(ANNA_WON);
    expect(await decide(club, "ben", id, "dispute")).toBe(200);
    expect(await table(club)).toEqual(UNTOUCHED);
    expect(await decide(club, "ben", id, "confirm")).toBe(409);
    expect(await decide(club, "admin", id, "confirm")).toBe(200);
    expect(await table(club)).toEqual(ANNA_WON);
    // The admin's word is final.
    expect(await decide(club, "ben", id, "dispute")).toBe(409);
  });

  test("the admin rejects a disputed game: it never counts", async () => {
    const club = await newClub({ gameConfirmation: "IMMEDIATE" });
    const id = await enter(club, "anna", "ben");
    await decide(club, "ben", id, "dispute");
    expect(await decide(club, "admin", id, "reject")).toBe(200);
    expect(await table(club)).toEqual(UNTOUCHED);
  });
});

test("confirmation by an admin: the opponent's word is not enough", async () => {
  const club = await newClub({ gameConfirmation: "ADMIN" });
  const id = await enter(club, "anna", "ben");
  expect(await decide(club, "ben", id, "confirm")).toBe(409);
  expect(await table(club)).toEqual(UNTOUCHED);
  expect(await decide(club, "admin", id, "confirm")).toBe(200);
  expect(await table(club)).toEqual(ANNA_WON);
});

describe("recalculation", () => {
  test("a corrected result and changed settings are computed from the first game on", async () => {
    const club = await newClub({ gameConfirmation: "IMMEDIATE" });
    const id = await enter(club, "anna", "ben");
    await enter(club, "ben", "carl", "WHITE_WIN", { playedAt: "2026-01-11" });
    expect((await table(club)).ben).toEqual([1500, 2]);
    as("admin");
    const edit = { whiteMemberId: club.member.anna, mode: "BLITZ", result: "BLACK_WIN", playedAt: "2026-01-10", revision: 1 };
    expect((await gameRoute.PUT(req(edit), p({ id: club.id, gameId: id }))).status).toBe(200);
    expect(await table(club)).toEqual({ anna: [1490, 1], ben: [1520, 2], carl: [1490, 1] });
    // A stale version is refused.
    expect((await gameRoute.PUT(req(edit), p({ id: club.id, gameId: id }))).status).toBe(409);
    await ratingRoute.PUT(req({ ...SETTINGS, startRating: 1000, kFactor: 40 }), p({ id: club.id }));
    expect((await table(club)).anna).toEqual([980, 1]);
    await ratingRoute.PUT(req({ ...SETTINGS, variant: "COMBINED", weightBlitz: 0.5 }), p({ id: club.id }));
    expect((await table(club, "ALL")).anna).toEqual([1495, 1]);
  });

  test("a later change of the confirmation rule leaves entered games alone", async () => {
    const club = await newClub();
    const id = await enter(club, "anna", "ben");
    as("admin");
    await ratingRoute.PUT(req({ ...SETTINGS, gameConfirmation: "IMMEDIATE" }), p({ id: club.id }));
    expect(await table(club)).toEqual(UNTOUCHED);
    expect(await decide(club, "ben", id, "confirm")).toBe(200);
  });
});

test("a player of two clubs has two ratings", async () => {
  const one = await newClub({ gameConfirmation: "IMMEDIATE" });
  const two = await newClub({ gameConfirmation: "IMMEDIATE", startRating: 1000 });
  await enter(one, "anna", "ben");
  expect((await table(one)).anna).toEqual([1510, 1]);
  expect((await table(two)).anna).toEqual([1000, 0]);
});

describe("entry and access", () => {
  test("refused: oneself, a stranger's opponent, a date in the future, a user outside the club", async () => {
    const club = await newClub();
    const other = await newClub();
    const post = async (who: string, body: Record<string, unknown>) => {
      as(who);
      return (await gamesRoute.POST(req({ colour: "WHITE", mode: "BLITZ", result: "DRAW", playedAt: "2026-01-10", ...body }), p({ id: club.id }))).status;
    };
    expect(await post("anna", { opponentId: club.member.anna })).toBe(400);
    expect(await post("anna", { opponentId: other.member.ben })).toBe(400);
    expect(await post("anna", { opponentId: club.member.ben, playedAt: "2999-01-01" })).toBe(400);
    expect(await post("stranger", { opponentId: club.member.ben })).toBe(403);
    // The club's admin is no player of it.
    expect(await post("admin", { opponentId: club.member.ben })).toBe(403);
  });

  test("members read the tables but change neither settings nor members", async () => {
    const club = await newClub();
    as("anna");
    expect((await ratingRoute.GET(req(), p({ id: club.id }))).status).toBe(200);
    expect((await ratingRoute.PUT(req(SETTINGS), p({ id: club.id }))).status).toBe(403);
    expect((await membersRoute.POST(req({ name: "x" }), p({ id: club.id }))).status).toBe(403);
    as("stranger");
    expect((await ratingRoute.GET(req(), p({ id: club.id }))).status).toBe(403);
  });

  test("an invitation link works once and only for one member per account", async () => {
    const club = await newClub();
    as("admin");
    const { url } = await (await inviteRoute.POST(req(), p({ id: club.id, memberId: club.member.carl }))).json();
    const token = url.split("/").pop();
    as("anna");
    expect((await joinRoute.POST(req({ token }), p({}))).status).toBe(409);
    as("stranger");
    expect((await joinRoute.POST(req({ token }), p({}))).status).toBe(200);
    expect((await joinRoute.POST(req({ token }), p({}))).status).toBe(410);
  });

  test("a member who leaves keeps the games but not the place in the table", async () => {
    const club = await newClub({ gameConfirmation: "IMMEDIATE" });
    await enter(club, "anna", "ben");
    as("admin");
    const res = await memberRoute.DELETE(req(), p({ id: club.id, memberId: club.member.ben }));
    expect(await res.json()).toEqual({ removed: "left" });
    expect(await table(club)).toEqual({ anna: [1510, 1], carl: [1500, 0] });
    as("admin");
    expect(await (await memberRoute.DELETE(req(), p({ id: club.id, memberId: club.member.carl }))).json()).toEqual({ removed: "deleted" });
  });
});

describe("club tournaments", () => {
  let slugs = 0;
  async function tournament(names: string[], patch: Record<string, unknown> = {}) {
    const t = await db.tournament.create({
      data: { name: "Vereinsblitz", publicSlug: `blitz-${++slugs}`, type: "SWISS", rounds: 3, timeControlType: "BLITZ", createdById: users.admin.id, dateFrom: new Date("2026-01-05T12:00:00Z"), ...patch },
    });
    const players = [];
    for (const [i, name] of names.entries()) players.push(await db.player.create({ data: { tournamentId: t.id, name, startingRank: i + 1 } }));
    return { id: t.id, players };
  }

  test("counts when switched on, follows a corrected result, stops when switched off", async () => {
    const club = await newClub();
    const t = await tournament(["Anna", "Ben"]);
    const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED" } });
    const pairing = await db.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: t.players[0].id, blackPlayerId: t.players[1].id, result: "WHITE_WIN" } });
    as("admin");
    expect((await tournamentsRoute.POST(req({ tournamentId: t.id, countsForRating: false }), p({ id: club.id }))).status).toBe(201);
    expect(await table(club)).toEqual(UNTOUCHED);
    const toggle = (countsForRating: boolean) => tournamentRoute.PATCH(req({ countsForRating }), p({ id: club.id, tournamentId: t.id }));
    expect((await toggle(true)).status).toBe(200);
    expect(await table(club)).toEqual(ANNA_WON);
    await db.pairing.update({ where: { id: pairing.id }, data: { result: "BLACK_WIN" } });
    expect((await table(club)).anna).toEqual([1490, 1]);
    // "Ben" of the tournament is somebody else.
    expect((await playersRoute.PUT(req({ playerId: t.players[1].id, memberId: null }), p({ id: club.id, tournamentId: t.id }))).status).toBe(200);
    expect(await table(club)).toEqual(UNTOUCHED);
    await playersRoute.PUT(req({ playerId: t.players[1].id, memberId: club.member.carl }), p({ id: club.id, tournamentId: t.id }));
    expect(await table(club)).toEqual({ anna: [1490, 1], ben: [1500, 0], carl: [1510, 1] });
    await playersRoute.PUT(req({ playerId: t.players[1].id, auto: true }), p({ id: club.id, tournamentId: t.id }));
    expect((await table(club)).ben).toEqual([1510, 1]);
    // One club only.
    const other = await newClub();
    as("admin");
    expect((await tournamentsRoute.POST(req({ tournamentId: t.id }), p({ id: other.id }))).status).toBe(409);
    await toggle(false);
    expect((await tournamentRoute.PATCH(req({ countsForRating: true }), p({ id: other.id, tournamentId: t.id }))).status).toBe(404);
  });

  test("every single game of an encounter counts once, whatever the match is worth", async () => {
    const club = await newClub();
    const t = await tournament(["Anna", "Ben"], { encounterGames: 3, encounterScoring: "MATCH", encounterPointsWin: 3 });
    const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED" } });
    await db.pairing.create({
      data: { roundId: round.id, boardNumber: 1, whitePlayerId: t.players[0].id, blackPlayerId: t.players[1].id, result: "WHITE_WIN", encounterResults: ["WHITE_WIN", "DRAW", "WHITE_WIN"] },
    });
    as("admin");
    await tournamentsRoute.POST(req({ tournamentId: t.id }), p({ id: club.id }));
    const rows = await table(club);
    expect(rows.anna[1]).toBe(3);
    expect(rows.ben[1]).toBe(3);
    // Three games of K 20 each (+10, about 0, about +10), not one of the match's weight.
    expect(rows.anna[0]).toBeGreaterThan(1515);
    expect(rows.anna[0]).toBeLessThan(1520);
  });

  test("forfeits, byes and open rounds do not count", async () => {
    const club = await newClub();
    const t = await tournament(["Anna", "Ben"]);
    const done = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED" } });
    const open = await db.round.create({ data: { tournamentId: t.id, roundNumber: 2, status: "IN_PROGRESS" } });
    const [w, b] = t.players.map((x) => x.id);
    await db.pairing.createMany({
      data: [
        { roundId: done.id, boardNumber: 1, whitePlayerId: w, blackPlayerId: b, result: "WHITE_WIN_FORFEIT" },
        { roundId: done.id, boardNumber: 2, whitePlayerId: w, result: "BYE" },
        { roundId: open.id, boardNumber: 1, whitePlayerId: w, blackPlayerId: b, result: "WHITE_WIN" },
      ],
    });
    as("admin");
    await tournamentsRoute.POST(req({ tournamentId: t.id }), p({ id: club.id }));
    expect(await table(club)).toEqual(UNTOUCHED);
  });
});

describe("club area", () => {
  const EVENT = { name: "Vereinsabend", type: "SWISS", timeControlType: "BLITZ", rounds: 3, dateFrom: "2026-01-05", memberIds: [] as string[] };
  const create = (clubId: string, body: Record<string, unknown>) => eventsRoute.POST(req({ ...EVENT, ...body }), p({ id: clubId }));

  test("who creates a club is its admin and one of its members", async () => {
    as("admin");
    // One club per month and account: the ones made above are older.
    await db.leagueClub.updateMany({ data: { createdAt: new Date("2026-01-01T12:00:00Z") } });
    const res = await clubsRoute.POST(req({ name: `Neu ${Math.random()}` }), p({}));
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(await db.clubMember.findMany({ where: { clubId: id }, select: { name: true, userId: true, active: true } })).toEqual([{ name: "admin", userId: users.admin.id, active: true }]);
    expect(await db.clubOfficial.findMany({ where: { clubId: id }, select: { userId: true, role: true } })).toEqual([{ userId: users.admin.id, role: "CLUB_ADMIN" }]);
    // Nobody else.
    expect(await loadClubRatingAccess(id, users.anna)).toMatchObject({ isAdmin: false, member: null });
  });

  test("an internal tournament: hidden from the public, seeded by the club rating, its games count", async () => {
    const club = await newClub({ gameConfirmation: "IMMEDIATE" });
    await enter(club, "ben", "anna");
    as("admin");
    // The club rating's order is no unsorted list: all three types pair without a question.
    for (const type of ["SWISS", "ROUND_ROBIN", "KNOCKOUT"]) {
      const made = await (await create(club.id, { type, memberIds: Object.values(club.member) })).json();
      expect(await checkPairingOrder(made.id, type, "NAT_THEN_INT_RATING", 1)).toBeNull();
      await db.clubTournament.delete({ where: { tournamentId: made.id } });
      if (type === "SWISS") expect(await checkPairingOrder(made.id, type, "NAT_THEN_INT_RATING", 1)).toEqual({ players: true });
    }
    const res = await create(club.id, { memberIds: Object.values(club.member) });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const t = await db.tournament.findUniqueOrThrow({ where: { id }, include: { players: { orderBy: { startingRank: "asc" } }, stages: true, tiebreakConfigs: true } });
    expect(t).toMatchObject({ visibility: "DRAFT", rounds: 3, createdById: users.admin.id, unratedHandling: "SORT_TO_END" });
    expect(t.stages).toHaveLength(1);
    expect(t.tiebreakConfigs.length).toBeGreaterThan(0);
    // Ben won: first; Anna lost: last. No club rating is passed off as a national or FIDE one.
    expect(t.players.map((x) => x.name)).toEqual(["ben", "carl", "anna"]);
    expect(t.players.map((x) => x.userId)).toEqual([users.ben.id, null, users.anna.id]);
    expect(t.players.every((x) => !x.ratingNational && !x.ratingInternational)).toBe(true);

    expect(await loadClubEvents(club.id)).toMatchObject([{ id, name: "Vereinsabend", players: 3, countsForRating: true, from: "2026-01-05", to: "2026-01-05" }]);
    expect(await loadClubEvent(club.id, id)).toMatchObject({ held: false });
    // Not on a member's public profile either; the person's own export has it.
    await db.player.update({ where: { id: t.players[0].id }, data: { fideId: "990011", profileConsent: "OPT_IN" } });
    expect(await findPlayersForProfileKey("fide-990011", { publicView: true })).toEqual([]);
    expect(await aggregateTournaments("fide-990011", { publicView: true, includeUnpublished: true })).toMatchObject([{ tournamentName: "Vereinsabend" }]);
    const other = await newClub();
    expect(await loadClubEvent(other.id, id)).toBeNull();
    expect(await loadClubEvents(other.id)).toEqual([]);

    const before = await table(club);
    const round = await db.round.create({ data: { tournamentId: id, roundNumber: 1, status: "COMPLETED" } });
    await db.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: t.players[1].id, blackPlayerId: t.players[0].id, result: "WHITE_WIN" } });
    const after = await table(club);
    expect(after.carl[1]).toBe(1);
    expect(after.carl[0]).toBeGreaterThan(before.carl[0]);
  });

  test("a round robin and a knockout are planned for the field and pair without any rating", async () => {
    const club = await newClub();
    for (const [type, rounds] of [["ROUND_ROBIN", 3], ["KNOCKOUT", 2]] as const) {
      as("admin");
      const { id } = await (await create(club.id, { type, memberIds: Object.values(club.member), membersOnly: false, countsForRating: false })).json();
      expect(await db.tournament.findUnique({ where: { id }, select: { rounds: true, visibility: true } })).toEqual({ rounds, visibility: "PUBLISHED" });
      const paired = await roundsRoute.POST(req({}) as never, p({ id }));
      expect(paired.status, await paired.clone().text()).toBeLessThan(300);
    }
  });

  test("a 1-against-1 match between two members, played through and rated per format", async () => {
    const club = await newClub();
    const match = {
      matchSections: [
        { format: "RAPID", timeControl: "15+10", games: 1, weight: 2 },
        { format: "BLITZ", timeControl: "3+2", games: 2, weight: 1 },
      ],
      matchFirstWhite: "SECOND",
      koTiebreakPolicy: "DRAW",
      koPlayAllGames: false,
    };
    as("admin");
    const pair = [club.member.carl, club.member.anna];
    // Exactly two members, and a match is a knockout.
    expect((await create(club.id, { type: "KNOCKOUT", memberIds: Object.values(club.member), match })).status).toBe(400);
    expect((await create(club.id, { type: "SWISS", memberIds: pair, match })).status).toBe(400);
    const res = await create(club.id, { type: "KNOCKOUT", memberIds: pair, match });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(await db.tournament.findUnique({ where: { id }, select: { isMatch: true, timeControlType: true, koTiebreakPolicy: true } })).toEqual({ isMatch: true, timeControlType: "RAPID", koTiebreakPolicy: "DRAW" });
    expect((await roundsRoute.POST(req({}) as never, p({ id }))).status).toBe(201);
    const games = () => db.pairing.findMany({ where: { round: { tournamentId: id } }, orderBy: { koMatchNumber: "asc" }, include: { whitePlayer: true } });
    // The chosen order holds: Anna is the second player and has White first.
    expect((await games()).map((g) => [g.whitePlayer.name, g.gameFormat])).toEqual([["anna", "RAPID"], ["carl", "BLITZ"], ["anna", "BLITZ"]]);
    const results = (await games()).map((g, i) => ({ pairingId: g.id, result: ["WHITE_WIN", "WHITE_WIN", "DRAW"][i] }));
    const entered = await roundRoute.PATCH(new Request("http://localhost/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ results }) }), p({ id, roundNumber: "1" }));
    expect(entered.status, await entered.clone().text()).toBe(200);
    const { bracket } = await loadPublicBracket(id);
    expect(matchOfBracket(bracket)).toMatchObject({ totalA: expect.any(Number), status: "decided" });
    expect([matchOfBracket(bracket)!.totalA, matchOfBracket(bracket)!.totalB].sort()).toEqual([1.5, 2.5]);
    // Each game in the list of its own format.
    const lists = (await loadClubRatings(club.id)).ratings;
    expect(lists.get("RAPID")?.get(club.member.anna)?.games).toBe(1);
    expect(lists.get("BLITZ")?.get(club.member.anna)?.games).toBe(2);
  });

  test("refusals: a member, a stranger to the club, too few players", async () => {
    const club = await newClub();
    const memberIds = Object.values(club.member);
    as("anna");
    expect((await create(club.id, { memberIds })).status).toBe(403);
    await db.clubOfficial.create({ data: { clubId: club.id, userId: users.anna.id, role: "CLUB_ADMIN" } });
    // An admin of the club: any account may run a tournament.
    expect((await create(club.id, { memberIds })).status).toBe(201);
    as("admin");
    const other = await newClub();
    as("admin");
    expect((await create(club.id, { memberIds: [memberIds[0], other.member.anna] })).status).toBe(404);
    expect((await create(club.id, { memberIds: [memberIds[0]] })).status).toBe(400);
    expect((await create(club.id, { memberIds, dateTo: "2026-01-04" })).status).toBe(400);
    expect(await db.clubTournament.count({ where: { clubId: club.id } })).toBe(1);
  });
});
