/**
 * Captain results a public surface holds back, beyond the tables and match
 * lists (team leagues, Phase 6 item 7; the rule is Phase 5 review M1,
 * `reportVisibility` in match-decided.ts): the per-player surfaces (the
 * public player page and its DWZ / Elo preview, the public profile, its
 * statistics and headline counts) and the bracket ranking of a team knockout.
 *
 * A match whose captain report awaits the director's approval (ENTERED,
 * CONFIRMED, DISPUTED), in a division that does not release results before
 * approval (`Tournament.leagueReleaseResults` false), is not shown to the
 * public: its boards are no games of the players, and in a bracket the match
 * has no winner yet. The dashboard (the director and the arbiters with read
 * access) always sees the entered results.
 *
 * Lazy, like the tables: the release flag is read only when a board or match
 * of the list awaits approval (`loadPublicResultView`), or not at all when
 * the caller already holds the tournament row. A tournament without a captain
 * report — every non-league one — makes no extra query and its output stays
 * the same.
 */
import { db } from "@/lib/db";
import { AWAITING_APPROVAL_STATUSES, reportAwaitsApproval, reportVisibility, type ResultView } from "./match-decided";
import { loadPublicResultView } from "./report-display-load";
import { hideHeldResults } from "./report-display";
import { heldBackByRule } from "./played-matches";

/** The report statuses awaiting the director's approval, as a Prisma filter value (defined in match-decided.ts). */
export { AWAITING_APPROVAL_STATUSES } from "./match-decided";

/** Whether a public view of a division with this release flag holds back a match of this report status. */
export function heldFromPublic(reportStatus: string | null | undefined, releaseResults: boolean | null | undefined): boolean {
  return reportVisibility(reportStatus, { publicView: true, releaseResults: releaseResults !== false }) === "held";
}

/** The boards `view` shows: a board of a held match is left out. Pure; the same array when nothing is held. */
export function withoutHeldBoards<B>(
  boards: readonly B[],
  statusOf: (board: B) => string | null | undefined,
  view: ResultView,
): readonly B[] {
  if (!boards.some((b) => reportVisibility(statusOf(b), view) === "held")) return boards;
  return boards.filter((b) => reportVisibility(statusOf(b), view) !== "held");
}

/**
 * The boards of one tournament a public per-player surface shows. Reads the
 * release flag only when a board's match awaits approval.
 */
export async function publicBoardsOf<B>(
  tournamentId: string,
  boards: readonly B[],
  statusOf: (board: B) => string | null | undefined,
  client: Pick<typeof db, "tournament"> = db,
): Promise<readonly B[]> {
  if (!boards.some((b) => reportAwaitsApproval(statusOf(b)))) return boards;
  const view = await loadPublicResultView(
    tournamentId,
    boards.map((b) => ({ reportStatus: statusOf(b) })),
    client,
  );
  return withoutHeldBoards(boards, statusOf, view);
}

/**
 * A Prisma `BoardPairingWhereInput` that leaves out the boards a public view
 * holds back in `tournamentIds` (divisions whose release flag is off): for
 * the COUNT queries of the profile headline (`summarizePlayerActivity`),
 * which have no rows to filter. Null when no tournament holds anything back
 * (the caller's query stays as it was).
 */
export function heldBoardsExclusion(tournamentIds: readonly string[]) {
  if (tournamentIds.length === 0) return null;
  return {
    NOT: {
      teamPairing: {
        awayTeamId: { not: null as null },
        reportStatus: { in: [...AWAITING_APPROVAL_STATUSES] },
        round: { tournamentId: { in: [...tournamentIds] } },
      },
    },
  };
}

/** A team match as a bracket reads it, with its report status. */
interface HoldableMatch {
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  reportStatus?: string | null;
  boardPairings?: readonly { result: string }[];
}

/**
 * The rounds of a team bracket as `view` sees them: a held match is open —
 * every board NOT_PLAYED, the score 0–0 (`hideHeldResults`) — so the bracket
 * ranking gives it no winner. A held match without board rows counts one
 * open board, so it never reads as a level match the arbiter has decided.
 * Pure; the same array when nothing is held.
 */
export function holdBackBracketMatches<R extends { teamPairings: readonly M[] }, M extends HoldableMatch>(
  rounds: readonly R[],
  view: ResultView,
): readonly R[] {
  const held = (m: M) => m.awayTeamId !== null && reportVisibility(m.reportStatus, view) === "held";
  if (!rounds.some((r) => r.teamPairings.some(held))) return rounds;
  return rounds.map((r) => {
    if (!r.teamPairings.some(held)) return r;
    const teamPairings = r.teamPairings.map((m) => {
      if (!held(m)) return m;
      const boards = m.boardPairings ?? [];
      return hideHeldResults({ ...m, boardPairings: boards.length > 0 ? boards : [{ result: "NOT_PLAYED" }] }) as M;
    });
    return { ...r, teamPairings } as R;
  });
}

/**
 * `holdBackBracketMatches` for a public surface of one tournament: reads the
 * release flag only when a match awaits approval.
 */
export async function loadPublicBracketMatches<R extends { teamPairings: readonly M[] }, M extends HoldableMatch>(
  tournamentId: string,
  rounds: readonly R[],
  client: Pick<typeof db, "tournament"> = db,
): Promise<readonly R[]> {
  const matches = rounds.flatMap((r) => r.teamPairings);
  if (!matches.some((m) => reportAwaitsApproval(m.reportStatus))) return rounds;
  return holdBackBracketMatches(rounds, await loadPublicResultView(tournamentId, matches, client));
}

/**
 * The public "rounds played" of a division that holds captain results back
 * (`leagueReleaseResults` off; the public chrome's meta strip): its COMPLETED
 * rounds without those whose every match is held — the public table drops
 * such a round too (`isTableRound`). Called only for such a division; every
 * other tournament counts its COMPLETED rounds as before.
 *
 * Decision (Phase 6 item 7): "rounds played" stays "rounds over". A league
 * round robin's table also counts the decided matches of a round not
 * completed (a postponed match keeps its round open for weeks); the chrome
 * does not count such a round as played — the standings header names the
 * table's round ("after round n") on its own.
 */
export async function loadPublicRoundsPlayed(
  tournamentId: string,
  client: Pick<typeof db, "round"> = db,
): Promise<number> {
  const rounds = await client.round.findMany({
    where: { tournamentId, status: "COMPLETED" },
    select: { teamPairings: { select: { awayTeamId: true, reportStatus: true } } },
  });
  const rule = { type: null, league: false, holdBackUnreleased: true } as const;
  return rounds.filter((r) => !(r.teamPairings.length > 0 && r.teamPairings.every((m) => heldBackByRule(rule, m)))).length;
}
