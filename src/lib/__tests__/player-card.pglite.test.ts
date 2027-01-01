/**
 * A player's statistics over all stages of an event, and the upsets with them
 * (docs/plans/live-preview-group-knockout-slips-stats.md, 5), on a real Prisma
 * client over PGlite.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-player-card-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key, getLocale: async () => "de" }));

const { db } = await import("@/lib/db");
const { loadPlayerCard } = await import("../player-card");
const { loadUpsets } = await import("../reports/upsets-load");
const cardRoute = await import("@/app/api/public/tournaments/[slugOrId]/players/[playerId]/card/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let owner: string;
beforeAll(async () => {
  owner = (await db.user.create({ data: { email: "o@example.org", name: "o", role: "ARBITER", passwordHash: "x" } })).id;
});

const tournament = (name: string, type: "ROUND_ROBIN" | "KNOCKOUT" | "SWISS_TEAM", visibility: "DRAFT" | "PUBLISHED" = "PUBLISHED") =>
  db.tournament.create({ data: { name, type, visibility, rounds: 3, createdById: owner, sortingDisplay: "NATIONAL_RATING_ONLY", publicSlug: `t-${Math.random().toString(36).slice(2)}`, ...(type === "KNOCKOUT" ? { koTotalRounds: 1 } : {}) } });
const player = (tournamentId: string, name: string, rating: number, startingRank: number) => db.player.create({ data: { tournamentId, name, ratingNational: rating, startingRank } });
const round = (tournamentId: string, roundNumber: number, games: { white: string; black: string | null; result: "WHITE_WIN" | "BLACK_WIN" | "DRAW" | "BYE" | "BLACK_WIN_FORFEIT" | "NOT_PLAYED" }[], data: object = {}) =>
  db.round.create({
    data: { tournamentId, roundNumber, status: "COMPLETED", ...data, pairings: { create: games.map((g, i) => ({ boardNumber: i + 1, whitePlayerId: g.white, blackPlayerId: g.black, result: g.result })) } },
  });
const link = (sourceId: string, targetId: string, entrants: Record<string, string>, position = 0) => db.tournamentFollowUp.create({ data: { mainId: sourceId, number: position + 2, sourceId, targetId, position, entrants } });
const t = ((key: string) => key) as never;

describe("a group phase and its final", () => {
  let groups: string, final: string, anna: string, annaFinal: string, dora: string;

  beforeAll(async () => {
    const [g, f] = [await tournament("Open", "ROUND_ROBIN"), await tournament("Open – Finale", "KNOCKOUT", "DRAFT")];
    [groups, final] = [g.id, f.id];
    const [a, b, c, d] = [await player(groups, "Anna", 1500, 3), await player(groups, "Ben", 1900, 1), await player(groups, "Clara", 1700, 2), await player(groups, "Dora", 0, 4)];
    [anna, dora] = [a.id, d.id];
    await round(groups, 1, [{ white: a.id, black: b.id, result: "WHITE_WIN" }, { white: c.id, black: d.id, result: "WHITE_WIN" }]);
    await round(groups, 2, [{ white: c.id, black: a.id, result: "DRAW" }]);
    await round(groups, 3, [{ white: d.id, black: a.id, result: "BLACK_WIN_FORFEIT" }]);
    const [a2, c2] = [await player(final, "Anna", 1500, 1), await player(final, "Clara", 1700, 2)];
    annaFinal = a2.id;
    await link(groups, final, { [a.id]: a2.id, [c.id]: c2.id });
    await round(final, 1, [{ white: a2.id, black: c2.id, result: "WHITE_WIN" }], { koBracketType: "WINNER", koRoundIndex: 0 });
  });

  it("counts every stage together, from either stage", async () => {
    for (const card of [await loadPlayerCard(groups, anna), await loadPlayerCard(final, annaFinal)]) {
      expect(card).toMatchObject({ name: "Anna", points: 3.5, summary: { wins: 3, draws: 1, losses: 0, forfeits: 1, white: { wins: 2, draws: 0, losses: 0 }, black: { wins: 0, draws: 1, losses: 0 } } });
      expect(card!.games.map((x) => [x.stage, x.roundNumber, x.opponent, x.colour, x.result])).toEqual([
        ["Open", 1, "Ben", "white", "WHITE_WIN"],
        ["Open", 2, "Clara", "black", "DRAW"],
        ["Open", 3, "Dora", "black", "WHITE_WIN_FORFEIT"],
        ["Finale", 1, "Clara", "white", "WHITE_WIN"],
      ]);
      // (1900 + 1700 + 1700) / 3 = 1767, 2½ of 3 = 83 %: +273.
      expect(card!.summary).toMatchObject({ averageOpponent: 1767, performance: 1767 + 273 });
    }
  });

  it("the public card leaves out a stage not published yet, and answers for its own players only", async () => {
    expect((await loadPlayerCard(groups, anna, { publicView: true }))!.games).toHaveLength(3);
    const get = (slugOrId: string, playerId: string) => cardRoute.GET(new Request("http://localhost/x"), { params: Promise.resolve({ slugOrId, playerId }) });
    const answer = await get(groups, anna);
    expect(answer.status).toBe(200);
    expect(JSON.stringify(await answer.json())).not.toContain("email");
    expect((await get(groups, annaFinal)).status).toBe(404);
    await db.tournament.update({ where: { id: final }, data: { visibility: "PUBLISHED" } });
    expect((await loadPlayerCard(groups, anna, { publicView: true }))!.games).toHaveLength(4);
  });

  it("no rated opponent: no average, no performance", async () => {
    expect((await loadPlayerCard(groups, dora))!.summary).toMatchObject({ wins: 0, losses: 2, forfeits: 1, averageOpponent: 1700 });
    expect((await loadPlayerCard(final, annaFinal))!.club).toBeNull();
  });

  it("the biggest upsets of all stages, each with its stage", async () => {
    const upsets = await loadUpsets(final, t);
    expect(upsets.map((u) => [u.winner.name, u.loser.name, u.difference])).toEqual([["Anna", "Ben", 400], ["Anna", "Clara", 200]]);
    expect(upsets[0].round).toBe("Open: 1");
    expect(upsets[1].round).toMatch(/^Finale: /);
  });
});

it("a team event: the same person in the same team", async () => {
  const [g, f] = [await tournament("Liga", "SWISS_TEAM"), await tournament("Liga – Finale", "SWISS_TEAM")];
  const teams = async (tournamentId: string) => {
    const out: { team: string; players: string[] }[] = [];
    for (const name of ["Turm", "Dame"]) {
      const team = await db.team.create({ data: { name, tournamentId, startingRank: out.length + 1 } });
      const players: string[] = [];
      for (const board of [1, 2]) {
        const p = await player(tournamentId, `${name} ${board}`, 1600, out.length * 2 + board);
        await db.teamMember.create({ data: { teamId: team.id, playerId: p.id, boardNumber: board } });
        players.push(p.id);
      }
      out.push({ team: team.id, players });
    }
    return out;
  };
  const [before, after] = [await teams(g.id), await teams(f.id)];
  await link(g.id, f.id, { [before[0].team]: after[0].team, [before[1].team]: after[1].team });
  for (const [id, [home, away]] of [[g.id, before], [f.id, after]] as const) {
    await db.round.create({
      data: {
        tournamentId: id,
        roundNumber: 1,
        status: "COMPLETED",
        teamPairings: { create: { homeTeamId: home.team, awayTeamId: away.team, matchNumber: 1, boardPairings: { create: [{ boardNumber: 2, whitePlayerId: away.players[1], blackPlayerId: home.players[1], result: "BLACK_WIN" }] } } },
      },
    });
  }
  const card = await loadPlayerCard(f.id, after[0].players[1]);
  expect(card).toMatchObject({ team: "Turm", points: 2, summary: { wins: 2, black: { wins: 2 } } });
  expect(card!.games.map((x) => [x.stage, x.board, x.opponent])).toEqual([["Liga", 2, "Dame 2"], ["Finale", 2, "Dame 2"]]);
});
