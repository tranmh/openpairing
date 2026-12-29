/**
 * The reads of a league match's lineups (docs/plans/team-leagues.md, Phase 4):
 * the division and its lineup rules, the match with its boards and date, both
 * teams' squads (`loadTeamSquad`: live on the server, the snapshot offline),
 * the stored lineups, and the cross-team facts of the people named
 * (`loadCrossTeamFacts`: their earlier appearances by club team, forfeits and
 * other matches the same league day — across the season's divisions on the
 * server, within the division on the offline binary).
 *
 * Reads only; the route calls `loadMatchLineupContext` with `tx` inside its
 * transaction (after the round lock) to decide on what is locked.
 */
import type { GameResult, Prisma } from "@/generated/prisma/client";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import { readLineupEntries, seatsOf, squadFactsOf, type LineupEntry } from "./lineup-entries";
import {
  lineupRuleSettings,
  spieltagKeys,
  type BoardOutcome,
  type CrossTeamFacts,
  type LineupRuleSettings,
  type MatchLineupInput,
  type SameDayConflict,
} from "./lineup-rules";
import type { TeamRankFacts } from "./team-lists";
import { readFindings, type LineupFinding } from "./lineup-findings";
import { MATCH_FACT_SELECT, resolveMatchFacts } from "./match-facts-load";
import { liveSeasonOf, loadTeamSquad, type SeasonSquadSettings, type TeamSquad } from "./squad-store";

type Client = Prisma.TransactionClient;

/** The division columns the lineups read (no extra query for a tournament not in league mode: callers check `leagueLineups` first). */
export const LINEUP_DIVISION_SELECT = {
  id: true,
  name: true,
  type: true,
  eventId: true,
  isTestCopy: true,
  boardCount: true,
  colorForHome: true,
  allBoardsSameColor: true,
  leagueLineups: true,
  leagueLineupRules: true,
  // League WTO port, phase 4: "ranghöher" by the division's level (§ 12 (3), § 15 (4) Satz 3).
  leagueLevel: true,
} as const satisfies Prisma.TournamentSelect;

export type LineupDivision = Prisma.TournamentGetPayload<{ select: typeof LINEUP_DIVISION_SELECT }>;

export { isLineupDivision } from "./lineup-mode";

const TEAM_SELECT = { id: true, name: true, leagueClubId: true, clubTeamNumber: true, squadSnapshot: true, active: true } as const;

export const LINEUP_MATCH_SELECT = {
  id: true,
  roundId: true,
  homeTeamId: true,
  awayTeamId: true,
  homeScore: true,
  awayScore: true,
  ...MATCH_FACT_SELECT,
  round: { select: { roundNumber: true, status: true, tournamentId: true, koTiebreakStage: true } },
  homeTeam: { select: TEAM_SELECT },
  awayTeam: { select: TEAM_SELECT },
  boardPairings: {
    select: { id: true, boardNumber: true, result: true, whitePlayerId: true, blackPlayerId: true, whiteIsHome: true, onlineGame: { select: { id: true } } },
    orderBy: { boardNumber: "asc" },
  },
  lineups: true,
} as const satisfies Prisma.TeamPairingSelect;

export type LineupMatch = Prisma.TeamPairingGetPayload<{ select: typeof LINEUP_MATCH_SELECT }>;

export interface StoredLineup {
  id: string;
  side: "home" | "away";
  entries: LineupEntry[];
  acceptedRules: string[];
  /**
   * Phase 5: the lineup rules a captain's lineup breaks and could not accept;
   * non-empty = the lineup waits for the director and builds no boards.
   */
  openBlocks: string[];
  /** League WTO port, phase 4: the rule findings stored on the lineup (`lineup-findings.ts`). */
  findings: LineupFinding[];
  submittedById: string | null;
  submittedAt: string;
}

export function storedLineupOf(row: LineupMatch["lineups"][number]): StoredLineup {
  return {
    id: row.id,
    side: row.side === "HOME" ? "home" : "away",
    entries: readLineupEntries(row.entries),
    acceptedRules: row.acceptedRules ?? [],
    openBlocks: row.openBlocks ?? [],
    findings: readFindings(row.findings),
    submittedById: row.submittedById,
    submittedAt: row.submittedAt.toISOString(),
  };
}

/** Which side lost each board by forfeit (boards with a result only). */
export function boardOutcomes(boards: readonly { boardNumber: number; result: GameResult; whiteIsHome: boolean | null; blackPlayerId: string | null }[]): Map<number, BoardOutcome> {
  const out = new Map<number, BoardOutcome>();
  for (const b of boards) {
    if (b.result === "NOT_PLAYED") continue;
    const whiteIsHome = b.whiteIsHome !== false;
    const whiteForfeit = b.result === "BLACK_WIN_FORFEIT" || b.result === "DOUBLE_FORFEIT";
    const blackForfeit = b.result === "WHITE_WIN_FORFEIT" || b.result === "DOUBLE_FORFEIT";
    out.set(b.boardNumber, {
      homeForfeit: whiteIsHome ? whiteForfeit : blackForfeit,
      awayForfeit: whiteIsHome ? blackForfeit : whiteForfeit,
    });
  }
  return out;
}

export interface MatchLineupContext {
  division: LineupDivision;
  match: LineupMatch;
  matchDate: Date | null;
  /** The match's first original date when it was postponed (§ 12 (4) Satz 3: that Spieltag counts too). */
  postponedFrom: Date | null;
  season: SeasonSquadSettings | null;
  squads: { home: TeamSquad; away: TeamSquad | null };
  lineups: { home: StoredLineup | null; away: StoredLineup | null };
  settings: LineupRuleSettings;
}

/** A match of the division with everything its lineups need; null when there is no such match. */
export async function loadMatchLineupContext(
  client: Client,
  division: LineupDivision,
  matchId: string,
): Promise<MatchLineupContext | null> {
  const match = await client.teamPairing.findFirst({ where: { id: matchId, round: { tournamentId: division.id } }, select: LINEUP_MATCH_SELECT });
  if (!match) return null;
  const facts = await resolveMatchFacts(
    division.id,
    [{ ...match, roundNumber: match.round.roundNumber, homeClubId: match.homeTeam.leagueClubId }],
    client,
  );
  const season = await liveSeasonOf(client, division);
  const [home, away] = await Promise.all([
    loadTeamSquad(client, division, match.homeTeam, season),
    match.awayTeam ? loadTeamSquad(client, division, match.awayTeam, season) : Promise.resolve(null),
  ]);
  const stored = match.lineups.map(storedLineupOf);
  // The season counts across divisions only where the squads are live (the
  // hosted server): the offline binary keeps no club links, so it reads the
  // snapshots and checks its own division (`crossTeamScope`).
  const liveSeason = home.source === "live" || away?.source === "live" ? season : null;
  return {
    division,
    match,
    matchDate: facts.get(match.id)?.at ?? null,
    postponedFrom: match.postponedFrom ?? null,
    season: liveSeason,
    squads: { home, away },
    lineups: { home: stored.find((l) => l.side === "home") ?? null, away: stored.find((l) => l.side === "away") ?? null },
    // The division's values (the season values moved into them in the WTO
    // port; `leagueLineupRules` travels with the division to the binary).
    settings: lineupRuleSettings(division.leagueLineupRules, division.boardCount),
  };
}

/** The rules' input of a match: its stored lineups (or a lineup about to be saved for one side). */
export function matchLineupInput(
  ctx: MatchLineupContext,
  override?: { side: "home" | "away"; entries: readonly LineupEntry[] },
): MatchLineupInput {
  const entriesOf = (side: "home" | "away") =>
    override?.side === side ? override.entries : (ctx.lineups[side]?.entries ?? null);
  const sideInput = (side: "home" | "away") => {
    const entries = entriesOf(side);
    const squad = ctx.squads[side];
    const team = side === "home" ? ctx.match.homeTeam : ctx.match.awayTeam;
    if (entries === null || !squad || !team) return null;
    return {
      side,
      teamNumber: team.clubTeamNumber,
      rank:
        team.leagueClubId && team.clubTeamNumber !== null
          ? { leagueClubId: team.leagueClubId, number: team.clubTeamNumber, tournamentId: ctx.division.id, leagueLevel: ctx.division.leagueLevel ?? null }
          : null,
      squad: squad.entries.map(squadFactsOf),
      seats: seatsOf(entries, squad.entries),
    };
  };
  return {
    boardCount: ctx.division.boardCount,
    matchDate: ctx.matchDate,
    home: sideInput("home"),
    away: sideInput("away"),
    outcomes: boardOutcomes(ctx.match.boardPairings),
  };
}

// ─── Cross-team facts ─────────────────────────────────────────────────────

const PLAYED_RESULTS: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN", "DRAW", "BLACK_WIN"]);
const LOST_BY_WHITE: ReadonlySet<GameResult> = new Set<GameResult>(["BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT"]);
const LOST_BY_BLACK: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN_FORFEIT", "DOUBLE_FORFEIT"]);

/** The divisions the cross-team facts read: the season's (server) or the division alone (offline, test copy). */
export async function crossTeamScope(
  client: Pick<Client, "tournament">,
  division: Pick<LineupDivision, "id" | "eventId" | "isTestCopy">,
  season: SeasonSquadSettings | null,
): Promise<{ scope: CrossTeamFacts["scope"]; tournamentIds: string[] }> {
  if (!season || !division.eventId) return { scope: "division", tournamentIds: [division.id] };
  const rows = await client.tournament.findMany({ where: { eventId: division.eventId, ...REAL_TOURNAMENT }, select: { id: true, type: true } });
  const ids = rows.filter((r) => isLeagueDivisionType(r.type)).map((r) => r.id);
  if (!ids.includes(division.id)) ids.push(division.id);
  return { scope: "season", tournamentIds: ids };
}

/**
 * The cross-team facts of `persons` (squad entry ids) for a match: from the
 * matches of `tournamentIds` other than `excludeMatchId`. "Earlier" = an
 * earlier effective date when both matches have one, otherwise a match that
 * has a result. An appearance = a board with a result the person did not
 * lose by forfeit; the club team number is the person's team in that
 * division. A nomination = another match's lineup naming the person (SVW WTO
 * § 12 (3) Satz 3: "Nominierung", the naming on the match report — with or
 * without a result; a lineup held with open blocks for the director is not
 * one yet), by the club team number of the lineup's side. Same day = another
 * match whose lineup names the person on the match's league day.
 */
export async function loadCrossTeamFacts(
  client: Client,
  input: CrossTeamMatchInput & { tournamentIds: readonly string[]; persons: readonly string[] },
): Promise<CrossTeamFacts> {
  const rows = await loadCrossTeamRows(client, { tournamentIds: input.tournamentIds, persons: input.persons });
  return crossTeamFactsOf(rows, input);
}

/** What the cross-team facts are computed from: read once, used for any number of matches (`crossTeamFactsOf`). */
export interface CrossTeamRows {
  persons: ReadonlySet<string>;
  /** Player id → its person (squad entry id) and club team number. */
  personOf: ReadonlyMap<string, { person: string; team: number | null }>;
  /** The persons' boards with a result, each with its match and date. */
  boards: readonly { matchId: string; result: GameResult; whitePlayerId: string | null; blackPlayerId: string | null; at: Date | null }[];
  /*
   * A board's forfeit counts for the club team the person's Player row plays
   * for in that division (`personOf.team`): SVW WTO § 14 (3) Satz 4 counts
   * "innerhalb einer Mannschaft".
   */
  /**
   * The season's lineups with their match date, the club team number of their
   * side's team and whether they are held for the director (open blocks).
   */
  lineups: readonly {
    matchId: string;
    entries: LineupEntry[];
    at: Date | null;
    postponedFrom?: Date | null;
    team: number | null;
    /** The side's team with its club and division (`compareTeamRankFacts`); null = not a club team. */
    rank?: TeamRankFacts | null;
    held: boolean;
  }[];
}

function rankOf(
  team: { clubTeamNumber: number | null; leagueClubId: string | null } | null,
  round: { tournamentId: string; tournament: { leagueLevel: number | null } },
): TeamRankFacts | null {
  if (!team || team.clubTeamNumber === null || !team.leagueClubId) return null;
  return { leagueClubId: team.leagueClubId, number: team.clubTeamNumber, tournamentId: round.tournamentId, leagueLevel: round.tournament.leagueLevel };
}

/** The rows of the cross-team facts of `persons` over the divisions `tournamentIds` (four queries at most). */
export async function loadCrossTeamRows(client: Client, input: { tournamentIds: readonly string[]; persons: readonly string[] }): Promise<CrossTeamRows> {
  const persons = new Set(input.persons.filter((p) => !p.startsWith("player:")));
  const empty: CrossTeamRows = { persons, personOf: new Map(), boards: [], lineups: [] };
  if (persons.size === 0 || input.tournamentIds.length === 0) return empty;
  const tournamentIds = [...input.tournamentIds];

  const players = await client.player.findMany({
    where: { tournamentId: { in: tournamentIds }, squadEntryId: { in: [...persons] } },
    select: { id: true, squadEntryId: true, teamMember: { select: { team: { select: { clubTeamNumber: true } } } } },
  });
  const personOf = new Map(players.map((p) => [p.id, { person: p.squadEntryId!, team: p.teamMember?.team.clubTeamNumber ?? null }]));
  const playerIds = [...personOf.keys()];

  const schedule = await client.roundSchedule.findMany({
    where: { tournamentId: { in: tournamentIds } },
    select: { tournamentId: true, roundNumber: true, dateTime: true },
  });
  const roundDate = new Map(schedule.map((s) => [`${s.tournamentId}:${s.roundNumber}`, s.dateTime]));
  const dateOf = (m: { scheduledAt: Date | null; round: { roundNumber: number; tournamentId: string } }): Date | null =>
    m.scheduledAt ?? roundDate.get(`${m.round.tournamentId}:${m.round.roundNumber}`) ?? null;

  const boards =
    playerIds.length === 0
      ? []
      : (
          await client.boardPairing.findMany({
            where: {
              OR: [{ whitePlayerId: { in: playerIds } }, { blackPlayerId: { in: playerIds } }],
              result: { not: "NOT_PLAYED" },
              // League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): a forfeit written
              // by a team's withdrawal is no player's forfeit (§ 14 (3)) and no appearance.
              NOT: { withdrawalForfeit: true, result: { in: ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"] } },
            },
            select: {
              teamPairingId: true,
              result: true,
              whitePlayerId: true,
              blackPlayerId: true,
              teamPairing: { select: { scheduledAt: true, round: { select: { roundNumber: true, tournamentId: true } } } },
            },
          })
        ).map((b) => ({ matchId: b.teamPairingId, result: b.result, whitePlayerId: b.whitePlayerId, blackPlayerId: b.blackPlayerId, at: dateOf(b.teamPairing) }));

  const lineups = (
    await client.matchLineup.findMany({
      where: { tournamentId: { in: tournamentIds } },
      select: {
        teamPairingId: true,
        side: true,
        entries: true,
        openBlocks: true,
        teamPairing: {
          select: {
            scheduledAt: true,
            postponedFrom: true,
            homeTeam: { select: { clubTeamNumber: true, leagueClubId: true } },
            awayTeam: { select: { clubTeamNumber: true, leagueClubId: true } },
            round: { select: { roundNumber: true, tournamentId: true, tournament: { select: { leagueLevel: true } } } },
          },
        },
      },
    })
  ).map((l) => ({
    matchId: l.teamPairingId,
    entries: readLineupEntries(l.entries),
    at: dateOf(l.teamPairing),
    postponedFrom: l.teamPairing.postponedFrom ?? null,
    team: (l.side === "HOME" ? l.teamPairing.homeTeam : l.teamPairing.awayTeam)?.clubTeamNumber ?? null,
    rank: rankOf(l.side === "HOME" ? l.teamPairing.homeTeam : l.teamPairing.awayTeam, l.teamPairing.round),
    held: l.openBlocks.length > 0,
  }));

  return { persons, personOf, boards, lineups };
}

/**
 * What the cross-team facts of one match need besides its id and date:
 * `postponedFrom` (its original date) and the division's `weekendIsOneDay`
 * (SVW WTO § 12 (4); absent = true, the WTO value).
 */
export interface CrossTeamMatchInput {
  scope: CrossTeamFacts["scope"];
  excludeMatchId: string | null;
  matchDate: Date | null;
  postponedFrom?: Date | null;
  weekendIsOneDay?: boolean;
  persons?: readonly string[];
}

/** The cross-team facts of one match from rows read once (pure). */
export function crossTeamFactsOf(rows: CrossTeamRows, input: CrossTeamMatchInput): CrossTeamFacts {
  const wanted = input.persons ? new Set(input.persons.filter((p) => rows.persons.has(p))) : rows.persons;
  const earlierForfeits = new Map<string, number>();
  const earlierForfeitsByTeam = new Map<string, Map<number, number>>();
  const appearances = new Map<string, Map<number, number>>();
  const nominations = new Map<string, Map<number, number>>();
  const sameDayMatches = new Map<string, number>();
  const sameDayByTeam = new Map<string, Map<number, number>>();
  const sameDayConflicts = new Map<string, SameDayConflict[]>();
  const nominationRanks = new Map<string, Map<number, TeamRankFacts>>();
  const at = input.matchDate?.getTime() ?? null;

  for (const b of rows.boards) {
    if (input.excludeMatchId !== null && b.matchId === input.excludeMatchId) continue;
    const other = b.at?.getTime() ?? null;
    if (at !== null && other !== null && other >= at) continue;
    for (const [playerId, lost] of [
      [b.whitePlayerId, LOST_BY_WHITE.has(b.result)],
      [b.blackPlayerId, LOST_BY_BLACK.has(b.result)],
    ] as const) {
      const who = playerId ? rows.personOf.get(playerId) : undefined;
      if (!who || !wanted.has(who.person)) continue;
      if (lost) {
        earlierForfeits.set(who.person, (earlierForfeits.get(who.person) ?? 0) + 1);
        if (who.team !== null) {
          const byTeam = earlierForfeitsByTeam.get(who.person) ?? new Map<number, number>();
          byTeam.set(who.team, (byTeam.get(who.team) ?? 0) + 1);
          earlierForfeitsByTeam.set(who.person, byTeam);
        }
      } else if (who.team !== null) {
        const byTeam = appearances.get(who.person) ?? new Map<number, number>();
        byTeam.set(who.team, (byTeam.get(who.team) ?? 0) + 1);
        appearances.set(who.person, byTeam);
      }
    }
  }

  for (const l of rows.lineups) {
    if (l.held || l.team === null) continue;
    if (input.excludeMatchId !== null && l.matchId === input.excludeMatchId) continue;
    const other = l.at?.getTime() ?? null;
    if (at !== null && other !== null && other >= at) continue;
    for (const e of l.entries) {
      if (!e.squadEntryId || !wanted.has(e.squadEntryId)) continue;
      const byTeam = nominations.get(e.squadEntryId) ?? new Map<number, number>();
      byTeam.set(l.team, (byTeam.get(l.team) ?? 0) + 1);
      nominations.set(e.squadEntryId, byTeam);
      if (l.rank) {
        const ranks = nominationRanks.get(e.squadEntryId) ?? new Map<number, TeamRankFacts>();
        ranks.set(l.team, l.rank);
        nominationRanks.set(e.squadEntryId, ranks);
      }
    }
  }

  // Who played a game at the board in which match (§ 15 (4) Satz 3: "in der
  // er tatsächlich gespielt hat"): a played result, not a forfeit.
  const playedIn = new Set<string>();
  for (const b of rows.boards) {
    if (!PLAYED_RESULTS.has(b.result)) continue;
    for (const playerId of [b.whitePlayerId, b.blackPlayerId]) {
      const who = playerId ? rows.personOf.get(playerId) : undefined;
      if (who) playedIn.add(`${who.person}|${b.matchId}`);
    }
  }

  // § 12 (4): one team per Spieltag — the weekend as one day (the checked
  // division's value), a postponed match on its original day too (either
  // match's). Two matches share a Spieltag when their key sets meet.
  const weekend = input.weekendIsOneDay !== false;
  const own = new Set(spieltagKeys(input.matchDate, input.postponedFrom ?? null, weekend));
  const ownDay = new Set(spieltagKeys(input.matchDate, null, weekend));
  if (own.size > 0) {
    for (const l of rows.lineups) {
      if (input.excludeMatchId !== null && l.matchId === input.excludeMatchId) continue;
      if (!spieltagKeys(l.at, l.postponedFrom ?? null, weekend).some((k) => own.has(k))) continue;
      // Shared only through an original day (a postponement, § 15 (3) Satz 4).
      const postponedOnly = !spieltagKeys(l.at, null, weekend).some((k) => ownDay.has(k));
      for (const e of l.entries) {
        if (e.squadEntryId && wanted.has(e.squadEntryId)) {
          if (l.team !== null) {
            const list = sameDayConflicts.get(e.squadEntryId) ?? [];
            list.push({ matchId: l.matchId, team: l.team, rank: l.rank ?? null, at: l.at, postponedOnly, playedThere: playedIn.has(`${e.squadEntryId}|${l.matchId}`) });
            sameDayConflicts.set(e.squadEntryId, list);
          }
          sameDayMatches.set(e.squadEntryId, (sameDayMatches.get(e.squadEntryId) ?? 0) + 1);
          if (l.team !== null) {
            const byTeam = sameDayByTeam.get(e.squadEntryId) ?? new Map<number, number>();
            byTeam.set(l.team, (byTeam.get(l.team) ?? 0) + 1);
            sameDayByTeam.set(e.squadEntryId, byTeam);
          }
        }
      }
    }
  }
  return {
    scope: input.scope,
    earlierForfeits,
    earlierForfeitsByTeam,
    appearances,
    nominations,
    sameDayMatches,
    sameDayByTeam,
    sameDayConflicts,
    nominationRanks,
  };
}

/** The cross-team facts of a match's lineups (both sides, or one about to be saved). */
export async function loadMatchCrossTeamFacts(client: Client, ctx: MatchLineupContext, input: MatchLineupInput): Promise<CrossTeamFacts> {
  const { scope, tournamentIds } = await crossTeamScope(client, ctx.division, ctx.season);
  const persons = [...(input.home?.seats ?? []), ...(input.away?.seats ?? [])].map((s) => s.person);
  return loadCrossTeamFacts(client, { scope, tournamentIds, ...crossTeamMatchOf(ctx), persons });
}

/** The cross-team input of a match context (its id, date, original date, the division's weekend rule). */
export function crossTeamMatchOf(ctx: MatchLineupContext): Omit<CrossTeamMatchInput, "scope" | "persons"> {
  return { excludeMatchId: ctx.match.id, matchDate: ctx.matchDate, postponedFrom: ctx.postponedFrom, weekendIsOneDay: ctx.settings.weekendIsOneDay };
}

/**
 * Appearance counts per squad entry over the season (the squad editor and
 * the lineup dialog): appearances by club team, forfeits, and nominations by
 * club team (§ 12 (2) / (3): a seat on a board with a result, forfeits
 * included). Every match counts (no "earlier than").
 */
export interface SeasonAppearances {
  byTeam: Record<number, number>;
  total: number;
  forfeits: number;
  nominationsByTeam: Record<number, number>;
}

export const NO_APPEARANCES: SeasonAppearances = { byTeam: {}, total: 0, forfeits: 0, nominationsByTeam: {} };

export async function loadSeasonAppearances(
  client: Client,
  scope: { scope: CrossTeamFacts["scope"]; tournamentIds: readonly string[] },
  entryIds: readonly string[],
): Promise<Map<string, SeasonAppearances>> {
  const facts = await loadCrossTeamFacts(client, { ...scope, excludeMatchId: null, matchDate: null, persons: entryIds });
  const out = new Map<string, SeasonAppearances>();
  for (const id of entryIds) {
    const byTeam = Object.fromEntries(facts.appearances.get(id) ?? []);
    out.set(id, {
      byTeam,
      total: Object.values(byTeam).reduce((a, b) => a + b, 0),
      forfeits: facts.earlierForfeits.get(id) ?? 0,
      nominationsByTeam: Object.fromEntries(facts.nominations.get(id) ?? []),
    });
  }
  return out;
}

// ─── Knockout tiebreak sub-rounds (review finding m3) ────────────────────

/** A seated member as the board builder reads it. */
export interface FieldedMember {
  playerId: string;
  boardNumber: number;
}

/**
 * The lineups the teams fielded in a classical knockout round, by bracket
 * slot and team — each staffed board's player on its lineup board (game 1 of
 * the slot; a multi-game match keeps one lineup per team). A tiebreak
 * sub-round of a division in league mode is seated with them (generation and
 * the team pairing editor).
 */
export async function loadFieldedLineups(
  client: Pick<Client, "matchLineup">,
  roundId: string,
): Promise<{ of: (slot: number, teamId: string) => FieldedMember[] }> {
  const rows = await client.matchLineup.findMany({
    where: { teamPairing: { roundId } },
    select: { side: true, entries: true, teamPairing: { select: { koBracketSlot: true, koMatchNumber: true, homeTeamId: true, awayTeamId: true } } },
  });
  const bySlotTeam = new Map<string, { game: number; members: FieldedMember[] }>();
  for (const r of rows) {
    const tp = r.teamPairing;
    const teamId = r.side === "HOME" ? tp.homeTeamId : tp.awayTeamId;
    if (teamId === null || tp.koBracketSlot === null) continue;
    const key = `${tp.koBracketSlot}:${teamId}`;
    const game = tp.koMatchNumber ?? 1;
    const prev = bySlotTeam.get(key);
    if (prev && prev.game <= game) continue;
    const members = readLineupEntries(r.entries)
      .filter((e) => e.playerId !== null)
      .map((e) => ({ playerId: e.playerId!, boardNumber: e.board }));
    bySlotTeam.set(key, { game, members });
  }
  return { of: (slot, teamId) => bySlotTeam.get(`${slot}:${teamId}`)?.members ?? [] };
}

/** The classical round a tiebreak sub-round's chain starts from (walked back through `koParentRoundNumber`). */
export async function chainHeadRoundId(
  client: Pick<Client, "round">,
  tournamentId: string,
  parentRoundNumber: number | null,
): Promise<string | null> {
  let cursor = parentRoundNumber;
  let id: string | null = null;
  for (let depth = 0; cursor !== null && depth < 8; depth++) {
    const r = await client.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId, roundNumber: cursor } },
      select: { id: true, koParentRoundNumber: true },
    });
    if (!r) return null;
    id = r.id;
    cursor = r.koParentRoundNumber;
  }
  return id;
}
