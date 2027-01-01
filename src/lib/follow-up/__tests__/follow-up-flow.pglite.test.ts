/**
 * Further stages end to end on a real Prisma client over PGlite, driven through
 * the routes (docs/plans/follow-up-stages-and-wam-groups.md): a group phase, two
 * finals, the transfer, its repetition, and what a started final refuses.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const engine = existsSync(process.env.BBP_PAIRINGS_PATH ?? path.join(process.cwd(), "bin", "bbpPairings"));
const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-follow-up-"));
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
const tournamentsRoute = await import("@/app/api/tournaments/[id]/route");
const roundsRoute = await import("@/app/api/tournaments/[id]/rounds/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");
const stageRoute = await import("@/app/api/tournaments/[id]/stages/[stageId]/route");
const followUps = await import("@/app/api/tournaments/[id]/follow-ups/route");
const transferRoute = await import("@/app/api/tournaments/[id]/follow-ups/transfer/route");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
const { loadFollowUps } = await import("../load");
const { loadStageLinks } = await import("../links");
const { assignByRules } = await import("../rules");
const { loadExpectedField, loadLiveTable, loadPlaceMarks } = await import("../live");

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
let helper: User;
let stranger: User;
const as = (user: User) => void (actor.session = { user });
beforeAll(async () => {
  const create = async (name: string) => (await db.user.create({ data: { email: `${name}@example.org`, name, role: "ARBITER", passwordHash: "x" } })) as unknown as User;
  [owner, helper, stranger] = [await create("owner"), await create("helper"), await create("stranger")];
});
beforeEach(() => as(owner));

async function source(type: "ROUND_ROBIN" | "SWISS_TEAM" | "RR_TEAM", count: number, data: object = {}) {
  const t = await db.tournament.create({ data: { name: "Sommeropen", publicSlug: `so-${Math.random().toString(36).slice(2)}`, visibility: "PUBLISHED", type, rounds: 3, createdById: owner.id, location: "Musterstadt", ...data } });
  await ensureImplicitStage(t);
  if (type === "ROUND_ROBIN") {
    for (let i = 0; i < count; i++) await db.player.create({ data: { name: `P${i + 1}`, tournamentId: t.id, startingRank: i + 1, ratingNational: 2400 - i * 20, wamRatingBoost: 50 } });
  } else {
    for (let i = 0; i < count; i++) {
      const team = await db.team.create({ data: { name: `T${i + 1}`, tournamentId: t.id, startingRank: i + 1 } });
      for (let b = 1; b <= 2; b++) {
        const player = await db.player.create({ data: { name: `T${i + 1}-${b}`, tournamentId: t.id, startingRank: i * 2 + b } });
        await db.teamMember.create({ data: { teamId: team.id, playerId: player.id, boardNumber: b } });
      }
    }
  }
  return t.id;
}
const setGroups = async (id: string, groupCount: number) => {
  const { groupSetting } = (await loadFollowUps(id))!;
  await ok(await stageRoute.PATCH(req("PATCH", { config: { pairingSystem: groupSetting!.pairingSystem, groupCount } }), p({ id, stageId: groupSetting!.stageId })));
};
const add = async (id: string, body: object) => (await ok<{ id: string }>(await followUps.POST(req("POST", body), p({ id })), 201)).id;
const putRules = (id: string, rules: object[]) => followUps.PUT(req("PUT", { rules }), p({ id }));
const transfer = (id: string, assignments: object[]) => transferRoute.POST(req("POST", { assignments }), p({ id }));
/** What the page sends without a change by hand. */
async function byRules(id: string) {
  const v = (await loadFollowUps(id))!;
  return [...assignByRules(v.entrants, v.rules, v.finals.map((f) => f.id))].map(([e, a]) => ({ id: e, ...a }));
}
/** The better starting rank wins every game. */
async function playToEnd(id: string) {
  await ok(await roundsRoute.POST(req("POST"), p({ id })), 201);
  for (const r of await db.round.findMany({ where: { tournamentId: id }, orderBy: { roundNumber: "asc" }, include: { pairings: { include: { whitePlayer: true, blackPlayer: true } } } })) {
    const results = r.pairings.filter((g) => g.blackPlayer).map((g) => ({ pairingId: g.id, result: g.whitePlayer.startingRank < g.blackPlayer!.startingRank ? "WHITE_WIN" : "BLACK_WIN" }));
    await ok(await roundRoute.PATCH(req("PATCH", { results }), p({ id, roundNumber: String(r.roundNumber) })));
  }
}
const names = async (id: string) => (await db.player.findMany({ where: { tournamentId: id }, orderBy: { startingRank: "asc" } })).map((x) => x.name);

describe("a group phase with two finals", () => {
  let id: string, a: string, b: string;

  it("each final has its own format; the group phase decides who goes where", async () => {
    id = await source("ROUND_ROBIN", 12);
    await db.tournamentCollaborator.create({ data: { tournamentId: id, userId: helper.id, permission: "FULL" } });
    await setGroups(id, 3);
    a = await add(id, { name: "Endrunde A", type: "KNOCKOUT", doubleElimination: true });
    b = await add(id, { name: "Endrunde B", type: "SWISS", rounds: 4 });
    const [ta, tb] = [await db.tournament.findUniqueOrThrow({ where: { id: a } }), await db.tournament.findUniqueOrThrow({ where: { id: b } })];
    expect(ta).toMatchObject({ name: "Sommeropen – Endrunde A", type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", koSeedingMethod: "MANUAL", createdById: owner.id, location: "Musterstadt", visibility: "PUBLISHED", registrationOpen: false });
    expect(tb).toMatchObject({ type: "SWISS", rounds: 4 });
    expect(await db.tournamentCollaborator.count({ where: { tournamentId: a, userId: helper.id } })).toBe(1);
    await ok(await putRules(id, [
      { from: 1, to: 1, targetId: a, bracket: "WINNER" },
      { from: 2, to: 2, targetId: a, bracket: "LOSER" },
      { from: 3, to: 4, targetId: b },
      { from: 1, to: 9, targetId: "someone-else" },
    ]));
    expect((await loadFollowUps(id))!.rules).toHaveLength(3);
    expect((await transfer(id, [])).status).toBe(409);

    await playToEnd(id);
    const view = (await loadFollowUps(id))!;
    expect(view).toMatchObject({ finished: true, places: 4, groups: ["Gruppe A", "Gruppe B", "Gruppe C"].map(() => expect.any(String)) });
    expect(view.groupSetting).toMatchObject({ count: 3, editable: false });
    await ok(await transfer(id, await byRules(id)));
    // Snake: A 1 6 7 12, B 2 5 8 11, C 3 4 9 10. Winners first, then the second of each group.
    expect(await names(a)).toEqual(["P1", "P2", "P3", "P6", "P5", "P4"]);
    // A Swiss takes its starting list by rating.
    expect(await names(b)).toEqual(["P7", "P8", "P9", "P10", "P11", "P12"]);
    expect(await db.tournament.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ koAllStartUpper: false, koUpperStartCount: 3, koLowerStartCount: 3 });
    // The boost belongs to the draw of its own tournament.
    expect(await db.player.count({ where: { tournamentId: a, wamRatingBoost: { not: 0 } } })).toBe(0);
  });

  it("again after a cancellation: who stays keeps the row and its changes, by-hand additions stay last", async () => {
    const before = await db.player.findMany({ where: { tournamentId: a } });
    const p1 = before.find((x) => x.name === "P1")!;
    await db.player.update({ where: { id: p1.id }, data: { club: "Geändert" } });
    await db.player.create({ data: { tournamentId: a, name: "Gast", startingRank: 7 } });
    const v = (await loadFollowUps(id))!;
    const idOf = (name: string) => v.entrants.find((e) => e.name === name)!.id;
    const list = (await byRules(id)).filter((x) => x.id !== idOf("P2") && x.id !== idOf("P7"));
    await ok(await transfer(id, [...list, { id: idOf("P7"), targetId: a, bracket: "WINNER" }]));
    expect(await names(a)).toEqual(["P1", "P3", "P6", "P5", "P4", "P7", "Gast"]);
    expect(await names(b)).toEqual(["P8", "P9", "P10", "P11", "P12"]);
    expect(await db.player.findUniqueOrThrow({ where: { id: p1.id } })).toMatchObject({ club: "Geändert", startingRank: 1 });
  });

  it("a started final is left alone, the other one is still open", async () => {
    await ok(await roundsRoute.POST(req("POST"), p({ id: a })), 201);
    const v = (await loadFollowUps(id))!;
    expect(v.finals.map((f) => f.started)).toEqual([true, false]);
    const now = Object.entries(v.transferred).map(([e, w]) => ({ id: e, ...w }));
    const inA = await names(a);
    // Somebody of the started final elsewhere: refused, nothing written.
    expect((await transfer(id, now.map((x) => (x.targetId === a ? { ...x, targetId: b, bracket: null } : x)))).status).toBe(409);
    await ok(await transfer(id, now.filter((x) => v.entrants.find((e) => e.id === x.id)!.name !== "P12")));
    expect(await names(a)).toEqual(inA);
    expect(await names(b)).toEqual(["P8", "P9", "P10", "P11"]);
  });

  it("joins the stages in one bar; a draft is not public; a deleted final leaves it", async () => {
    expect((await loadStageLinks(a)).map((l) => [l.name, l.depth])).toEqual([["Sommeropen", 0], ["Endrunde A", 1], ["Endrunde B", 1]]);
    await db.tournament.update({ where: { id: b }, data: { visibility: "DRAFT" } });
    expect((await loadStageLinks(id, true)).map((l) => l.name)).toEqual(["Sommeropen", "Endrunde A"]);
    const { slug } = (await loadFollowUps(id))!.finals[1];
    await ok(await tournamentsRoute.DELETE(new Request(`http://localhost/x?confirmSlug=${slug}`, { method: "DELETE" }), p({ id: b })));
    expect((await loadStageLinks(id)).map((l) => l.name)).toEqual(["Sommeropen", "Endrunde A"]);
    expect(await names(id)).toHaveLength(12);
  });
});

it("a group count set on a round-robin final survives the transfer and is played", async () => {
  const id = await source("ROUND_ROBIN", 8);
  const final = await add(id, { name: "Finale", type: "ROUND_ROBIN" });
  await setGroups(final, 2);
  await ok(await putRules(id, [{ from: 1, to: 8, targetId: final }]));
  await playToEnd(id);
  await ok(await transfer(id, await byRules(id)));
  await setGroups(final, 2);
  await ok(await transfer(id, await byRules(id)));
  await playToEnd(final);
  const v = (await loadFollowUps(final))!;
  expect([v.groups.length, v.places, v.finished]).toEqual([2, 4, true]);
});

it("teams go on with their members, and leave with them", async () => {
  const id = await source("RR_TEAM", 4, { boardCount: 2, status: "COMPLETED" });
  const final = await add(id, { name: "Finale", type: "KNOCKOUT_TEAM" });
  expect((await db.tournament.findUniqueOrThrow({ where: { id: final } })).boardCount).toBe(2);
  const { fillFollowUp } = await import("../transfer");
  const teams = await db.team.findMany({ where: { tournamentId: id }, orderBy: { startingRank: "asc" } });
  const fill = (list: typeof teams) => db.$transaction((tx) => fillFollowUp(tx, id, final, list.map((t) => ({ id: t.id, bracket: null }))));
  expect(await fill([teams[2], teams[0]])).toBe(true);
  const here = () => db.team.findMany({ where: { tournamentId: final }, orderBy: { startingRank: "asc" }, include: { members: { orderBy: { boardNumber: "asc" }, include: { player: true } } } });
  expect((await here()).map((t) => [t.name, t.members.map((m) => m.player.name)])).toEqual([["T3", ["T3-1", "T3-2"]], ["T1", ["T1-1", "T1-2"]]]);
  await fill([teams[0], teams[1]]);
  expect((await here()).map((t) => t.name)).toEqual(["T1", "T2"]);
  expect((await names(final)).sort()).toEqual(["T1-1", "T1-2", "T2-1", "T2-2"]);
});

it("refuses a stage of the other kind, a stranger, and people who may not configure", async () => {
  const id = await source("ROUND_ROBIN", 4);
  expect((await followUps.POST(req("POST", { name: "X", type: "SWISS_TEAM" }), p({ id }))).status).toBe(400);
  expect((await followUps.POST(req("POST", { name: "", type: "SWISS" }), p({ id }))).status).toBe(400);
  as(stranger);
  for (const res of [await followUps.GET(req("GET"), p({ id })), await followUps.POST(req("POST", { name: "X", type: "SWISS" }), p({ id })), await putRules(id, []), await transfer(id, [])]) expect(res.status).toBe(403);
  await db.tournamentCollaborator.create({ data: { tournamentId: id, userId: stranger.id, permission: "OPERATIONS" } });
  expect((await followUps.POST(req("POST", { name: "X", type: "SWISS" }), p({ id }))).status).toBe(403);
  expect((await transfer(id, [])).status).toBe(403);
});

it("every result moves the provisional field of the next stage at once; nothing is written before the transfer", async () => {
  const id = await source("ROUND_ROBIN", 4);
  const final = await add(id, { name: "Finale", type: "KNOCKOUT" });
  await ok(await putRules(id, [{ from: 1, to: 2, targetId: final }]));
  await ok(await roundsRoute.POST(req("POST"), p({ id })), 201);
  const inFinal = async (publicView = false) => {
    const field = (await loadExpectedField(final, publicView))!;
    expect(field.provisional).toBe(true);
    const [m] = field.bracket!.sections[0].columns[0].matches;
    return [m.a!.name, m.b!.name].sort();
  };
  const win = async (name: string) => {
    const game = await db.pairing.findFirstOrThrow({ where: { round: { tournamentId: id, roundNumber: 1 }, OR: [{ whitePlayer: { name } }, { blackPlayer: { name } }] }, include: { whitePlayer: true } });
    await ok(await roundRoute.PATCH(req("PATCH", { results: [{ pairingId: game.id, result: game.whitePlayer.name === name ? "WHITE_WIN" : "BLACK_WIN" }] }), p({ id, roundNumber: "1" })));
  };
  await win("P4");
  expect((await db.round.findFirstOrThrow({ where: { tournamentId: id, roundNumber: 1 } })).status).not.toBe("COMPLETED");
  expect(await inFinal()).toContain("P4");
  const first = (await loadLiveTable(id, false))!;
  expect([first.ahead, first.rows[0].name, first.rows[0].way.name]).toEqual([true, "P4", "Finale"]);
  expect(first.rows.filter((r) => r.way.name === null)).toHaveLength(2);
  await win("P3");
  expect(await inFinal()).toEqual(["P3", "P4"]);
  // A draft final: the public tables do not name it.
  await db.tournament.update({ where: { id: final }, data: { visibility: "DRAFT" } });
  const marks = (await loadPlaceMarks(id, true))!;
  expect([marks.provisional, marks.of("x", 1).name, marks.of("x", 3).name]).toEqual([true, "", null]);
  expect(await names(final)).toEqual([]);
});

/** One more round of a stage, paired and played. */
async function playRound(id: string) {
  await ok(await roundsRoute.POST(req("POST"), p({ id })), 201);
  const r = await db.round.findFirstOrThrow({ where: { tournamentId: id }, orderBy: { roundNumber: "desc" }, include: { pairings: { include: { whitePlayer: true, blackPlayer: true } } } });
  return { boards: r.pairings.map((g) => g.boardNumber), finish: async () => {
    const results = r.pairings.filter((g) => g.blackPlayer).map((g) => ({ pairingId: g.id, result: g.whitePlayer.startingRank < g.blackPlayer!.startingRank ? "WHITE_WIN" : "BLACK_WIN" }));
    await ok(await roundRoute.PATCH(req("PATCH", { results }), p({ id, roundNumber: String(r.roundNumber) })));
  } };
}

it.skipIf(!engine)("20 players: a knockout for 1 to 8 and a Swiss for 9 to the end at the same time, one table 1 to 20", async () => {
  const id = await source("ROUND_ROBIN", 20);
  const ko = await add(id, { name: "Meister", type: "KNOCKOUT" });
  const swiss = await add(id, { name: "Platzierung", type: "SWISS", rounds: 3 });
  await ok(await putRules(id, [{ from: 1, to: 8, targetId: ko }, { from: 9, to: null, targetId: swiss }]));
  await playToEnd(id);
  await ok(await transfer(id, await byRules(id)));
  expect([(await names(ko)).length, (await names(swiss)).length]).toEqual([8, 12]);

  // Both at once; the Swiss plays on while the knockout waits.
  const first = await playRound(ko);
  const other = await playRound(swiss);
  expect(first.boards).toEqual([1, 2, 3, 4]);
  expect(other.boards).toEqual([5, 6, 7, 8, 9, 10]);
  await other.finish();
  const second = await playRound(swiss);
  expect(second.boards).toEqual([5, 6, 7, 8, 9, 10]);
  await first.finish();
  const semi = await playRound(ko);
  expect(semi.boards.every((b) => b <= 4)).toBe(true);
  const { loadFinalTable } = await import("../final-table");
  const during = (await loadFinalTable(id, true))!;
  expect([during.provisional, during.rows.length]).toEqual([true, 20]);
  await semi.finish();
  await second.finish();
  await (await playRound(swiss)).finish();
  await (await playRound(ko)).finish();
  // Nothing left to pair: the bracket is decided.
  expect((await roundsRoute.POST(req("POST"), p({ id: ko }))).status).toBe(200);

  vi.resetModules();
  const done = (await loadFinalTable(swiss, true))!;
  expect(done.stages.map((s) => s.over)).toEqual([true, true, true]);
  expect(done.provisional).toBe(false);
  expect(done.rows).toHaveLength(20);
  expect(new Set(done.rows.map((r) => r.name)).size).toBe(20);
  expect(done.rows.slice(0, 8).every((r) => r.stageId === ko) && done.rows.slice(8).every((r) => r.stageId === swiss)).toBe(true);
  expect([done.rows[0].name, done.rows[8].place]).toEqual(["P1", 9]);
}, 120_000);
