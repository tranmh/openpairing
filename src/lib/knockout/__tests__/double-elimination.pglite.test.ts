/**
 * Double elimination end to end on a real Prisma client over PGlite, driven
 * through the routes (docs/plans/double-elimination.md): the brief's example,
 * all in the upper bracket, uneven fields, both grand finals, the split
 * before the start, boards over both brackets, corrections.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-double-ko-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, getAll: () => [] }), headers: async () => new Headers() }));

// The texts with what they name: the warning's matches are read from it.
vi.mock("next-intl/server", () => ({
  getTranslations: async (ns?: string | { namespace?: string }) => (key: string, params?: object) => `${typeof ns === "string" ? ns : (ns?.namespace ?? "")}.${key}${params ? JSON.stringify(params) : ""}`,
  getLocale: async () => "de",
}));

const { db } = await import("@/lib/db");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const boardRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/board/route");
const startsRoute = await import("@/app/api/tournaments/[id]/bracket-starts/route");
const { loadPublicBracket } = await import("../load-public-bracket");
const { loadStartSplit } = await import("../load-start-split");
const { loadPrintPairings } = await import("@/lib/hall/load-print");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });

let ownerId: string;
beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "leitung@example.org", name: "Leitung", role: "ARBITER", passwordHash: "x" } });
  ownerId = owner.id;
  actor.session = { user: { id: owner.id, role: owner.role, email: owner.email!, name: owner.name! } };
});

/** `names` in the order of the seeding. */
async function tournament(names: string[], data: object = {}) {
  const t = await db.tournament.create({
    data: { name: "Pokal", publicSlug: `pokal-${Math.random().toString(36).slice(2)}`, visibility: "PUBLISHED", type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", rounds: 12, koGamesPerMatch: 1, createdById: ownerId, ...data },
  });
  for (const [i, name] of names.entries()) {
    await db.player.create({ data: { name, tournamentId: t.id, startingRank: i + 1, ratingNational: 2400 - i * 20 } });
  }
  return t.id;
}
const pair = (id: string) => roundsRoute.POST(req("POST"), p({ id }));
async function pairNext(id: string) {
  const res = await pair(id);
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
}
const load = (id: string) =>
  db.round.findMany({ where: { tournamentId: id }, orderBy: { roundNumber: "asc" }, include: { pairings: { orderBy: { boardNumber: "asc" }, include: { whitePlayer: true, blackPlayer: true } } } });
/** As the arbiter's page sends it: a completed round is reopened first. */
async function correct(id: string, roundNumber: number, results: { pairingId: string; result: string }[], acknowledge?: string[]) {
  await roundRoute.PATCH(req("PATCH", { action: "reopen" }), p({ id, roundNumber: String(roundNumber) }));
  return patch(id, roundNumber, results, acknowledge);
}
const patch = (id: string, roundNumber: number, results: { pairingId: string; result: string }[], acknowledge?: string[]) =>
  roundRoute.PATCH(req("PATCH", { results, ...(acknowledge ? { acknowledge } : {}) }), p({ id, roundNumber: String(roundNumber) }));

type Winner = (a: string, b: string) => string;
/** Enters every open game. */
async function playOpen(id: string, winner: Winner) {
  for (const r of await load(id)) {
    const results = r.pairings
      .filter((g) => g.blackPlayer && g.result === "NOT_PLAYED")
      .map((g) => ({ pairingId: g.id, result: winner(g.whitePlayer.name, g.blackPlayer!.name) === g.whitePlayer.name ? "WHITE_WIN" : "BLACK_WIN" }));
    if (results.length === 0) continue;
    const res = await patch(id, r.roundNumber, results);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
  }
}
/** To the end; checks each step's boards. */
async function playAll(id: string, winner: Winner, onStep: () => Promise<void> = async () => {}) {
  for (let i = 0; i < 30; i++) {
    const open = (await load(id)).flatMap((r) => r.pairings).filter((g) => g.blackPlayer && g.result === "NOT_PLAYED");
    expect(new Set(open.map((g) => g.boardNumber)).size, "boards unique over both brackets").toBe(open.length);
    await onStep();
    await playOpen(id, winner);
    if ((await loadPublicBracket(id)).places) return;
    await pairNext(id);
  }
  throw new Error("not finished");
}
const pairsOf = (rounds: Awaited<ReturnType<typeof load>>) =>
  rounds.map((r) => `${r.koBracketType}${(r.koRoundIndex ?? 0) + 1}: ${r.pairings.map((g) => [g.whitePlayer.name, g.blackPlayer?.name ?? "bye"].sort().join("-")).sort().join(" ")}`);
const places = async (id: string) => (await loadPublicBracket(id)).places!.map((x) => `${x.from}${x.to ? `-${x.to}` : ""} ${x.name}`).sort();

/** The matches alone: a player waiting for the next lower round has a bye row. */
const matchesOf = (rounds: Awaited<ReturnType<typeof load>>) => pairsOf(rounds).map((line) => line.replace(/ \S*-bye/g, ""));

/** Names as numbers: the smaller one is the better player. */
const better: Winner = (a, b) => (Number(a) < Number(b) ? a : b);
const numbers = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
/** Losses per player over the whole bracket. */
async function losses(id: string) {
  const lost = new Map<string, number>();
  for (const r of await load(id)) {
    for (const g of r.pairings) {
      if (!g.blackPlayer) continue;
      const loser = g.result === "WHITE_WIN" ? g.blackPlayer.name : g.whitePlayer.name;
      lost.set(loser, (lost.get(loser) ?? 0) + 1);
    }
  }
  return lost;
}

// The brief's example: A, C, D, B seeded above, E, G, H, F below; the winner of each pair.
const EXAMPLE = ["A", "C", "D", "B", "E", "G", "H", "F"];
const WINS: Record<string, string> = { "A-B": "A", "C-D": "C", "A-C": "C", "E-F": "E", "G-H": "G", "B-E": "E", "D-G": "G", "E-G": "E", "A-E": "E", "C-E": "C" };
const exampleWinner: Winner = (a, b) => WINS[[a, b].sort().join("-")];
const example = () => tournament(EXAMPLE, { koAllStartUpper: false });

describe("a whole tournament", () => {
  it("the brief's example: exactly its pairings and its final table", async () => {
    const id = await example();
    await pairNext(id);
    await playAll(id, exampleWinner);
    expect(matchesOf(await load(id))).toEqual([
      "WINNER1: A-B C-D",
      "LOSER1: E-F G-H",
      "WINNER2: A-C",
      "LOSER2: B-E D-G",
      "LOSER3: E-G",
      "LOSER4: A-E",
      "GRAND_FINAL1: C-E",
    ]);
    expect(await places(id)).toEqual(["1 C", "2 E", "3 A", "4 G", "5-6 B", "5-6 D", "7-8 F", "7-8 H"]);
    // The arbiter's last confirmation closes the tournament, as in a single knockout.
    await pair(id);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).status).toBe("COMPLETED");
  });

  it.each([
    [8, true], [6, true], [12, true], [7, true], [6, false], [12, false], [9, false],
  ])("%i players, all in the upper bracket: %s", async (n, koAllStartUpper) => {
    const id = await tournament(numbers(n), { koAllStartUpper });
    await pairNext(id);
    const first = (await load(id)).filter((r) => (r.koRoundIndex ?? 0) === 0);
    // A bye goes to the best seeded of its bracket.
    const top = koAllStartUpper ? { WINNER: "1" } : { WINNER: "1", LOSER: String(Math.ceil(n / 2) + 1) };
    for (const r of first) {
      const byes = r.pairings.filter((g) => !g.blackPlayer).map((g) => g.whitePlayer.name);
      if (byes.length > 0) expect(byes).toContain(top[r.koBracketType as "WINNER"]);
    }
    const lower = new Set(first.filter((r) => r.koBracketType === "LOSER").flatMap((r) => r.pairings.flatMap((g) => [g.whitePlayer.name, g.blackPlayer?.name])));
    await playAll(id, better);
    const lost = await losses(id);
    // The first is unbeaten; everybody else lost twice, once when they started below or fell in the grand final only.
    expect(lost.get("1")).toBeUndefined();
    for (const name of numbers(n).slice(1)) expect(lost.get(name), name).toBe(lower.has(name) ? 1 : 2);
    expect((await places(id)).length).toBe(n);
  });

  it("4 start above, 8 below: played to the end, no byes in the first round", async () => {
    const id = await tournament(numbers(12), { koAllStartUpper: false, koUpperStartCount: 4, koLowerStartCount: 8 });
    await pairNext(id);
    const first = (await load(id)).filter((r) => (r.koRoundIndex ?? 0) === 0);
    const seats = (type: string) => first.filter((r) => r.koBracketType === type).flatMap((r) => r.pairings.flatMap((g) => [Number(g.whitePlayer.name), Number(g.blackPlayer?.name)])).sort((a, b) => a - b);
    expect(seats("WINNER")).toEqual([1, 2, 3, 4]);
    expect(seats("LOSER")).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
    await playAll(id, better);
    const lost = await losses(id);
    expect(lost.get("1")).toBeUndefined();
    for (const name of numbers(12).slice(1)) expect(lost.get(name), name).toBe(Number(name) > 4 ? 1 : 2);
    expect((await places(id)).length).toBe(12);
    await pair(id);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).status).toBe("COMPLETED");
  });

  it("the grand final again when the lower bracket's winner wins it: only with the rematch on", async () => {
    for (const mode of ["SINGLE_FINAL", "BRACKET_RESET"] as const) {
      const id = await tournament(numbers(4), { koGrandFinalMode: mode });
      await pairNext(id);
      let met = 0;
      // 2 loses the upper final to 1 and wins every match of the grand final.
      await playAll(id, (a, b) => ([a, b].sort().join("-") === "1-2" && ++met > 1 ? "2" : better(a, b)));
      expect((await load(id)).filter((r) => r.koBracketType!.startsWith("GRAND_FINAL")).length).toBe(mode === "SINGLE_FINAL" ? 1 : 2);
      expect((await places(id)).slice(0, 2)).toEqual(["1 2", "2 1"]);
    }
  });
});

describe("both brackets at the same time", () => {
  it("one list for the hall print; a match moved to a board of the other bracket changes places with it", async () => {
    const id = await example();
    await pairNext(id);
    const print = await loadPrintPairings(id);
    expect(print!.groups[0].pairings.map((x) => x.board)).toEqual([1, 2, 3, 4]);
    const [upper, lower] = await load(id);
    const [mine, theirs] = [upper.pairings[0], lower.pairings[0]];
    const res = await boardRoute.PATCH(req("PATCH", { pairingId: mine.id, boardNumber: theirs.boardNumber }), p({ id, roundNumber: "1" }));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const after = (await load(id)).flatMap((r) => r.pairings);
    expect(after.find((g) => g.id === mine.id)!.boardNumber).toBe(theirs.boardNumber);
    expect(after.find((g) => g.id === theirs.id)!.boardNumber).toBe(mine.boardNumber);
  });
});

describe("the split before the start", () => {
  const put = (id: string, upper: string[] | null) => startsRoute.PUT(req("PUT", { upper }), p({ id }));
  const names = async (id: string) => {
    const s = await loadStartSplit(id);
    return [s.upper, s.lower].map((half) => half.map((x) => x.name).join(""));
  };

  it("by the seeding, changed by hand, back again, fixed once round 1 is paired", async () => {
    const id = await example();
    const idOf = Object.fromEntries((await db.player.findMany({ where: { tournamentId: id } })).map((x) => [x.name, x.id]));
    expect(await names(id)).toEqual(["ACDB", "EGHF"]);
    expect((await put(id, ["A", "C", "D", "F"].map((n) => idOf[n]))).status).toBe(200);
    expect(await names(id)).toEqual(["ACDF", "BEGH"]);
    expect((await put(id, [idOf.A])).status).toBe(409);
    expect((await put(id, null)).status).toBe(200);
    expect(await names(id)).toEqual(["ACDB", "EGHF"]);
    expect((await put(id, ["A", "C", "D", "F", "E"].map((n) => idOf[n]))).status).toBe(200);
    await pairNext(id);
    const [upper, lower] = await load(id);
    const seats = (r: typeof upper) => r.pairings.flatMap((g) => [g.whitePlayer.name, g.blackPlayer?.name ?? ""]).filter(Boolean).sort().join("");
    expect([seats(upper), seats(lower)]).toEqual(["ACDEF", "BGH"]);
    expect((await put(id, null)).status).toBe(409);
  });

  it("not in a bracket everybody starts above in", async () => {
    expect((await put(await tournament(numbers(4)), null)).status).toBe(409);
  });
});

describe("a corrected result", () => {
  const game = async (id: string, type: string, index: number, name: string) => {
    const r = (await load(id)).find((x) => x.koBracketType === type && x.koRoundIndex === index)!;
    const g = r.pairings.find((x) => x.whitePlayer.name === name || x.blackPlayer?.name === name)!;
    return { roundNumber: r.roundNumber, id: g.id, win: (who: string) => (g.whitePlayer.name === who ? "WHITE_WIN" : "BLACK_WIN") };
  };

  it("nothing played after it: both brackets change over by themselves", async () => {
    const id = await example();
    await pairNext(id);
    await playOpen(id, exampleWinner);
    await pairNext(id);
    const g = await game(id, "WINNER", 0, "A");
    expect((await correct(id, g.roundNumber, [{ pairingId: g.id, result: g.win("B") }])).status).toBe(200);
    expect(pairsOf(await load(id)).slice(2)).toEqual(["WINNER2: B-C", "LOSER2: A-E D-G"]);
  });

  it("matches already played: the warning names them, accepted it clears them and drops what was built on them", async () => {
    const id = await example();
    await pairNext(id);
    for (let i = 0; i < 2; i++) {
      await playOpen(id, exampleWinner);
      await pairNext(id);
    }
    await playOpen(id, exampleWinner); // E-G too
    const before = pairsOf(await load(id));
    const g = await game(id, "WINNER", 0, "A");
    const refused = await correct(id, g.roundNumber, [{ pairingId: g.id, result: g.win("B") }]);
    expect(refused.status).toBe(409);
    const { block } = await refused.json();
    expect(block).toMatchObject({ code: "KO_RESULT_RECALCULATE", ack: "KO_RESULT_RECALCULATE" });
    // The upper final and B's lower match, and what followed; D-G is not among them.
    for (const pair of ["A – C", "B – E", "E – G"]) expect(block.reason).toContain(pair);
    expect(block.reason).not.toContain("D – G");
    expect(pairsOf(await load(id))).toEqual(before);

    const ok = await correct(id, g.roundNumber, [{ pairingId: g.id, result: g.win("B") }], ["KO_RESULT_RECALCULATE"]);
    expect(ok.status, JSON.stringify(await ok.clone().json())).toBe(200);
    const rounds = await load(id);
    expect(pairsOf(rounds)).toEqual(["WINNER1: A-B C-D", "LOSER1: E-F G-H", "WINNER2: B-C", "LOSER2: A-E D-G"]);
    const results = Object.fromEntries(rounds.flatMap((r) => r.pairings).map((x) => [[x.whitePlayer.name, x.blackPlayer!.name].sort().join("-"), x.result]));
    expect(results["B-C"]).toBe("NOT_PLAYED");
    expect(results["A-E"]).toBe("NOT_PLAYED");
    expect(results["D-G"]).not.toBe("NOT_PLAYED");
    expect(rounds.map((r) => r.status)).toEqual(["COMPLETED", "COMPLETED", "PAIRED", "IN_PROGRESS"]);
    // It can be played to the end from here.
    await playAll(id, (a, b) => (a < b ? a : b));
    expect(await places(id)).toHaveLength(8);
    expect(await db.tournamentBackup.count({ where: { tournamentId: id } })).toBeGreaterThan(0);
  });

  it("a lower match: the upper round played beside it stays", async () => {
    const id = await example();
    await pairNext(id);
    await playOpen(id, exampleWinner);
    await pairNext(id);
    await playOpen(id, exampleWinner);
    const g = await game(id, "LOSER", 0, "E");
    const res = await correct(id, g.roundNumber, [{ pairingId: g.id, result: g.win("F") }], ["KO_RESULT_RECALCULATE"]);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const rounds = await load(id);
    expect(pairsOf(rounds).slice(2)).toEqual(["WINNER2: A-C", "LOSER2: B-F D-G"]);
    expect(rounds[2].status).toBe("COMPLETED");
  });

  it("a result taken back: every round after it goes, once accepted", async () => {
    const id = await example();
    await pairNext(id);
    await playOpen(id, exampleWinner);
    await pairNext(id);
    const g = await game(id, "WINNER", 0, "A");
    expect((await correct(id, g.roundNumber, [{ pairingId: g.id, result: "NOT_PLAYED" }])).status).toBe(409);
    expect((await correct(id, g.roundNumber, [{ pairingId: g.id, result: "NOT_PLAYED" }], ["KO_RESULT_RECALCULATE"])).status).toBe(200);
    expect(pairsOf(await load(id))).toHaveLength(2);
  });
});
