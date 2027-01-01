/**
 * A Swiss with several games per round from end to end
 * (docs/plans/swiss-encounters.md), through the routes, on a real Prisma
 * client over PGlite (every migration applied, a throwaway data directory)
 * and with the real bbpPairings binary: skipped where it is not installed.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const available = existsSync(process.env.BBP_PAIRINGS_PATH ?? path.join(process.cwd(), "bin", "bbpPairings"));
const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-encounters-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: { user: { id: "", role: "ADMIN", email: "arbiter@example.org", name: "Arbiter" } }, permission: "OWNER" }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("@/lib/auth-helpers", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth-helpers")>()),
  requireTournamentAccess: vi.fn(async () => ({ ...actor, tournament: {} })),
  requireTournamentReadAccess: vi.fn(async () => ({ ...actor, access: "FULL" })),
  requireConfigPermission: vi.fn(async () => null),
}));

const { db } = await import("@/lib/db");
const tournamentsRoute = await import("@/app/api/tournaments/route");
const tournamentRoute = await import("@/app/api/tournaments/[id]/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const trfRoute = await import("@/app/api/tournaments/[id]/export/trf/route");
const copyRoute = await import("@/app/api/tournaments/[id]/copy/route");
const { buildBackupJson } = await import("@/lib/backup");
const { restoreTournamentFromBackup } = await import("@/lib/backup-restore");
const { calculateStandings } = await import("@/lib/tiebreak/calculator");
const { loadProgressTable } = await import("@/lib/reports/progress-data");
const { DWZ_RATED_ROUNDS, dwzRatedGames } = await import("@/lib/dwz/rated-games");
const { tournamentDefaults } = await import("@/lib/validations/tournament");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const settings = {
  ...tournamentDefaults,
  name: "Best of three",
  type: "SWISS",
  rounds: 3,
  encounterGames: 3,
  encounterMode: "BEST_OF",
  encounterDrawsAllowed: false,
  encounterScoring: "GAMES",
};
let id = "";
const params = () => ({ params: Promise.resolve({ id }) });
const roundParams = (roundNumber: number) => ({ params: Promise.resolve({ id, roundNumber: String(roundNumber) }) });
const generate = async () => roundsRoute.POST(req("POST", {}), params());
const enter = (roundNumber: number, results: { pairingId: string; game?: number; result: string }[]) =>
  roundRoute.PATCH(req("PATCH", { results }), roundParams(roundNumber));
const round = (roundNumber: number) =>
  db.round.findUniqueOrThrow({
    where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
    include: { pairings: { orderBy: { boardNumber: "asc" } } },
  });
const scoreOf = async () => new Map((await calculateStandings(id)).rows.map((r) => [r.playerId, r.score]));
const sorted = (ids: string[]) => [...ids].sort().join("-");

describe.skipIf(!available)("a best-of-three Swiss of five players", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: "arbiter@example.org", name: "Arbiter", role: "ADMIN" } });
    actor.session.user.id = user.id;
  });

  it("is created with its rules; an even number of games without draws is refused", async () => {
    expect((await tournamentsRoute.POST(req("POST", { ...settings, encounterGames: 2 }), { params: Promise.resolve({}) })).status).toBe(400);
    const res = await tournamentsRoute.POST(req("POST", settings), { params: Promise.resolve({}) });
    expect(res.status).toBe(201);
    id = (await res.json()).id;
    expect(await db.tournament.findUniqueOrThrow({ where: { id } })).toMatchObject({ encounterGames: 3, encounterMode: "BEST_OF", encounterDrawsAllowed: false });
    await db.player.createMany({
      data: [1, 2, 3, 4, 5].map((n) => ({ tournamentId: id, name: `P${n}`, startingRank: n, ratingNational: 2000 - n * 50, ratingInternational: 0 })),
    });
  });

  it("round 1: the bye counts two won games, the settings are fixed", async () => {
    const res = await generate();
    expect(res.status, await res.clone().text()).toBe(201);
    const { pairings } = await round(1);
    expect(pairings).toHaveLength(3);
    expect(pairings.filter((p) => p.blackPlayerId === null).map((p) => p.result)).toEqual(["BYE"]);
    const changed = await tournamentRoute.PUT(req("PUT", { ...settings, encounterGames: 5 }), params());
    expect(changed.status).toBe(409);
    expect((await changed.json()).code).toBe("ENCOUNTER_SETTINGS_LOCKED");
    expect((await tournamentRoute.PUT(req("PUT", { ...settings, name: "Renamed" }), params())).status).toBe(200);
  });

  it("games are entered one by one; the next round waits for every encounter", async () => {
    const [first, second] = (await round(1)).pairings.filter((p) => p.blackPlayerId);
    expect((await enter(1, [{ pairingId: first.id, result: "WHITE_WIN" }])).status).toBe(400);
    expect((await enter(1, [{ pairingId: first.id, game: 1, result: "DRAW" }])).status).toBe(400);
    expect((await enter(1, [{ pairingId: first.id, game: 1, result: "WHITE_WIN" }])).status).toBe(200);
    expect((await round(1)).status).toBe("IN_PROGRESS");
    expect((await enter(1, [{ pairingId: first.id, game: 2, result: "WHITE_WIN" }])).status).toBe(200);
    // Decided: game 3 is locked.
    expect((await enter(1, [{ pairingId: first.id, game: 3, result: "BLACK_WIN" }])).status).toBe(400);
    expect((await enter(1, [{ pairingId: second.id, game: 1, result: "BLACK_WIN" }])).status).toBe(200);
    expect((await generate()).status).toBeGreaterThanOrEqual(400);
    // A correction, then the rest: 1 : 2.
    expect((await enter(1, [{ pairingId: second.id, game: 1, result: "WHITE_WIN" }])).status).toBe(200);
    expect((await enter(1, [{ pairingId: second.id, game: 2, result: "BLACK_WIN" }, { pairingId: second.id, game: 3, result: "BLACK_WIN" }])).status).toBe(200);
    const after = await round(1);
    expect(after.status).toBe("COMPLETED");
    expect(after.pairings.find((p) => p.id === second.id)).toMatchObject({ result: "BLACK_WIN", encounterResults: ["WHITE_WIN", "BLACK_WIN", "BLACK_WIN"] });
    const bye = after.pairings.find((p) => p.blackPlayerId === null)!;
    expect(Object.fromEntries(await scoreOf())).toEqual({
      [first.whitePlayerId]: 2,
      [first.blackPlayerId!]: 0,
      [second.whitePlayerId]: 1,
      [second.blackPlayerId!]: 2,
      [bye.whitePlayerId]: 2,
    });
  });

  it("rounds 2 and 3 are paired by the table and never repeat a pairing", async () => {
    const met = new Set((await round(1)).pairings.filter((p) => p.blackPlayerId).map((p) => sorted([p.whitePlayerId, p.blackPlayerId!])));
    const byes = new Set((await round(1)).pairings.filter((p) => !p.blackPlayerId).map((p) => p.whitePlayerId));
    for (const n of [2, 3]) {
      const before = await scoreOf();
      const res = await generate();
      expect(res.status, await res.clone().text()).toBe(201);
      const { pairings } = await round(n);
      for (const p of pairings) {
        if (!p.blackPlayerId) {
          expect(byes.has(p.whitePlayerId)).toBe(false);
          byes.add(p.whitePlayerId);
          continue;
        }
        const pair = sorted([p.whitePlayerId, p.blackPlayerId]);
        expect(met.has(pair)).toBe(false);
        met.add(pair);
      }
      if (n === 2) {
        // On 2, 2, 2, 1 and 0 points: two of the leaders meet, the third plays the 1, the last has the bye.
        const points = pairings.map((p) => [p.whitePlayerId, p.blackPlayerId].map((pid) => (pid ? before.get(pid) : null)));
        expect(points.map((pair) => pair.filter((v) => v !== null).sort()).sort()).toEqual([[0], [1, 2], [2, 2]]);
      }
      const games = pairings.filter((p) => p.blackPlayerId).flatMap((p) => [1, 2].map((game) => ({ pairingId: p.id, game, result: "BLACK_WIN" })));
      expect((await enter(n, games)).status).toBe(200);
      expect((await round(n)).status).toBe("COMPLETED");
    }
  });

  it("reports: the progress table adds up, ratings count single games, TRF is refused", async () => {
    const progress = await loadProgressTable(id);
    for (const row of progress.rows) expect(row.cells.at(-1)!.cumulative).toBe(row.score);
    const rated = await db.tournament.findUniqueOrThrow({ where: { id }, select: { roundsList: DWZ_RATED_ROUNDS } });
    // 2 + 3 games in round 1, 2 + 2 in each of rounds 2 and 3.
    expect(dwzRatedGames(rated.roundsList).filter((g) => g.blackPlayerId)).toHaveLength(13);
    expect((await trfRoute.GET(req("GET"), params())).status).toBe(400);
  });

  it("a test copy and a restored backup keep rules, single games and table", async () => {
    const table = async (tid: string) => (await calculateStandings(tid)).rows.map((r) => [r.name, r.score, r.rank]);
    const games = async (tid: string) =>
      (await db.pairing.findMany({ where: { round: { tournamentId: tid } }, orderBy: [{ round: { roundNumber: "asc" } }, { boardNumber: "asc" }] })).map(
        (p) => [p.result, p.encounterResults],
      );
    const before = { table: await table(id), games: await games(id) };

    const copy = await copyRoute.POST(req("POST", { test: true, withRounds: true }), params());
    expect(copy.status, await copy.clone().text()).toBeLessThan(300);
    const copyId = (await copy.json()).id;
    expect({ table: await table(copyId), games: await games(copyId) }).toEqual(before);

    const backup = JSON.parse(JSON.stringify(await buildBackupJson(id)));
    await db.tournament.update({ where: { id }, data: { encounterGames: 1 } });
    await db.pairing.updateMany({ where: { round: { tournamentId: id } }, data: { encounterResults: [] } });
    await restoreTournamentFromBackup(db as never, id, backup, { sameTournament: true });
    expect({ table: await table(id), games: await games(id) }).toEqual(before);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).encounterGames).toBe(3);
  });
});
