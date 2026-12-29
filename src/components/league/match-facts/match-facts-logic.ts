/**
 * Pure helpers of the match facts UI (docs/plans/team-leagues.md, Phase 3):
 * the date inputs (the league time zone's wall clock, `league-time.ts`),
 * the form ↔ PATCH body, the postponed matches still open in a round.
 */
import type { MatchFactsJson } from "@/lib/league/match-facts";
import { isMatchDecided } from "@/lib/league/match-decided";
import { leagueParts, leagueWallClockToIso } from "@/lib/league/league-time";
import type { MatchFactsFormValues, MatchFactsPatch } from "@/lib/validations/match-facts";

/**
 * An ISO instant as the date and time inputs show it: the league time zone's
 * wall clock, whatever zone the browser is in (review finding 11).
 */
export function localParts(iso: string | null): { date: string; time: string } {
  return leagueParts(iso);
}

/**
 * The date and time inputs (the league time zone's wall clock; no time =
 * 00:00) as an ISO instant; null without a date.
 */
export function isoFromLocal(date: string, time: string): string | null {
  return leagueWallClockToIso(date, time);
}

/** The form's start values from a match's facts (its own values only: empty = the round's / club's). */
export function factsFormDefaults(facts: MatchFactsJson | null): MatchFactsFormValues {
  const parts = localParts(facts?.dateSource === "match" ? facts.at : null);
  return {
    date: parts.date,
    time: parts.time,
    postpone: false,
    venueId: facts?.venueSource === "match" ? (facts.venueId ?? "") : "",
    clubRemark: facts?.clubRemark ?? "",
    directorRemark: facts?.directorRemark ?? "",
  };
}

/**
 * The PATCH body of the form: the date (empty = the round's), the venue
 * (empty = the default; a venue only kept as a snapshot stays when the
 * select was not touched), the remarks; `postpone` marks the new date as a
 * postponement.
 */
export function factsPatchFromForm(
  values: MatchFactsFormValues,
  before: MatchFactsFormValues,
): Omit<MatchFactsPatch, "acknowledge"> {
  const body: Omit<MatchFactsPatch, "acknowledge"> = {};
  const at = isoFromLocal(values.date, values.time);
  if (values.postpone && at) {
    body.scheduledAt = at;
    body.postpone = true;
  } else if (values.date !== before.date || values.time !== before.time) {
    body.scheduledAt = at;
  }
  if (values.venueId !== before.venueId) body.venueId = values.venueId || null;
  if (values.clubRemark !== before.clubRemark) body.clubRemark = values.clubRemark || null;
  if (values.directorRemark !== before.directorRemark) body.directorRemark = values.directorRemark || null;
  return body;
}

/**
 * Whether a match still waits for its result: not decided by the one
 * predicate `isMatchDecided` (review finding 1) — a match of a round not
 * completed counts once played at the board; a forfeit-only or boardless
 * match only once its round is completed.
 */
export function isOpenMatchOf(
  tp: { awayTeam: unknown; boardPairings: { result: string; blackPlayer: unknown }[]; reportStatus?: string | null },
  roundStatus: string,
): boolean {
  if (tp.awayTeam === null) return false;
  return !isMatchDecided(
    { boardPairings: tp.boardPairings.map((b) => ({ result: b.result, blackPlayerId: b.blackPlayer ? "x" : null })), reportStatus: tp.reportStatus },
    roundStatus,
  );
}

/** The postponed matches of a round still open (the round's "in progress" note). */
export function postponedOpenMatches<T extends { id: string; awayTeam: unknown; boardPairings: { result: string; blackPlayer: unknown }[] }>(
  matches: readonly T[],
  facts: ReadonlyMap<string, MatchFactsJson>,
  roundStatus: string,
): T[] {
  return matches.filter((tp) => facts.get(tp.id)?.postponed === true && isOpenMatchOf(tp, roundStatus));
}
