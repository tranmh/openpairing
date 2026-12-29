/**
 * The kiosk's (and the public JSON's) application of the match report marks
 * (team leagues, Phase 5 review M1 / m19, `matchResultMarks`): a match whose
 * captain result a division does not release before approval is shown open
 * (`hideHeldResults`), one awaiting approval otherwise is marked
 * "unconfirmed", an official score is marked.
 */
import { hideHeldResults, matchResultMarks, type MarkableBoard, type MatchResultMarks } from "@/lib/league/report-display";
import type { ResultView } from "@/lib/league/match-decided";

export function kioskTeamMatch<
  M extends { reportStatus?: string | null; homeScore: number; awayScore: number; boardPairings: readonly (B & MarkableBoard)[] },
  B,
>(match: M, view: ResultView): { match: M; marks: MatchResultMarks } {
  const marks = matchResultMarks(match, view);
  return { match: marks.report === "held" ? hideHeldResults<M, B>(match) : match, marks };
}
