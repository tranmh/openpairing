/**
 * What a squad write is judged against (league WTO port, phases 2 + 3):
 * the season's club teams with their divisions' squad rules and rounds, the
 * season's entries, and the pure decisions built on them — the team-list
 * violations a write adds (`team-lists.ts`), the change window / deadline of
 * the divisions it touches (`squad-window.ts`), and § 12 (2) Satz 4 (no
 * moving a player within a team's list or into another team once the
 * division has started).
 *
 * Reads take the transaction of the write (after `lockClubSquad`), so the
 * decision is made on what is locked. Lib only: the routes answer.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import { clubTeamDisplayName } from "./clubs";
import { loadSeasonAppearances } from "./lineup-load";
import { squadDeadlineBlock } from "./squad-apply";
import { readDivisionSquadRules, type DivisionSquadRules } from "./squad-rules";
import type { SeasonSquadSettings } from "./squad-store";
import {
  entryTeams,
  newSquadViolations,
  seasonTeamIndex,
  squadListBlocks,
  squadListViolations,
  teamListOf,
  type SeasonTeam,
  type TeamListEntry,
  type TeamRef,
} from "./team-lists";
import { divisionStarted, squadChangeWindow, windowParams, type DivisionRounds, type SquadWindowClosed } from "./squad-window";

type Tx = Prisma.TransactionClient;

export const TEAM_LIST_ENTRY_SELECT = {
  id: true,
  leagueClubId: true,
  rank: true,
  name: true,
  teamNumber: true,
  reserveTeamNumber: true,
  reserveRank: true,
  isGuest: true,
  status: true,
  birthDate: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  dwzIndex: true,
  email: true,
  ratingNational: true,
  ratingInternational: true,
} as const satisfies Prisma.SquadEntrySelect;

export interface SquadDivision extends DivisionRounds {
  id: string;
  name: string;
  rules: DivisionSquadRules;
  started: boolean;
}

export interface SquadRuleContext {
  teams: SeasonTeam[];
  divisions: Map<string, SquadDivision>;
  entries: TeamListEntry[];
  seasonEndYear: number | null;
  clubNames: Map<string, string>;
}

/** The calendar year a season ends in: its last day, else (a season from August on) the year after its first. */
export function seasonEndYearOf(e: { dateFrom: Date | null; dateTo: Date | null }): number | null {
  if (e.dateTo) return e.dateTo.getUTCFullYear();
  if (e.dateFrom) return e.dateFrom.getUTCMonth() >= 6 ? e.dateFrom.getUTCFullYear() + 1 : e.dateFrom.getUTCFullYear();
  return null;
}

/** The season's club teams, divisions and entries (four reads and the club names). */
export async function loadSquadRuleContext(tx: Tx, eventId: string): Promise<SquadRuleContext> {
  const event = await tx.event.findUnique({ where: { id: eventId }, select: { dateFrom: true, dateTo: true } });
  const divisionRows = (
    await tx.tournament.findMany({
      where: { eventId, ...REAL_TOURNAMENT },
      select: {
        id: true,
        name: true,
        type: true,
        rounds: true,
        leagueLevel: true,
        boardCount: true,
        leagueSquadRules: true,
        roundsList: { select: { roundNumber: true, status: true } },
        roundSchedules: { select: { roundNumber: true, dateTime: true } },
      },
    })
  ).filter((d) => isLeagueDivisionType(d.type));
  const divisions = new Map<string, SquadDivision>(
    divisionRows.map((d) => [
      d.id,
      {
        id: d.id,
        name: d.name,
        rules: readDivisionSquadRules(d.leagueSquadRules),
        totalRounds: d.rounds,
        rounds: d.roundsList,
        schedule: d.roundSchedules,
        started: divisionStarted(d.roundsList),
      },
    ]),
  );
  const teamRows = divisionRows.length
    ? await tx.team.findMany({
        where: { tournamentId: { in: divisionRows.map((d) => d.id) }, leagueClubId: { not: null }, clubTeamNumber: { not: null } },
        select: { id: true, name: true, tournamentId: true, leagueClubId: true, secondLeagueClubId: true, clubTeamNumber: true },
      })
    : [];
  const byId = new Map(divisionRows.map((d) => [d.id, d]));
  const teams: SeasonTeam[] = teamRows.map((t) => {
    const d = byId.get(t.tournamentId)!;
    return {
      teamId: t.id,
      name: t.name,
      leagueClubId: t.leagueClubId!,
      secondLeagueClubId: t.secondLeagueClubId,
      clubTeamNumber: t.clubTeamNumber!,
      tournamentId: t.tournamentId,
      divisionName: d.name,
      leagueLevel: d.leagueLevel,
      boardCount: d.boardCount,
      rules: divisions.get(d.id)!.rules,
    };
  });
  const entries = await tx.squadEntry.findMany({ where: { eventId }, select: TEAM_LIST_ENTRY_SELECT });
  const clubIds = [...new Set([...entries.map((e) => e.leagueClubId), ...teams.map((t) => t.leagueClubId)])];
  const clubs = clubIds.length ? await tx.leagueClub.findMany({ where: { id: { in: clubIds } }, select: { id: true, name: true, shortName: true } }) : [];
  return {
    teams,
    divisions,
    entries,
    seasonEndYear: event ? seasonEndYearOf(event) : null,
    clubNames: new Map(clubs.map((c) => [c.id, c.shortName || c.name])),
  };
}

/** A team's name: the season's team, else "Club II". */
export function teamRefLabel(ctx: Pick<SquadRuleContext, "teams" | "clubNames">, ref: TeamRef): string {
  const team = seasonTeamIndex(ctx.teams).get(`${ref.leagueClubId}:${ref.number}`);
  return team?.name ?? clubTeamDisplayName({ name: ctx.clubNames.get(ref.leagueClubId) ?? "?", shortName: null }, ref.number);
}

/**
 * How the blocks name teams: the director every team; a club admin the
 * teams of their club by name and the other clubs' teams only by count
 * (final review: a club admin learns nothing about other clubs' lists).
 */
export function teamsLabeller(ctx: SquadRuleContext, viewerClubId: string | null, otherCount: (n: number) => string): (refs: TeamRef[]) => string {
  return (refs) => {
    const own = refs.filter((r) => viewerClubId === null || r.leagueClubId === viewerClubId).map((r) => teamRefLabel(ctx, r));
    const others = refs.length - own.length;
    return [...own, ...(others > 0 ? [otherCount(others)] : [])].join(", ");
  };
}

/** The class-i blocks of the team-list violations a write adds (before → after). */
export function squadWriteBlocks(
  ctx: SquadRuleContext,
  after: readonly TeamListEntry[],
  scope: { clubIds: ReadonlySet<string>; entryIds: ReadonlySet<string> },
  label: (refs: TeamRef[]) => string,
): BlockInstance[] {
  const base = { teams: ctx.teams, seasonEndYear: ctx.seasonEndYear, ...scope };
  const added = newSquadViolations(squadListViolations({ ...base, entries: ctx.entries }), squadListViolations({ ...base, entries: after }));
  return squadListBlocks(added, label);
}

/** The divisions the teams of some entries play in (each once). */
export function divisionsOfEntries(ctx: SquadRuleContext, entries: readonly Pick<TeamListEntry, "leagueClubId" | "teamNumber" | "reserveTeamNumber">[]): SquadDivision[] {
  const index = seasonTeamIndex(ctx.teams);
  const out = new Map<string, SquadDivision>();
  for (const e of entries) {
    for (const { ref } of entryTeams(e)) {
      const team = index.get(`${ref.leagueClubId}:${ref.number}`);
      const d = team ? ctx.divisions.get(team.tournamentId) : undefined;
      if (d) out.set(d.id, d);
    }
  }
  return [...out.values()];
}

export interface SquadTiming {
  /** A division touched by the write has started: the change is a late entry (§ 12 (2)). */
  started: boolean;
  /** Before round 1: the season deadline has passed (SQUAD_AFTER_DEADLINE). */
  deadline: BlockInstance | null;
  /** From round 1: the first division whose window is closed for the club side. */
  closed: { division: string; reason: SquadWindowClosed } | null;
  /** Some started division requires the director's approval of a change (`lateApproval`). */
  lateApproval: boolean;
}

/**
 * The timing of a change to entries on the teams of `divisions`: before
 * round 1 the season's squad deadline, from round 1 the window of each
 * started division (see squad-window.ts). No division touched (an entry on
 * no team list) = the season deadline only.
 */
export function squadTiming(divisions: readonly SquadDivision[], season: Pick<SeasonSquadSettings, "squadDeadline">, now: Date, name: string): SquadTiming {
  const started = divisions.filter((d) => d.started);
  if (started.length === 0) return { started: false, deadline: squadDeadlineBlock(season, now, name), closed: null, lateApproval: false };
  let closed: SquadTiming["closed"] = null;
  for (const d of started) {
    const w = squadChangeWindow(d.rules.changeWindow, d, now);
    if (!w.open) {
      closed = { division: d.name, reason: w.reason };
      break;
    }
  }
  return { started: true, deadline: null, closed, lateApproval: started.some((d) => d.rules.lateApproval) };
}

/** SQUAD_WINDOW_CLOSED (class i, the director's; a club admin gets the plain 409 `squadWindowClosed`). */
export function windowClosedBlock(closed: NonNullable<SquadTiming["closed"]>, name: string): BlockInstance {
  const params = { ...windowParams(closed.reason, closed.division), name };
  return { code: "SQUAD_WINDOW_CLOSED", error: { ns: "leagueApi", key: "squadWindowClosed", params }, params };
}

/**
 * § 12 (2) Satz 4 ("Die Ummeldung eines Spielers innerhalb einer Mannschaft
 * oder in eine andere Mannschaft ist nicht statthaft") and Satz 3 (a player
 * is struck from a team only if never nominated for it this season), for
 * the teams of started divisions: an entry that leaves such a team's list
 * while it stays on the club's list (moved to another team, or struck after
 * a nomination for that team), or two entries of such a list whose order
 * changes. A late entry may go anywhere in the order (Satz 5): a new entry
 * is no move. Returns the names of the players moved (empty = none).
 */
export function movedAfterStart(
  ctx: SquadRuleContext,
  after: readonly TeamListEntry[],
  nominations: (entryId: string, teamNumber: number) => number,
): string[] {
  const startedTeams = ctx.teams.filter((t) => ctx.divisions.get(t.tournamentId)?.started);
  const afterById = new Map(after.map((e) => [e.id, e]));
  const moved = new Set<string>();
  for (const team of startedTeams) {
    const ref = { leagueClubId: team.leagueClubId, number: team.clubTeamNumber };
    const before = teamListOf(ctx.entries, ref);
    const now = teamListOf(after, ref);
    const nowIds = new Set(now.map((e) => e.id));
    for (const e of before) {
      const still = afterById.get(e.id);
      if (!still || nowIds.has(e.id) || still.status === "REJECTED") continue;
      const toAnotherTeam = entryTeams(still).some(({ ref: r }) => !entryTeams(e).some(({ ref: o }) => o.number === r.number));
      if (toAnotherTeam || nominations(e.id, ref.number) > 0) moved.add(e.name);
    }
    const kept = before.filter((e) => nowIds.has(e.id)).map((e) => e.id);
    const keptNow = now.filter((e) => kept.includes(e.id)).map((e) => e.id);
    keptNow.forEach((id, i) => {
      if (kept[i] !== id) moved.add(afterById.get(id)!.name);
    });
  }
  return [...moved];
}

/** SQUAD_MOVE_AFTER_START (class i). */
export function movedAfterStartBlock(names: readonly string[]): BlockInstance {
  const params = { name: names.join(", ") };
  return { code: "SQUAD_MOVE_AFTER_START", error: { ns: "leagueApi", key: "squadRule.SQUAD_MOVE_AFTER_START", params }, params };
}

// ─── One squad write, judged ───────────────────────────────────────────────

export interface SquadWriteJudgement {
  /** The plain refusal of a club admin's write outside the window (409 `squadWindowClosed`). */
  refusal: { key: "squadWindowClosed"; params: Record<string, string | number> } | null;
  /** The explained blocks in the order they are answered: timing, moves, the team lists. */
  blocks: BlockInstance[];
  timing: SquadTiming;
}

/**
 * Judge a squad write (create, change, reorder, delete, a decision): `after`
 * is the season's entries as the write leaves them, `written` the entries
 * whose person is judged, `name` the player the timing blocks name.
 * - `timing: false`: no deadline / window (a director's decision, a change of
 *   display facts only); `"clubAdmin"`: only for a club admin (the director
 *   is bound to neither the deadline nor the window then); `true`: for both
 *   (a new entry). The window is the director's block SQUAD_WINDOW_CLOSED,
 *   a club admin's plain refusal; under DIRECTOR_ONLY the director passes.
 * - § 12 (2) Satz 4 moves and the team-list rules are judged for everyone.
 */
export async function judgeSquadWrite(
  tx: Tx,
  ctx: SquadRuleContext,
  input: {
    eventId: string;
    via: "director" | "clubAdmin";
    after: readonly TeamListEntry[];
    written: readonly string[];
    clubId: string;
    season: Pick<SeasonSquadSettings, "squadDeadline">;
    now: Date;
    name: string;
    timing: boolean | "clubAdmin";
    label: (refs: TeamRef[]) => string;
  },
): Promise<SquadWriteJudgement> {
  // The divisions of the teams the written entries are on, before and after.
  const divisions = divisionsOfEntries(ctx, [...ctx.entries, ...input.after].filter((e) => input.written.includes(e.id)));
  const timing = squadTiming(divisions, input.season, input.now, input.name);
  const applies = input.timing === true || (input.timing === "clubAdmin" && input.via === "clubAdmin");
  const blocks: BlockInstance[] = [];
  if (applies) {
    if (timing.closed) {
      const directorPasses = input.via === "director" && timing.closed.reason.code === "DIRECTOR_ONLY";
      if (input.via === "clubAdmin") {
        return { refusal: { key: "squadWindowClosed", params: { ...windowParams(timing.closed.reason, timing.closed.division), name: input.name } }, blocks: [], timing };
      }
      if (!directorPasses) blocks.push(windowClosedBlock(timing.closed, input.name));
    }
    if (timing.deadline) blocks.push(timing.deadline);
  }
  if (ctx.teams.some((t) => t.leagueClubId === input.clubId && ctx.divisions.get(t.tournamentId)?.started)) {
    const club = ctx.entries.filter((e) => e.leagueClubId === input.clubId).map((e) => e.id);
    const appearances = await loadSeasonAppearances(tx, { scope: "season", tournamentIds: [...ctx.divisions.keys()] }, club);
    const moved = movedAfterStart(ctx, input.after, (id, n) => appearances.get(id)?.nominationsByTeam[n] ?? 0);
    if (moved.length > 0) blocks.push(movedAfterStartBlock(moved));
  }
  blocks.push(...squadWriteBlocks(ctx, input.after, { clubIds: new Set([input.clubId]), entryIds: new Set(input.written) }, input.label));
  return { refusal: null, blocks, timing };
}

/** The status a club admin's change leaves: PENDING, or approved at once when a started division waives the approval (`lateApproval` false). */
export function clubSideStatus(timing: SquadTiming): "PENDING" | "APPROVED" {
  return timing.started && !timing.lateApproval ? "APPROVED" : "PENDING";
}

/** The next free reserve place of a team (after its numbered reserves). */
export function nextReserveRank(entries: readonly TeamListEntry[], ref: TeamRef, excludeId?: string): number {
  const ranks = entries
    .filter((e) => e.id !== excludeId && e.leagueClubId === ref.leagueClubId && e.reserveTeamNumber === ref.number && e.reserveRank !== null)
    .map((e) => e.reserveRank!);
  return ranks.length > 0 ? Math.max(...ranks) + 1 : 1;
}
