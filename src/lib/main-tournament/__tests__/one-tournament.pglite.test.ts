/**
 * A tournament in several stages is one tournament
 * (docs/plans/one-tournament-stages-weights-profile.md, 1.1 and 1.5): lists
 * count it once, its stages share name and address, the registration ends with
 * the second stage. On a real Prisma client over PGlite, through the routes.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-one-tournament-"));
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
const followUps = await import("@/app/api/tournaments/[id]/follow-ups/route");
const tournamentRoute = await import("@/app/api/tournaments/[id]/route");
const register = await import("@/app/api/public/tournaments/[slugOrId]/register/route");
const publicList = await import("@/app/api/public/tournaments/route");
const { loadTournamentsPage } = await import("@/lib/tournaments/load-tournaments-page");
const { resolvePublicTournamentForApi } = await import("@/lib/public/resolve-public-tournament");
const { aggregateTournaments } = await import("@/lib/profile/aggregate");
const { loadStageLinks, publicStagePath } = await import("@/lib/follow-up/links");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const req = (method: string, body?: unknown, url = "http://localhost/x") =>
  new Request(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const p = <T,>(params: T) => ({ params: Promise.resolve(params) });
async function ok<T = unknown>(res: Response, status = 200): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
const entrant = (name: string) => ({
  name, ratingNational: 0, ratingInternational: 0, email: `${name.toLowerCase()}@example.org`, sex: "M", birthDate: "2000-01-01", club: "SK Test", federation: "GER",
});

let main: string, a: string, b: string, owner: string;
beforeAll(async () => {
  const user = await db.user.create({ data: { email: "owner@example.org", name: "owner", role: "ARBITER", passwordHash: "x" } });
  owner = user.id;
  actor.session = { user: user as never };
  const t = await db.tournament.create({ data: { name: "Sommeropen", publicSlug: "sommeropen", visibility: "PUBLISHED", type: "SWISS", rounds: 3, createdById: owner, registrationOpen: true, registrationRequiredFields: [] } });
  await ensureImplicitStage(t);
  main = t.id;
  a = (await ok<{ id: string }>(await followUps.POST(req("POST", { name: "Finale A", type: "KNOCKOUT" }), p({ id: main })), 201)).id;
  b = (await ok<{ id: string }>(await followUps.POST(req("POST", { name: "Finale B", type: "SWISS", rounds: 3 }), p({ id: main })), 201)).id;
});

const list = async (query = "") => ok<{ items: { id: string; status: string }[]; total: number; facets: { byStatus: Record<string, number> } }>(await publicList.GET(req("GET", undefined, `http://localhost/x${query}`), p({})));

it("is in every list once, in its state as a whole", async () => {
  expect(await list()).toMatchObject({ total: 1, items: [{ id: main, status: "SETUP" }] });
  await db.tournament.update({ where: { id: main }, data: { status: "COMPLETED" } });
  expect(await list("?status=IN_PROGRESS")).toMatchObject({ total: 1, items: [{ id: main, status: "IN_PROGRESS" }], facets: { byStatus: { IN_PROGRESS: 1 } } });
  expect((await list("?status=COMPLETED")).total).toBe(0);
  const page = await loadTournamentsPage({ role: "ARBITER", userId: owner, page: 1 });
  expect([page.total, page.items.map((t) => [t.id, t.status, t.openStage.id])]).toEqual([1, [[main, "IN_PROGRESS", main]]]);
  await db.tournament.updateMany({ where: { id: { in: [a, b] } }, data: { status: "COMPLETED" } });
  expect((await list("?status=COMPLETED")).total).toBe(1);
  await db.tournament.updateMany({ data: { status: "SETUP" } });
});

it("gives every stage an address under the tournament's, and keeps the one it had", async () => {
  expect((await loadStageLinks(b)).map((l) => [l.name, publicStagePath(l)])).toEqual([
    ["Sommeropen", "/public/tournaments/sommeropen~1"],
    ["Finale A", "/public/tournaments/sommeropen~2"],
    ["Finale B", "/public/tournaments/sommeropen~3"],
  ]);
  await db.tournamentFollowUp.update({ where: { targetId: a }, data: { formerSlug: "open-finale-a" } });
  const id = async (slug: string) => (await resolvePublicTournamentForApi(slug))?.id;
  expect([await id("sommeropen"), await id("sommeropen~1"), await id("sommeropen~2"), await id("open-finale-a"), await id("sommeropen~9")]).toEqual([main, main, a, a, undefined]);
});

it("a new name, address or visibility of the tournament is one for its stages", async () => {
  await ok(await tournamentRoute.PUT(req("PUT", { name: "Winteropen", publicSlug: "winteropen" }), p({ id: main })));
  expect(await db.tournament.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ name: "Winteropen – Finale A", publicSlug: "winteropen~2" });
  // A stage has no address of its own to change.
  await ok(await tournamentRoute.PUT(req("PUT", { name: "Winteropen – Goldfinale", publicSlug: "gold" }), p({ id: a })));
  expect(await db.tournament.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ name: "Winteropen – Goldfinale", publicSlug: "winteropen~2" });
});

it("takes registrations until the second stage begins, and never for a stage itself", async () => {
  const post = (slugOrId: string, name: string) => register.POST(req("POST", { player: entrant(name), registrantRelationship: "SELF", consents: { acceptedPrivacyVersion: 1, acceptedRulesVersion: 1 } }), p({ slugOrId }));
  const codes = async (res: Response) => [res.status, ((await res.json()) as { error?: string }).error];
  await db.tournament.update({ where: { id: a }, data: { registrationOpen: true } });
  expect(await codes(await post("winteropen~2", "Anna"))).toEqual([409, "apiError.registrationStageStarted"]);
  // Before: not refused for the stage (whatever else the form lacks).
  expect((await codes(await post("winteropen", "Bert")))[1]).not.toBe("apiError.registrationStageStarted");
  const round = await db.round.create({ data: { tournamentId: a, roundNumber: 1, status: "PAIRED" } });
  for (const address of ["winteropen", "winteropen~1", main]) expect(await codes(await post(address, "Carl"))).toEqual([409, "apiError.registrationStageStarted"]);
  await db.round.delete({ where: { id: round.id } });
});

it("is one tournament in a player's profile, with the games of all stages", async () => {
  const player = async (tournamentId: string, name: string, fideId: string, startingRank: number) => (await db.player.create({ data: { tournamentId, name, fideId, startingRank, profileConsent: "OPT_IN" } })).id;
  for (const t of [main, a]) {
    const [x, y] = [await player(t, "Anna", "1503014", 1), await player(t, "Bert", "1503015", 2)];
    await db.round.create({ data: { tournamentId: t, roundNumber: 1, status: "COMPLETED", pairings: { create: [{ boardNumber: 1, whitePlayerId: x, blackPlayerId: y, result: "WHITE_WIN" }] } } });
  }
  expect(await aggregateTournaments("fide-1503014")).toMatchObject([{ tournamentId: main, tournamentName: "Winteropen", totalGames: 2, wins: 2, completed: false }]);
});

it("is deleted with its stages", async () => {
  await ok(await tournamentRoute.DELETE(req("DELETE", undefined, "http://localhost/x?confirmSlug=winteropen"), p({ id: main })));
  expect(await db.tournament.count()).toBe(0);
});
