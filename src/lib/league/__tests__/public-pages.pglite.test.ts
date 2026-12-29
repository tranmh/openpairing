/**
 * Team leagues, Phase 6: the public league JSON routes on a real Prisma
 * client over PGlite (every migration applied, a throwaway data directory):
 *
 * - privacy: no route answers an e-mail, birth date, identity key (FIDE id,
 *   national id, PKZ, DWZ index), a player's staff remark or claim code, a
 *   club's contact data, a venue's internal note, the director's remark, an
 *   official's account, or `Team.squadSnapshot`;
 * - only published divisions: a DRAFT division of the season appears nowhere;
 * - lineups by the release flags and never before both are in;
 * - a tournament that is not a league division answers 404 (its pages are
 *   untouched);
 * - query counts: the statistics read is constant in the number of divisions,
 *   teams and players; the Ligenplan grows by a fixed number of queries per
 *   division.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Prisma } from "@/generated/prisma/client";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-public-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { GET: divisionJson } = await import("@/app/api/public/tournaments/[slugOrId]/division.json/route");
const { GET: statisticsJson } = await import("@/app/api/public/tournaments/[slugOrId]/statistics.json/route");
const { GET: matchJson } = await import("@/app/api/public/tournaments/[slugOrId]/matches/[matchId]/route");
const { GET: teamJson } = await import("@/app/api/public/tournaments/[slugOrId]/teams/[teamId]/route");
const { GET: leagueJson } = await import("@/app/api/public/events/[slug]/league.json/route");
const { GET: seasonStatsJson } = await import("@/app/api/public/events/[slug]/statistics.json/route");
const { GET: clubJson } = await import("@/app/api/public/events/[slug]/clubs/[clubId]/club.json/route");
const { loadLeagueStatsInput } = await import("@/lib/league/player-stats-load");
const { loadSeasonHub } = await import("@/lib/league/season-hub-load");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const SECRETS = [
  "player-secret@example.org",
  "club-contact@example.org",
  "Contact Person Secret",
  "+49 711 000000",
  "FIDE-SECRET-1",
  "NAT-SECRET-1",
  "PKZ-SECRET-1",
  "1987-03-04",
  "staff remark secret",
  "CLAIM-SECRET",
  "venue note secret",
  "director remark secret",
  "squad snapshot secret",
  "Hidden Draft Division",
  "official@example.org",
  "Official Account",
];
const FORBIDDEN_KEYS = [
  "email",
  "birthDate",
  "fideId",
  "nationalId",
  "pkz",
  "dwzIndex",
  "contactEmail",
  "contactPhone",
  "contactName",
  "squadSnapshot",
  "userId",
  "staffRemark",
  "claimCode",
  "zps",
];

// The loaders behind the division pages, measured on this division (4 teams, 8 players, 2 rounds).
// Every model counted (review m4: `Prisma.ModelName`, the stage reads included).
// Final review: one read fewer each (the public table rule reads the release flag with the rule).
const PAGE_QUERY_COUNTS = { division: 23, team: 19, matchCard: 3, statistics: 2 };

let eventId = "";
let divisionId = "";
let draftId = "";
let clubId = "";
let matchAB = "";
let matchCD = "";
const team: Record<string, { id: string; players: string[] }> = {};

async function division(name: string, slug: string, visibility: "PUBLISHED" | "DRAFT", ownerId: string, withEvent = true) {
  return db.tournament.create({
    data: {
      name,
      publicSlug: slug,
      type: "RR_TEAM",
      rounds: 3,
      boardCount: 2,
      createdById: ownerId,
      eventId: withEvent ? eventId : null,
      status: "IN_PROGRESS",
      visibility,
      leagueLineups: true,
      leagueReleaseLineups: false,
      promotionSlots: 1,
      relegationSlots: 1,
    },
  });
}

async function seedTeams(tournamentId: string, prefix: string, withClub: boolean) {
  let rank = 0;
  for (const name of ["A", "B", "C", "D"]) {
    const tm = await db.team.create({
      data: {
        tournamentId,
        name: `${prefix} ${name}`,
        startingRank: ++rank,
        leagueClubId: withClub && name === "A" ? clubId : null,
        squadSnapshot: { note: "squad snapshot secret" },
      },
    });
    const players: string[] = [];
    for (const board of [1, 2]) {
      const p = await db.player.create({
        data: {
          tournamentId,
          name: `${prefix}${name}${board}`,
          startingRank: rank * 10 + board,
          ratingNational: 1500 + rank * 10 + board,
          email: "player-secret@example.org",
          fideId: "FIDE-SECRET-1",
          nationalId: "NAT-SECRET-1",
          pkz: "PKZ-SECRET-1",
          dwzIndex: 77,
          birthDate: new Date("1987-03-04T00:00:00Z"),
          staffRemark: "staff remark secret",
          claimCode: `CLAIM-SECRET-${prefix}${name}${board}`,
        },
      });
      await db.teamMember.create({ data: { teamId: tm.id, playerId: p.id, boardNumber: board } });
      players.push(p.id);
    }
    if (prefix === "Div") team[name] = { id: tm.id, players };
  }
}

async function match(roundId: string, matchNumber: number, home: string, away: string, results: [string, string] | null) {
  const tp = await db.teamPairing.create({
    data: {
      roundId,
      matchNumber,
      homeTeamId: team[home].id,
      awayTeamId: team[away].id,
      clubRemark: "Parking behind the hall",
      directorRemark: "director remark secret",
    },
  });
  if (results) {
    for (const [i, result] of results.entries()) {
      const homeWhite = i === 0;
      await db.boardPairing.create({
        data: {
          teamPairingId: tp.id,
          boardNumber: i + 1,
          whitePlayerId: homeWhite ? team[home].players[i] : team[away].players[i],
          blackPlayerId: homeWhite ? team[away].players[i] : team[home].players[i],
          whiteIsHome: homeWhite,
          result: result as never,
        },
      });
    }
  }
  return tp.id;
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "director@example.org", name: "Director", role: "ARBITER" } });
  const official = await db.user.create({ data: { email: "official@example.org", name: "Official Account", role: "PLAYER" } });
  const event = await db.event.create({ data: { name: "Season 2026/27", publicSlug: "season-2026", createdById: owner.id, kind: "LEAGUE_SEASON" } });
  eventId = event.id;
  const club = await db.leagueClub.create({
    data: {
      name: "SC Example",
      zps: "Z9999",
      contactName: "Contact Person Secret",
      contactEmail: "club-contact@example.org",
      contactPhone: "+49 711 000000",
      website: "https://club.example.org",
      createdById: owner.id,
      venues: { create: [{ number: 1, name: "Club hall", address: "Main street 1", city: "Example City", notes: "venue note secret" }] },
    },
  });
  clubId = club.id;
  await db.clubOfficial.create({ data: { clubId, userId: official.id } });

  divisionId = (await division("Division One", "division-one", "PUBLISHED", owner.id)).id;
  await seedTeams(divisionId, "Div", true);
  draftId = (await division("Hidden Draft Division", "hidden-draft", "DRAFT", owner.id)).id;
  await seedTeams(draftId, "Draft", false);
  await division("Club Cup", "club-cup", "PUBLISHED", owner.id, false);

  const r1 = await db.round.create({ data: { tournamentId: divisionId, roundNumber: 1, status: "COMPLETED" } });
  matchAB = await match(r1.id, 1, "A", "B", ["WHITE_WIN", "DRAW"]);
  await db.teamPairing.update({ where: { id: matchAB }, data: { homeScore: 1.5, awayScore: 0.5, reportStatus: "APPROVED" } });
  matchCD = await match(r1.id, 2, "C", "D", ["DRAW", "DRAW"]);
  await db.teamPairing.update({ where: { id: matchCD }, data: { homeScore: 1, awayScore: 1, reportStatus: "ENTERED" } });
  const r2 = await db.round.create({ data: { tournamentId: divisionId, roundNumber: 2, status: "PAIRED" } });
  await match(r2.id, 1, "A", "C", null);
  await match(r2.id, 2, "B", "D", null);
}, 120_000);

const ctx = <P,>(p: P) => ({ params: Promise.resolve(p) });
const get = () => new Request("http://localhost/api/public/x");

async function body(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("public, s-maxage=60, stale-while-revalidate=300");
  return res.text();
}

function assertPrivate(text: string) {
  for (const s of SECRETS) expect(text, `leaks ${s}`).not.toContain(s);
  for (const key of FORBIDDEN_KEYS) expect(text, `has key ${key}`).not.toContain(`"${key}"`);
  // The public match facts name the field (Phase 3's shape) but never fill it.
  expect(text.replaceAll('"directorRemark":null', "")).not.toContain('"directorRemark"');
}

async function status(p: Promise<Response>): Promise<number> {
  try {
    return (await p).status;
  } catch (err) {
    // Next's notFound() thrown through the route wrapper.
    return String((err as { digest?: string }).digest ?? "").includes("404") ? 404 : -1;
  }
}

describe("public league JSON: privacy, published divisions only, release flags", () => {
  it("division.json: the table, progress and match days; the club remark, never the director's", async () => {
    const text = await body(await divisionJson(get(), ctx({ slugOrId: "division-one" })));
    assertPrivate(text);
    const json = JSON.parse(text);
    expect(json.table.rows).toHaveLength(4);
    expect(json.matchDays.map((d: { roundNumber: number }) => d.roundNumber)).toEqual([1, 2]);
    expect(text).toContain("Parking behind the hall");
  });

  it("statistics.json: the lines name players, never their identity", async () => {
    const text = await body(await statisticsJson(get(), ctx({ slugOrId: "division-one" })));
    assertPrivate(text);
    const json = JSON.parse(text);
    expect(json.topScorers.length).toBeGreaterThan(0);
    expect(json.topScorers[0].name).toMatch(/^Div/);
  });

  it("matches/[matchId]: names once a result is public (release lineups off); none before boards exist", async () => {
    const decided = JSON.parse(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: matchAB }))));
    expect(decided.match.lineupsPublic).toBe(true);
    expect(decided.match.boards[0].home.name).toBe("DivA1");
    const open = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId: divisionId, roundNumber: 2 }, homeTeamId: team.A.id } });
    const pending = JSON.parse(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: open.id }))));
    expect(pending.match.boards).toEqual([]);
    expect(pending.match.lineupsPublic).toBe(false);
    for (const id of [matchAB, matchCD, open.id]) {
      assertPrivate(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: id }))));
    }
  });

  it("matches/[matchId]: release results off holds an ENTERED report back — no score, no result, no names", async () => {
    await db.tournament.update({ where: { id: divisionId }, data: { leagueReleaseResults: false } });
    try {
      const held = JSON.parse(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: matchCD }))));
      expect(held.match.report).toBe("held");
      expect([held.match.homeScore, held.match.awayScore]).toEqual([null, null]);
      expect(held.match.lineupsPublic).toBe(false);
      for (const b of held.match.boards) expect([b.home, b.away, b.result]).toEqual([null, null, null]);
      // The division page and the statistics leave it out too.
      const division = JSON.parse(await body(await divisionJson(get(), ctx({ slugOrId: "division-one" }))));
      const c = division.table.rows.find((r: { teamId: string }) => r.teamId === team.C.id);
      expect([c.matchPoints, c.gamePoints]).toEqual([0, 0]);
      const stats = JSON.parse(await body(await statisticsJson(get(), ctx({ slugOrId: "division-one" }))));
      expect(stats.topScorers.some((l: { name: string }) => l.name.startsWith("DivC"))).toBe(false);
    } finally {
      await db.tournament.update({ where: { id: divisionId }, data: { leagueReleaseResults: true } });
    }
    const shown = JSON.parse(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: matchCD }))));
    expect(shown.match.report).toBe("unconfirmed");
    expect([shown.match.homeScore, shown.match.awayScore]).toEqual([1, 1]);
  });

  it("matches/[matchId]: release lineups on names the boards of an undecided match", async () => {
    await db.teamPairing.update({ where: { id: matchCD }, data: { reportStatus: "OPEN" } });
    await db.boardPairing.updateMany({ where: { teamPairingId: matchCD }, data: { result: "NOT_PLAYED" } });
    await db.teamPairing.update({ where: { id: matchCD }, data: { homeScore: 0, awayScore: 0 } });
    try {
      const hidden = JSON.parse(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: matchCD }))));
      expect(hidden.match.lineupsPublic).toBe(false);
      expect(hidden.match.boards[0].home).toBeNull();
      await db.tournament.update({ where: { id: divisionId }, data: { leagueReleaseLineups: true } });
      const named = JSON.parse(await body(await matchJson(get(), ctx({ slugOrId: "division-one", matchId: matchCD }))));
      expect(named.match.lineupsPublic).toBe(true);
      expect(named.match.boards[0].home.name).toBe("DivC1");
    } finally {
      await db.tournament.update({ where: { id: divisionId }, data: { leagueReleaseLineups: false } });
      await db.boardPairing.updateMany({ where: { teamPairingId: matchCD }, data: { result: "DRAW" } });
      await db.teamPairing.update({ where: { id: matchCD }, data: { homeScore: 1, awayScore: 1, reportStatus: "ENTERED" } });
    }
  });

  it("teams/[teamId]: place, squad and fixtures; nothing private", async () => {
    const text = await body(await teamJson(get(), ctx({ slugOrId: "division-one", teamId: team.A.id })));
    assertPrivate(text);
    const json = JSON.parse(text);
    expect(json.team.clubName).toBe("SC Example");
    expect(json.squad.map((p: { name: string }) => p.name)).toEqual(["DivA1", "DivA2"]);
    expect(json.fixtures).toHaveLength(2);
  });

  it("league.json: the published divisions only", async () => {
    const text = await body(await leagueJson(get(), ctx({ slug: "season-2026" })));
    assertPrivate(text);
    const json = JSON.parse(text);
    expect(json.divisions.map((n: { division: { name: string } }) => n.division.name)).toEqual(["Division One"]);
  });

  it("the season's statistics.json and club.json: published divisions only, no contact data", async () => {
    const season = await body(await seasonStatsJson(get(), ctx({ slug: "season-2026" })));
    assertPrivate(season);
    expect(season).not.toContain("DraftA1");
    const club = await body(await clubJson(get(), ctx({ slug: "season-2026", clubId })));
    assertPrivate(club);
    const json = JSON.parse(club);
    expect(json.club.teams.map((t: { name: string }) => t.name)).toEqual(["Div A"]);
    expect(json.club.venues[0]).toEqual({ id: expect.any(String), number: 1, name: "Club hall", address: "Main street 1", city: "Example City" });
  });

  it("a non-league tournament, a draft division, an unknown match / team / club: 404", async () => {
    expect(await status(divisionJson(get(), ctx({ slugOrId: "club-cup" })))).toBe(404);
    expect(await status(statisticsJson(get(), ctx({ slugOrId: "club-cup" })))).toBe(404);
    expect(await status(divisionJson(get(), ctx({ slugOrId: "hidden-draft" })))).toBe(404);
    expect(await status(matchJson(get(), ctx({ slugOrId: "division-one", matchId: "nope" })))).toBe(404);
    expect(await status(teamJson(get(), ctx({ slugOrId: "division-one", teamId: "nope" })))).toBe(404);
    expect(await status(clubJson(get(), ctx({ slug: "season-2026", clubId: "nope" })))).toBe(404);
    expect(await status(leagueJson(get(), ctx({ slug: "nope" })))).toBe(404);
  });
});

/**
 * Counts the queries the client issues while `fn` runs (every model read and
 * raw query). Every model of the schema (`Prisma.ModelName`), not a hand list
 * (review m4: the hand list named a model that does not exist and missed the
 * stage reads).
 */
async function countQueries(fn: () => Promise<unknown>): Promise<number> {
  const models = Object.values(Prisma.ModelName).map((name) => name.charAt(0).toLowerCase() + name.slice(1));
  const methods = ["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "aggregate", "groupBy"];
  const spies: { mockRestore(): void; mock: { calls: unknown[] } }[] = [];
  const client = db as unknown as Record<string, Record<string, unknown>>;
  for (const m of models) {
    const delegate = client[m];
    if (!delegate) throw new Error(`no delegate ${m}`);
    for (const name of methods) {
      if (typeof delegate[name] === "function") spies.push(vi.spyOn(delegate as never, name as never) as never);
    }
  }
  for (const raw of ["$queryRaw", "$queryRawUnsafe"]) {
    if (typeof (db as unknown as Record<string, unknown>)[raw] === "function") spies.push(vi.spyOn(db as never, raw as never) as never);
  }
  try {
    await fn();
    return spies.reduce((s, x) => s + x.mock.calls.length, 0);
  } finally {
    for (const s of spies) s.mockRestore();
  }
}

describe("query counts (no N+1 per team or player)", () => {
  it("the statistics read: 2 queries, for one division or two (8 teams, 16 players)", async () => {
    const one = await countQueries(() => loadLeagueStatsInput([divisionId]));
    const two = await countQueries(() => loadLeagueStatsInput([divisionId, draftId]));
    expect(one).toBe(2);
    expect(two).toBe(2);
  });

  it("the Ligenplan: a fixed number of queries per division, none per team", async () => {
    const before = await countQueries(() => loadSeasonHub(eventId));
    // Publish the second division (as many teams again, one round played too):
    // the count grows by one division's reads, the same as the first's.
    await db.tournament.update({ where: { id: draftId }, data: { visibility: "PUBLISHED" } });
    const r = await db.round.create({ data: { tournamentId: draftId, roundNumber: 1, status: "COMPLETED" } });
    try {
      const after = await countQueries(() => loadSeasonHub(eventId));
      const perDivision = after - before;
      console.info(`Ligenplan queries: ${before} (one division), ${after} (two)`);
      // Measured with every model counted (review m3 / m4): 6 queries for the
      // season — the rounds and the stage scopes of every division in one read
      // each — and 4 per division with a table (its standings, run 4 at a time).
      expect(perDivision).toBe(4);
      expect(before - perDivision).toBe(6);
    } finally {
      await db.round.delete({ where: { id: r.id } });
      await db.tournament.update({ where: { id: draftId }, data: { visibility: "DRAFT" } });
    }
  });
});

describe("query counts of the division pages (bounded per division, none per team or player)", () => {
  it("division page, team page, match card, statistics", async () => {
    const { loadPublicLeagueDivision, loadDivisionView } = await import("@/lib/league/public-division-load");
    const { loadPublicTeamPage } = await import("@/lib/league/public-team-load");
    const { loadPublicMatchCard } = await import("@/lib/league/match-card-load");
    const division = (await loadPublicLeagueDivision(divisionId))!;
    const counts = {
      division: await countQueries(() => loadDivisionView(division)),
      team: await countQueries(() => loadPublicTeamPage(division, team.A.id)),
      matchCard: await countQueries(() => loadPublicMatchCard(division, matchAB)),
      statistics: await countQueries(() => loadLeagueStatsInput([divisionId])),
    };
    console.info("division page query counts", counts);
    expect(counts).toEqual(PAGE_QUERY_COUNTS);
  });

  it("two more teams with players: the same counts (none per team or player)", async () => {
    const { loadPublicLeagueDivision, loadDivisionView } = await import("@/lib/league/public-division-load");
    const { loadPublicTeamPage } = await import("@/lib/league/public-team-load");
    const extra: string[] = [];
    for (const name of ["Extra E", "Extra F"]) {
      const tm = await db.team.create({ data: { tournamentId: divisionId, name, startingRank: 90 + extra.length } });
      extra.push(tm.id);
      for (const board of [1, 2, 3]) {
        const p = await db.player.create({ data: { tournamentId: divisionId, name: `${name} ${board}`, startingRank: 900 + extra.length * 10 + board } });
        await db.teamMember.create({ data: { teamId: tm.id, playerId: p.id, boardNumber: board } });
      }
    }
    try {
      const division = (await loadPublicLeagueDivision(divisionId))!;
      const counts = {
        division: await countQueries(() => loadDivisionView(division)),
        team: await countQueries(() => loadPublicTeamPage(division, team.A.id)),
        statistics: await countQueries(() => loadLeagueStatsInput([divisionId])),
      };
      expect(counts).toEqual({ division: PAGE_QUERY_COUNTS.division, team: PAGE_QUERY_COUNTS.team, statistics: PAGE_QUERY_COUNTS.statistics });
      expect(await countQueries(() => loadSeasonHub(eventId))).toBe(10);
    } finally {
      await db.teamMember.deleteMany({ where: { teamId: { in: extra } } });
      await db.player.deleteMany({ where: { tournamentId: divisionId, startingRank: { gte: 900 } } });
      await db.team.deleteMany({ where: { id: { in: extra } } });
    }
  });
});
