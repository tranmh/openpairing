/**
 * Which published tournaments are live, asked of a real database (PGlite, the
 * offline profile's client): the query's half of `live-status.ts` — recent
 * results of individual and team rounds, byes, drafts — and the public header
 * and directory that show it.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-live-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/lib/db");
const { loadLiveTournamentIds } = await import("../load-live");
const { loadChromeData } = await import("../chrome-data");
const { loadPublicTournamentList } = await import("@/lib/landing/load-tournament-list");
const { todayAsStoredDay } = await import("../live-status");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const DAY = 86_400_000;
const today = todayAsStoredDay(new Date()).getTime();
const at = (days: number) => new Date(today + days * DAY);
let ownerId = "";
const ids: Record<string, string> = {};

async function tournament(name: string, from: number, to: number, over: object = {}) {
  const t = await db.tournament.create({
    data: {
      name, publicSlug: name, type: "SWISS", rounds: 5, status: "IN_PROGRESS", visibility: "PUBLISHED",
      dateFrom: at(from), dateTo: at(to), createdById: ownerId, ...over,
    },
  });
  ids[name] = t.id;
  return t.id;
}

async function game(tournamentId: string, result: "WHITE_WIN" | "NOT_PLAYED" | "BYE", roundNumber = 1) {
  const white = await db.player.create({ data: { tournamentId, name: "White", startingRank: roundNumber * 2 } });
  const black = await db.player.create({ data: { tournamentId, name: "Black", startingRank: roundNumber * 2 + 1 } });
  await db.round.create({
    data: {
      tournamentId, roundNumber, status: result === "WHITE_WIN" ? "COMPLETED" : "PAIRED",
      pairings: { create: { boardNumber: 1, whitePlayerId: white.id, blackPlayerId: result === "BYE" ? null : black.id, result } },
    },
  });
}

beforeAll(async () => {
  ownerId = (await db.user.create({ data: { email: "live@example.org", name: "Live", passwordHash: "x", role: "ARBITER" } })).id;
  await tournament("today", 0, 0);
  await tournament("past", -20, -18);
  await tournament("future", 5, 6);
  await tournament("draft", 0, 0, { visibility: "DRAFT" });
  await tournament("finished", 0, 0, { status: "COMPLETED" });
  // A club championship over months: quiet, with a fresh result, only paired, only a bye.
  await game(await tournament("months-quiet", -100, 100), "NOT_PLAYED");
  const played = await tournament("months-played", -100, 100);
  await game(played, "WHITE_WIN");
  await game(played, "NOT_PLAYED", 2);
  await game(await tournament("months-bye", -100, 100), "BYE");
  const team = await tournament("months-team", -100, 100, { type: "RR_TEAM", boardCount: 2 });
  const [home, away] = await Promise.all(["A", "B"].map((name) => db.team.create({ data: { tournamentId: team, name } })));
  await db.round.create({
    data: {
      tournamentId: team, roundNumber: 1, status: "COMPLETED",
      teamPairings: { create: { matchNumber: 1, homeTeamId: home.id, awayTeamId: away.id, homeScore: 1.5, awayScore: 0.5 } },
    },
  });
});

const names = async (now?: Date, among?: string[]) => {
  const live = await loadLiveTournamentIds(among, now);
  return Object.keys(ids).filter((n) => live.has(ids[n])).sort();
};

it("finds the tournaments played today and those with a recent result, published only", async () => {
  expect(await names()).toEqual(["months-played", "months-team", "today"]);
});

it("forgets a result after 48 hours", async () => {
  expect(await names(new Date(Date.now() + 3 * DAY))).toEqual([]);
});

it("answers for the asked tournaments only, and for none without a query", async () => {
  expect(await names(undefined, [ids.today, ids.past])).toEqual(["today"]);
  expect((await loadLiveTournamentIds([])).size).toBe(0);
});

it("the header knows live, the paired round and the completed rounds", async () => {
  const played = await loadChromeData("months-played");
  expect(played).toMatchObject({ currentRound: 2, roundsPlayed: 1, tournament: { live: true } });
  expect((await loadChromeData("months-quiet")).tournament.live).toBe(false);
});

it("the directory marks the live ones", async () => {
  const list = await loadPublicTournamentList({ q: "", types: [], statuses: [], sort: "name_asc" } as never, 1);
  expect(list.items.filter((t) => t.live).map((t) => t.name).sort()).toEqual(["months-played", "months-team", "today"]);
});
