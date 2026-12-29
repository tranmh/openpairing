/**
 * Team leagues, Phase 6 item 7: the per-player public surfaces, the bracket
 * ranking of a team knockout and the public "rounds played" hold back a
 * captain result awaiting the director's approval like the tables do
 * (Phase 5 review M1) — on a real Prisma client over PGlite (the offline
 * profile's client, every migration applied, a throwaway data directory).
 *
 * A season with two divisions:
 * - "League RR" (RR_TEAM): round 1 A–B, its report CONFIRMED (awaiting
 *   approval) — A1 beat B1, B2–A2 drawn; round 2 B–A, no captain report
 *   (OPEN) — B1–A1 drawn, A2 beat B2. Both rounds COMPLETED.
 * - "League Cup" (KNOCKOUT_TEAM, one stage): the final, home 2–0, its report
 *   CONFIRMED.
 * Outside the season, "Club Open" (RR_TEAM): one completed round, OPEN.
 *
 * Flag off (`leagueReleaseResults` false): a public view leaves the held
 * match out; flag on: it is shown. The dashboard always sees it. A
 * tournament without an awaiting report makes no extra query.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-held-results-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

// The public chrome reads the session: an anonymous visitor.
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/lib/db");
const { loadPlayerDwzHistory } = await import("@/lib/dwz/loader");
const { aggregateTournaments, summarizePlayerActivity } = await import("@/lib/profile/aggregate");
const { loadProfileData } = await import("@/lib/profile/load-profile-data");
const { calculateTeamKoStandings } = await import("@/lib/knockout/ko-calculator");
const { loadBracketRanks } = await import("@/lib/standings/bracket-ranks");
const { loadStageStandings } = await import("@/lib/stages/standings");
const { loadKnockoutProgressTable } = await import("@/lib/reports/knockout-progress-data");
const { loadChromeData } = await import("@/lib/public/chrome-data");
const { loadPublicRoundsPlayed } = await import("@/lib/league/held-results");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

type Result = "WHITE_WIN" | "BLACK_WIN" | "DRAW";

let rrId = "";
let koId = "";
let openId = "";
let koStageId = "";
let heldMatchId = "";
let koMatchId = "";
const players: Record<string, string> = {};
const teams: Record<string, string> = {};

async function createTournament(data: { name: string; slug: string; type: "RR_TEAM" | "KNOCKOUT_TEAM"; eventId: string | null; ownerId: string }) {
  const t = await db.tournament.create({
    data: {
      name: data.name,
      publicSlug: data.slug,
      type: data.type,
      rounds: data.type === "KNOCKOUT_TEAM" ? 1 : 2,
      boardCount: 2,
      createdById: data.ownerId,
      eventId: data.eventId,
      status: "IN_PROGRESS",
      visibility: "PUBLISHED",
      profileVisibilityDefault: true,
      ...(data.type === "KNOCKOUT_TEAM" ? { koTotalRounds: 1 } : {}),
    },
  });
  return t.id;
}

/** Two teams of two players; `prefix` names them ("A1", "A2", "B1", "B2"); players of A and B carry FIDE ids. */
async function createTeams(tournamentId: string, prefix: string) {
  let rank = 0;
  for (const name of ["A", "B"]) {
    const team = await db.team.create({ data: { tournamentId, name: `${prefix} ${name}`, startingRank: ++rank } });
    teams[`${prefix}${name}`] = team.id;
    for (const board of [1, 2]) {
      const p = await db.player.create({
        data: {
          tournamentId,
          name: `${prefix} ${name}${board}`,
          startingRank: rank * 10 + board,
          fideId: `${prefix}-${name}${board}`,
          ratingNational: 1800,
          ratingInternational: 1800,
          profileConsent: "OPT_IN",
        },
      });
      await db.teamMember.create({ data: { teamId: team.id, playerId: p.id, boardNumber: board } });
      players[`${prefix}${name}${board}`] = p.id;
    }
  }
}

/** A match: board 1 home has White, board 2 away has White. */
async function match(
  roundId: string,
  prefix: string,
  home: "A" | "B",
  away: "A" | "B",
  results: [Result, Result],
  extra: { reportStatus?: "OPEN" | "CONFIRMED"; koBracketSlot?: number } = {},
) {
  const score = { home: 0, away: 0 };
  results.forEach((r, i) => {
    const w = r === "WHITE_WIN" ? 1 : r === "DRAW" ? 0.5 : 0;
    const b = r === "BLACK_WIN" ? 1 : r === "DRAW" ? 0.5 : 0;
    score.home += i === 0 ? w : b;
    score.away += i === 0 ? b : w;
  });
  const tp = await db.teamPairing.create({
    data: {
      roundId,
      matchNumber: 1,
      homeTeamId: teams[`${prefix}${home}`],
      awayTeamId: teams[`${prefix}${away}`],
      homeScore: score.home,
      awayScore: score.away,
      reportStatus: extra.reportStatus ?? "OPEN",
      ...(extra.koBracketSlot !== undefined ? { koBracketSlot: extra.koBracketSlot, koMatchNumber: 1 } : {}),
    },
  });
  for (const [i, result] of results.entries()) {
    const homeWhite = i === 0;
    const white = players[`${prefix}${homeWhite ? home : away}${i + 1}`];
    const black = players[`${prefix}${homeWhite ? away : home}${i + 1}`];
    await db.boardPairing.create({ data: { teamPairingId: tp.id, boardNumber: i + 1, whitePlayerId: white, blackPlayerId: black, result } });
  }
  return tp.id;
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "director@held.test", name: "Director", role: "ARBITER" } });
  const season = await db.event.create({
    data: { name: "League 2026/27", publicSlug: "held-league-2026", createdById: owner.id, kind: "LEAGUE_SEASON" },
  });

  rrId = await createTournament({ name: "League RR", slug: "held-rr", type: "RR_TEAM", eventId: season.id, ownerId: owner.id });
  await createTeams(rrId, "R");
  const r1 = await db.round.create({ data: { tournamentId: rrId, roundNumber: 1, status: "COMPLETED" } });
  heldMatchId = await match(r1.id, "R", "A", "B", ["WHITE_WIN", "DRAW"], { reportStatus: "CONFIRMED" });
  const r2 = await db.round.create({ data: { tournamentId: rrId, roundNumber: 2, status: "COMPLETED" } });
  await match(r2.id, "R", "B", "A", ["DRAW", "WHITE_WIN"]);

  koId = await createTournament({ name: "League Cup", slug: "held-cup", type: "KNOCKOUT_TEAM", eventId: season.id, ownerId: owner.id });
  await createTeams(koId, "K");
  const stage = await db.stage.create({ data: { tournamentId: koId, index: 0, name: "Cup", pairingSystem: "KNOCKOUT_TEAM", status: "ACTIVE" } });
  koStageId = stage.id;
  const final = await db.round.create({
    data: { tournamentId: koId, roundNumber: 1, status: "COMPLETED", stageId: stage.id, koBracketType: "WINNER", koRoundIndex: 0 },
  });
  koMatchId = await match(final.id, "K", "A", "B", ["WHITE_WIN", "BLACK_WIN"], { reportStatus: "CONFIRMED", koBracketSlot: 1 });

  openId = await createTournament({ name: "Club Open", slug: "held-open", type: "RR_TEAM", eventId: null, ownerId: owner.id });
  await createTeams(openId, "O");
  const o1 = await db.round.create({ data: { tournamentId: openId, roundNumber: 1, status: "COMPLETED" } });
  await match(o1.id, "O", "A", "B", ["WHITE_WIN", "WHITE_WIN"]);
}, 120_000);

async function setRelease(tournamentId: string, on: boolean) {
  await db.tournament.update({ where: { id: tournamentId }, data: { leagueReleaseResults: on } });
}

afterEach(async () => {
  await setRelease(rrId, true);
  await setRelease(koId, true);
  await db.teamPairing.update({ where: { id: heldMatchId }, data: { reportStatus: "CONFIRMED" } });
  vi.restoreAllMocks();
});

/** The rounds of a player's DWZ preview. */
async function dwzRounds(tournamentId: string, playerId: string, options?: { publicView?: boolean }) {
  const payload = await loadPlayerDwzHistory(tournamentId, playerId, options);
  return payload!.rawGames.map((g) => g.roundNumber);
}

describe("the public player page and its DWZ / Elo preview (loadPlayerDwzHistory)", () => {
  it("flag off: the public view leaves out the held match's board; the dashboard keeps it", async () => {
    await setRelease(rrId, false);
    expect(await dwzRounds(rrId, players.RA1)).toEqual([2]);
    expect(await dwzRounds(rrId, players.RA1, { publicView: true })).toEqual([2]);
    expect(await dwzRounds(rrId, players.RA1, { publicView: false })).toEqual([1, 2]);
  });

  it("flag on: the public view shows it", async () => {
    expect(await dwzRounds(rrId, players.RA1)).toEqual([1, 2]);
  });

  it("approved: shown with the flag off too", async () => {
    await setRelease(rrId, false);
    await db.teamPairing.update({ where: { id: heldMatchId }, data: { reportStatus: "APPROVED" } });
    expect(await dwzRounds(rrId, players.RA1)).toEqual([1, 2]);
  });

  it("no extra query without an awaiting report: a non-league tournament reads the tournament row once, the public view as the dashboard", async () => {
    const spy = vi.spyOn(db.tournament, "findUnique");
    await loadPlayerDwzHistory(openId, players.OA1, { publicView: false });
    const dashboard = spy.mock.calls.length;
    spy.mockClear();
    await loadPlayerDwzHistory(openId, players.OA1, { publicView: true });
    expect(spy.mock.calls.length).toBe(dashboard);
    // The league division with an awaiting report reads its release flag once more.
    spy.mockClear();
    await loadPlayerDwzHistory(rrId, players.RA1, { publicView: true });
    expect(spy.mock.calls.length).toBe(dashboard + 1);
  });
});

describe("the public profile (aggregateTournaments, summarizePlayerActivity, loadProfileData)", () => {
  const key = "fide-R-A1";

  it("flag off: the held board is not counted publicly; the badge writer's view counts it", async () => {
    await setRelease(rrId, false);
    const [entry] = await aggregateTournaments(key);
    // Round 2 only: B1–A1 drawn.
    expect([entry.totalGames, entry.wins, entry.draws]).toEqual([1, 0, 1]);
    const [director] = await aggregateTournaments(key, { publicView: false });
    expect([director.totalGames, director.wins, director.draws]).toEqual([2, 1, 1]);

    const summary = await summarizePlayerActivity(key);
    expect([summary.games, summary.wins]).toEqual([1, 0]);

    const profile = await loadProfileData(key);
    expect(profile.games).toHaveLength(1);
  });

  it("flag on: counted publicly", async () => {
    const [entry] = await aggregateTournaments(key);
    expect([entry.totalGames, entry.wins, entry.draws]).toEqual([2, 1, 1]);
    const summary = await summarizePlayerActivity(key);
    expect([summary.games, summary.wins]).toEqual([2, 1]);
    expect((await loadProfileData(key)).games).toHaveLength(2);
  });

  it("a non-league profile: no tournament query, the same counts as the dashboard", async () => {
    const spy = vi.spyOn(db.tournament, "findUnique");
    const [entry] = await aggregateTournaments("fide-O-A1");
    // A1 won board 1.
    expect([entry.totalGames, entry.wins]).toEqual([1, 1]);
    expect(await aggregateTournaments("fide-O-A1", { publicView: false })).toEqual([entry]);
    expect((await summarizePlayerActivity("fide-O-A1")).games).toBe(1);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("the bracket ranking of a team knockout (public standings, kiosk, public crosstable's progress)", () => {
  const ranks = (entries: readonly { playerId: string; rank: number }[]) =>
    Object.fromEntries(entries.map((e) => [e.playerId, e.rank]));

  it("flag off: the held final has no winner on a public surface; the dashboard ranks it", async () => {
    await setRelease(koId, false);
    const publicKo = await calculateTeamKoStandings(koId, { publicView: true });
    expect(ranks(publicKo.entries)).toEqual({ [teams.KA]: 1, [teams.KB]: 1 });
    const dashboard = await calculateTeamKoStandings(koId);
    expect(ranks(dashboard.entries)).toEqual({ [teams.KA]: 1, [teams.KB]: 2 });

    const bracketRanks = await loadBracketRanks(koId, "KNOCKOUT_TEAM", { publicView: true });
    expect(Object.fromEntries(bracketRanks!)).toEqual({ [teams.KA]: 1, [teams.KB]: 1 });
  });

  it("flag on: the public ranking names the winner", async () => {
    const publicKo = await calculateTeamKoStandings(koId, { publicView: true });
    expect(ranks(publicKo.entries)).toEqual({ [teams.KA]: 1, [teams.KB]: 2 });
  });

  it("the stage engine: a public bracket stage with a held match is open and not decided; the dashboard's is decided", async () => {
    const tournament = await db.tournament.findUniqueOrThrow({ where: { id: koId } });
    const stage = await db.stage.findUniqueOrThrow({ where: { id: koStageId } });
    await setRelease(koId, false);
    const heldTournament = await db.tournament.findUniqueOrThrow({ where: { id: koId } });
    const publicStage = await loadStageStandings(heldTournament, stage, { publicView: true });
    if (publicStage.variant !== "bracket") throw new Error("bracket stage expected");
    expect(publicStage.decided).toBe(false);
    expect(publicStage.rows.map((r) => r.rank)).toEqual([1, 1]);

    const dashboardStage = await loadStageStandings(heldTournament, stage);
    if (dashboardStage.variant !== "bracket") throw new Error("bracket stage expected");
    expect(dashboardStage.decided).toBe(true);
    expect(Object.fromEntries(dashboardStage.rows.map((r) => [r.entrantId, r.rank]))).toEqual({ [teams.KA]: 1, [teams.KB]: 2 });

    // Flag on (the tournament row as read before): the public view is the dashboard's.
    const released = await loadStageStandings(tournament, stage, { publicView: true });
    if (released.variant !== "bracket") throw new Error("bracket stage expected");
    expect(released.decided).toBe(true);
  });

  it("the public knockout progress table: the held match is open, the ranks shared", async () => {
    await setRelease(koId, false);
    const publicTable = await loadKnockoutProgressTable(koId, "KNOCKOUT_TEAM", { publicView: true });
    expect(publicTable.rows.map((r) => r.rank)).toEqual([1, 1]);
    const dashboard = await loadKnockoutProgressTable(koId, "KNOCKOUT_TEAM");
    expect(Object.fromEntries(dashboard.rows.map((r) => [r.entrantId, r.rank]))).toEqual({ [teams.KA]: 1, [teams.KB]: 2 });
  });

  it("a DISPUTED report is held back the same way", async () => {
    await setRelease(koId, false);
    await db.teamPairing.update({ where: { id: koMatchId }, data: { reportStatus: "DISPUTED" } });
    const publicKo = await calculateTeamKoStandings(koId, { publicView: true });
    expect(ranks(publicKo.entries)).toEqual({ [teams.KA]: 1, [teams.KB]: 1 });
    await db.teamPairing.update({ where: { id: koMatchId }, data: { reportStatus: "CONFIRMED" } });
  });
});

describe("the public chrome's \"rounds played\" (loadChromeData)", () => {
  it("flag off: a completed round whose every match is held is not counted, as the public table drops it", async () => {
    await setRelease(rrId, false);
    expect((await loadChromeData("held-rr")).roundsPlayed).toBe(1);
    expect(await loadPublicRoundsPlayed(rrId)).toBe(1);
  });

  it("flag on: every completed round", async () => {
    expect((await loadChromeData("held-rr")).roundsPlayed).toBe(2);
  });

  it("a non-league tournament: the completed-round count, no round read for the release rule", async () => {
    const spy = vi.spyOn(db.round, "findMany");
    expect((await loadChromeData("held-open")).roundsPlayed).toBe(1);
    expect(spy).not.toHaveBeenCalled();
  });
});
