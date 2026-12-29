import { db } from "@/lib/db";
import { parsePlayerProfileKey } from "@/lib/profile/key";

/**
 * Opt-out (erasure) post-filter for the aggregate public boards.
 *
 * Every *single-player* surface (profile page, badge, compare, OG) resolves
 * through `resolvePlayerProfile` / an explicit `consent = OPT_OUT` probe and
 * 404s an erased player. The aggregate boards — biggest movers, the profile
 * mover chip, the rivals lists — read the materialized `RankingEntry` /
 * `RatingHistorySnapshot` directories instead, which carry public rating-list
 * identities and know nothing about consent. Without this filter an erased
 * player keeps showing up **by name** on those boards.
 *
 * Shape of the fix: the boards are already hard-capped (≤ 100 mover rows,
 * ≤ 60 rival candidates), so instead of joining consent into every query we
 * post-filter the fetched page against ONE indexed query over
 * `PlayerProfile(consent)` (`@@index([consent])`).
 *
 * Why we fetch the whole OPT_OUT pool rather than probing per row: erasures are
 * rare (a handful of rows site-wide), and the pool has to be matched by
 * *identity*, not by string equality — a DSB profile key embeds the DWZ index
 * (`dsb-{pkz}-{idx}`), which increments on every DWZ recalculation, so an
 * erasure recorded as `dsb-10-029-3` must also hide `dsb-10-029-4`. Parsing the
 * pool once and matching on the bare pkz / FIDE-id gives that prefix semantics
 * for free, in one query, with no `startsWith` fan-out.
 */

/** The rating-list identity columns a board row can be matched on. */
export interface ConsentSubjectIds {
  fideId?: string | null;
  pkz?: string | null;
  nationalId?: string | null;
}

/** Parsed OPT_OUT pool, keyed by identity rather than by raw profile key. */
export interface OptOutIndex {
  /** FIDE ids of `fide-…` opt-outs. */
  fideIds: ReadonlySet<string>;
  /** PKZs of `dsb-{pkz}-{idx}` opt-outs — the DWZ index is deliberately dropped. */
  pkzs: ReadonlySet<string>;
  /** National ids of `nat-…` opt-outs. */
  nationalIds: ReadonlySet<string>;
  /** True when no opt-out carries a rating-list identity — the common case. */
  isEmpty: boolean;
}

/** The "nobody opted out" index — filtering against it is a no-op. */
export const EMPTY_OPT_OUT_INDEX: OptOutIndex = {
  fideIds: new Set(),
  pkzs: new Set(),
  nationalIds: new Set(),
  isEmpty: true,
};

/**
 * Parse a pool of OPT_OUT profile keys into the identity index. Pure — the
 * `dsb-{pkz}-{idx}` prefix semantics and the hyphenated-PKZ case are unit
 * tested here rather than against the DB.
 *
 * `email-…` keys are ignored on purpose: an email hash never appears in a
 * rating list, so no board row can carry that identity.
 */
export function buildOptOutIndex(profileKeys: readonly string[]): OptOutIndex {
  const fideIds = new Set<string>();
  const pkzs = new Set<string>();
  const nationalIds = new Set<string>();

  for (const key of profileKeys) {
    const parsed = parsePlayerProfileKey(key);
    if (!parsed) continue;
    if (parsed.type === "fide") fideIds.add(parsed.fideId.trim());
    else if (parsed.type === "dsb") pkzs.add(parsed.pkz.trim());
    else if (parsed.type === "nat") nationalIds.add(parsed.nationalId.trim());
  }

  const isEmpty = fideIds.size === 0 && pkzs.size === 0 && nationalIds.size === 0;
  return isEmpty
    ? EMPTY_OPT_OUT_INDEX
    : { fideIds, pkzs, nationalIds, isEmpty: false };
}

/**
 * ONE indexed query for the whole OPT_OUT pool (`@@index([consent])`), parsed
 * into {@link OptOutIndex}. Never cached: an erasure must take effect on the
 * next request, and the query is a tiny index-only scan.
 */
export async function loadOptOutIndex(): Promise<OptOutIndex> {
  const rows = await db.playerProfile.findMany({
    where: { consent: "OPT_OUT" },
    select: { profileKey: true },
  });
  return buildOptOutIndex(rows.map((row) => row.profileKey));
}

/** Does this board row belong to an erased / opted-out person? Pure. */
export function isOptedOut(
  index: OptOutIndex,
  subject: ConsentSubjectIds,
): boolean {
  if (index.isEmpty) return false;
  const fideId = subject.fideId?.trim();
  if (fideId && index.fideIds.has(fideId)) return true;
  const pkz = subject.pkz?.trim();
  if (pkz && index.pkzs.has(pkz)) return true;
  const nationalId = subject.nationalId?.trim();
  if (nationalId && index.nationalIds.has(nationalId)) return true;
  return false;
}

/**
 * Drop erased / opted-out people from an already-fetched, already-capped page
 * of board rows.
 *
 * Cost: exactly one extra query, and only when there is something to filter —
 * an empty page short-circuits before touching the DB, and an empty OPT_OUT
 * pool returns the input array untouched (no per-row work, no copy).
 *
 * Deliberately does NOT backfill: the caller asked for the top N *rows*, and
 * re-querying to refill the handful of hidden slots would cost a second pass
 * over the board query for a cosmetic row count.
 */
export async function filterOptedOut<T>(
  rows: readonly T[],
  subjectOf: (row: T) => ConsentSubjectIds,
  index?: OptOutIndex,
): Promise<T[]> {
  if (rows.length === 0) return [...rows];
  const optOut = index ?? (await loadOptOutIndex());
  if (optOut.isEmpty) return [...rows];
  return rows.filter((row) => !isOptedOut(optOut, subjectOf(row)));
}

/**
 * Single-subject convenience for surfaces that show one person (the profile
 * mover chip). Same one-query cost; call it only once you know you would
 * otherwise render something.
 */
export async function isSubjectOptedOut(
  subject: ConsentSubjectIds,
): Promise<boolean> {
  if (!subject.fideId && !subject.pkz && !subject.nationalId) return false;
  return isOptedOut(await loadOptOutIndex(), subject);
}
