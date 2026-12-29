/**
 * The order of a round's team matches (final review, finding 4).
 *
 * `TeamPairing.matchNumber` numbers the matches of a round 1..n: the
 * generator's plan order (`writePlannedRows`), the team pairing editor's
 * order, a late team bye after the round's matches. Every query that lists
 * the matches of a round orders by `TEAM_MATCH_ORDER` — without it Postgres
 * returns them in any order, and the rows of one generation share their
 * `createdAt`. The source guard `__tests__/team-match-order-guard.test.ts`
 * holds every listing query to it.
 */
import type { Prisma } from "@/generated/prisma/client";

/** `orderBy` of every query listing a round's team matches. */
export const TEAM_MATCH_ORDER: Prisma.TeamPairingOrderByWithRelationInput[] = [
  { matchNumber: "asc" },
  { id: "asc" },
];

/** The number after a round's last match (`_max.matchNumber` of the round, null without matches). */
export function nextMatchNumber(lastMatchNumber: number | null | undefined): number {
  return (lastMatchNumber ?? 0) + 1;
}

/** The number of a new match appended to a round (a late team bye): after its last match. */
export async function nextTeamMatchNumber(
  tx: Pick<Prisma.TransactionClient, "teamPairing">,
  roundId: string,
): Promise<number> {
  const last = await tx.teamPairing.aggregate({ where: { roundId }, _max: { matchNumber: true } });
  return nextMatchNumber(last._max.matchNumber);
}

/** One row of a round after a team pairing edit, for `numberTeamMatches`. */
export interface MatchOrderEntry {
  key: string;
  /** Where the arbiter's edit puts it: the kept row's number, a replaced match's number, after the last for an addition. */
  provisional: number;
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
}

/**
 * The numbers 1..n of a round's rows after an edit. Outside a bracket the
 * rows keep the order of their provisional numbers (an update in the place of
 * the match it replaces, additions after the last match; a deletion closes the
 * gap). In a bracket the slots decide (game order inside a slot), as the
 * bracket is read. Ties keep the input order.
 */
export function numberTeamMatches(entries: readonly MatchOrderEntry[], knockout: boolean): Map<string, number> {
  const slot = (e: MatchOrderEntry) => e.koBracketSlot ?? Number.MAX_SAFE_INTEGER;
  const game = (e: MatchOrderEntry) => e.koMatchNumber ?? Number.MAX_SAFE_INTEGER;
  const sorted = entries
    .map((e, index) => ({ e, index }))
    .sort(
      (a, b) =>
        (knockout ? slot(a.e) - slot(b.e) || game(a.e) - game(b.e) : 0) ||
        a.e.provisional - b.e.provisional ||
        a.index - b.index,
    );
  return new Map(sorted.map(({ e }, i) => [e.key, i + 1]));
}

/**
 * The match numbers of a round after a team pairing editor save
 * (`PATCH …/team-pairings`), dense 1..n: a kept row keeps its place, an
 * update takes the place of the match it replaces, additions follow the last
 * match, a deletion closes the gap; in a bracket the slots decide. Keys: the
 * kept rows' ids and the new rows' keys.
 */
export function editedMatchNumbers(
  lockedRows: readonly {
    id: string;
    matchNumber: number;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
  }[],
  lockedMatches: readonly { id: string; rowIds: readonly string[] }[],
  dropIds: readonly string[],
  /** The editor's matches in save order: updates (with the id they replace), then additions. */
  placed: readonly object[],
  planned: readonly { key: string; index: number; game: { koMatchNumber: number | null } }[],
  slotOf: ReadonlyMap<string, number>,
  knockout: boolean,
): Map<string, number> {
  const numberOf = new Map(lockedRows.map((r) => [r.id, r.matchNumber]));
  const last = lockedRows.reduce((max, r) => Math.max(max, r.matchNumber), 0);
  const provisional = (index: number) => {
    const edit = placed[index];
    const replaced = "teamPairingId" in edit ? String(edit.teamPairingId) : undefined;
    const match = replaced === undefined ? undefined : lockedMatches.find((m) => m.id === replaced);
    const numbers = (match?.rowIds ?? []).map((id) => numberOf.get(id)).filter((n): n is number => n !== undefined);
    return numbers.length > 0 ? Math.min(...numbers) : last + 1 + index;
  };
  const dropped = new Set(dropIds);
  return numberTeamMatches(
    [
      ...lockedRows
        .filter((r) => !dropped.has(r.id))
        .map((r) => ({
          key: r.id,
          provisional: r.matchNumber,
          koBracketSlot: slotOf.get(r.id) ?? r.koBracketSlot,
          koMatchNumber: r.koMatchNumber,
        })),
      ...planned.map((p) => ({
        key: p.key,
        provisional: provisional(p.index),
        koBracketSlot: slotOf.get(p.key) ?? null,
        koMatchNumber: p.game.koMatchNumber,
      })),
    ],
    knockout,
  );
}
