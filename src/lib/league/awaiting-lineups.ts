/**
 * The matches of a round that wait for their lineups (Phase 4 review finding
 * M1): the rule is `matchAwaitsLineups` (match-decided.ts), read here as a
 * query (`MATCH_AWAITING_LINEUPS_WHERE`). Callers ask only for a division in
 * league mode (`isLineupDivision`), so a tournament outside it reads nothing
 * more; the team round-status rules take the count, forcing a round complete
 * names the matches.
 */
import type { Prisma } from "@/generated/prisma/client";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import type { TeamRoundOpenMatches } from "@/lib/results/round-status";
import { MATCH_AWAITING_LINEUPS_WHERE, MATCH_AWAITING_REPORT_WHERE } from "./match-decided";
import { NO_STRUCK, notStruckMatchWhere } from "./struck-matches";

export interface AwaitingLineupMatch {
  id: string;
  home: string;
  away: string;
}

/** The round's matches without boards (league mode only — the caller checks), in match order. */
export async function loadMatchesAwaitingLineups(
  client: Pick<Prisma.TransactionClient, "teamPairing">,
  roundId: string,
  /** League WTO port, phase 5: a struck team's match waits for nothing. */
  struck: ReadonlySet<string> = NO_STRUCK,
): Promise<AwaitingLineupMatch[]> {
  const rows = await client.teamPairing.findMany({
    where: { roundId, ...MATCH_AWAITING_LINEUPS_WHERE, ...notStruckMatchWhere(struck) },
    orderBy: TEAM_MATCH_ORDER,
    select: { id: true, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, home: r.homeTeam.name, away: r.awayTeam?.name ?? "" }));
}

/**
 * The round's open league matches for the team round-status rules
 * (`TeamRoundOpenMatches`): waiting for their lineups, and (Phase 5 review
 * M1) waiting for the answer to a captain's entry or disputed
 * (`matchAwaitsReport`). Outside league mode: nothing, no query.
 */
export async function countOpenLeagueMatches(
  client: Pick<Prisma.TransactionClient, "teamPairing">,
  roundId: string,
  lineupDivision: boolean,
  /** League WTO port, phase 5: the struck teams — their matches are never open (struck-matches.ts). */
  struck: ReadonlySet<string> = NO_STRUCK,
): Promise<TeamRoundOpenMatches> {
  if (!lineupDivision) return { awaitingLineups: 0, awaitingReport: 0 };
  const notStruck = notStruckMatchWhere(struck);
  const awaitingLineups = await client.teamPairing.count({ where: { roundId, ...MATCH_AWAITING_LINEUPS_WHERE, ...notStruck } });
  const awaitingReport = await client.teamPairing.count({ where: { roundId, ...MATCH_AWAITING_REPORT_WHERE, ...notStruck } });
  return { awaitingLineups, awaitingReport };
}

/** "Home – Away, …": the matches as a block names them. */
export function awaitingMatchNames(matches: readonly AwaitingLineupMatch[]): string {
  return matches.map((m) => `${m.home} – ${m.away}`).join(", ");
}
