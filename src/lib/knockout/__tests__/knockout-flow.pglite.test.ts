/**
 * The knockout workflow on a real Prisma client over PGlite, driven through
 * the routes (docs/plans/knockout-live-tree.md): a best of four at 2:2 gets
 * its Armageddon by itself, the example of the brief is what the public page
 * loads, the winner stands in the next box at once, the next round waits for
 * the arbiter; boards; a club per month; the mail to the owner.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-ko-flow-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
const sendEmail = vi.hoisted(() => vi.fn(async (_mail: { to: string; subject: string; html: string }) => ({ ok: true })));
vi.mock("@/lib/email", () => ({ sendEmail }));

const { db } = await import("@/lib/db");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const boardRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/board/route");
const swapRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/swap-colors/route");
const clubsRoute = await import("@/app/api/league/clubs/route");
const { loadPublicBracket } = await import("../load-public-bracket");
const { notifyNewRegistration } = await import("@/lib/notify/new-registration");
const { oneMonthAfter } = await import("@/lib/league/club-create");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });

let owner: { id: string; role: string; email: string; name: string };
let player: typeof owner;
beforeAll(async () => {
  const make = (email: string, role: "ARBITER" | "PLAYER") =>
    db.user.create({ data: { email, name: email.split("@")[0], role, passwordHash: "x" }, select: { id: true, role: true, email: true, name: true } });
  owner = await make("leitung@example.org", "ARBITER");
  player = await make("spieler@example.org", "PLAYER");
});
beforeEach(() => {
  actor.session = { user: { ...owner } };
});

async function tournament(names: string[], data: object = {}, fixed: Record<string, number> = {}) {
  const t = await db.tournament.create({
    data: { name: "Pokal", publicSlug: `pokal-${Math.random()}`, type: "KNOCKOUT", rounds: 2, koGamesPerMatch: 4, koTiebreakPolicy: "ARMAGEDDON", createdById: owner.id, ...data },
  });
  for (const [i, name] of names.entries()) {
    await db.player.create({ data: { name, tournamentId: t.id, startingRank: i + 1, ratingNational: 2000 - i * 100, boardNumberPair: fixed[name] ?? null } });
  }
  const res = await roundsRoute.POST(req("POST"), p({ id: t.id }));
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
  return t.id;
}
const games = (tournamentId: string, roundNumber: number) =>
  db.pairing.findMany({
    where: { round: { tournamentId, roundNumber } },
    orderBy: [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }],
    include: { whitePlayer: true, blackPlayer: true },
  });
async function enter(tournamentId: string, roundNumber: number, results: { pairingId: string; result: string }[]) {
  const res = await roundRoute.PATCH(req("PATCH", { results }), p({ id: tournamentId, roundNumber: String(roundNumber) }));
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
}
const rounds = (tournamentId: string) =>
  db.round.findMany({ where: { tournamentId }, orderBy: { roundNumber: "asc" }, select: { roundNumber: true, koTiebreakStage: true, status: true } });

describe("best of four", () => {
  it("2:2 → an Armageddon by itself; the draw reads 1 : ½ for Black; A wins 3 : 2½ and stands in the final; the next round waits", async () => {
    const id = await tournament(["Spieler A", "Spieler C", "Spieler D", "Spieler B"]);
    const r1 = await games(id, 1);
    // One board per match, the colours alternate.
    expect(r1.map((g) => g.boardNumber)).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
    expect(new Set(r1.slice(0, 4).map((g) => g.whitePlayer.name)).size).toBe(2);
    const aWhite = r1[0].whitePlayer.name === "Spieler A";
    // A: 1, 0, ½, ½.
    await enter(id, 1, [
      { pairingId: r1[0].id, result: aWhite ? "WHITE_WIN" : "BLACK_WIN" },
      { pairingId: r1[1].id, result: aWhite ? "WHITE_WIN" : "BLACK_WIN" },
      { pairingId: r1[2].id, result: "DRAW" },
    ]);
    expect((await rounds(id)).length).toBe(1);
    await enter(id, 1, [{ pairingId: r1[3].id, result: "DRAW" }]);
    expect((await rounds(id)).map((r) => r.koTiebreakStage)).toEqual([null, "ARMAGEDDON"]);

    // The arbiter gives White to B.
    let [arm] = await games(id, 2);
    expect(arm.boardNumber).toBe(1);
    if (arm.whitePlayer.name === "Spieler A") {
      const swap = await swapRoute.POST(req("POST", { pairingIds: [arm.id] }), p({ id, roundNumber: "2" }));
      expect(swap.status).toBe(200);
      [arm] = await games(id, 2);
    }
    expect(arm.whitePlayer.name).toBe("Spieler B");
    await enter(id, 2, [{ pairingId: arm.id, result: "DRAW" }]);

    const { bracket, team } = await loadPublicBracket(id);
    expect(team).toBe(false);
    const [semis, final] = bracket.sections[0].columns;
    const m = semis.matches[0];
    const a = m.a!.name === "Spieler A";
    expect(m.cells.map((c) => (a ? c.a : c.b))).toEqual([1, 0, 0.5, 0.5, 1]);
    expect(m.cells.map((c) => (a ? c.b : c.a))).toEqual([0, 1, 0.5, 0.5, 0.5]);
    expect(m.cells.map((c) => c.aIsWhite === a).at(-1)).toBe(false);
    expect([m.totalA, m.totalB].sort()).toEqual([2.5, 3]);
    // In the next box at once; no round 2 of the bracket yet.
    expect([final.matches[0].a?.name, final.matches[0].b]).toEqual(["Spieler A", null]);
    expect(final.roundNumbers).toEqual([]);
    // The stored result stays a draw.
    expect((await games(id, 2))[0].result).toBe("DRAW");
  });

  it("2½ : ½ decides it: the round can be closed without the fourth game, and nothing is paired by itself", async () => {
    const id = await tournament(["A", "B"], { rounds: 1 });
    const g = await games(id, 1);
    const aWins = (i: number) => (g[i].whitePlayer.name === "A" ? "WHITE_WIN" : "BLACK_WIN");
    await enter(id, 1, [{ pairingId: g[0].id, result: aWins(0) }, { pairingId: g[1].id, result: aWins(1) }, { pairingId: g[2].id, result: "DRAW" }]);
    expect(await rounds(id)).toEqual([{ roundNumber: 1, koTiebreakStage: null, status: "COMPLETED" }]);
    const m = (await loadPublicBracket(id)).bracket.sections[0].columns[0].matches[0];
    expect([m.cells.length, m.status]).toEqual([3, "decided"]);
  });
});

describe("boards", () => {
  it("fixed boards are kept; a move swaps with the board's match; no board is given twice", async () => {
    const id = await tournament(["A", "B", "C", "D"], { koGamesPerMatch: 1 }, { C: 7 });
    const before = await games(id, 1);
    const ofC = before.find((g) => g.whitePlayer.name === "C" || g.blackPlayer?.name === "C")!;
    const other = before.find((g) => g.id !== ofC.id)!;
    expect([ofC.boardNumber, other.boardNumber]).toEqual([7, 1]);
    const res = await boardRoute.PATCH(req("PATCH", { pairingId: other.id, boardNumber: 7 }), p({ id, roundNumber: "1" }));
    expect(await res.json()).toMatchObject({ swapped: true });
    expect((await games(id, 1)).map((g) => [g.id === ofC.id, g.boardNumber]).sort()).toEqual([[false, 7], [true, 1]]);
  });

  it("only for those who may change the tournament", async () => {
    const id = await tournament(["A", "B"], { rounds: 1, koGamesPerMatch: 1 });
    const [g] = await games(id, 1);
    actor.session = { user: { ...player } };
    expect((await boardRoute.PATCH(req("PATCH", { pairingId: g.id, boardNumber: 5 }), p({ id, roundNumber: "1" }))).status).toBe(403);
    expect((await roundRoute.PATCH(req("PATCH", { results: [{ pairingId: g.id, result: "WHITE_WIN" }] }), p({ id, roundNumber: "1" }))).status).toBe(403);
    actor.session = null;
    expect((await boardRoute.PATCH(req("PATCH", { pairingId: g.id, boardNumber: 5 }), p({ id, roundNumber: "1" }))).status).toBe(401);
    expect((await roundRoute.PATCH(req("PATCH", { results: [{ pairingId: g.id, result: "WHITE_WIN" }] }), p({ id, roundNumber: "1" }))).status).toBe(401);
    expect((await games(id, 1))[0]).toMatchObject({ boardNumber: 1, result: "NOT_PLAYED" });
  });
});

describe("clubs", () => {
  it("a player account creates one club and runs it; the second within the month is refused, two at once too", async () => {
    actor.session = { user: { ...player } };
    const answers = await Promise.all([clubsRoute.POST(req("POST", { name: "SK Nord" }), p({})), clubsRoute.POST(req("POST", { name: "SK Süd" }), p({}))]);
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409]);
    const clubs = await db.leagueClub.findMany({ where: { createdById: player.id }, include: { officials: true, members: true } });
    expect(clubs).toHaveLength(1);
    expect([clubs[0].officials[0].userId, clubs[0].members[0].userId]).toEqual([player.id, player.id]);
    await db.leagueClub.update({ where: { id: clubs[0].id }, data: { createdAt: new Date(Date.now() - 32 * 86_400_000) } });
    expect((await clubsRoute.POST(req("POST", { name: "SK Süd" }), p({}))).status).toBe(201);
    actor.session = null;
    expect((await clubsRoute.POST(req("POST", { name: "X" }), p({}))).status).toBe(401);
  });

  it("an admin creates any number of clubs", async () => {
    const admin = await db.user.create({ data: { id: "club-admin", email: "club-admin@example.org", name: "Admin", passwordHash: "x", role: "ADMIN" } });
    actor.session = { user: { id: admin.id, role: "ADMIN", email: admin.email, name: admin.name } };
    for (const name of ["SK Eins", "SK Zwei", "SK Drei"]) expect((await clubsRoute.POST(req("POST", { name }), p({}))).status).toBe(201);
    expect(await db.leagueClub.count({ where: { createdById: admin.id } })).toBe(3);
  });

  it("a month later is the same day, or the month's last", () => {
    expect(oneMonthAfter(new Date("2027-01-15T10:00:00Z")).toISOString()).toBe("2027-02-15T10:00:00.000Z");
    expect(oneMonthAfter(new Date("2027-01-31T10:00:00Z")).toISOString()).toBe("2027-02-28T10:00:00.000Z");
  });
});

describe("the mail about a registration", () => {
  it("goes to the tournament's owner with name, club, time and link; markup is escaped; a failure is swallowed", async () => {
    const t = await db.tournament.create({ data: { name: "Stadt <Open>", publicSlug: "stadt", type: "SWISS", rounds: 5, createdById: owner.id } });
    const registration = { tournamentId: t.id, players: [{ name: "Mia Muster", club: "SK Nord" }], at: new Date("2027-01-15T10:00:00Z") };
    await notifyNewRegistration(registration);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("leitung@example.org");
    // The texts are mocked here (keys): the values are what counts.
    expect(mail.subject).toBe("email.registrationNoticeSubject");
    expect(mail.html).toContain("Mia Muster (SK Nord)");
    expect(mail.html).toContain("Stadt &lt;Open&gt;");
    expect(mail.html).toContain("2027");
    expect(mail.html).toContain(`/tournaments/${t.id}/registrations`);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockRejectedValueOnce(new Error("smtp down"));
    await expect(notifyNewRegistration(registration)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
