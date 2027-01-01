/**
 * Reports of players, the round clock and the hall (docs/plans/tournament-day.md):
 * the real routes on a real Prisma client over PGlite; only the session, the
 * portal cookie and the mails are stubs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-reports-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const state = vi.hoisted(() => ({ userId: null as string | null, email: null as string | null }));
vi.mock("@/lib/auth", () => ({ auth: async () => (state.userId ? { user: { id: state.userId, name: "Leitung", role: "ARBITER" } } : null) }));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: async () => state.email, getPortalPlayerId: async () => null, getPortalWalkIn: async () => null, getPortalUserId: async () => null }));
vi.mock("@/lib/email", () => ({ sendEmail: async () => ({ ok: true }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await vi.importActual<typeof import("next-intl")>("next-intl");
  const messages = (await import("../../../../messages/en.json")).default;
  return { getLocale: async () => "en", getTranslations: async (ns?: string | { namespace?: string }) => createTranslator({ locale: "en", messages, namespace: (typeof ns === "string" ? ns : ns?.namespace) as never }) };
});

const { db } = await import("@/lib/db");
const { subscribeHall } = await import("@/lib/hall/hub");
const mine = await import("@/app/api/public/tournaments/[slugOrId]/my-round/route");
const reports = await import("@/app/api/tournaments/[id]/player-reports/route");
const decide = await import("@/app/api/tournaments/[id]/player-reports/[reportId]/route");
const clock = await import("@/app/api/tournaments/[id]/clock/route");
const publicClock = await import("@/app/api/public/tournaments/[slugOrId]/clock/route");
const cards = await import("@/app/api/tournaments/[id]/cards/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let owner: string, stranger: string, n = 0;
beforeAll(async () => {
  const user = (email: string) => db.user.create({ data: { email, name: email, role: "ARBITER", passwordHash: "x" } });
  owner = (await user("owner@example.org")).id;
  stranger = (await user("stranger@example.org")).id;
});

/** Four players, round 1 paired: anna – ben, carl – dora. */
async function setup() {
  const slug = `day-${++n}`;
  const t = await db.tournament.create({ data: { name: `Open ${n}`, publicSlug: slug, type: "SWISS", rounds: 5, visibility: "PUBLISHED", status: "IN_PROGRESS", createdById: owner } });
  const p: Record<string, string> = {};
  for (const [i, name] of ["anna", "ben", "carl", "dora"].entries()) p[name] = (await db.player.create({ data: { tournamentId: t.id, name, email: `${name}@example.org`, startingRank: i + 1 } })).id;
  const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "PAIRED" } });
  const game = (board: number, white: string, black: string) => db.pairing.create({ data: { roundId: round.id, boardNumber: board, whitePlayerId: p[white], blackPlayerId: p[black] } });
  return { id: t.id, slug, p, g1: (await game(1, "anna", "ben")).id, g2: (await game(2, "carl", "dora")).id };
}
type Day = Awaited<ReturnType<typeof setup>>;

const answer = async (r: Response) => ({ status: r.status, body: await r.json() });
const request = (body?: unknown, method = "POST", url = "http://localhost/x") => new Request(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const as = (email: string | null, userId: string | null = null) => void Object.assign(state, { email: email && `${email}@example.org`, userId });
const send = async (d: Day, who: string | null, body: object) => (as(who), answer(await mine.POST(request(body), { params: Promise.resolve({ slugOrId: d.slug }) })));
const look = async (d: Day, who: string | null) => (as(who), answer(await mine.GET(request(undefined, "GET"), { params: Promise.resolve({ slugOrId: d.slug }) })));
const list = async (d: Day, user = owner) => (as(null, user), answer(await reports.GET(request(undefined, "GET"), { params: Promise.resolve({ id: d.id }) })));
const settle = async (d: Day, reportId: string, body: object, user = owner) => (as(null, user), answer(await decide.PATCH(request(body, "PATCH"), { params: Promise.resolve({ id: d.id, reportId }) })));
const run = async (d: Day, body: object, user = owner) => (as(null, user), answer(await clock.POST(request(body), { params: Promise.resolve({ id: d.id }) })));

describe("a player reports for the current round", () => {
  it("a delay: at once at the arbiter with the reason, the opponent sees the minutes only", async () => {
    const d = await setup();
    let signals = 0;
    const stop = subscribeHall(d.id, () => void signals++);
    expect((await send(d, "anna", { kind: "LATE", playerId: d.p.anna, gameId: d.g1, minutes: 10, reason: "GEHEIM Arzt" })).status).toBe(200);
    stop();
    expect(signals).toBe(1);
    expect((await list(d)).body.open).toMatchObject([{ kind: "LATE", minutes: 10, reason: "GEHEIM Arzt", round: 1, player: { name: "anna" }, game: { id: d.g1, opponent: "ben" } }]);
    const ben = await look(d, "ben");
    expect(ben.body.players).toMatchObject([{ name: "ben", game: { table: 1, opponent: "anna", opponentLate: 10, late: null } }]);
    expect(JSON.stringify(ben.body)).not.toContain("GEHEIM");
    expect((await look(d, "carl")).body.players[0].game.opponentLate).toBeNull();
    expect((await look(d, null)).body.players).toEqual([]);
    // A second one replaces the first.
    await send(d, "anna", { kind: "LATE", playerId: d.p.anna, gameId: d.g1, minutes: 15 });
    expect((await list(d)).body.open).toMatchObject([{ minutes: 15, reason: null }]);
  });

  it("only for themselves and only for their own game", async () => {
    const d = await setup();
    for (const body of [{ kind: "LATE", gameId: d.g1, minutes: 5 }, { kind: "CANCEL", gameId: d.g1, confirmed: true }, { kind: "WITHDRAW", confirmed: true }]) {
      expect((await send(d, "ben", { ...body, playerId: d.p.anna })).status).toBe(403);
      expect((await send(d, null, { ...body, playerId: d.p.anna })).status).toBe(403);
    }
    expect((await send(d, "anna", { kind: "CANCEL", playerId: d.p.anna, gameId: d.g2, confirmed: true })).status).toBe(404);
    expect(await db.playerReport.count({ where: { tournamentId: d.id } })).toBe(0);
    expect((await db.player.findUniqueOrThrow({ where: { id: d.p.anna } })).active).toBe(true);
  });

  it("the arbiter's list and decisions are closed to others", async () => {
    const d = await setup();
    await send(d, "anna", { kind: "CANCEL", playerId: d.p.anna, gameId: d.g1, confirmed: true });
    const id = (await list(d)).body.open[0].id;
    expect((await list(d, stranger)).status).toBeGreaterThanOrEqual(403);
    expect((await settle(d, id, { action: "confirm", result: "DRAW" }, stranger)).status).toBeGreaterThanOrEqual(403);
    expect((await run(d, { action: "start", round: 1 }, stranger)).status).toBeGreaterThanOrEqual(403);
  });

  it("a cancelled game: unscored until the arbiter decides, undone by the arbiter only", async () => {
    const d = await setup();
    expect((await send(d, "anna", { kind: "CANCEL", playerId: d.p.anna, gameId: d.g1 })).status).toBe(400);
    expect((await send(d, "anna", { kind: "CANCEL", playerId: d.p.anna, gameId: d.g1, confirmed: true })).body.players[0].game.cancelled).toBe(true);
    const result = async () => (await db.pairing.findUniqueOrThrow({ where: { id: d.g1 } })).result;
    expect(await result()).toBe("NOT_PLAYED");
    expect((await send(d, "anna", { kind: "LATE", playerId: d.p.anna, gameId: d.g1, minutes: 5 })).status).toBe(409);
    const id = (await list(d)).body.open[0].id;
    expect((await settle(d, id, { action: "confirm" })).status).toBe(400);
    const done = await settle(d, id, { action: "confirm", result: "BLACK_WIN_FORFEIT" });
    expect(done).toMatchObject({ status: 200, body: { open: [], handled: [{ id, handledBy: "Leitung" }] } });
    expect(await result()).toBe("BLACK_WIN_FORFEIT");
    expect((await db.player.findUniqueOrThrow({ where: { id: d.p.anna } })).active).toBe(true);
    expect((await send(d, "anna", { kind: "CANCEL", playerId: d.p.anna, gameId: d.g1, confirmed: true })).status).toBe(409);
    expect((await settle(d, id, { action: "undo" })).status).toBe(200);
    expect(await result()).toBe("NOT_PLAYED");
  });

  it("leaving: out of the next pairings at once, games stay, the running one is the arbiter's", async () => {
    const d = await setup();
    await db.pairing.update({ where: { id: d.g2 }, data: { result: "WHITE_WIN" } });
    expect((await send(d, "anna", { kind: "WITHDRAW", playerId: d.p.anna, confirmed: true, reason: "GEHEIM" })).body.players).toMatchObject([{ name: "anna", withdrawn: true }]);
    expect(await db.player.findUniqueOrThrow({ where: { id: d.p.anna } })).toMatchObject({ active: false, withdrawnReason: "GEHEIM" });
    expect(await db.pairing.findMany({ where: { round: { tournamentId: d.id } }, orderBy: { boardNumber: "asc" }, select: { result: true } })).toEqual([{ result: "NOT_PLAYED" }, { result: "WHITE_WIN" }]);
    const report = (await list(d)).body.open[0];
    expect(report).toMatchObject({ kind: "WITHDRAW", game: { id: d.g1, decided: false } });
    expect((await settle(d, report.id, { action: "undo" })).status).toBe(409);
    expect((await settle(d, report.id, { action: "confirm", result: "BLACK_WIN_FORFEIT" })).status).toBe(200);
    expect((await send(d, "anna", { kind: "WITHDRAW", playerId: d.p.anna, confirmed: true })).status).toBe(409);
    // The public trail names no reason.
    expect(JSON.stringify(await db.tournamentAuditEvent.findMany({ where: { tournamentId: d.id } }))).not.toContain("GEHEIM");
  });
});

describe("clock, hall and cards", () => {
  it("every device reads the same clock; time over scores nothing", async () => {
    const d = await setup();
    expect((await run(d, { action: "pause", round: 1 })).status).toBe(409);
    await run(d, { action: "set", round: 1, startsAt: new Date(Date.now() - 3_600_000).toISOString(), graceMinutes: 15 });
    const read = async () => (await answer(await publicClock.GET(request(undefined, "GET"), { params: Promise.resolve({ slugOrId: d.slug }) }))).body;
    const [a, b] = [await read(), await read()];
    expect(a.clock).toEqual(b.clock);
    expect(a.clock).toMatchObject({ round: 1, graceMinutes: 15, pausedAt: null });
    expect(await db.pairing.count({ where: { round: { tournamentId: d.id }, result: { not: "NOT_PLAYED" } } })).toBe(0);
    await run(d, { action: "start", round: 2 });
    expect((await db.roundSchedule.findMany({ where: { tournamentId: d.id }, orderBy: { roundNumber: "asc" } })).map((r) => r.graceMinutes)).toEqual([15, null]);
  });

  it("the plan shows each player the new board after the next pairing", async () => {
    const d = await setup();
    const table = (board: number, x: number) => ({ id: `t${board}`, kind: "table", x, y: 10, width: 12, height: 8, rotation: 0, board });
    await db.hallPlan.create({ data: { tournamentId: d.id, layout: { rooms: [{ id: "r", name: "Saal", width: 90, height: 90, items: [table(1, 10), table(2, 80)] }] } } });
    expect((await look(d, "anna")).body.players[0].game).toMatchObject({ table: 1, place: { room: "Saal", across: "left", down: "top" } });
    await db.pairing.updateMany({ where: { round: { tournamentId: d.id } }, data: { result: "DRAW" } });
    await db.round.updateMany({ where: { tournamentId: d.id }, data: { status: "COMPLETED" } });
    const round = await db.round.create({ data: { tournamentId: d.id, roundNumber: 2, status: "PAIRED" } });
    await db.pairing.create({ data: { roundId: round.id, boardNumber: 2, whitePlayerId: d.p.carl, blackPlayerId: d.p.anna } });
    expect((await look(d, "anna")).body.players[0].game).toMatchObject({ round: 2, table: 2, white: false, opponent: "carl", place: { across: "right" } });
  });

  it("cards of single people, a round and numbers only", async () => {
    const d = await setup();
    as(null, owner);
    const get = (q: string) => cards.GET(request(undefined, "GET", `http://localhost/x?width=90&height=55&${q}`), { params: Promise.resolve({ id: d.id }) });
    for (const q of ["kind=badges", "kind=badges&players=2", "kind=tables&round=1", "kind=tables&round=1&from=2&to=2", "kind=numbers&from=1&to=30"]) {
      const res = await get(q);
      expect([q, res.status, res.headers.get("content-type")]).toEqual([q, 200, "application/pdf"]);
    }
    expect((await get("kind=badges&players=99")).status).toBeGreaterThanOrEqual(400);
    as(null, stranger);
    expect((await get("kind=badges")).status).toBeGreaterThanOrEqual(403);
  });
});
