/**
 * Team leagues, Phase 3 review findings 2 / 3 / 4 / 13 / 23: every table
 * surface of a league round-robin division reads its rounds through one
 * loader and agrees — on a real Prisma client over PGlite (the offline
 * profile's client, every migration applied, a throwaway data directory).
 *
 * One division of a league season, four teams, three rounds: round 1 is
 * still IN_PROGRESS — A–B played, C–D postponed (open, no result) — and
 * rounds 2 and 3 are played and COMPLETED. The table's rounds, the dashboard
 * standings, the public / Excel standings (the score loader), the report
 * round picker, the progress table (its cells add up to its totals), the
 * kiosk standings snapshot and the team crosstable all count round 1's
 * played match and leave the open one out. (Finding 4, the open match as no
 * requested bye in a manual-mode table's tiebreaks, is pinned in
 * src/lib/tiebreak/__tests__/team-calculator-standings.test.ts.)
 *
 * The same tournament outside a league season reads COMPLETED rounds only
 * (the pin of the non-league behaviour).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-tables-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { calculateTeamStandings } = await import("@/lib/tiebreak/team-calculator");
const { loadScoreStandings } = await import("@/lib/standings/score-standings");
const { loadCompletedRounds, loadReportRoundNumbers } = await import("@/lib/stages/completed-rounds");
const { loadTeamProgressTable } = await import("@/lib/reports/progress-data");
const { getStandingsSnapshot } = await import("@/lib/kiosk/standings-snapshot");
const { loadTeamCrosstableRounds } = await import("@/lib/reports/crosstable-rounds");
const { loadIsFinalTable } = await import("@/lib/league/final-table");
const { getPairingsSnapshot } = await import("@/lib/kiosk/pairings-snapshot");
const { getLatestResultsSnapshot } = await import("@/lib/kiosk/latest-results-snapshot");
const { getCrosstableSnapshot } = await import("@/lib/kiosk/crosstable-snapshot");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

type Result = "WHITE_WIN" | "BLACK_WIN" | "DRAW" | "NOT_PLAYED";

let tournamentId = "";
let eventId = "";
const team: Record<string, { id: string; players: string[] }> = {};

async function match(roundId: string, matchNumber: number, home: string, away: string, results: [Result, Result]) {
  const tp = await db.teamPairing.create({
    data: { roundId, matchNumber, homeTeamId: team[home].id, awayTeamId: team[away].id },
  });
  // Board 1: home has White; board 2: away has White (alternating colours).
  const points = { home: 0, away: 0 };
  for (const [i, result] of results.entries()) {
    const homeWhite = i === 0;
    const white = homeWhite ? team[home].players[i] : team[away].players[i];
    const black = homeWhite ? team[away].players[i] : team[home].players[i];
    await db.boardPairing.create({ data: { teamPairingId: tp.id, boardNumber: i + 1, whitePlayerId: white, blackPlayerId: black, result } });
    const w = result === "WHITE_WIN" ? 1 : result === "DRAW" ? 0.5 : 0;
    const b = result === "BLACK_WIN" ? 1 : result === "DRAW" ? 0.5 : 0;
    if (result === "NOT_PLAYED") continue;
    points.home += homeWhite ? w : b;
    points.away += homeWhite ? b : w;
  }
  const played = results.every((r) => r !== "NOT_PLAYED");
  await db.teamPairing.update({
    where: { id: tp.id },
    data: played ? { homeScore: points.home, awayScore: points.away } : {},
  });
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "director@league.test", name: "Director", role: "ARBITER" } });
  const event = await db.event.create({
    data: { name: "League 2026/27", publicSlug: "league-2026", createdById: owner.id, kind: "LEAGUE_SEASON" },
  });
  eventId = event.id;
  const t = await db.tournament.create({
    data: {
      name: "Division A",
      publicSlug: "division-a",
      type: "RR_TEAM",
      rounds: 3,
      boardCount: 2,
      createdById: owner.id,
      eventId,
      status: "IN_PROGRESS",
      visibility: "PUBLISHED",
    },
  });
  tournamentId = t.id;
  let rank = 0;
  for (const name of ["A", "B", "C", "D"]) {
    const tm = await db.team.create({ data: { tournamentId, name: `Team ${name}`, startingRank: ++rank } });
    const players: string[] = [];
    for (const board of [1, 2]) {
      const p = await db.player.create({ data: { tournamentId, name: `${name}${board}`, startingRank: rank * 10 + board } });
      await db.teamMember.create({ data: { teamId: tm.id, playerId: p.id, boardNumber: board } });
      players.push(p.id);
    }
    team[name] = { id: tm.id, players };
  }
  const round = (roundNumber: number, status: "IN_PROGRESS" | "COMPLETED") =>
    db.round.create({ data: { tournamentId, roundNumber, status } });
  const r1 = await round(1, "IN_PROGRESS");
  await match(r1.id, 1, "A", "B", ["WHITE_WIN", "BLACK_WIN"]); // A 2–0
  await match(r1.id, 2, "C", "D", ["NOT_PLAYED", "NOT_PLAYED"]); // postponed, open
  const r2 = await round(2, "COMPLETED");
  await match(r2.id, 1, "A", "C", ["DRAW", "DRAW"]); // 1–1
  await match(r2.id, 2, "B", "D", ["WHITE_WIN", "BLACK_WIN"]); // B 2–0
  const r3 = await round(3, "COMPLETED");
  await match(r3.id, 1, "A", "D", ["WHITE_WIN", "BLACK_WIN"]); // A 2–0
  await match(r3.id, 2, "B", "C", ["BLACK_WIN", "WHITE_WIN"]); // C 2–0
}, 120_000);

/** A table as `teamId → [match points, game points]`. */
const byTeam = (rows: readonly { teamId: string; matchPoints: number; gamePoints: number }[]) =>
  Object.fromEntries(rows.map((r) => [r.teamId, [r.matchPoints, r.gamePoints]]));

describe("a league round-robin division with a postponed match in round 1 and rounds 2–3 played", () => {
  it("the table's rounds: round 1 (a decided match) and the completed rounds — one loader for every surface", async () => {
    const rounds = (await loadCompletedRounds(tournamentId, undefined, db, { type: "RR_TEAM" })).map((r) => r.roundNumber);
    expect(rounds).toEqual([1, 2, 3]);
    const tournament = await db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: { type: true, event: { select: { kind: true } }, roundsList: { select: { roundNumber: true, status: true } } },
    });
    expect(await loadReportRoundNumbers(tournamentId, tournament, tournament.roundsList)).toEqual(rounds);
  });

  it("dashboard standings = public / Excel standings = progress totals = kiosk rows", async () => {
    const dashboard = await calculateTeamStandings(tournamentId);
    const expected = {
      [team.A.id]: [5, 5], // A beat B (round 1, played), drew C, beat D
      [team.B.id]: [2, 2],
      [team.C.id]: [3, 3],
      [team.D.id]: [0, 0], // its postponed match against C is not in the table yet
    };
    expect(byTeam(dashboard.rows)).toEqual(expected);

    const score = await loadScoreStandings(tournamentId, true);
    expect(byTeam(score.rows)).toEqual(expected);
    expect(score.rows.map((r) => r.teamId)).toEqual(dashboard.rows.map((r) => r.teamId));

    const progress = await loadTeamProgressTable(tournamentId);
    expect(byTeam(progress.rows)).toEqual(expected);
    for (const row of progress.rows) {
      // The cells add up to the totals (finding 2: round 1's played match is a cell).
      const last = row.cells.at(-1)!;
      expect([last.cumulativeMatchPoints, last.cumulativeGamePoints]).toEqual(expected[row.teamId]);
      expect(row.cells.map((c) => c.roundNumber)).toEqual([1, 2, 3]);
    }

    const kiosk = await getStandingsSnapshot(tournamentId);
    expect(kiosk.variant).toBe("team");
    if (kiosk.variant !== "team") return;
    expect(kiosk.round).toBe(3);
    expect(byTeam(kiosk.rows)).toEqual(expected);
  });

  it("the team crosstable reads round 1's played match and leaves the open one out", async () => {
    const rounds = await loadTeamCrosstableRounds(tournamentId, { type: "RR_TEAM" });
    const round1 = rounds.find((r) => r.roundNumber === 1)!;
    expect(round1.teamPairings.map((tp) => [tp.homeTeamId, tp.awayTeamId])).toEqual([[team.A.id, team.B.id]]);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });

  it("not the final table while a match is open", async () => {
    expect(await loadIsFinalTable(tournamentId, { type: "RR_TEAM", rounds: 3, event: { kind: "LEAGUE_SEASON" } })).toBe(false);
  });

  it("outside a league season the same tournament reads COMPLETED rounds only (non-league pin)", async () => {
    await db.tournament.update({ where: { id: tournamentId }, data: { eventId: null } });
    try {
      expect((await loadCompletedRounds(tournamentId, undefined, db, { type: "RR_TEAM" })).map((r) => r.roundNumber)).toEqual([2, 3]);
      const dashboard = await calculateTeamStandings(tournamentId);
      // Round 1 is not counted at all: A has its draw and its win of round 3.
      expect(byTeam(dashboard.rows)[team.A.id]).toEqual([3, 3]);
      const kiosk = await getStandingsSnapshot(tournamentId);
      expect(kiosk.variant === "team" ? kiosk.round : null).toBe(3);
      expect(kiosk.variant === "team" ? byTeam(kiosk.rows)[team.A.id] : null).toEqual([3, 3]);
    } finally {
      await db.tournament.update({ where: { id: tournamentId }, data: { eventId } });
    }
  });
});

/**
 * Phase 5 review M1 / M6: a reported match in each report status, read by
 * the dashboard (every entered result, unconfirmed ones marked) and by the
 * public surfaces (`publicView`) with the division's release flag on (shown,
 * marked) and off (held back: not shown, not counted). Round 1's A–B (a
 * round not completed) and round 2's A–C (a completed round: a CONFIRMED
 * report completes its round) carry the status in turn.
 */
describe("Phase 5 review M1: a captain's report awaiting approval on every table surface", () => {
  const STATUSES = ["OPEN", "ENTERED", "CONFIRMED", "DISPUTED", "APPROVED"] as const;
  const full = () => ({
    [team.A.id]: [5, 5],
    [team.B.id]: [2, 2],
    [team.C.id]: [3, 3],
    [team.D.id]: [0, 0],
  });
  async function matchId(roundNumber: number, home: string) {
    const tp = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId, roundNumber }, homeTeamId: team[home].id } });
    return tp.id;
  }
  async function setStatus(id: string, reportStatus: (typeof STATUSES)[number]) {
    await db.teamPairing.update({ where: { id }, data: { reportStatus } });
  }
  async function setRelease(on: boolean) {
    await db.tournament.update({ where: { id: tournamentId }, data: { leagueReleaseResults: on } });
  }
  afterEach(async () => {
    await db.teamPairing.updateMany({ where: { round: { tournamentId } }, data: { reportStatus: "OPEN" } });
    await setRelease(true);
  });

  /** The rounds of the public crosstable, as its page loads them: held back when its standings held back. */
  async function publicCrosstableRounds() {
    const standings = await loadScoreStandings(tournamentId, true, undefined, undefined, { publicView: true });
    return loadTeamCrosstableRounds(tournamentId, { type: "RR_TEAM", holdBackUnreleased: (standings.reportCounts?.held ?? 0) > 0 });
  }

  /** Standings of every surface: [dashboard, public score loader, public progress, kiosk]. */
  async function tables() {
    const dashboard = byTeam((await calculateTeamStandings(tournamentId)).rows);
    const publicScore = byTeam((await loadScoreStandings(tournamentId, true, undefined, undefined, { publicView: true })).rows);
    const publicProgress = await loadTeamProgressTable(tournamentId, { publicView: true });
    for (const row of publicProgress.rows) {
      const last = row.cells.at(-1);
      // The cells still add up to the totals.
      if (last) expect([last.cumulativeMatchPoints, last.cumulativeGamePoints]).toEqual([row.matchPoints, row.gamePoints]);
    }
    const kiosk = await getStandingsSnapshot(tournamentId);
    if (kiosk.variant !== "team") throw new Error("team snapshot expected");
    return { dashboard, publicScore, publicProgress: byTeam(publicProgress.rows), kiosk: byTeam(kiosk.rows), kioskNotes: kiosk.notes ?? [] };
  }

  for (const status of STATUSES) {
    const awaits = status === "ENTERED" || status === "CONFIRMED" || status === "DISPUTED";
    it(`round 1's A–B ${status}: dashboard counts it; public counts it with the flag on, ${awaits ? "holds it back" : "counts it"} with the flag off`, async () => {
      const ab = await matchId(1, "A");
      await setStatus(ab, status);

      await setRelease(true);
      let t = await tables();
      expect(t.dashboard).toEqual(full());
      expect(t.publicScore).toEqual(full());
      expect(t.publicProgress).toEqual(full());
      expect(t.kiosk).toEqual(full());
      expect(t.kioskNotes.some((n) => n.key === "unconfirmed")).toBe(awaits);
      const marked = await getPairingsSnapshot(tournamentId, 1);
      if (marked.variant !== "team") throw new Error("team snapshot expected");
      const row = marked.teamPairings.find((tp) => tp.id === ab)!;
      expect(row.report ?? null).toBe(awaits ? "unconfirmed" : null);
      expect([row.homeScore, row.awayScore]).toEqual([2, 0]);

      await setRelease(false);
      t = await tables();
      const held = { ...full(), [team.A.id]: [3, 3] }; // A's win over B (round 1) held back; B had nothing from it
      expect(t.dashboard).toEqual(full());
      expect(t.publicScore).toEqual(awaits ? held : full());
      expect(t.publicProgress).toEqual(awaits ? held : full());
      expect(t.kiosk).toEqual(awaits ? held : full());
      expect(t.kioskNotes.some((n) => n.key === "heldBack")).toBe(awaits);
      const hidden = await getPairingsSnapshot(tournamentId, 1);
      if (hidden.variant !== "team") throw new Error("team snapshot expected");
      const hrow = hidden.teamPairings.find((tp) => tp.id === ab)!;
      expect(hrow.report ?? null).toBe(awaits ? "held" : null);
      expect([hrow.homeScore, hrow.awayScore]).toEqual(awaits ? [0, 0] : [2, 0]);
      expect(hrow.boards.map((b) => b.result)).toEqual(awaits ? ["NOT_PLAYED", "NOT_PLAYED"] : ["WHITE_WIN", "BLACK_WIN"]);
      const ticker = await getLatestResultsSnapshot(tournamentId);
      expect(ticker.entries.some((e) => e.pairingId === ab)).toBe(!awaits);
      const crosstable = await publicCrosstableRounds();
      const r1 = crosstable.find((r) => r.roundNumber === 1);
      expect(r1?.teamPairings.some((tp) => tp.homeTeamId === team.A.id) ?? false).toBe(!awaits);
      // The dashboard's crosstable keeps it.
      const dashCross = await loadTeamCrosstableRounds(tournamentId, { type: "RR_TEAM" });
      expect(dashCross.find((r) => r.roundNumber === 1)!.teamPairings.some((tp) => tp.homeTeamId === team.A.id)).toBe(true);
    });
  }

  it("a CONFIRMED report in a COMPLETED round (round 2's A–C) is held back from the public too, with the flag off", async () => {
    const ac = await matchId(2, "A");
    await setStatus(ac, "CONFIRMED");
    await setRelease(false);
    const t = await tables();
    expect(t.dashboard).toEqual(full());
    // A–C was a 1–1 draw: A and C lose their draw point and board points.
    const held = { ...full(), [team.A.id]: [4, 4], [team.C.id]: [2, 2] };
    expect(t.publicScore).toEqual(held);
    expect(t.publicProgress).toEqual(held);
    expect(t.kiosk).toEqual(held);
    const kioskCross = await getCrosstableSnapshot(tournamentId);
    if (kioskCross.variant !== "team") throw new Error("team crosstable expected");
    // The kiosk matrix: A's row has no cell against C, its totals the held-back ones.
    const rowA = kioskCross.rows.find((r) => r.teamId === team.A.id)!;
    const colC = kioskCross.rows.findIndex((r) => r.teamId === team.C.id);
    expect(rowA.cells[colC]?.results ?? []).toEqual([]);
    expect([rowA.matchPoints, rowA.gamePoints]).toEqual([4, 4]);
    const crosstable = await publicCrosstableRounds();
    expect(crosstable.find((r) => r.roundNumber === 2)!.teamPairings.some((tp) => tp.homeTeamId === team.A.id)).toBe(false);
  });

  it("the dashboard table notes name the unconfirmed results; the public note with the flag off names those held back", async () => {
    await setStatus(await matchId(1, "A"), "ENTERED");
    const dashboard = await calculateTeamStandings(tournamentId);
    expect(dashboard.reportCounts).toEqual({ unconfirmed: 1, held: 0 });
    await setRelease(false);
    const pub = await calculateTeamStandings(tournamentId, undefined, undefined, { publicView: true });
    expect(pub.reportCounts).toEqual({ unconfirmed: 0, held: 1 });
    const dashboard2 = await calculateTeamStandings(tournamentId);
    expect(dashboard2.reportCounts).toEqual({ unconfirmed: 1, held: 0 });
  });
});

/**
 * Phase 6: the public league pages — the division page's table, the team
 * page's place, the division statistics, the match card and the season
 * hub's leader — read through the same loaders and agree with the public
 * standings in every report status, with the release flag on and off.
 */
describe("Phase 6: the public league pages agree with the public table in every report status", () => {
  const STATUSES = ["OPEN", "ENTERED", "CONFIRMED", "DISPUTED", "APPROVED"] as const;
  async function abId() {
    const tp = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId, roundNumber: 1 }, homeTeamId: team.A.id } });
    return tp.id;
  }
  afterEach(async () => {
    await db.teamPairing.updateMany({ where: { round: { tournamentId } }, data: { reportStatus: "OPEN" } });
    await db.tournament.update({ where: { id: tournamentId }, data: { leagueReleaseResults: true } });
  });

  for (const status of STATUSES) {
    for (const release of [true, false]) {
      const awaits = status === "ENTERED" || status === "CONFIRMED" || status === "DISPUTED";
      const held = awaits && !release;
      it(`A–B ${status}, release ${release ? "on" : "off"}: division table, team place, statistics, match card and hub agree`, async () => {
        const { loadPublicLeagueDivision, loadDivisionTable } = await import("@/lib/league/public-division-load");
        const { loadPublicTeamPage } = await import("@/lib/league/public-team-load");
        const { loadLeagueStatsInput } = await import("@/lib/league/player-stats-load");
        const { divisionStatsView } = await import("@/lib/league/player-stats-view");
        const { loadPublicMatchCard } = await import("@/lib/league/match-card-load");
        const { loadSeasonHub } = await import("@/lib/league/season-hub-load");
        const ab = await abId();
        await db.teamPairing.update({ where: { id: ab }, data: { reportStatus: status } });
        await db.tournament.update({ where: { id: tournamentId }, data: { leagueReleaseResults: release } });

        const publicScore = await loadScoreStandings(tournamentId, true, undefined, undefined, { publicView: true });
        const division = (await loadPublicLeagueDivision(tournamentId))!;
        expect(division).not.toBeNull();
        const table = await loadDivisionTable(division);
        expect(byTeam(table.rows)).toEqual(byTeam(publicScore.rows));
        expect(table.rows.map((r) => r.teamId)).toEqual(publicScore.rows.map((r) => r.teamId));
        expect(byTeam(table.rows)[team.A.id]).toEqual(held ? [3, 3] : [5, 5]);

        const page = (await loadPublicTeamPage(division, team.A.id))!;
        expect([page.place?.matchPoints, page.place?.gamePoints]).toEqual(byTeam(publicScore.rows)[team.A.id]);
        // A's squad: board points summed = A's board points of the public table (no forfeit, no bye here).
        const squadPoints = page.squad.reduce((s, p) => s + (p.stats?.points ?? 0), 0);
        expect(squadPoints).toBe(byTeam(publicScore.rows)[team.A.id][1]);

        const stats = divisionStatsView(await loadLeagueStatsInput([tournamentId]), tournamentId);
        const totalBoardPoints = publicScore.rows.reduce((s, r) => s + r.gamePoints, 0);
        expect(stats.topScorers.reduce((s, l) => s + l.points, 0)).toBe(totalBoardPoints);

        const card = (await loadPublicMatchCard(division, ab))!;
        expect(card.report).toBe(awaits ? (release ? "unconfirmed" : "held") : null);
        expect([card.homeScore, card.awayScore]).toEqual(held ? [null, null] : [2, 0]);
        expect(card.boards.every((b) => b.result === null)).toBe(held);

        const hub = await loadSeasonHub(eventId);
        const leader = hub.flatMap((n) => [n.division]).find((d) => d.id === tournamentId)!;
        expect(leader.leaders.map((l) => l.teamId)).toEqual(publicScore.rows.filter((r) => r.rank === 1).map((r) => r.teamId));
        expect(leader.roundsCounted).toBe((await loadCompletedRounds(tournamentId, undefined, db, { type: "RR_TEAM", publicView: true })).length);
      });
    }
  }
});
