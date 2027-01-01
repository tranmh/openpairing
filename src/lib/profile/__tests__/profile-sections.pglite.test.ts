/** The profile's tournaments and games (docs/plans/one-tournament-stages-weights-profile.md, 5.2) on a real database. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-profile-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/lib/db");
const { aggregateTournaments } = await import("../aggregate");
const { loadProfileGames } = await import("../games");
const { filterGames } = await import("../game-filter");
const { loadOutcome } = await import("../places");
const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
const pgnRoute = await import("@/app/api/public/players/[slugOrId]/games.pgn/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const KEY = "fide-12345";
let owner: string;
let n = 0;
beforeAll(async () => {
  owner = (await db.user.create({ data: { email: "owner@example.org", name: "owner" } })).id;
}, 120_000);
beforeEach(async () => {
  await db.tournament.deleteMany();
});

const moves = (white: string, black: string, text: string) => `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n\n${text} 1-0\n`;

/** Anna (FIDE id) against ben, carl and dora, each once: two wins and a loss. */
async function roundRobin(name: string, data: object = {}, anna: object = {}) {
  const t = await db.tournament.create({
    data: { name, publicSlug: `profile-${++n}`, type: "ROUND_ROBIN", rounds: 3, visibility: "PUBLISHED", status: "COMPLETED", profileVisibilityDefault: true, timeControlType: "RAPID", dateFrom: new Date("2026-05-01"), createdById: owner, ...data },
  });
  const id: Record<string, string> = {};
  for (const [i, p] of ["anna", "ben", "carl", "dora"].entries()) id[p] = (await db.player.create({ data: { tournamentId: t.id, name: p, startingRank: i + 1, ...(p === "anna" ? { fideId: "12345", ...anna } : {}) } })).id;
  const games: string[] = [];
  const rounds = [["anna", "ben", "WHITE_WIN", "carl", "dora"], ["carl", "anna", "WHITE_WIN", "ben", "dora"], ["anna", "dora", "WHITE_WIN", "ben", "carl"]] as const;
  const roundIds: string[] = [];
  for (const [i, [white, black, result, w2, b2]] of rounds.entries()) {
    const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: i + 1, status: "COMPLETED" } });
    roundIds.push(round.id);
    games.push((await db.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: id[white], blackPlayerId: id[black], result, ...(i === 2 ? { gameFormat: "BLITZ" } : {}) } })).id);
    await db.pairing.create({ data: { roundId: round.id, boardNumber: 2, whitePlayerId: id[w2], blackPlayerId: id[b2], result: "DRAW" } });
  }
  await ensureImplicitStage(await db.tournament.findUniqueOrThrow({ where: { id: t.id } }));
  const source = await db.broadcastSource.create({ data: { kind: "PGN_UPLOAD", tournamentId: t.id } });
  const broadcast = (round: number, status: "LIVE" | "FINISHED") =>
    db.broadcastGame.create({ data: { sourceId: source.id, roundId: roundIds[round], pairingId: games[round], status, moveCount: 2, currentFen: "", resultTag: "1-0", pgn: moves("x", "y", "1. d4 d5") } });
  const sheet = (round: number, published: boolean, player = "anna") =>
    db.scoreSheet.create({ data: { tournamentId: t.id, playerId: id[player], gameId: games[round], roundNumber: round + 1, resultTag: "1-0", pgn: moves("x", "y", "1. e4 e5"), publishedAt: published ? new Date() : null } });
  return { id: t.id, players: id, broadcast, sheet };
}
const pgn = async (query = "", key = KEY) => pgnRoute.GET(new Request(`http://localhost/x?${query}`), { params: Promise.resolve({ slugOrId: key }) });

test("place and points of a finished tournament; a running one has no place", async () => {
  await roundRobin("Open");
  const [open] = await aggregateTournaments(KEY);
  // anna 2, carl 2, ben 1, dora 1: anna is ahead of two of them.
  const done = await loadOutcome(open);
  expect(done).toMatchObject({ points: 2, place: { total: 4, team: false, group: null } });
  expect(done.place!.place).toBeLessThanOrEqual(2);
  expect(await loadOutcome({ ...open, completed: false })).toMatchObject({ points: 2, place: null });
});

test("only confirmed games, each once, with format and filters", async () => {
  const t = await roundRobin("Open");
  await t.broadcast(0, "FINISHED");
  await t.sheet(0, true); // the same game: it is there already
  await t.broadcast(1, "LIVE");
  await t.sheet(1, false);
  await t.sheet(2, true, "dora");
  const games = await loadProfileGames(KEY);
  expect(games.map((g) => [g.round, g.white, g.black, g.colour, g.opponent, g.format, g.result])).toEqual([
    [3, "anna", "dora", "white", "dora", "BLITZ", "1-0"],
    [1, "anna", "ben", "white", "ben", "RAPID", "1-0"],
  ]);
  expect(filterGames(games, { opponent: "ben" }).map((g) => g.round)).toEqual([1]);
  expect(filterGames(games, { colour: "black" })).toEqual([]);
  expect(filterGames(games, { format: "BLITZ", tournament: t.id }).map((g) => g.round)).toEqual([3]);

  const all = await (await pgn()).text();
  expect([all.includes("1. d4 d5"), all.includes("1. e4 e5")]).toEqual([true, true]);
  expect(await (await pgn("format=BLITZ")).text()).not.toContain("d4");
  expect(await (await pgn(`game=${games[1].id}`)).text()).not.toContain("e4");
});

test("hidden by the player, or in a draft: in no section", async () => {
  const hidden = await roundRobin("Hidden", {}, { profileConsent: "OPT_OUT" });
  const draft = await roundRobin("Draft", { visibility: "DRAFT" });
  for (const t of [hidden, draft]) await t.broadcast(0, "FINISHED");
  expect(await loadProfileGames(KEY)).toEqual([]);
  expect(await aggregateTournaments(KEY)).toEqual([]);
  expect((await pgn()).status).toBe(404);
  // The setting of the profile itself.
  await roundRobin("Open");
  expect((await pgn()).status).toBe(200);
  await db.playerProfile.create({ data: { profileKey: KEY, consent: "OPT_OUT" } });
  expect((await pgn()).status).toBe(404);
  await db.playerProfile.deleteMany();
});
