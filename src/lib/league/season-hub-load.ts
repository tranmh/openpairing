/**
 * The reads of the public season pages (docs/plans/team-leagues.md,
 * Phase 6): the Ligenplan (`season-hub.ts`), the season's and a club's
 * player statistics, and a club's teams and venues. Only the season's
 * PUBLISHED divisions (`PUBLISHED_TOURNAMENT_WHERE`: never a draft or a test copy) are read.
 *
 * Query counts (pinned in `__tests__/public-pages.pglite.test.ts`):
 * - Ligenplan (review m3: batched across divisions): a fixed number of
 *   queries for the season whatever its size — the divisions, their open
 *   matches, their round days, where each table lives
 *   (`loadDivisionTableWhere`), the rounds of every division (the rounds each
 *   table counts, `tableRoundsOf`) — plus, per division with one table and a
 *   counted round, its public table (`loadScoreStandings`, the one table
 *   loader, which knows tiebreaks, deductions and the release rule); those
 *   run concurrently, a few at a time, not one division after another.
 *   Nothing is read per team or per player.
 * - Statistics: `loadLeagueStatsInput` — 2 queries for every division at
 *   once, whatever the teams and players (plus the rosters / struck teams
 *   only where needed).
 */
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { TEAM_TYPES } from "@/lib/tournament-types";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { TABLE_ROUND_SELECT, roundsAwaitApproval, tableRoundsOf } from "@/lib/stages/completed-rounds";
import { tableRoundStatuses, tableRuleOf } from "./played-matches";
import { loadDivisionTableWhere, type DivisionTableWhere } from "./division-table-scope";
import { nextMatchDays, seasonHubTree, type HubDivision, type HubDivisionSummary } from "./season-hub";
import type { LigenplanNode } from "./season";
import { loadLeagueStatsInput, type LeagueStatsInput } from "./player-stats-load";
import type { Fixture } from "./fixtures";

/** A season by its web address or id, when it is a league season with a published division. */
export async function loadPublicSeason(slugOrId: string) {
  return db.event.findFirst({
    where: { OR: [{ publicSlug: slugOrId }, { id: slugOrId }], kind: "LEAGUE_SEASON", tournaments: { some: PUBLISHED_TOURNAMENT_WHERE } },
    select: { id: true, name: true, publicSlug: true, seasonLabel: true },
  });
}

/** The season's published divisions (team types, no test copy). */
export async function loadPublicDivisions(eventId: string): Promise<HubDivision[]> {
  return db.tournament.findMany({
    where: { eventId, type: { in: [...TEAM_TYPES] }, ...PUBLISHED_TOURNAMENT_WHERE },
    select: {
      id: true,
      name: true,
      type: true,
      publicSlug: true,
      rounds: true,
      status: true,
      leagueLevel: true,
      promotionSlots: true,
      relegationSlots: true,
      parentDivisionId: true,
      playoffDivisionId: true,
      leagueReleaseResults: true,
    },
  });
}

/** Runs `fn` over `items`, at most `limit` at a time (the per-division table reads of the league plan). */
async function mapConcurrent<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** How many division tables the league plan reads at once. */
const HUB_TABLE_CONCURRENCY = 4;

/** The public Ligenplan of a season (see the module comment for its queries). */
export async function loadSeasonHub(eventId: string, now = new Date()): Promise<LigenplanNode<HubDivisionSummary>[]> {
  const divisions = await loadPublicDivisions(eventId);
  if (divisions.length === 0) return [];
  const ids = divisions.map((d) => d.id);
  const [matches, days] = await Promise.all([
    db.teamPairing.findMany({
      where: { round: { tournamentId: { in: ids }, status: { not: "COMPLETED" } }, awayTeamId: { not: null } },
      select: {
        awayTeamId: true,
        scheduledAt: true,
        reportStatus: true,
        round: { select: { tournamentId: true, roundNumber: true, status: true } },
        boardPairings: { select: { result: true, blackPlayerId: true } },
      },
    }),
    db.roundSchedule.findMany({ where: { tournamentId: { in: ids } }, select: { tournamentId: true, roundNumber: true, dateTime: true } }),
  ]);
  const roundDays = new Map<string, Map<number, Date>>();
  for (const d of days) roundDays.set(d.tournamentId, (roundDays.get(d.tournamentId) ?? new Map()).set(d.roundNumber, d.dateTime));
  const next = nextMatchDays(
    matches.map((m) => ({
      tournamentId: m.round.tournamentId,
      roundNumber: m.round.roundNumber,
      roundStatus: m.round.status,
      awayTeamId: m.awayTeamId,
      scheduledAt: m.scheduledAt,
      reportStatus: m.reportStatus,
      boardPairings: m.boardPairings,
    })),
    roundDays,
    now,
  );
  // Where each table lives (review M2): a place and a leader only for a division with one table.
  const where = await loadDivisionTableWhere(divisions);
  // The rounds every division's public table counts, in one read (review m3; the rule of `loadCompletedRounds`).
  const roundRows = await db.round.findMany({
    where: { tournamentId: { in: ids }, status: { in: tableRoundStatuses(true) } },
    orderBy: [{ tournamentId: "asc" }, { roundNumber: "asc" }],
    select: { tournamentId: true, ...TABLE_ROUND_SELECT },
  });
  const counted = new Map<string, number>();
  for (const d of divisions) {
    let rule = tableRuleOf({ type: d.type, event: { kind: "LEAGUE_SEASON" } });
    const own = roundRows.filter((r) => r.tournamentId === d.id && (rule.league || r.status === "COMPLETED"));
    if (rule.league && d.leagueReleaseResults === false && roundsAwaitApproval(own)) rule = { ...rule, holdBackUnreleased: true };
    counted.set(d.id, tableRoundsOf(rule, own).length);
  }
  const withTable = divisions.filter((d) => where.get(d.id) === "division" && (counted.get(d.id) ?? 0) > 0);
  const leaders = new Map(
    await mapConcurrent(withTable, HUB_TABLE_CONCURRENCY, async (d) => {
      const table = await loadScoreStandings(d.id, true, undefined, undefined, { publicView: true });
      return [d.id, table.rows.filter((r) => r.rank === 1 && !r.withdrawn).map((r) => ({ teamId: r.teamId, name: r.name }))] as const;
    }),
  );
  const facts = new Map<string, { leaders: { teamId: string; name: string }[]; roundsCounted: number; tableWhere: DivisionTableWhere }>();
  for (const d of divisions) {
    facts.set(d.id, { leaders: leaders.get(d.id) ?? [], roundsCounted: counted.get(d.id) ?? 0, tableWhere: where.get(d.id) ?? "division" });
  }
  return seasonHubTree(divisions, facts, next);
}

/** The statistics input of a season's published divisions (one read for all). */
export async function loadSeasonStatsInput(eventId: string): Promise<LeagueStatsInput> {
  const divisions = await loadPublicDivisions(eventId);
  return loadLeagueStatsInput(divisions.map((d) => d.id));
}

/**
 * The statistics input of one club in a season (review m3): only the
 * divisions its teams play in, and only its teams' matches — not every board
 * of the season. `teams`: the club's teams there (`loadPublicSeasonClub`).
 */
export async function loadClubStatsInput(teams: readonly { id: string; tournament: { id: string } }[]): Promise<LeagueStatsInput> {
  return loadLeagueStatsInput([...new Set(teams.map((t) => t.tournament.id))], { teamIds: teams.map((t) => t.id) });
}

/** A club's website as the public pages link it: http / https only, else none. */
export function publicWebsite(website: string | null): string | null {
  return website && /^https?:\/\//i.test(website) ? website : null;
}

/**
 * A club of a season (fielding a team in a published division) with its
 * teams there and its venues. Venues (review m5): only those a public
 * fixture of this season takes place at (`fixtures`: the club's public
 * fixtures of the season, their effective venue — `effectiveMatchFacts`) —
 * a club's other addresses (an old hall, a private fallback) stay the club's
 * data. `LeagueClub` is organizer-wide, not per season. Never contact data,
 * the internal venue note or the ZPS code; the website http / https only.
 */
export async function loadPublicSeasonClub(eventId: string, clubId: string, fixtures: readonly Pick<Fixture, "facts">[]) {
  const club = await db.leagueClub.findFirst({
    where: { id: clubId, teams: { some: { tournament: { eventId, ...PUBLISHED_TOURNAMENT_WHERE } } } },
    select: {
      id: true,
      name: true,
      shortName: true,
      website: true,
      // The venues as the match facts show them: number, name, address, city (no internal notes).
      venues: { orderBy: { number: "asc" }, select: { id: true, number: true, name: true, address: true, city: true } },
      teams: {
        where: { tournament: { eventId, type: { in: [...TEAM_TYPES] }, ...PUBLISHED_TOURNAMENT_WHERE } },
        orderBy: [{ clubTeamNumber: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          active: true,
          clubTeamNumber: true,
          tournament: { select: { id: true, name: true, publicSlug: true, leagueLevel: true } },
        },
      },
    },
  });
  if (!club) return null;
  const used = new Set(fixtures.map((f) => f.facts.venueId).filter((id): id is string => id !== null));
  return { ...club, website: publicWebsite(club.website), venues: club.venues.filter((v) => used.has(v.id)) };
}
