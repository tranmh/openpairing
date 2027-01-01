/**
 * A 1-against-1 match and matches of several formats on a real database,
 * through the routes (docs/plans/match-formats.md): the numbers of the brief,
 * the rule for a level match, sections changed later, the files per format.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-match-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }));

const { db } = await import("@/lib/db");
const createRoute = await import("@/app/api/tournaments/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const gamesRoute = await import("@/app/api/tournaments/[id]/knockout-games/route");
const filesRoute = await import("@/app/api/tournaments/[id]/export/formats/route");
const { loadPublicBracket } = await import("@/lib/knockout/load-public-bracket");
const { tournamentDefaults } = await import("@/lib/validations/tournament");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown, query = "") =>
  new Request(`http://localhost/x${query}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "leitung@example.org", name: "Leitung", role: "ARBITER", passwordHash: "x" } });
  actor.session = { user: { id: owner.id, role: "ARBITER", email: owner.email, name: "Leitung" } };
});

const SECTIONS = [
  { format: "RAPID", timeControl: "15+10", games: 1, weight: 2 },
  { format: "BLITZ", timeControl: "3+2", games: 2, weight: 1 },
];

async function create(data: object = {}, names = ["Anna", "Bernd"]) {
  const res = await createRoute.POST(
    req("POST", { ...tournamentDefaults, name: "Großes Match", type: "KNOCKOUT", rounds: 1, unratedHandling: "SORT_TO_END", isMatch: true, koTiebreakPolicy: "DRAW", matchSections: SECTIONS, ...data }),
    p({}),
  );
  const t = await res.json();
  expect(res.status, JSON.stringify(t)).toBe(201);
  for (const [i, name] of names.entries()) await db.player.create({ data: { name, tournamentId: t.id, startingRank: i + 1 } });
  return t.id as string;
}
const pair = (id: string) => roundsRoute.POST(req("POST"), p({ id }));
const games = (id: string, roundNumber = 1) =>
  db.pairing.findMany({ where: { round: { tournamentId: id, roundNumber } }, orderBy: [{ koBracketSlot: "asc" }, { koMatchNumber: "asc" }], include: { whitePlayer: true } });
/** Anna's points per game, in order. */
async function enter(id: string, points: number[], from = 0) {
  const rows = await games(id);
  const results = points.map((pt, i) => {
    const g = rows[from + i];
    return { pairingId: g.id, result: pt === 0.5 ? "DRAW" : (pt === 1) === (g.whitePlayer.name === "Anna") ? "WHITE_WIN" : "BLACK_WIN" };
  });
  const res = await roundRoute.PATCH(req("PATCH", { results }), p({ id, roundNumber: "1" }));
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
}
const view = async (id: string) => (await loadPublicBracket(id)).bracket.sections[0].columns[0].matches[0];
const statusOf = async (id: string) => (await db.round.findFirstOrThrow({ where: { tournamentId: id, roundNumber: 1 } })).status;

describe("1-against-1 match", () => {
  it("1, 0, ½ with rapid ×2: 2½ : 1½; the match completes the tournament", async () => {
    const id = await create();
    expect((await pair(id)).status).toBe(201);
    const rows = await games(id);
    expect(rows.map((g) => [g.whitePlayer.name, g.gameFormat, g.gameTimeControl, g.gameWeight])).toEqual([["Anna", "RAPID", "15+10", 2], ["Bernd", "BLITZ", "3+2", 1], ["Anna", "BLITZ", "3+2", 1]]);
    await enter(id, [1, 0, 0.5]);
    const m = await view(id);
    expect([m.totalA, m.totalB, m.status]).toEqual([2.5, 1.5, "decided"]);
    expect(m.cells.map((c) => [c.a, c.weight, c.format])).toEqual([[1, 2, "RAPID"], [0, 1, "BLITZ"], [0.5, 1, "BLITZ"]]);
    expect((await pair(id)).status).toBe(200);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).status).toBe("COMPLETED");
  });

  it("2½ : ½ is decided after two games; the third only shows with every game played", async () => {
    const id = await create();
    await pair(id);
    await enter(id, [1, 0.5]);
    expect([await statusOf(id), (await view(id)).cells.length]).toEqual(["COMPLETED", 2]);
    const all = await create({ koPlayAllGames: true });
    await pair(all);
    await enter(all, [1, 0.5]);
    expect([await statusOf(all), (await view(all)).cells.length]).toEqual(["IN_PROGRESS", 3]);
  });

  it("2 : 2: a draw where that is the rule, else an Armageddon that leaves the score alone", async () => {
    const id = await create();
    await pair(id);
    await enter(id, [1, 0, 0]);
    expect(await view(id)).toMatchObject({ totalA: 2, totalB: 2, status: "level", winnerId: null });
    expect((await pair(id)).status).toBe(200);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).status).toBe("COMPLETED");

    const arm = await create({ koTiebreakPolicy: "ARMAGEDDON" });
    await pair(arm);
    await enter(arm, [1, 0, 0]);
    const [g] = await games(arm, 2);
    expect(g.gameFormat).toBeNull();
    await roundRoute.PATCH(req("PATCH", { results: [{ pairingId: g.id, result: "WHITE_WIN" }] }), p({ id: arm, roundNumber: "2" }));
    expect(await view(arm)).toMatchObject({ totalA: 2, totalB: 2, status: "decided", winnerId: g.whitePlayerId });
  });

  it("needs exactly two players; White of game 1 as set", async () => {
    const three = await create({}, ["Anna", "Bernd", "Clara"]);
    expect((await pair(three)).status).toBe(409);
    const second = await create({ matchFirstWhite: "SECOND" });
    await pair(second);
    expect((await games(second)).map((g) => g.whitePlayer.name)).toEqual(["Bernd", "Anna", "Bernd"]);
  });

  it("sections change after a result only with the warning confirmed", async () => {
    const id = await create();
    await pair(id);
    await enter(id, [1]);
    const sections = [{ ...SECTIONS[0], weight: 1 }, { ...SECTIONS[1], games: 3 }];
    const put = (body: object) => gamesRoute.PUT(req("PUT", { round: "2", sections, ...body }), p({ id }));
    const refused = await put({});
    expect([refused.status, (await refused.json()).code]).toEqual([409, "KO_GAMES_CONFIRM"]);
    expect((await put({ confirm: true })).status).toBe(200);
    expect((await games(id)).map((g) => [g.result !== "NOT_PLAYED", g.gameWeight])).toEqual([[true, 1], [false, 1], [false, 1], [false, 1]]);
    expect((await view(id)).totalA).toBe(1);
  });
});

describe("a knockout with its own sections in the final", () => {
  it("pairs one game in the semi-finals and three in the final", async () => {
    const id = await create({ isMatch: false, koTiebreakPolicy: "MANUAL", rounds: 2, matchSections: null, koRoundSections: { "2": SECTIONS } }, ["Anna", "Bernd", "Clara", "Dora"]);
    await pair(id);
    const semis = await games(id);
    expect(semis.map((g) => g.gameFormat)).toEqual([null, null]);
    await roundRoute.PATCH(req("PATCH", { results: semis.map((g) => ({ pairingId: g.id, result: "WHITE_WIN" })) }), p({ id, roundNumber: "1" }));
    expect((await pair(id)).status).toBe(201);
    expect((await games(id, 2)).map((g) => g.gameFormat)).toEqual(["RAPID", "BLITZ", "BLITZ"]);
  });
});

describe("files per format", () => {
  const get = (id: string, query = "") => filesRoute.GET(req("GET", undefined, query), p({ id }));
  const lines = (trf: string) => trf.split("\n").filter((l) => l.startsWith("001"));

  it("a rapid and a blitz file, every rated game in exactly one, unweighted", async () => {
    const id = await create();
    await pair(id);
    await enter(id, [1, 0, 0.5]);
    const check = await (await get(id, "?check=1")).json();
    expect(check.files.map((f: { fileName: string; games: number; rounds: number }) => [f.fileName, f.games, f.rounds])).toEqual([["Grosses-Match_Rapid.trf", 1, 1], ["Grosses-Match_Blitz.trf", 2, 2]]);
    const rapid = await (await get(id, "?format=RAPID")).text();
    const blitz = await (await get(id, "?format=BLITZ")).text();
    expect([rapid.includes("15+10"), blitz.includes("3+2")]).toEqual([true, true]);
    // Anna first: the opponent, her colour, her result.
    expect(lines(rapid)[0]).toMatch(/1\.0\s+1\s+2 w 1\s*$/);
    expect(lines(blitz)[0]).toMatch(/0\.5\s+2\s+2 b 0\s+2 w =\s*$/);
    const zip = await JSZip.loadAsync(await (await get(id)).arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["Grosses-Match_Blitz.trf", "Grosses-Match_Rapid.trf"]);
  });

  it("leaves out forfeits, the Armageddon and, without the waiver, games after the decision", async () => {
    const id = await create({ koPlayAllGames: true });
    await pair(id);
    await enter(id, [1, 0.5, 0]);
    const count = async (query: string) => (await (await get(id, query)).json()).files.map((f: { games: number }) => f.games);
    expect(await count("?check=1")).toEqual([1, 1]);
    expect(await count("?check=1&afterDecision=1")).toEqual([1, 2]);

    const arm = await create({ koTiebreakPolicy: "ARMAGEDDON" });
    await pair(arm);
    const rows = await games(arm);
    await roundRoute.PATCH(req("PATCH", { results: [{ pairingId: rows[0].id, result: "WHITE_WIN_FORFEIT" }] }), p({ id: arm, roundNumber: "1" }));
    await enter(arm, [0, 0], 1);
    const [g] = await games(arm, 2);
    await roundRoute.PATCH(req("PATCH", { results: [{ pairingId: g.id, result: "WHITE_WIN" }] }), p({ id: arm, roundNumber: "2" }));
    const { files } = await (await get(arm, "?check=1")).json();
    expect(files.map((f: { format: string; games: number }) => [f.format, f.games])).toEqual([["BLITZ", 2]]);
  });
});
