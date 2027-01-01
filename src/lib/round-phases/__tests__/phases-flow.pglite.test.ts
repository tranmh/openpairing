/**
 * Sections of rounds and encounters in every individual system, from end to
 * end through the routes on PGlite (docs/plans/one-tournament-stages-weights-profile.md,
 * section 2), with the real bbpPairings binary: skipped where it is not installed.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const available = existsSync(process.env.BBP_PAIRINGS_PATH ?? path.join(process.cwd(), "bin", "bbpPairings"));
const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-phases-"));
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
const { calculateStandings } = await import("@/lib/tiebreak/calculator");
const { calculateWamStandings } = await import("@/lib/wam/wam-calculator");
const { loadFormatFiles } = await import("@/lib/export/format-files-load");
const { buildBackupJson } = await import("@/lib/backup");
const { restoreTournamentFromBackup } = await import("@/lib/backup-restore");
const { tournamentDefaults } = await import("@/lib/validations/tournament");

beforeAll(async () => {
  const user = await db.user.create({ data: { email: "arbiter@example.org", name: "Arbiter", role: "ADMIN" } });
  actor.session.user.id = user.id;
});
afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function create(settings: Record<string, unknown>, names: string[], group?: (i: number) => string) {
  const res = await tournamentsRoute.POST(req("POST", { ...tournamentDefaults, name: "Sections", ...settings }), { params: Promise.resolve({}) });
  expect(res.status, await res.clone().text()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  await db.player.createMany({
    data: names.map((name, i) => ({ tournamentId: id, name, startingRank: i + 1, ratingNational: 2200 - i * 50, ratingInternational: 0, ...(group ? { group: group(i) } : {}) })),
  });
  return id;
}
async function generate(id: string) {
  const res = await roundsRoute.POST(req("POST", {}), params(id));
  expect(res.status, await res.clone().text()).toBe(201);
}
const rounds = (id: string) => db.round.findMany({ where: { tournamentId: id }, orderBy: { roundNumber: "asc" }, include: { pairings: { orderBy: { boardNumber: "asc" } } } });
async function enter(id: string, roundNumber: number, results: { pairingId: string; game?: number; result: string }[]) {
  const res = await roundRoute.PATCH(req("PATCH", { results }), { params: Promise.resolve({ id, roundNumber: String(roundNumber) }) });
  expect(res.status, await res.clone().text()).toBe(200);
}
const sections = (a: number, b: number, weight = 2) => [
  { format: "RAPID", timeControl: "15+10", rounds: a, weight },
  { format: "BLITZ", timeControl: "3+2", rounds: b, weight: 1 },
];

it("rapid ×2 and blitz ×1: A has 4 and 3 = 11, B has 3 and 4½ = 10½", async () => {
  const id = await create({ type: "SWISS", rounds: 10, roundPhases: { sections: sections(5, 5), restart: false } }, ["A", "B", "X", "Y"]);
  const player = Object.fromEntries((await db.player.findMany({ where: { tournamentId: id } })).map((p) => [p.name, p.id]));
  const A = ["W", "W", "W", "W", "L", "W", "W", "W", "L", "L"];
  const B = ["W", "W", "W", "L", "L", "W", "W", "W", "W", "D"];
  const result = { W: "WHITE_WIN", L: "BLACK_WIN", D: "DRAW" } as const;
  for (let i = 0; i < 10; i++) {
    await db.round.create({
      data: {
        tournamentId: id, roundNumber: i + 1, status: "COMPLETED",
        pairings: { create: [
          { boardNumber: 1, whitePlayerId: player.A, blackPlayerId: player.X, result: result[A[i] as "W"] },
          { boardNumber: 2, whitePlayerId: player.B, blackPlayerId: player.Y, result: result[B[i] as "W"] },
        ] },
      },
    });
  }
  const scores = async (phase?: number) => Object.fromEntries((await calculateStandings(id, undefined, undefined, { phase })).rows.map((r) => [r.name, r.score]));
  expect(await scores()).toMatchObject({ A: 11, B: 10.5 });
  expect(await scores(0)).toMatchObject({ A: 4, B: 3 });
  expect(await scores(1)).toMatchObject({ A: 3, B: 4.5 });
  expect((await calculateStandings(id)).rows[0].name).toBe("A");
  // After round 5 the overall table has the rapid rounds alone, weighted.
  expect((await calculateStandings(id, 5)).rows.find((r) => r.name === "A")?.score).toBe(8);
  // A backup brings the sections back.
  const copy = JSON.parse(JSON.stringify(await buildBackupJson(id)));
  await db.tournament.update({ where: { id }, data: { roundPhases: null } });
  await restoreTournamentFromBackup(db as never, id, copy, { sameTournament: true });
  expect(await scores()).toMatchObject({ A: 11, B: 10.5 });
});

describe.skipIf(!available).each([false, true])("a Swiss of three rapid and two blitz rounds, from zero: %s", (restart) => {
  it("repeats no pairing over the whole stage and stamps the formats", async () => {
    const id = await create({ type: "SWISS", rounds: 5, roundPhases: { sections: sections(3, 2), restart } }, ["A", "B", "C", "D", "E", "F", "G", "H"]);
    for (let n = 1; n <= 5; n++) {
      await generate(id);
      const games = (await rounds(id))[n - 1].pairings;
      await enter(id, n, games.map((p, i) => ({ pairingId: p.id, result: i % 3 === 2 ? "DRAW" : "WHITE_WIN" })));
    }
    const all = await rounds(id);
    const pairs = all.flatMap((r) => r.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId].sort().join("-")));
    expect(pairs).toHaveLength(20);
    expect(new Set(pairs).size).toBe(20);
    expect(all.map((r) => r.pairings[0].gameFormat)).toEqual(["RAPID", "RAPID", "RAPID", "BLITZ", "BLITZ"]);
    expect((await loadFormatFiles(id, { includeAfterDecision: true }))?.files.map((f) => f.format)).toEqual(["RAPID", "BLITZ"]);
    // Every game gives one point, times its weight: 3 rounds × 4 games × 2 + 2 × 4.
    expect((await calculateStandings(id)).rows.reduce((s, r) => s + r.score, 0)).toBe(32);

    const current = await db.tournament.findUniqueOrThrow({ where: { id } });
    const locked = await tournamentRoute.PUT(req("PUT", { name: current.name, type: "SWISS", roundPhases: { sections: sections(3, 2, 3), restart } }), params(id));
    expect(locked.status).toBe(409);
    expect((await locked.json()).code).toBe("ROUND_PHASES_LOCKED");
  });
});

it("a round robin with two games per pairing counts match points, and a match may end level", async () => {
  const id = await create({ type: "ROUND_ROBIN", encounterGames: 2, encounterScoring: "MATCH" }, ["A", "B", "C", "D"]);
  await generate(id);
  expect((await db.tournament.findUniqueOrThrow({ where: { id } })).encounterInSchedule).toBe(true);
  const [first] = await rounds(id);
  const [one, two] = first.pairings;
  await enter(id, 1, [
    { pairingId: one.id, game: 1, result: "WHITE_WIN" }, { pairingId: one.id, game: 2, result: "DRAW" },
    { pairingId: two.id, game: 1, result: "WHITE_WIN" }, { pairingId: two.id, game: 2, result: "BLACK_WIN" },
  ]);
  expect((await rounds(id))[0].status).toBe("COMPLETED");
  const score = new Map((await calculateStandings(id)).rows.map((r) => [r.playerId, r.score]));
  expect([one.whitePlayerId, one.blackPlayerId!, two.whitePlayerId, two.blackPlayerId!].map((p) => score.get(p))).toEqual([1, 0, 0.5, 0.5]);
});

it("a round robin already running with one game per pairing stays as it is", async () => {
  const id = await create({ type: "ROUND_ROBIN" }, ["A", "B", "C"]);
  await generate(id);
  // A leftover number of games from an earlier Swiss setting.
  await db.tournament.update({ where: { id }, data: { encounterGames: 3 } });
  const [round] = await rounds(id);
  await enter(id, 1, [{ pairingId: round.pairings.find((p) => p.blackPlayerId)!.id, result: "WHITE_WIN" }]);
  const { rows } = await calculateStandings(id);
  expect(rows.filter((r) => r.score > 0).every((r) => r.score === 1)).toBe(true);
});

it("WAM groups in sections and with several games", async () => {
  const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const id = await create({ type: "WAM", boardCount: 4, roundPhases: { sections: sections(1, 2), restart: false } }, names, (i) => String(1 + Math.floor(i / 4)));
  await generate(id);
  for (const r of await rounds(id)) await enter(id, r.roundNumber, r.pairings.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })));
  const total = async (options = {}) => (await calculateWamStandings(id, options)).groups.map((g) => g.standings.rows.reduce((s, r) => s + r.score, 0));
  expect(await total()).toEqual([8, 8]);
  expect(await total({ phase: 0 })).toEqual([2, 2]);
  expect(await total({ phase: 1 })).toEqual([4, 4]);

  const several = await create({ type: "WAM", boardCount: 4, encounterGames: 2, encounterScoring: "GAMES" }, names, (i) => String(1 + Math.floor(i / 4)));
  await generate(several);
  const [first] = await rounds(several);
  await enter(several, 1, first.pairings.flatMap((p) => [1, 2].map((game) => ({ pairingId: p.id, game, result: "WHITE_WIN" }))));
  expect((await calculateWamStandings(several)).groups.map((g) => g.standings.rows.reduce((s, r) => s + r.score, 0))).toEqual([4, 4]);
});
