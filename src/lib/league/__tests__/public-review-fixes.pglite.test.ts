/**
 * Team leagues, Phase 6 review fixes, on a real Prisma client over PGlite
 * (every migration applied, a throwaway data directory):
 *
 * - M2: a division whose table lives in groups or in a later stage names no
 *   place on the team page and no leader in the league plan (and their JSON
 *   says where the table is); a single-table division keeps both.
 * - M1: a lineup submitted by ONE side materialises Player / TeamMember rows
 *   at once; no public surface lists them (team page and JSON, players JSON,
 *   player JSON, public audit, profile, pairings) before both
 *   lineups are in and the release rule names the match's boards.
 * - m3 / m5: a club's page reads only its teams' boards and lists only the
 *   venues its public fixtures use; the season lists are paged.
 * - m7: no public JSON carries a match's raw report status.
 * - m9: a test copy and an individual tournament inside a season answer 404
 *   on every league route.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-review6-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
// The public chrome reads the viewer's session (anonymous here).
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/lib/db");
const { GET: teamJson } = await import("@/app/api/public/tournaments/[slugOrId]/teams/[teamId]/route");
const { GET: leagueJson } = await import("@/app/api/public/events/[slug]/league.json/route");
const { loadPublicLeagueDivision, loadDivisionView } = await import("@/lib/league/public-division-load");
const { loadPublicTeamPage } = await import("@/lib/league/public-team-load");
const { loadSeasonHub } = await import("@/lib/league/season-hub-load");
const { GET: playersJson } = await import("@/app/api/public/tournaments/[slugOrId]/players.json/route");
const { GET: playerJson } = await import("@/app/api/public/tournaments/[slugOrId]/players/[playerId]/player.json/route");
const { GET: pairingsJson } = await import("@/app/api/public/tournaments/[slugOrId]/pairings.json/route");
const { GET: auditJson } = await import("@/app/api/public/tournaments/[slugOrId]/audit/route");
const { aggregateTournaments } = await import("@/lib/profile/aggregate");
const { logAudit } = await import("@/lib/audit/log");
const { GET: clubJson } = await import("@/app/api/public/events/[slug]/clubs/[clubId]/club.json/route");
const { GET: clubFixturesJson } = await import("@/app/api/public/events/[slug]/clubs/[clubId]/fixtures.json/route");
const { GET: seasonStatsJson } = await import("@/app/api/public/events/[slug]/statistics.json/route");
const { GET: fixturesJson } = await import("@/app/api/public/tournaments/[slugOrId]/fixtures.json/route");
const { GET: divisionJson } = await import("@/app/api/public/tournaments/[slugOrId]/division.json/route");
const { GET: divisionStatsJson } = await import("@/app/api/public/tournaments/[slugOrId]/statistics.json/route");
const { GET: matchJson } = await import("@/app/api/public/tournaments/[slugOrId]/matches/[matchId]/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const ctx = <P,>(p: P) => ({ params: Promise.resolve(p) });
const get = (url = "http://localhost/api/public/x") => new Request(url);

let ownerId = "";
let eventId = "";
const divisions: Record<string, { id: string; teams: Record<string, { id: string; players: string[] }> }> = {};

async function makeDivision(key: string, opts: { slug: string; type?: "RR_TEAM" | "SWISS_TEAM" | "KNOCKOUT_TEAM" }) {
  const t = await db.tournament.create({
    data: {
      name: `Division ${key}`,
      publicSlug: opts.slug,
      type: opts.type ?? "RR_TEAM",
      rounds: 3,
      boardCount: 2,
      createdById: ownerId,
      eventId,
      status: "IN_PROGRESS",
      visibility: "PUBLISHED",
    },
  });
  const teams: Record<string, { id: string; players: string[] }> = {};
  let rank = 0;
  for (const name of ["A", "B", "C", "D"]) {
    const tm = await db.team.create({ data: { tournamentId: t.id, name: `${key} ${name}`, startingRank: ++rank } });
    const players: string[] = [];
    for (const board of [1, 2]) {
      const p = await db.player.create({
        data: { tournamentId: t.id, name: `${key}${name}${board}`, startingRank: rank * 10 + board, ratingNational: 1500 + rank * 10 + board },
      });
      await db.teamMember.create({ data: { teamId: tm.id, playerId: p.id, boardNumber: board } });
      players.push(p.id);
    }
    teams[name] = { id: tm.id, players };
  }
  divisions[key] = { id: t.id, teams };
  return t.id;
}

/** One completed round: A beats B, C beats D (both boards white wins for the home side). */
async function playRound(key: string, roundNumber: number, stageId?: string) {
  const d = divisions[key];
  const round = await db.round.create({ data: { tournamentId: d.id, roundNumber, status: "COMPLETED", ...(stageId ? { stageId } : {}) } });
  for (const [n, [home, away]] of [["A", "B"], ["C", "D"]].entries()) {
    const tp = await db.teamPairing.create({
      data: { roundId: round.id, matchNumber: n + 1, homeTeamId: d.teams[home].id, awayTeamId: d.teams[away].id, homeScore: 2, awayScore: 0 },
    });
    for (const i of [0, 1]) {
      await db.boardPairing.create({
        data: {
          teamPairingId: tp.id,
          boardNumber: i + 1,
          whitePlayerId: d.teams[home].players[i],
          blackPlayerId: d.teams[away].players[i],
          whiteIsHome: true,
          result: "WHITE_WIN",
        },
      });
    }
  }
}

beforeAll(async () => {
  ownerId = (await db.user.create({ data: { email: "director6@example.org", name: "Director", role: "ARBITER" } })).id;
  eventId = (await db.event.create({ data: { name: "Season 2027", publicSlug: "season-2027", createdById: ownerId, kind: "LEAGUE_SEASON" } })).id;

  // A single-table division (the control).
  await makeDivision("Flat", { slug: "flat" });
  await playRound("Flat", 1);

  // A round robin played in two groups: A, B in group 1; C, D in group 2.
  const grouped = await makeDivision("Grouped", { slug: "grouped" });
  const stage = await db.stage.create({ data: { tournamentId: grouped, index: 0, name: "Groups", pairingSystem: "RR_TEAM", status: "ACTIVE", rounds: 1 } });
  const g1 = await db.stageGroup.create({ data: { stageId: stage.id, index: 0, label: "1" } });
  const g2 = await db.stageGroup.create({ data: { stageId: stage.id, index: 1, label: "2" } });
  let seed = 0;
  for (const [name, group] of [["A", g1], ["B", g1], ["C", g2], ["D", g2]] as const) {
    await db.stageSlot.create({ data: { stageId: stage.id, seed: ++seed, groupId: group.id, teamId: divisions.Grouped.teams[name].id } });
  }
  await playRound("Grouped", 1, stage.id);

  // A two-stage division: a round robin, then a knockout final stage.
  const staged = await makeDivision("Staged", { slug: "staged" });
  const s0 = await db.stage.create({ data: { tournamentId: staged, index: 0, name: "League", pairingSystem: "RR_TEAM", status: "ACTIVE", rounds: 3 } });
  await db.stage.create({ data: { tournamentId: staged, index: 1, name: "Final", pairingSystem: "KNOCKOUT_TEAM", status: "PENDING" } });
  await playRound("Staged", 1, s0.id);
}, 120_000);

describe("M2: place and leader only where the division has one table", () => {
  it("a single-table division: the team page names the place, the league plan the leader", async () => {
    const division = (await loadPublicLeagueDivision(divisions.Flat.id))!;
    const page = (await loadPublicTeamPage(division, divisions.Flat.teams.A.id))!;
    expect(page.tableWhere).toBe("division");
    expect(page.place).toMatchObject({ rank: 1, teams: 4 });
  });

  it.each([
    ["Grouped", "groups"],
    ["Staged", "stages"],
  ] as const)("%s: no place on the team page, the table is in %s", async (key, where) => {
    const division = (await loadPublicLeagueDivision(divisions[key].id))!;
    const page = (await loadPublicTeamPage(division, divisions[key].teams.C.id))!;
    expect(page.place).toBeNull();
    expect(page.tableWhere).toBe(where);
    expect((await loadDivisionView(division)).tableElsewhere).toBe(where);
    const json = await (await teamJson(get(), ctx({ slugOrId: key.toLowerCase(), teamId: divisions[key].teams.C.id }))).json();
    expect(json.place).toBeNull();
    expect(json.tableWhere).toBe(where);
  });

  it("the league plan: a leader for the single-table division only", async () => {
    const tree = await loadSeasonHub(eventId);
    const byName = new Map(tree.map((n) => [n.division.name, n.division]));
    expect(byName.get("Division Flat")!.leaders.map((l) => l.name)).toEqual(["Flat A", "Flat C"]);
    expect(byName.get("Division Flat")!.tableWhere).toBe("division");
    expect(byName.get("Division Grouped")!.leaders).toEqual([]);
    expect(byName.get("Division Grouped")!.tableWhere).toBe("groups");
    expect(byName.get("Division Staged")!.leaders).toEqual([]);
    expect(byName.get("Division Staged")!.tableWhere).toBe("stages");
    const json = await (await leagueJson(get(), ctx({ slug: "season-2027" }))).json();
    const grouped = json.divisions.find((n: { division: { name: string } }) => n.division.name === "Division Grouped");
    expect(grouped.division.leaders).toEqual([]);
    expect(grouped.division.tableWhere).toBe("groups");
  });
});

describe("M1: a one-sided lineup is not public", () => {
  let lineupId = "";
  let matchId = "";
  const teams: Record<string, string> = {};
  const fielded: Record<string, string[]> = { A: [], B: [] };

  /** A side's lineup as `materialiseSquadEntries` writes it: new Player + TeamMember rows, no boards yet. */
  async function submit(side: "A" | "B") {
    for (const board of [1, 2]) {
      const p = await db.player.create({
        data: {
          tournamentId: lineupId,
          name: `Fielded ${side}${board}`,
          startingRank: (side === "A" ? 10 : 20) + board,
          ratingNational: 1700 + board,
          fideId: `FIDE-L-${side}${board}`,
          squadEntryId: `squad-${side}${board}`,
          profileConsent: "OPT_IN",
        },
      });
      await db.teamMember.create({ data: { teamId: teams[side], playerId: p.id, boardNumber: board } });
      fielded[side].push(p.id);
    }
    await logAudit({
      tournamentId: lineupId,
      actor: { kind: "SYSTEM", label: "test" },
      type: "TEAM_UPDATED",
      entity: { type: "team", id: teams[side] },
      before: { lineup: null },
      after: { lineup: [{ board: 1, name: `Fielded ${side}1` }, { board: 2, name: `Fielded ${side}2` }] },
      meta: { lineup: side === "A" ? "home" : "away", teamPairingId: matchId },
    });
  }

  async function publicNames(): Promise<string> {
    const parts = await Promise.all([
      teamJson(get(), ctx({ slugOrId: "lineup-div", teamId: teams.A })).then((r) => r.text()),
      playersJson(get(), ctx({ slugOrId: "lineup-div" })).then((r) => r.text()),
      pairingsJson(get(), ctx({ slugOrId: "lineup-div" })).then((r) => r.text()),
      auditJson(get("http://localhost/api/public/tournaments/lineup-div/audit"), ctx({ slugOrId: "lineup-div" })).then((r) => r.text()),
    ]);
    return parts.join("\n");
  }

  beforeAll(async () => {
    const t = await db.tournament.create({
      data: {
        name: "Division Lineup",
        publicSlug: "lineup-div",
        type: "RR_TEAM",
        rounds: 3,
        boardCount: 2,
        createdById: ownerId,
        eventId,
        status: "IN_PROGRESS",
        visibility: "PUBLISHED",
        leagueLineups: true,
        leagueReleaseLineups: false,
      },
    });
    lineupId = t.id;
    for (const [i, name] of ["A", "B"].entries()) {
      teams[name] = (await db.team.create({ data: { tournamentId: lineupId, name: `Lineup ${name}`, startingRank: i + 1 } })).id;
    }
    const round = await db.round.create({ data: { tournamentId: lineupId, roundNumber: 1, status: "PAIRED" } });
    matchId = (await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 1, homeTeamId: teams.A, awayTeamId: teams.B } })).id;
  });

  it("one side submitted: no surface names its players; the player page is not found", async () => {
    await submit("A");
    const text = await publicNames();
    expect(text).not.toContain("Fielded A");
    const team = await (await teamJson(get(), ctx({ slugOrId: "lineup-div", teamId: teams.A }))).json();
    expect(team.squad).toEqual([]);
    expect(team.lineupDivision).toBe(true);
    expect((await playerJson(get(), ctx({ slugOrId: "lineup-div", playerId: fielded.A[0] }))).status).toBe(404);
    const profile = await aggregateTournaments("fide-FIDE-L-A1");
    expect(profile.map((x) => x.tournamentId)).not.toContain(lineupId);
  });

  it("both in, boards built, release lineups off, no result: still not public (pairings hide the names)", async () => {
    await submit("B");
    for (const i of [0, 1]) {
      await db.boardPairing.create({
        data: { teamPairingId: matchId, boardNumber: i + 1, whitePlayerId: fielded.A[i], blackPlayerId: fielded.B[i], whiteIsHome: true, result: "NOT_PLAYED" },
      });
    }
    const text = await publicNames();
    expect(text).not.toContain("Fielded");
    const pairings = JSON.parse(await (await pairingsJson(get(), ctx({ slugOrId: "lineup-div" }))).text());
    const match = (pairings.data ?? pairings).teamPairings?.[0] ?? JSON.stringify(pairings);
    expect(JSON.stringify(match)).toContain('"lineupsHidden":true');
  });

  it("release lineups on: the boards are named, the squad lists the fielded players without a roster board", async () => {
    await db.tournament.update({ where: { id: lineupId }, data: { leagueReleaseLineups: true } });
    try {
      const team = await (await teamJson(get(), ctx({ slugOrId: "lineup-div", teamId: teams.A }))).json();
      expect(team.squad.map((p: { name: string }) => p.name)).toEqual(["Fielded A1", "Fielded A2"]);
      expect(team.squad.every((p: { rosterBoard: number | null }) => p.rosterBoard === null)).toBe(true);
      expect(await (await playersJson(get(), ctx({ slugOrId: "lineup-div" }))).text()).toContain("Fielded B1");
      expect((await playerJson(get(), ctx({ slugOrId: "lineup-div", playerId: fielded.A[0] }))).status).toBe(200);
    } finally {
      await db.tournament.update({ where: { id: lineupId }, data: { leagueReleaseLineups: false } });
    }
  });

  it("release lineups off: a public result names the match", async () => {
    await db.boardPairing.updateMany({ where: { teamPairingId: matchId }, data: { result: "DRAW" } });
    await db.teamPairing.update({ where: { id: matchId }, data: { homeScore: 1, awayScore: 1 } });
    const text = await publicNames();
    expect(text).toContain("Fielded A1");
    expect(text).toContain("Fielded B2");
    // The public audit never carries a lineup's names (only the event).
    const audit = await (await auditJson(get("http://localhost/api/public/tournaments/lineup-div/audit"), ctx({ slugOrId: "lineup-div" }))).text();
    expect(audit).not.toContain("Fielded");
  });
});

describe("m3 / m5: a club's page reads its own teams, lists the venues its fixtures use", () => {
  let clubId = "";
  const venueIds: Record<number, string> = {};

  beforeAll(async () => {
    const club = await db.leagueClub.create({
      data: { name: "SC Sechs", createdById: ownerId, website: "javascript:alert(1)", contactEmail: "club6@example.org" },
    });
    clubId = club.id;
    for (const [number, name] of [[1, "Main hall"], [2, "Old hall (no fixture)"]] as const) {
      venueIds[number] = (await db.clubVenue.create({ data: { clubId, number, name, address: `Street ${number}`, notes: "venue note secret" } })).id;
    }
    // Flat A plays at home in round 1 (the club's first venue); Flat C is a second club team.
    await db.team.update({ where: { id: divisions.Flat.teams.A.id }, data: { leagueClubId: clubId, clubTeamNumber: 1 } });

    // A busier division the club fields no team in: three rounds played.
    await makeDivision("Busy", { slug: "busy" });
    for (const r of [1, 2, 3]) await playRound("Busy", r);
  }, 120_000);

  it("m5: only the venue a public fixture of the season is played at", async () => {
    const json = await (await clubJson(get(), ctx({ slug: "season-2027", clubId }))).json();
    expect(json.club.venues.map((v: { name: string }) => v.name)).toEqual(["Main hall"]);
    // A website that is no http(s) address is not linked (pages and JSON alike).
    expect(json.club.website).toBeNull();
    const text = JSON.stringify(json);
    for (const secret of ["venue note secret", "club6@example.org", "Old hall"]) expect(text).not.toContain(secret);
  });

  it("m3: the club's statistics count only its teams' boards and its own divisions' rounds", async () => {
    const json = await (await clubJson(get(), ctx({ slug: "season-2027", clubId }))).json();
    const names = json.statistics.topScorers.map((l: { name: string }) => l.name);
    expect(names.sort()).toEqual(["FlatA1", "FlatA2"]);
    // The minimum games follow the club's division (1 round), not the busier division (3 rounds).
    expect(json.statistics.roundsCounted).toBe(1);
    expect(json.statistics.minGames).toBe(1);
    const season = await (await seasonStatsJson(get("http://localhost/api/public/events/season-2027/statistics.json"), ctx({ slug: "season-2027" }))).json();
    expect(season.roundsCounted).toBe(3);
  });

  it("m3: the club's statistics read no board of a division the club has no team in", async () => {
    const { loadClubStatsInput } = await import("@/lib/league/season-hub-load");
    const input = await loadClubStatsInput([{ id: divisions.Flat.teams.A.id, tournament: { id: divisions.Flat.id } }]);
    expect(new Set(input.boards.map((b) => b.tournamentId))).toEqual(new Set([divisions.Flat.id]));
    expect(input.boards.every((b) => [b.whiteTeam.id, b.blackTeam?.id].includes(divisions.Flat.teams.A.id))).toBe(true);
  });

  it("m3: the season lists are paged (50 a page), with the page in the JSON", async () => {
    const season = await (await seasonStatsJson(get("http://localhost/api/public/events/season-2027/statistics.json?scorers=9"), ctx({ slug: "season-2027" }))).json();
    expect(season.pages.topScorers).toMatchObject({ page: 1, pageSize: 50, totalPages: 1 });
    expect(season.pages.topScorers.total).toBe(season.topScorers.length);
  });
});

describe("m7: public JSON never carries a match's raw report status", () => {
  it("a disputed captain report: the fixtures say neither DISPUTED nor the status", async () => {
    const match = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId: divisions.Flat.id }, homeTeamId: divisions.Flat.teams.A.id } });
    await db.teamPairing.update({ where: { id: match.id }, data: { reportStatus: "DISPUTED" } });
    try {
      for (const flag of [true, false]) {
        await db.tournament.update({ where: { id: divisions.Flat.id }, data: { leagueReleaseResults: flag } });
        const texts = await Promise.all([
          fixturesJson(get(), ctx({ slugOrId: "flat" })).then((r) => r.text()),
          divisionJson(get(), ctx({ slugOrId: "flat" })).then((r) => r.text()),
          teamJson(get(), ctx({ slugOrId: "flat", teamId: divisions.Flat.teams.A.id })).then((r) => r.text()),
          clubFixturesJson(get(), ctx({ slug: "season-2027", clubId: (await db.team.findUniqueOrThrow({ where: { id: divisions.Flat.teams.A.id } })).leagueClubId! })).then((r) => r.text()),
        ]);
        for (const text of texts) {
          expect(text).not.toContain("DISPUTED");
          expect(text).not.toMatch(/"reportStatus":"[A-Z]/);
        }
        const fixtures = JSON.parse(texts[0]).fixtures;
        const f = fixtures.find((x: { teamPairingId: string }) => x.teamPairingId === match.id);
        expect(f.awaitingApproval).toBe(!flag);
        expect(f.unconfirmed).toBe(flag);
      }
    } finally {
      await db.teamPairing.update({ where: { id: match.id }, data: { reportStatus: "OPEN" } });
      await db.tournament.update({ where: { id: divisions.Flat.id }, data: { leagueReleaseResults: true } });
    }
  });
});

describe("m9: a test copy and an individual tournament inside a season answer 404 on every league route", () => {
  /** A route's status; Next's notFound() thrown through the route wrapper is a 404. */
  async function status(p: Promise<Response>): Promise<number> {
    try {
      return (await p).status;
    } catch (err) {
      return String((err as { digest?: string }).digest ?? "").includes("404") ? 404 : -1;
    }
  }
  const routes = (slug: string, teamId: string, matchId: string) =>
    Promise.all([
      status(divisionJson(get(), ctx({ slugOrId: slug }))),
      status(divisionStatsJson(get(), ctx({ slugOrId: slug }))),
      status(teamJson(get(), ctx({ slugOrId: slug, teamId }))),
      status(matchJson(get(), ctx({ slugOrId: slug, matchId }))),
    ]);

  it.each([
    ["a test copy of a division", { type: "RR_TEAM" as const, isTestCopy: true }],
    ["an individual tournament of the season", { type: "SWISS" as const, isTestCopy: false }],
  ])("%s", async (_label, shape) => {
    const slug = `odd-${shape.type.toLowerCase()}-${shape.isTestCopy}`;
    const t = await db.tournament.create({
      data: { name: `Odd ${slug}`, publicSlug: slug, type: shape.type, rounds: 1, boardCount: 2, createdById: ownerId, eventId, status: "IN_PROGRESS", visibility: "PUBLISHED", isTestCopy: shape.isTestCopy },
    });
    const tm = await db.team.create({ data: { tournamentId: t.id, name: "Odd team", startingRank: 1 } });
    const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED" } });
    const match = await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 1, homeTeamId: tm.id, awayTeamId: null } });
    expect(await routes(slug, tm.id, match.id)).toEqual([404, 404, 404, 404]);
    // Neither appears in the season's league plan or statistics.
    const plan = JSON.stringify(await (await leagueJson(get(), ctx({ slug: "season-2027" }))).json());
    expect(plan).not.toContain(`Odd ${slug}`);
  });
});

describe("m1: a division checked out to the offline binary keeps its own pages", () => {
  let laptopId = "";

  beforeAll(async () => {
    const { buildSyncPayload } = await import("@/lib/offline/sync-payload");
    const { importSyncPayloadTx } = await import("@/lib/offline/import-sync");
    const payload = await buildSyncPayload(divisions.Flat.id);
    expect(payload?.sync.leagueSeason).toBe(true);
    // Through the wire (dates become strings), imported as the binary's single checkout does: no event, a remote link.
    const wire = JSON.parse(JSON.stringify(payload));
    laptopId = await db.$transaction((tx) =>
      importSyncPayloadTx(tx as never, wire, { createdById: ownerId, keepIds: false, eventId: null, remote: { baseUrl: "https://example.org", revision: 1 } }),
    );
    await db.tournament.update({ where: { id: laptopId }, data: { visibility: "PUBLISHED", publicSlug: "laptop-flat" } });
  }, 120_000);

  it("the payload says so only for a division of a season; the import keeps it on the laptop", async () => {
    const { buildSyncPayload } = await import("@/lib/offline/sync-payload");
    const plain = await db.tournament.create({
      data: { name: "No season", publicSlug: "no-season", type: "RR_TEAM", rounds: 1, boardCount: 2, createdById: ownerId, status: "SETUP" },
    });
    expect((await buildSyncPayload(plain.id))?.sync).not.toHaveProperty("leagueSeason");
    const row = await db.tournament.findUniqueOrThrow({ where: { id: laptopId }, select: { eventId: true, remoteLeagueSeason: true } });
    expect(row).toEqual({ eventId: null, remoteLeagueSeason: true });
    // A re-built payload of the laptop's copy carries the fact on (an upload, a re-take).
    expect((await buildSyncPayload(laptopId))?.sync.leagueSeason).toBe(true);
  });

  it("the division's pages, JSON and table rule; the kiosk match day", async () => {
    const division = await loadPublicLeagueDivision(laptopId);
    expect(division).not.toBeNull();
    expect(division!.eventId).toBeNull();
    const json = await (await divisionJson(get(), ctx({ slugOrId: "laptop-flat" }))).json();
    expect(json.table.rows).toHaveLength(4);
    const { loadTableRule, loadIsLeagueDivision } = await import("@/lib/league/played-matches-load");
    expect((await loadTableRule(laptopId)).league).toBe(true);
    expect(await loadIsLeagueDivision({ type: "RR_TEAM", eventId: null, remoteLeagueSeason: true })).toBe(true);
    const { loadChromeData } = await import("@/lib/public/chrome-data");
    const chrome = await loadChromeData("laptop-flat");
    expect(chrome.tournament.remoteLeagueSeason).toBe(true);
  });

  it("the kiosk reads the fact from the tournament row it already holds", async () => {
    const { getMatchDaySnapshot } = await import("@/lib/kiosk/matchday-snapshot");
    const { loadIsLeagueDivision } = await import("@/lib/league/played-matches-load");
    expect((await getMatchDaySnapshot(laptopId)).variant).not.toBe("unsupported");
    // Without the fact and outside a season: no division.
    expect(await loadIsLeagueDivision({ type: "RR_TEAM", eventId: null })).toBe(false);
  });
});

describe("final review B1: the public audit feed holds back what the public surfaces hold back", () => {
  let heldId = "";
  let matchId = "";
  const actor = { kind: "SYSTEM" as const, label: "test" };

  beforeAll(async () => {
    const t = await db.tournament.create({
      data: {
        name: "Division Held",
        publicSlug: "held-audit",
        type: "RR_TEAM",
        rounds: 3,
        boardCount: 2,
        createdById: ownerId,
        eventId,
        status: "IN_PROGRESS",
        visibility: "PUBLISHED",
        leagueLineups: true,
        leagueReleaseResults: false,
      },
    });
    heldId = t.id;
    const a = await db.team.create({ data: { tournamentId: heldId, name: "Held A", startingRank: 1 } });
    const b = await db.team.create({ data: { tournamentId: heldId, name: "Held B", startingRank: 2 } });
    const round = await db.round.create({ data: { tournamentId: heldId, roundNumber: 1, status: "PAIRED" } });
    matchId = (await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 1, homeTeamId: a.id, awayTeamId: b.id, reportStatus: "DISPUTED" } })).id;
    const { logReport } = await import("@/lib/league/match-report-apply");
    await db.$transaction(async (tx) => {
      await logReport(tx, { tournamentId: heldId, actor, matchId, roundNumber: 1, step: "entered", action: "enter", side: "HOME", before: "OPEN", after: "ENTERED", boards: [{ boardPairingId: "board-x", result: "WHITE_WIN" }] });
      await logReport(tx, { tournamentId: heldId, actor, matchId, roundNumber: 1, step: "disputed", action: "dispute", side: "AWAY", before: "ENTERED", after: "DISPUTED", boards: [{ boardPairingId: "board-x", claimedResult: "BLACK_WIN" }] });
      await logReport(tx, { tournamentId: heldId, actor, matchId, roundNumber: 1, step: "confirmed", action: "confirm", side: "AWAY", before: "ENTERED", after: "CONFIRMED", boards: [{ boardPairingId: "board-x", result: "WHITE_WIN" }] });
    });
    await logAudit({
      tournamentId: heldId, actor, type: "RESULT_ENTERED", entity: { type: "round", id: "1" },
      meta: { roundNumber: 1, boardCount: 1, overrideCount: 0, teamPlay: true, changes: [{ boardPairingId: "board-x", from: null, to: "DRAW" }] },
    });
    await logAudit({
      tournamentId: heldId, actor, type: "SCHEDULE_UPDATED", entity: { type: "teamPairing", id: matchId },
      before: { scheduledAt: null, directorRemark: "Internal note of the director" }, after: { directorRemark: "Changed internal note" },
      meta: { matchFacts: "updated", roundNumber: 1 },
    });
  });

  it("no board result, claimed result, report status or internal remark; the entry and the dispute rows are not listed", async () => {
    const res = await auditJson(get("http://localhost/api/public/tournaments/held-audit/audit"), ctx({ slugOrId: "held-audit" }));
    const text = await res.text();
    for (const secret of ["WHITE_WIN", "BLACK_WIN", "DRAW", "board-x", "reportStatus", "DISPUTED", "Internal note", "Changed internal"]) {
      expect(text).not.toContain(secret);
    }
    const body = JSON.parse(text) as { items: { type: string; payload: { meta?: Record<string, unknown> } }[] };
    expect(body.items.map((i) => i.type).sort()).toEqual(["RESULT_ENTERED", "RESULT_SUBMISSION_DECIDED", "SCHEDULE_UPDATED"]);
    const confirmed = body.items.find((i) => i.type === "RESULT_SUBMISSION_DECIDED")!;
    expect(confirmed.payload).toEqual({ meta: { report: "reported", roundNumber: 1 } });
  });
});
