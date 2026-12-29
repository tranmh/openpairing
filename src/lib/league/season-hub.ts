/**
 * The public Ligenplan of a league season (docs/plans/team-leagues.md,
 * Phase 6): the season's published divisions as a tree by level (the
 * division above, `parentDivisionId`), each with its leader, the rounds its
 * table counts, its next match day, and where its promoted / relegated
 * teams go (the division above / the divisions below).
 *
 * Pure: the read is `season-hub-load.ts`.
 */
import { childDivisions, ligenplanTree, type DivisionSummary, type LigenplanNode } from "./season";
import { effectiveMatchFacts, type MatchFactColumns, type RoundDay } from "./match-facts";
import { isMatchDecided, type DecidableBoard } from "./match-decided";
import type { DivisionTableWhere } from "./division-table-scope";

export interface HubDivision extends DivisionSummary {
  publicSlug: string | null;
  rounds: number;
  status: string;
  /** The table holds back unapproved captain results when false (Phase 5 review M1). */
  leagueReleaseResults?: boolean;
}

export interface HubDivisionSummary {
  id: string;
  name: string;
  /** The division's public address (slug, else id). */
  key: string;
  type: string;
  leagueLevel: number | null;
  /** The teams ranked first in the public table (shared rank: several); empty: no table yet, a cup, or the table is in groups / stages. */
  leaders: { teamId: string; name: string }[];
  /** Where the division's table lives (`division-table-scope.ts`, review M2). */
  tableWhere: DivisionTableWhere;
  roundsCounted: number;
  totalRounds: number;
  /** ISO date of the next undecided match from now; null: none dated. */
  nextMatchDay: string | null;
  /** Where its promoted teams go: the division above (`parentDivisionId`). */
  promotionTo: { id: string; name: string; key: string } | null;
  /** Where its relegated teams go: the divisions below it. */
  relegationTo: { id: string; name: string; key: string }[];
  promotionSlots: number | null;
  relegationSlots: number | null;
  status: string;
}

export interface HubMatchRow {
  tournamentId: string;
  roundNumber: number;
  roundStatus: string;
  awayTeamId: string | null;
  scheduledAt: Date | null;
  reportStatus?: string | null;
  boardPairings: readonly DecidableBoard[];
}

const NO_FACTS: MatchFactColumns = {
  scheduledAt: null,
  venueId: null,
  venueNumber: null,
  venueName: null,
  venueAddress: null,
  hostClubId: null,
  postponedFrom: null,
  clubRemark: null,
  directorRemark: null,
  factsChangedAt: null,
};
const NO_DAY: Omit<RoundDay, "roundNumber" | "dateTime"> = {
  isCentral: false,
  centralVenueId: null,
  centralVenueNumber: null,
  centralVenueName: null,
  centralVenueAddress: null,
  updatedAt: null,
};

/**
 * The next match day of each division: the earliest effective date
 * (`effectiveMatchFacts`: the match's own date, else its round's) at or after
 * `now` among the matches of two teams not decided yet.
 */
export function nextMatchDays(
  matches: readonly HubMatchRow[],
  roundDays: ReadonlyMap<string, ReadonlyMap<number, Date>>,
  now: Date,
): Map<string, Date> {
  const out = new Map<string, Date>();
  for (const m of matches) {
    if (m.awayTeamId === null || isMatchDecided(m, m.roundStatus)) continue;
    const dayAt = roundDays.get(m.tournamentId)?.get(m.roundNumber) ?? null;
    const at = effectiveMatchFacts(
      { ...NO_FACTS, scheduledAt: m.scheduledAt },
      dayAt ? { ...NO_DAY, roundNumber: m.roundNumber, dateTime: dayAt } : null,
      null,
    ).at;
    if (!at || at.getTime() < now.getTime()) continue;
    const cur = out.get(m.tournamentId);
    if (!cur || at.getTime() < cur.getTime()) out.set(m.tournamentId, at);
  }
  return out;
}

/** The Ligenplan tree of summaries (the order and nesting of `ligenplanTree`). */
export function seasonHubTree(
  divisions: readonly HubDivision[],
  facts: ReadonlyMap<string, { leaders: { teamId: string; name: string }[]; roundsCounted: number; tableWhere?: DivisionTableWhere }>,
  next: ReadonlyMap<string, Date>,
): LigenplanNode<HubDivisionSummary>[] {
  const key = (d: HubDivision) => d.publicSlug ?? d.id;
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const summary = (d: HubDivision): HubDivisionSummary => {
    const parent = d.parentDivisionId ? byId.get(d.parentDivisionId) : undefined;
    return {
      id: d.id,
      name: d.name,
      key: key(d),
      type: d.type,
      leagueLevel: d.leagueLevel,
      leaders: facts.get(d.id)?.leaders ?? [],
      tableWhere: facts.get(d.id)?.tableWhere ?? "division",
      roundsCounted: facts.get(d.id)?.roundsCounted ?? 0,
      totalRounds: d.rounds,
      nextMatchDay: next.get(d.id)?.toISOString() ?? null,
      promotionTo: parent && (d.promotionSlots ?? 0) > 0 ? { id: parent.id, name: parent.name, key: key(parent) } : null,
      relegationTo:
        (d.relegationSlots ?? 0) > 0 ? childDivisions(divisions, d.id).map((c) => ({ id: c.id, name: c.name, key: key(c) })) : [],
      promotionSlots: d.promotionSlots,
      relegationSlots: d.relegationSlots,
      status: d.status,
    };
  };
  const map = (node: LigenplanNode<HubDivision>): LigenplanNode<HubDivisionSummary> => ({
    division: summary(node.division),
    children: node.children.map(map),
  });
  return ligenplanTree(divisions).map(map);
}
