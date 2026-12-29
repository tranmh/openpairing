/**
 * "This tournament is a division of a league season" — the one test of the
 * division's own surfaces (team leagues, Phase 6 review m1).
 *
 * On the server the fact is the event's kind (`LEAGUE_SEASON`). The offline
 * binary holds no season: a checked-out division (single tournament, or an
 * event checkout whose local event is a plain one) keeps the fact as
 * `Tournament.remoteLeagueSeason`, written by the checkout import from the
 * payload's `sync.leagueSeason`. NULL on the server. The season's own pages
 * (Ligenplan, season statistics, clubs) stay online only.
 */
import { isLeagueSeason } from "./season";

export interface SeasonFactRow {
  event?: { kind?: string | null } | null;
  remoteLeagueSeason?: boolean | null;
}

/** The select of `inLeagueSeason` (`remoteLeagueSeason` is globally omitted: select it). */
export const SEASON_FACT_SELECT = { remoteLeagueSeason: true, event: { select: { kind: true } } } as const;

export function inLeagueSeason(t: SeasonFactRow | null | undefined): boolean {
  return isLeagueSeason(t?.event) || t?.remoteLeagueSeason === true;
}
