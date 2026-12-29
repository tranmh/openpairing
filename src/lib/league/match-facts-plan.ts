/**
 * What a change of a match's facts writes (docs/plans/team-leagues.md,
 * Phase 3), decided purely: the columns of the `TeamPairing` update and the
 * explained blocks of a postponement. The route reads the match under its
 * round lock, resolves the venue, calls this and writes the result.
 */
import type { BlockInstance } from "@/lib/blocks/response";
import type { MatchFactsPatch } from "@/lib/validations/match-facts";
import type { VenueSnapshot } from "./match-facts";
import { originalDate, postponedMatchColumns, postponementRuleBlocks, type PostponementRules, type PostponementSchedule } from "./postponement";

export interface MatchFactsCurrent {
  scheduledAt: Date | null;
  postponedFrom: Date | null;
  /** The match's effective date now (own, else the round's). */
  effectiveAt: Date | null;
  /** Every board between two players has a result. */
  decided: boolean;
  /** No away team: a bye. */
  bye: boolean;
  /** The match has an open postponement request (REQUESTED, CONSENTED, DECLINED). */
  openRequest?: boolean;
}

/** The columns of a `TeamPairing` update. */
export interface MatchFactsData {
  scheduledAt?: Date | null;
  postponedFrom?: Date | null;
  venueId?: string | null;
  venueNumber?: number | null;
  venueName?: string | null;
  venueAddress?: string | null;
  hostClubId?: string | null;
  clubRemark?: string | null;
  directorRemark?: string | null;
  factsChangedAt?: Date;
}

export type MatchFactsPlan =
  | { ok: true; data: MatchFactsData; blocks: BlockInstance[]; postponed: boolean }
  | { ok: false; block: BlockInstance };

/**
 * `venue`: the resolved venue of `body.venueId` (undefined when the body names
 * none, null for "the round's / home club's venue again").
 */
export function planMatchFactsPatch(input: {
  body: MatchFactsPatch;
  current: MatchFactsCurrent;
  venue: { id: string; snapshot: VenueSnapshot } | null | undefined;
  rules: PostponementRules;
  /** SVW WTO § 14 (6): where the match stands in the schedule (`loadPostponementSchedule`). */
  schedule?: PostponementSchedule | null;
  now: Date;
}): MatchFactsPlan {
  const { body, current, venue, rules, now, schedule } = input;
  const data: MatchFactsData = {};
  const blocks: BlockInstance[] = [];
  let factsChanged = false;
  let postponed = false;

  // A date change while a postponement request is open (review finding 9):
  // the request is answered or withdrawn first — else a later approval moved
  // the match again from a date it no longer had.
  const openRequestBlock = (): MatchFactsPlan => ({
    ok: false,
    block: { code: "POSTPONEMENT_OPEN_REQUEST", error: { ns: "leagueApi", key: "postponementOpenRequest" } },
  });
  const newAt = body.postpone ? new Date(body.scheduledAt!) : null;
  if (body.postpone) {
    // Only an open match of two teams is postponed.
    if (current.bye) return { ok: false, block: { code: "POSTPONEMENT_NOT_A_MATCH", error: { ns: "leagueApi", key: "postponementNotAMatch" } } };
    if (current.decided) {
      return { ok: false, block: { code: "POSTPONEMENT_MATCH_DECIDED", error: { ns: "leagueApi", key: "postponementMatchDecided" } } };
    }
  }
  if (body.postpone && newAt && current.effectiveAt && newAt.getTime() !== current.effectiveAt.getTime()) {
    // A postponement moves an open match of two teams from the date it has
    // to another one. `postponedFrom` keeps the first original date; the
    // division's "only earlier" and notice rules measure from that original
    // date (review finding 10, the decision the help text names).
    if (current.openRequest) return openRequestBlock();
    blocks.push(
      ...postponementRuleBlocks({ rules, originalAt: originalDate(current, current.effectiveAt), proposedAt: newAt, now, schedule }),
    );
    Object.assign(data, postponedMatchColumns({ currentAt: current.effectiveAt, postponedFrom: current.postponedFrom, newAt, now }));
    postponed = true;
    factsChanged = true;
  } else if (body.postpone || body.scheduledAt !== undefined) {
    // A plain date — also "postpone" for a match without a date yet (nothing
    // to postpone from: it gets its date, no postponed marker) or to the date
    // it already has (nothing moves).
    const next = newAt ?? (body.scheduledAt ? new Date(body.scheduledAt) : null);
    const ms = (d: Date | null) => d?.getTime() ?? null;
    if (ms(next) !== ms(current.scheduledAt)) {
      // The own date changes; refused while a request is open unless the
      // match keeps the date it has (`effectiveAt`).
      if (current.openRequest && ms(next) !== ms(current.effectiveAt)) return openRequestBlock();
      data.scheduledAt = next;
      factsChanged = true;
    }
  }
  if (body.clearPostponement && current.postponedFrom !== null) {
    data.postponedFrom = null;
    factsChanged = true;
  }
  if (venue !== undefined) {
    data.venueId = venue?.id ?? null;
    data.venueNumber = venue?.snapshot.number ?? null;
    data.venueName = venue?.snapshot.name ?? null;
    data.venueAddress = venue?.snapshot.address ?? null;
    factsChanged = true;
  }
  if (body.hostClubId !== undefined) data.hostClubId = body.hostClubId;
  if (body.clubRemark !== undefined) data.clubRemark = body.clubRemark || null;
  if (body.directorRemark !== undefined) data.directorRemark = body.directorRemark || null;
  if (factsChanged) data.factsChangedAt = now;
  return { ok: true, data, blocks, postponed };
}
