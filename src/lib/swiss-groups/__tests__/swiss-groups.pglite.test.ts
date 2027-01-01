/** A Swiss in groups end to end on PGlite with the real engine, through the routes. */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const engine = existsSync(process.env.BBP_PAIRINGS_PATH ?? path.join(process.cwd(), "bin", "bbpPairings"));
const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-swiss-groups-"));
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
const groupsRoute = await import("@/app/api/tournaments/[id]/swiss-groups/route");
const regenerateRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
const { loadFollowUps } = await import("@/lib/follow-up/load");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });
async function ok<T = unknown>(res: Response, status = 200): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

type User = { id: string; role: string; email: string; name: string };
let owner: User;
let stranger: User;
const as = (user: User) => void (actor.session = { user });
beforeAll(async () => {
  const create = async (name: string) => (await db.user.create({ data: { email: `${name}@example.org`, name, role: "ARBITER", passwordHash: "x" } })) as unknown as User;
  [owner, stranger] = [await create("owner"), await create("stranger")];
});
beforeEach(() => as(owner));


const { loadGroupLetters } = await import("../round");
const { resolveSingleStageGroups } = await import("@/lib/stages/public-surface");

async function swiss(count: number, rounds = 3) {
  const t = await db.tournament.create({ data: { name: "Open", publicSlug: `o-${Math.random().toString(36).slice(2)}`, visibility: "PUBLISHED", type: "SWISS", rounds, createdById: owner.id, pairingEngine: "BBP_PAIRINGS" } });
  await ensureImplicitStage(t);
  for (let i = 0; i < count; i++) await db.player.create({ data: { name: `P${i + 1}`, tournamentId: t.id, startingRank: i + 1, ratingNational: 2400 - i * 20 } });
  return t;
}
const split = (id: string, body: object) => groupsRoute.PUT(req("PUT", body), p({ id }));
const roundOf = (id: string, roundNumber: number) => db.round.findFirstOrThrow({ where: { tournamentId: id, roundNumber }, include: { pairings: { orderBy: { boardNumber: "asc" }, include: { whitePlayer: true, blackPlayer: true } } } });
async function play(id: string, roundNumber: number) {
  const r = await roundOf(id, roundNumber);
  const results = r.pairings.filter((g) => g.blackPlayer).map((g) => ({ pairingId: g.id, result: g.whitePlayer.startingRank < g.blackPlayer!.startingRank ? "WHITE_WIN" : "BLACK_WIN" }));
  await ok(await roundRoute.PATCH(req("PATCH", { results }), p({ id, roundNumber: String(roundNumber) })));
}
const pairOf = (g: { whitePlayer: { name: string }; blackPlayer: { name: string } | null }) => [g.whitePlayer.name, g.blackPlayer?.name ?? "-"].sort((a, b) => a.localeCompare(b, "de", { numeric: true })).join("/");

describe.skipIf(!engine)("a Swiss in two groups", () => {
  it("pairs each group on its own, boards of A first, a table per group; a late entrant joins the smaller one", async () => {
    const t = await swiss(13);
    await ok(await split(t.id, { count: 2, mode: "STRENGTH" }));
    expect((await loadGroupLetters(t))!.of).toMatchObject(Object.fromEntries((await db.player.findMany({ where: { tournamentId: t.id } })).map((x) => [x.id, x.startingRank <= 7 ? "A" : "B"])));
    await ok(await roundsRoute.POST(req("POST"), p({ id: t.id })), 201);
    const first = await roundOf(t.id, 1);
    // A: 1-4, 2-5, 3-6, bye 7. B: 8-11, 9-12, 10-13. The bye is the last board.
    expect(first.pairings.map(pairOf)).toEqual(["P1/P4", "P2/P5", "P3/P6", "P8/P11", "P9/P12", "P10/P13", "-/P7"]);
    await play(t.id, 1);
    expect((await split(t.id, { count: 3, mode: "MIXED" })).status).toBe(409);

    const late = await db.player.create({ data: { name: "P14", tournamentId: t.id, startingRank: 14, ratingNational: 1000 } });
    await ok(await roundsRoute.POST(req("POST"), p({ id: t.id })), 201);
    expect((await loadGroupLetters(t))!.of[late.id]).toBe("B");
    await ok(await regenerateRoute.POST(req("POST", {}), p({ id: t.id, roundNumber: "2" })));
    await play(t.id, 2);
    await ok(await roundsRoute.POST(req("POST"), p({ id: t.id })), 201);
    await play(t.id, 3);

    const letters = (await loadGroupLetters(t))!.of;
    const met = new Set<string>();
    for (const n of [1, 2, 3]) {
      for (const g of (await roundOf(t.id, n)).pairings) {
        if (!g.blackPlayer) continue;
        expect(letters[g.whitePlayer.id]).toBe(letters[g.blackPlayer.id]);
        expect(met.has(pairOf(g))).toBe(false);
        met.add(pairOf(g));
      }
    }
    const tables = await resolveSingleStageGroups(t.id, "SWISS", "individual");
    expect(tables!.groups.map((g) => g.scope.entrantIds!.length)).toEqual([7, 7]);
    const view = (await loadFollowUps(t.id))!;
    expect([view.finished, view.groups.length, view.entrants.filter((e) => e.place === 1).map((e) => e.name).sort()]).toEqual([true, 2, ["P1", "P8"]]);
  }, 60_000);

  it("by hand: refuses to pair while somebody has no group; only who may configure sets groups", async () => {
    const t = await swiss(5);
    const ids = (await db.player.findMany({ where: { tournamentId: t.id }, orderBy: { startingRank: "asc" } })).map((x) => x.id);
    const members = Object.fromEntries(ids.slice(0, 4).map((id, i) => [id, i % 2]));
    await ok(await split(t.id, { count: 2, mode: "MANUAL", members }));
    const refused = await roundsRoute.POST(req("POST"), p({ id: t.id }));
    expect([refused.status, await refused.text()]).toEqual([400, expect.stringContaining("swissGroupMissing")]);
    await ok(await split(t.id, { count: 2, mode: "MANUAL", members: { ...members, [ids[4]]: 1 } }));
    await ok(await roundsRoute.POST(req("POST"), p({ id: t.id })), 201);
    expect((await roundOf(t.id, 1)).pairings.map(pairOf)).toEqual(["P1/P3", "P2/P4", "-/P5"]);
    as(stranger);
    expect((await split(t.id, { count: 1, mode: "STRENGTH" })).status).toBe(403);
  }, 60_000);

  it("one field again: paired as if there had never been groups", async () => {
    const t = await swiss(8);
    await ok(await split(t.id, { count: 2, mode: "MIXED" }));
    await ok(await split(t.id, { count: 1, mode: "MIXED" }));
    await ok(await roundsRoute.POST(req("POST"), p({ id: t.id })), 201);
    expect((await roundOf(t.id, 1)).pairings.map(pairOf)).toEqual(["P1/P5", "P2/P6", "P3/P7", "P4/P8"]);
    expect(await loadGroupLetters(t)).toBeNull();
  });
});
