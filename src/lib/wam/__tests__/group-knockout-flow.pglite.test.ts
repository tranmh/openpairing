/**
 * A WAM played to its end in both forms (docs/plans/live-preview-group-knockout-slips-stats.md, 2),
 * through the routes on PGlite: every pair once, and a knockout per group.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-group-ko-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const actor = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string; email: string; name: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => actor.session) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, getAll: () => [] }), headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (ns?: string | { namespace?: string }) => (key: string) => `${typeof ns === "string" ? ns : (ns?.namespace ?? "")}.${key}`,
  getLocale: async () => "de",
}));

const { db } = await import("@/lib/db");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
const { getStageEngine } = await import("@/lib/stages/registry");
const { calculateWamStandings } = await import("../wam-calculator");
const { groupBrackets } = await import("../group-bracket");
const { loadMatchRounds } = await import("@/lib/knockout/load-public-bracket");
const { loadGroupTrees } = await import("../load-group-trees");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });

let userId: string;
beforeAll(async () => {
  const user = await db.user.create({ data: { email: "o@example.org", name: "O", role: "ARBITER", passwordHash: "x" } });
  userId = user.id;
  actor.session = { user: user as never };
});

/** Groups A, B, … of the given sizes; "A1" is the best rated of group A. */
async function wam(sizes: number[], data: object = {}) {
  const t = await db.tournament.create({ data: { name: "WAM", publicSlug: `w-${Math.random().toString(36).slice(2)}`, type: "WAM", rounds: 3, createdById: userId, ...data } });
  await ensureImplicitStage(t);
  let rank = 1;
  // The starting list is sorted by rating: A1, B1, …, A2, B2, …
  for (let i = 1; i <= Math.max(...sizes); i++) {
    for (const [g, size] of sizes.entries()) {
      const group = String.fromCharCode(65 + g);
      if (i <= size) await db.player.create({ data: { name: `${group}${i}`, tournamentId: t.id, startingRank: rank++, ratingNational: 2400 - i * 20 - g, group, wamRatingBoost: 50 } });
    }
  }
  return t.id;
}

const strength = (name: string) => -Number(name.slice(1));
const generate = (id: string) => roundsRoute.POST(req("POST"), p({ id }));
async function enterOpen(id: string, resultOf = (w: string, b: string): string => (strength(w) > strength(b) ? "WHITE_WIN" : "BLACK_WIN")) {
  const open = await db.round.findMany({ where: { tournamentId: id, status: { notIn: ["COMPLETED", "PENDING"] } }, orderBy: { roundNumber: "asc" }, include: { pairings: { orderBy: { boardNumber: "asc" }, include: { whitePlayer: true, blackPlayer: true } } } });
  for (const r of open) {
    const results = r.pairings.filter((g) => g.blackPlayer).map((g) => ({ pairingId: g.id, result: resultOf(g.whitePlayer.name, g.blackPlayer!.name) }));
    const res = await roundRoute.PATCH(req("PATCH", { results }), p({ id, roundNumber: String(r.roundNumber) }));
    expect(res.status, await res.clone().text()).toBe(200);
  }
  return open.map((r) => r.pairings.map((g) => [g.whitePlayer.name, g.blackPlayer?.name ?? "-"].sort().join(" ")));
}
async function isComplete(id: string) {
  const t = await db.tournament.findUniqueOrThrow({ where: { id }, include: { stages: true } });
  return getStageEngine("WAM").isComplete({ db, tournament: t, stage: t.stages[0] } as never);
}
const places = async (id: string) =>
  Object.fromEntries((await calculateWamStandings(id)).groups.map((g) => [g.groupName, g.standings.rows.map((r) => `${r.rank}. ${r.name} ${r.score}`)]));
async function trees(id: string) {
  const rounds = await loadMatchRounds({ tournamentId: id }, false);
  const players = await db.player.findMany({ where: { tournamentId: id } });
  const labels = [...new Set(players.map((x) => x.group!))].sort();
  return groupBrackets(rounds, labels.map((label) => ({ label, playerIds: players.filter((x) => x.group === label).map((x) => x.id) })));
}

describe("a WAM whose groups play a knockout", () => {
  it("groups of 3, 4 and 5: each its own bracket, all finals in the last round", async () => {
    const id = await wam([3, 4, 5], { wamGameForm: "KNOCKOUT", koThirdPlaceMatch: true });
    const before = await loadGroupTrees(id);
    expect(before.provisional).toBe(true);
    expect((await generate(id)).status).toBe(201);
    // The first round is the one shown before it was paired.
    const names = (v: typeof before) => v.trees.map((g) => g.bracket.sections[0].columns[0].matches.map((m) => [m.a?.name, m.b?.name]));
    expect(names(await loadGroupTrees(id))).toEqual(names(before));
    expect(await db.tournament.findUniqueOrThrow({ where: { id } })).toMatchObject({ koTotalRounds: 3, status: "IN_PROGRESS" });
    expect((await db.round.findMany({ where: { tournamentId: id } })).map((r) => r.pairingSystem)).toEqual(["KNOCKOUT"]);
    const [first] = await enterOpen(id);
    expect(first.filter((g) => !g.startsWith("-")).sort()).toEqual(["C4 C5"]);
    expect(await isComplete(id)).toBe(false);

    expect((await generate(id)).status).toBe(201);
    const [second] = await enterOpen(id);
    expect(second.filter((g) => !g.startsWith("-")).sort()).toEqual(["A2 A3", "B1 B4", "B2 B3", "C1 C4", "C2 C3"]);

    expect((await generate(id)).status).toBe(201);
    const last = await enterOpen(id);
    expect(last.map((r) => r.sort())).toEqual([["A1 A2", "B1 B2", "C1 C2"], ["B3 B4", "C3 C4"]]);
    expect(await isComplete(id)).toBe(true);
    expect(await places(id)).toEqual({
      A: ["1. A1 1", "2. A2 1", "3. A3 0"],
      B: ["1. B1 2", "2. B2 1", "3. B3 1", "4. B4 0"],
      C: ["1. C1 2", "2. C2 1", "3. C3 1", "4. C4 1", "5. C5 0"],
    });
    await generate(id);
    expect(await db.round.count({ where: { tournamentId: id } })).toBe(4);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).status).toBe("COMPLETED");

    const [a, b, c] = await trees(id);
    expect([a.koTotalRounds, b.koTotalRounds, c.koTotalRounds]).toEqual([2, 2, 3]);
    expect(a.rounds.map((r) => [r.koBracketType, r.koRoundIndex, r.games.map((g) => g.koBracketSlot)])).toEqual([["WINNER", 0, [1, 2]], ["WINNER", 1, [1]]]);
    expect(b.rounds.map((r) => r.koBracketType)).toEqual(["WINNER", "WINNER", "THIRD_PLACE"]);
    expect((await loadGroupTrees(id)).trees.map((g) => g.places?.map((x) => x.name))).toEqual([["A1", "A2", "A3"], ["B1", "B2", "B3", "B4"], ["C1", "C2", "C3", "C4", "C5"]]);
  });

  it("a level match gets its tiebreak, a withdrawn winner leaves the way free", async () => {
    const id = await wam([4, 3], { wamGameForm: "KNOCKOUT" });
    await generate(id);
    await enterOpen(id, (w, b) => ([w, b].includes("A1") ? "DRAW" : strength(w) > strength(b) ? "WHITE_WIN" : "BLACK_WIN"));
    const res = await generate(id);
    expect([201, 409]).toContain(res.status);
    if (res.status === 201) expect(await enterOpen(id)).toEqual([["A1 A4"]]);
    else return;
    await db.player.updateMany({ where: { tournamentId: id, name: "A2" }, data: { active: false } });
    for (let i = 0; i < 3 && (await db.tournament.findUniqueOrThrow({ where: { id } })).status !== "COMPLETED"; i++) {
      await generate(id);
      await enterOpen(id);
    }
    const table = await places(id);
    expect(table.A[0]).toMatch(/^1\. A1/);
    expect(table.B[0]).toMatch(/^1\. B1/);
  });

  it("asks for groups and refuses a group of one", async () => {
    const id = await wam([4, 1], { wamGameForm: "KNOCKOUT" });
    expect((await generate(id)).status).toBe(409);
    await db.player.updateMany({ where: { tournamentId: id, name: "B1" }, data: { group: null } });
    expect((await generate(id)).status).toBeGreaterThanOrEqual(400);
    expect(await db.round.count({ where: { tournamentId: id } })).toBe(0);
  });
});

it("every pair once: groups of 3 and 4 to the end", async () => {
  const id = await wam([3, 4]);
  const res = await generate(id);
  expect(res.status, await res.clone().text()).toBe(201);
  await enterOpen(id);
  expect(await isComplete(id)).toBe(true);
  expect((await places(id)).B).toEqual(["1. B1 3", "2. B2 2", "3. B3 1", "4. B4 0"]);
});
