/**
 * Who the public sees of a lineup division's players (docs/plans/team-leagues.md,
 * Phase 6 review M1).
 *
 * In a lineup division (`isLineupDivision`) the Player and TeamMember rows of
 * a squad entry are written the moment ONE captain submits a lineup
 * (`materialiseSquadEntries`, lineup-apply.ts) — before the other side has
 * submitted, whatever `leagueReleaseLineups` says. A surface that lists a
 * tournament's Player rows or a team's members would publish that lineup
 * early. The rule, one definition for every public surface:
 *
 * - **A match's names** are public once its boards exist (both lineups are
 *   in) and then per the division's `leagueReleaseLineups`: on — at once;
 *   off — once a result of the match is public (a held captain result is
 *   not: `reportVisibility`). `matchLineupsPublic`; the match card, the
 *   public pairings page and JSON, the kiosk pairings and the bracket ask it.
 * - **A player** of a lineup division is public once he sits on a board of a
 *   match whose names are public (`loadLineupPlayerVisibility`). Never from
 *   `team.members` or the squad list: in a lineup division the roster is the
 *   club's squad list, a registration, not public (the Phase 6 decision for
 *   the team page). The players tab, `players.json` / `tournament.json`, the
 *   player page and `player.json`, the team page and its JSON, the push
 *   targets and the public profile ask it.
 *
 * Outside a lineup division everything is public as before, and nothing
 * more is read (the callers pass the tournament row they hold).
 */
import { db } from "@/lib/db";
import { isLineupDivision } from "./lineup-mode";
import { reportVisibility } from "./match-decided";
import { matchLineupsPublic } from "./report-display";

export { matchLineupsPublic };

/** The division columns the rule reads. */
export interface LineupDivisionRow {
  id: string;
  type: string;
  leagueLineups?: boolean | null;
  leagueReleaseLineups?: boolean | null;
  leagueReleaseResults?: boolean | null;
}

/** The public players of the lineup divisions read; `isPublic` answers true for any other tournament. */
export interface LineupPlayerVisibility {
  /** Whether the public may see this Player row of this tournament. */
  isPublic(tournamentId: string, playerId: string): boolean;
  /** The lineup divisions among those asked (the others: everything public). */
  lineupDivisions: ReadonlySet<string>;
}

const ALL_PUBLIC: LineupPlayerVisibility = { isPublic: () => true, lineupDivisions: new Set() };

/**
 * The public players of `divisions` (rows the caller holds). No query unless
 * one of them is a lineup division; then one read of their matches' boards.
 */
export async function loadLineupPlayerVisibility(
  divisions: readonly LineupDivisionRow[],
  client: Pick<typeof db, "teamPairing"> = db,
): Promise<LineupPlayerVisibility> {
  const lineup = divisions.filter((d) => isLineupDivision(d));
  if (lineup.length === 0) return ALL_PUBLIC;
  const byId = new Map(lineup.map((d) => [d.id, d]));
  const matches = await client.teamPairing.findMany({
    where: { round: { tournamentId: { in: [...byId.keys()] } }, boardPairings: { some: {} } },
    select: {
      awayTeamId: true,
      reportStatus: true,
      round: { select: { tournamentId: true } },
      boardPairings: { select: { whitePlayerId: true, blackPlayerId: true, result: true } },
    },
  });
  const visible = new Map<string, Set<string>>();
  for (const d of lineup) visible.set(d.id, new Set());
  for (const m of matches) {
    const d = byId.get(m.round.tournamentId)!;
    const held =
      m.awayTeamId !== null &&
      reportVisibility(m.reportStatus, { publicView: true, releaseResults: d.leagueReleaseResults !== false }) === "held";
    if (!matchLineupsPublic({ lineupDivision: true, releaseLineups: d.leagueReleaseLineups === true, boards: m.boardPairings, held })) continue;
    const set = visible.get(d.id)!;
    for (const b of m.boardPairings) {
      set.add(b.whitePlayerId);
      if (b.blackPlayerId) set.add(b.blackPlayerId);
    }
  }
  return {
    isPublic: (tournamentId, playerId) => {
      const set = visible.get(tournamentId);
      return !set || set.has(playerId);
    },
    lineupDivisions: new Set(byId.keys()),
  };
}

/** `loadLineupPlayerVisibility` for one tournament row. */
export function loadPublicPlayersOf(t: LineupDivisionRow, client: Pick<typeof db, "teamPairing"> = db): Promise<LineupPlayerVisibility> {
  return loadLineupPlayerVisibility([t], client);
}

/** Board names of one match for a public list: null names when the match's lineup is not public. */
export function lineupNamesPublicFor(
  division: LineupDivisionRow,
  match: { awayTeamId: string | null; boardPairings: readonly { result: string }[] },
  held: boolean,
): boolean {
  return matchLineupsPublic({
    lineupDivision: isLineupDivision(division),
    releaseLineups: division.leagueReleaseLineups === true,
    boards: match.boardPairings,
    held: match.awayTeamId !== null && held,
  });
}
