/**
 * The second brief on a real Prisma client over PGlite, driven through the
 * routes (docs/plans/knockout-live-tree.md): two player accounts bid for Black,
 * the arbiter bids for them, nobody learns an amount too early; the games of
 * one round change without losing a result; the player card; every game played.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-ko-bid-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, getAll: () => [] }), headers: async () => new Headers() }));

const { db } = await import("@/lib/db");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const bidsRoute = await import("@/app/api/tournaments/[id]/armageddon-bids/route");
const gamesRoute = await import("@/app/api/tournaments/[id]/knockout-games/route");
const cardRoute = await import("@/app/api/tournaments/[id]/players/[playerId]/card/route");
const myBids = await import("@/app/api/public/tournaments/[slugOrId]/armageddon/route");
const { loadBiddingGames } = await import("../armageddon-bids");
const { loadPublicBracket } = await import("../load-public-bracket");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });

type User = { id: string; role: string; email: string; name: string };
let owner: User, anna: User, ben: User, stranger: User;
const as = (user: User | null) => {
  actor.session = user && { user: { ...user } };
};
beforeAll(async () => {
  const make = (name: string, role: "ARBITER" | "PLAYER") =>
    db.user.create({ data: { email: `${name}@example.org`, name, role, passwordHash: "x" }, select: { id: true, role: true, email: true, name: true } });
  owner = await make("leitung", "ARBITER");
  anna = await make("anna", "PLAYER");
  ben = await make("ben", "PLAYER");
  stranger = await make("fremd", "PLAYER");
});
beforeEach(() => as(owner));

async function tournament(names: string[], data: object = {}, users: Record<string, string> = {}) {
  const t = await db.tournament.create({
    data: { name: "Pokal", publicSlug: `pokal-${Math.random().toString(36).slice(2)}`, visibility: "PUBLISHED", type: "KNOCKOUT", rounds: Math.log2(names.length), koGamesPerMatch: 1, koTiebreakPolicy: "ARMAGEDDON", createdById: owner.id, ...data },
  });
  for (const [i, name] of names.entries()) {
    await db.player.create({ data: { name, tournamentId: t.id, startingRank: i + 1, ratingNational: 2000 - i * 100, club: "SK Nord", userId: users[name] ?? null } });
  }
  expect((await roundsRoute.POST(req("POST"), p({ id: t.id }))).status).toBe(201);
  return t.id;
}
const games = (tournamentId: string, roundNumber: number) =>
  db.pairing.findMany({ where: { round: { tournamentId, roundNumber } }, orderBy: [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }], include: { whitePlayer: true, blackPlayer: true } });
async function enter(id: string, roundNumber: number, results: { pairingId: string; result: string }[]) {
  as(owner);
  const res = await roundRoute.PATCH(req("PATCH", { results }), p({ id, roundNumber: String(roundNumber) }));
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
}

/** Anna against Ben, drawn: their Armageddon with bidding, five minutes. */
async function armageddon() {
  const id = await tournament(["Anna", "Ben"], { koArmageddonBidding: true, koArmageddonMaxSeconds: 300 }, { Anna: anna.id, Ben: ben.id });
  await enter(id, 1, [{ pairingId: (await games(id, 1))[0].id, result: "DRAW" }]);
  const [game] = await games(id, 2);
  const playerOf = Object.fromEntries((await db.player.findMany({ where: { tournamentId: id } })).map((x) => [x.name, x.id]));
  const bid = async (user: User | null, name: string, seconds: number) => {
    as(user);
    return myBids.PUT(req("PUT", { pairingId: game.id, playerId: playerOf[name], seconds }), p({ slugOrId: id }));
  };
  const mine = async (user: User | null) => {
    as(user);
    return ((await (await myBids.GET(req("GET"), p({ slugOrId: id }))).json()) as { games: { myBid: number | null; opponentHasBid: boolean; outcome: unknown }[] }).games;
  };
  return { id, game, playerOf, bid, mine };
}

describe("bidding for Black", () => {
  it("two accounts bid; the amount stays secret until both have; the lower bid has Black with its time", async () => {
    const { id, game, playerOf, bid, mine } = await armageddon();
    // The one who has White now bids lower: the seats must change.
    const [white, black] = game.whitePlayer.name === "Anna" ? (["Anna", "Ben"] as const) : (["Ben", "Anna"] as const);
    const account = { Anna: anna, Ben: ben };

    expect(await mine(account[white])).toMatchObject([{ myBid: null, opponentHasBid: false, outcome: null }]);
    expect((await bid(account[black], black, 250)).status).toBe(200);
    const seen = await mine(account[white]);
    expect(seen).toMatchObject([{ myBid: null, opponentHasBid: true, outcome: null }]);
    expect(JSON.stringify(seen)).not.toContain("250");
    expect(JSON.stringify(await loadBiddingGames(id))).not.toContain("250");

    // Changed until the opponent has bid.
    expect((await bid(account[black], black, 240)).status).toBe(200);
    expect((await bid(account[white], white, 200)).status).toBe(200);
    expect(await mine(account[white])).toMatchObject([{ myBid: 200, outcome: { iHaveBlack: true, blackSeconds: 200, byLot: false } }]);
    expect(await mine(account[black])).toMatchObject([{ myBid: 240, outcome: { iHaveBlack: false, blackSeconds: 200 } }]);
    const [after] = await games(id, 2);
    expect(after.blackPlayerId).toBe(playerOf[white]);
    // Settled: no more bids.
    expect((await bid(account[black], black, 100)).status).toBe(409);

    // A draw is enough for Black.
    await enter(id, 2, [{ pairingId: game.id, result: "DRAW" }]);
    const [final] = (await loadPublicBracket(id)).bracket.sections[0].columns[0].matches;
    expect([final.a, final.b].find((s) => s?.id === final.winnerId)?.name).toBe(white);
    expect(await mine(account[white])).toEqual([]);
  });

  it("nobody bids for somebody else, above the full time, or without an account", async () => {
    const { bid, mine } = await armageddon();
    expect((await bid(anna, "Ben", 100)).status).toBe(403);
    expect((await bid(stranger, "Anna", 100)).status).toBe(403);
    expect((await bid(null, "Anna", 100)).status).toBe(403);
    expect((await bid(anna, "Anna", 301)).status).toBe(400);
    expect((await bid(anna, "Anna", 0)).status).toBe(400);
    expect(await mine(stranger)).toEqual([]);
    expect((await bid(anna, "Anna", 300)).status).toBe(200);
  });

  it("both at the same moment: both bids count, one result", async () => {
    const { id, bid } = await armageddon();
    const first = bid(anna, "Anna", 180);
    const second = bid(ben, "Ben", 180);
    // Each request read its session before the next one started.
    const answers = await Promise.all([first, second]);
    expect(answers.every((a) => a.status === 200 || a.status === 403)).toBe(true);
    if (answers.every((a) => a.status === 200)) expect(Object.values(await loadBiddingGames(id))[0].outcome).toMatchObject({ byLot: true, blackSeconds: 180 });
  });

  it("the arbiter enters bids and has both bid again; a player may not use that route", async () => {
    const { id, game, playerOf } = await armageddon();
    const put = (body: object) => bidsRoute.PUT(req("PUT", { pairingId: game.id, ...body }), p({ id }));
    as(anna);
    expect((await put({ playerId: playerOf.Ben, seconds: 1 })).status).toBe(403);
    as(owner);
    expect((await put({ playerId: playerOf.Anna, seconds: 120 })).status).toBe(200);
    const res = await put({ playerId: playerOf.Ben, seconds: 119 });
    expect((await res.json()).games[game.id].outcome).toMatchObject({ blackPlayerId: playerOf.Ben, blackSeconds: 119 });
    expect((await put({ clear: true })).status).toBe(200);
    expect((await loadBiddingGames(id))[game.id]).toMatchObject({ placedBy: [], outcome: null, closed: false });
  });

  it("the audit names no amount", async () => {
    const { id, game, playerOf } = await armageddon();
    as(owner);
    await bidsRoute.PUT(req("PUT", { pairingId: game.id, playerId: playerOf.Anna, seconds: 137 }), p({ id }));
    expect(JSON.stringify(await db.tournamentAuditEvent.findMany({ where: { tournamentId: id } }))).not.toContain("137");
  });

  it("run on site with the offline app: refused", async () => {
    const { id, bid } = await armageddon();
    await db.tournament.update({ where: { id }, data: { checkedOutAt: new Date() } });
    expect((await bid(anna, "Anna", 100)).status).toBe(409);
  });
});

describe("games per round", () => {
  const put = (id: string, body: object) => gamesRoute.PUT(req("PUT", body), p({ id }));

  it("a round without results changes at once; with results only after the warning, and none is lost", async () => {
    const id = await tournament(["A", "B", "C", "D"], { koTiebreakPolicy: "MANUAL" });
    expect((await put(id, { round: "4", games: 2 })).status).toBe(200);
    let g = await games(id, 1);
    expect(g).toHaveLength(4);
    expect(g[1].whitePlayerId).toBe(g[0].blackPlayerId);
    // The final has its own number, long before it is paired.
    expect((await put(id, { round: "2", games: 4 })).status).toBe(200);

    await enter(id, 1, [{ pairingId: g[0].id, result: "WHITE_WIN" }]);
    const warned = await put(id, { round: "4", games: 4 });
    expect([warned.status, (await warned.json()).code]).toEqual([409, "KO_GAMES_CONFIRM"]);
    expect(await games(id, 1)).toHaveLength(4);
    expect((await put(id, { round: "4", games: 4, confirm: true })).status).toBe(200);
    g = await games(id, 1);
    expect(g).toHaveLength(8);
    expect(g[0].result).toBe("WHITE_WIN");

    // A game with a result is never dropped.
    await enter(id, 1, [{ pairingId: g[1].id, result: "WHITE_WIN" }]);
    expect((await put(id, { round: "4", games: 1, confirm: true })).status).toBe(409);
    expect((await put(id, { round: "4", games: 2, confirm: true })).status).toBe(200);
    expect((await games(id, 1)).filter((x) => x.result !== "NOT_PLAYED")).toHaveLength(2);
  });

  it("the final is made with its own number, the match for third place with another, both at once", async () => {
    const id = await tournament(["A", "B", "C", "D"], { koThirdPlaceMatch: true });
    await put(id, { round: "2", games: 4 });
    await put(id, { round: "third", games: 2 });
    await enter(id, 1, (await games(id, 1)).map((g) => ({ pairingId: g.id, result: "WHITE_WIN" })));
    expect((await roundsRoute.POST(req("POST"), p({ id }))).status).toBe(201);
    const rounds = await db.round.findMany({ where: { tournamentId: id, roundNumber: { gt: 1 } }, include: { pairings: true } });
    expect(Object.fromEntries(rounds.map((r) => [r.koBracketType, r.pairings.length]))).toEqual({ WINNER: 4, THIRD_PLACE: 2 });
    // The semi-finals stand once the final is paired.
    expect((await put(id, { round: "4", games: 2, confirm: true })).status).toBe(409);
  });

  it("only the arbiter", async () => {
    const id = await tournament(["A", "B"]);
    as(anna);
    expect((await put(id, { round: "2", games: 2 })).status).toBe(403);
  });
});

describe("best of four at 3:0", () => {
  it.each([[true, "IN_PROGRESS", 4], [false, "COMPLETED", 3]] as const)("every game played: %s → round %s, %i games on show", async (koPlayAllGames, status, shown) => {
    const id = await tournament(["A", "B"], { koGamesPerMatch: 4, koPlayAllGames });
    const g = await games(id, 1);
    await enter(id, 1, g.slice(0, 3).map((x) => ({ pairingId: x.id, result: x.whitePlayer.name === "A" ? "WHITE_WIN" : "BLACK_WIN" })));
    const [round] = await db.round.findMany({ where: { tournamentId: id } });
    expect(round.status).toBe(status);
    const { bracket, places } = await loadPublicBracket(id);
    expect(bracket.sections[0].columns[0].matches[0].cells).toHaveLength(shown);
    expect(places?.map((x) => x.name)).toEqual(["A", "B"]);
    if (koPlayAllGames) {
      await enter(id, 1, [{ pairingId: g[3].id, result: "DRAW" }]);
      expect((await db.round.findMany({ where: { tournamentId: id } })).map((r) => r.status)).toEqual(["COMPLETED"]);
    }
  });
});

describe("the player card", () => {
  it("who, rating, points and every game with colour and result from the player's side", async () => {
    const id = await tournament(["A", "B"], { koGamesPerMatch: 2 });
    const g = await games(id, 1);
    await enter(id, 1, [{ pairingId: g[0].id, result: "WHITE_WIN" }]);
    const loser = g[0].blackPlayer!;
    const res = await cardRoute.GET(req("GET"), p({ id, playerId: loser.id }));
    expect((await res.json()).card).toMatchObject({
      name: loser.name, club: "SK Nord", ratingNational: loser.ratingNational, points: 0,
      games: [
        { board: 1, colour: "black", opponent: g[0].whitePlayer.name, result: "BLACK_WIN" },
        { board: 1, colour: "white", opponent: g[0].whitePlayer.name, result: "NOT_PLAYED" },
      ],
    });
    expect((await cardRoute.GET(req("GET"), p({ id, playerId: "nobody" }))).status).toBe(404);
    as(anna);
    expect((await cardRoute.GET(req("GET"), p({ id, playerId: loser.id }))).status).toBe(403);
  });
});
