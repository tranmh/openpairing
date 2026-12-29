/**
 * Struck matches are never open (league WTO port, phase 5; SVW WTO § 8 (2)
 * S. 4: "werden die … Mannschaftskämpfe gestrichen und nicht gewertet").
 *
 * A team withdrawn with fewer than the division's threshold of its matches
 * regularly finished is *struck* (`loadStruckTeamIds`,
 * src/lib/tiebreak/struck-teams.ts — the one definition). Its matches count
 * for nobody and will never be played, so none of them may hold a round,
 * the tournament or the next Swiss round open. Every place that asks "is this
 * match open" takes the struck set and leaves those matches out:
 *
 * - the boards handed to the team round-status rules (`loadRoundBoardPairings`
 *   with `struck`, `countedBoardsOf`) and the open league matches
 *   (`countOpenLeagueMatches` with `struck`) — result entry, dispute,
 *   force-complete, report completion, fill-random, the team pairing editor;
 * - force-complete writes no result into a struck match;
 * - `isFinalTable`; the kiosk match day; the fixtures;
 * - the writes on such a match are refused (`struckMatchBlock`, MATCH_STRUCK,
 *   class ii: reinstate the team instead) — lineups, the captain's report,
 *   postponements, result entry.
 *
 * The struck set is read only when a withdrawn team takes part in what the
 * caller holds (`loadStruckTeamsOf`): a round without a withdrawn team — every
 * non-league tournament's usual case — reads nothing more. Struck does not
 * depend on the type: the strike rule itself applies to every team division
 * with a threshold (today's behaviour for a team Swiss); only the forfeit
 * write-out of § 8 (2) S. 6 is round robin only (`team-withdrawal.ts`).
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { loadStruckTeamIds } from "@/lib/tiebreak/struck-teams";

/** No struck team. */
export const NO_STRUCK: ReadonlySet<string> = new Set<string>();

/** A match (not a bye) of a struck team. */
export function isStruckMatch(
  match: { homeTeamId?: string; awayTeamId: string | null },
  struck: ReadonlySet<string>,
): boolean {
  if (struck.size === 0 || match.awayTeamId === null) return false;
  return struck.has(match.awayTeamId) || (match.homeTeamId !== undefined && struck.has(match.homeTeamId));
}

/** `isStruckMatch` negated as a Prisma `TeamPairingWhereInput` (byes stay in). */
export function notStruckMatchWhere(struck: ReadonlySet<string>): Prisma.TeamPairingWhereInput {
  if (struck.size === 0) return {};
  const ids = [...struck];
  return { NOT: { awayTeamId: { not: null }, OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }] } };
}

/** The boards of the matches that are not struck, flattened. */
export function countedBoardsOf<B>(
  teamPairings: readonly { homeTeamId: string; awayTeamId: string | null; boardPairings: readonly B[] }[],
  struck: ReadonlySet<string>,
): B[] {
  return teamPairings.filter((tp) => !isStruckMatch(tp, struck)).flatMap((tp) => [...tp.boardPairings]);
}

type TeamFlag = { active?: boolean | null; tournamentId?: string } | null | undefined;

/**
 * The struck teams, read only when one of `matches` has a withdrawn team
 * (`homeTeam` / `awayTeam` with `active` as the caller loaded them).
 * `tournamentId` is the division's.
 */
export async function loadStruckTeamsOf(
  client: Pick<Prisma.TransactionClient, "tournament" | "team" | "teamPairing">,
  tournamentId: string,
  matches: readonly { homeTeam?: TeamFlag; awayTeam?: TeamFlag }[],
): Promise<ReadonlySet<string>> {
  const withdrawn = matches.some((m) => m.homeTeam?.active === false || m.awayTeam?.active === false);
  if (!withdrawn) return NO_STRUCK;
  return loadStruckTeamIds(tournamentId, { client });
}

/**
 * The struck teams for a round the caller has not read with its teams: one
 * query for the round's withdrawn teams, the strike only when there is one.
 */
export async function loadStruckTeamsOfRound(
  client: Pick<Prisma.TransactionClient, "tournament" | "team" | "teamPairing">,
  roundId: string,
): Promise<ReadonlySet<string>> {
  const withdrawnMatch = await client.teamPairing.findFirst({
    where: { roundId, awayTeamId: { not: null }, OR: [{ homeTeam: { active: false } }, { awayTeam: { active: false } }] },
    select: { homeTeam: { select: { tournamentId: true } } },
  });
  if (!withdrawnMatch) return NO_STRUCK;
  return loadStruckTeamIds(withdrawnMatch.homeTeam.tournamentId, { client });
}

/**
 * The refusal of a write on a struck match (class ii; the director can
 * reinstate the team instead): lineups, the captain's report, postponements,
 * result entry. `match` names the two teams.
 */
export function struckMatchBlock(match: { home: string; away: string }): BlockInstance {
  return {
    code: "MATCH_STRUCK",
    error: { ns: "leagueApi", key: "matchStruck" },
    params: { home: match.home, away: match.away },
  };
}

/**
 * Whether a match of `teams` is struck: `null` when not, else the block.
 * Reads the strike only when one of the two teams is withdrawn.
 */
export async function struckMatchRefusal(
  client: Pick<Prisma.TransactionClient, "tournament" | "team" | "teamPairing">,
  tournamentId: string,
  match: {
    homeTeamId: string;
    awayTeamId: string | null;
    homeTeam: { name: string; active?: boolean | null };
    awayTeam: { name: string; active?: boolean | null } | null;
  },
): Promise<BlockInstance | null> {
  if (match.awayTeamId === null) return null;
  const struck = await loadStruckTeamsOf(client, tournamentId, [match]);
  if (!isStruckMatch(match, struck)) return null;
  return struckMatchBlock({ home: match.homeTeam.name, away: match.awayTeam?.name ?? "" });
}

/** A withdrawn team's § 8 (2) treatment as the team list shows it. */
export type WithdrawalBadge = "STRUCK" | "FORFEIT_REST";

/**
 * The team list's badge per withdrawn team (league WTO port, phase 5): its
 * matches struck (`loadStruckTeamIds`), or its unfinished matches scored lost
 * by forfeit (a match carrying `withdrawalForfeit`). Reads nothing when no
 * team is withdrawn (every tournament's usual case).
 */
export async function loadWithdrawalBadges(
  client: Pick<Prisma.TransactionClient, "tournament" | "team" | "teamPairing" | "round">,
  tournamentId: string,
  teams: readonly { id: string; active: boolean }[],
): Promise<Map<string, WithdrawalBadge>> {
  const badges = new Map<string, WithdrawalBadge>();
  const withdrawn = teams.filter((t) => !t.active).map((t) => t.id);
  if (withdrawn.length === 0) return badges;
  const [struck, forfeited] = await Promise.all([
    loadStruckTeamIds(tournamentId, { client: client as Prisma.TransactionClient }),
    client.teamPairing.findMany({
      where: { withdrawalForfeit: true, round: { tournamentId }, OR: [{ homeTeamId: { in: withdrawn } }, { awayTeamId: { in: withdrawn } }] },
      select: { homeTeamId: true, awayTeamId: true },
    }),
  ]);
  const rest = new Set(forfeited.flatMap((m) => [m.homeTeamId, m.awayTeamId]));
  for (const id of withdrawn) {
    if (struck.has(id)) badges.set(id, "STRUCK");
    else if (rest.has(id)) badges.set(id, "FORFEIT_REST");
  }
  return badges;
}
