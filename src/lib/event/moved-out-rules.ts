/**
 * Moved-out rows: one person, two Player rows in one event.
 *
 * Since the post-start move (docs/plans/arbiter-flexibility.md, Phase 4;
 * `src/lib/player-move.ts`) a person moved from tournament A (already
 * started) to tournament B of the same event has two rows: A keeps a
 * withdrawn row (`active: false`) with every game played there, B has a new
 * row with the same identity. Moving back reactivates A's row and withdraws
 * B's. Games are never duplicated (each game references one row), but every
 * aggregation that counts TOURNAMENTS / PARTICIPANTS / EVENTS per Player row
 * would count the person twice.
 *
 * The rule (pure, `findMovedOutRows`): a withdrawn row R is a "moved-out
 * row" when another row O of the same person sits in a DIFFERENT tournament
 * of the SAME event (both tournaments have an `eventId`) and O outranks R —
 * O is active, or O was withdrawn later, or (same withdrawal time) O has the
 * smaller id. In a person's event cluster exactly one row is not moved out:
 * the active one, or — everyone withdrawn — the latest withdrawn. So:
 *
 * - counts of tournaments / participants / events skip moved-out rows (the
 *   person counts once per event);
 * - lists keep the row and mark it (it holds the games played there);
 * - games / points / W-D-L stay per game — never drop a moved-out row's games;
 * - a row without an event, an active row, or a withdrawn row without a
 *   second row of the same person in the event is never moved out, so a
 *   normal withdrawn player counts exactly as before;
 * - two ACTIVE rows of one person in one event (a legitimate double entry,
 *   e.g. the open and the blitz side event) both count, as before.
 *
 * Same person (`isSamePerson`): the move copies name, birth date, userId,
 * FIDE id, national id, PKZ / DWZ index and email, so a copy matches on all
 * of them. Strong ids (FIDE id, national id, PKZ + DWZ index) decide when
 * both rows carry one; a userId alone does not, because one account manages
 * several players (a parent with children — "players in care" on /me), so a
 * userId or email match also needs the same name. Any id that both rows carry
 * and that differs, or a differing birth date, means two people.
 *
 * Known limit: a person who entered two tournaments of one event on purpose
 * and withdrew from one of them (no move) is counted once for that event —
 * the rows alone cannot tell this from a move.
 *
 * `movedOutRowSql` (`moved-out.ts`) is the same rule as a SQL predicate for
 * raw aggregations. This module is pure and imports no runtime Prisma client,
 * so client components may reach it (`moved-out.ts` re-exports it).
 */
export interface EventPlayerRow {
  id: string;
  /** `false` = withdrawn. A missing value counts as active. */
  active?: boolean | null;
  tournamentId: string;
  /** The tournament's event; null / missing = no event → never moved out. */
  eventId?: string | null;
  withdrawnAt?: Date | null;
  name: string;
  birthDate?: Date | null;
  userId?: string | null;
  fideId?: string | null;
  nationalId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  email?: string | null;
}

type Identity = Pick<
  EventPlayerRow,
  "name" | "birthDate" | "userId" | "fideId" | "nationalId" | "pkz" | "dwzIndex" | "email"
>;

const norm = (v: string | null | undefined): string => (v ?? "").trim();
const normName = (v: string | null | undefined): string => norm(v).replace(/\s+/g, " ").toLowerCase();
const dsbKey = (p: Identity): string =>
  norm(p.pkz) && p.dwzIndex != null ? `${norm(p.pkz)}-${p.dwzIndex}` : "";

/** 1 = both carry the value and it is equal, -1 = both carry it and it differs, 0 = not on both. */
function compare(a: string, b: string): 1 | -1 | 0 {
  if (!a || !b) return 0;
  return a === b ? 1 : -1;
}

/** Are these two Player rows the same person? See the module doc. */
export function isSamePerson(a: Identity, b: Identity): boolean {
  const strong = [
    compare(norm(a.fideId), norm(b.fideId)),
    compare(norm(a.nationalId), norm(b.nationalId)),
    compare(dsbKey(a), dsbKey(b)),
  ];
  const user = compare(norm(a.userId), norm(b.userId));
  const email = compare(norm(a.email).toLowerCase(), norm(b.email).toLowerCase());
  if (strong.includes(-1) || user === -1) return false;
  if (a.birthDate && b.birthDate && a.birthDate.getTime() !== b.birthDate.getTime()) return false;
  if (strong.includes(1)) return true;
  return (user === 1 || email === 1) && normName(a.name) !== "" && normName(a.name) === normName(b.name);
}

const isWithdrawn = (r: EventPlayerRow) => r.active === false;
const withdrawnTime = (r: EventPlayerRow) => r.withdrawnAt?.getTime() ?? -Infinity;

/** Does `o` outrank `r` as the row that counts for the person? */
function outranks(o: EventPlayerRow, r: EventPlayerRow): boolean {
  if (!isWithdrawn(o)) return true;
  if (!isWithdrawn(r)) return false;
  const to = withdrawnTime(o);
  const tr = withdrawnTime(r);
  if (to !== tr) return to > tr;
  return o.id < r.id;
}

/**
 * The moved-out rows among `rows`, each mapped to the row that counts in its
 * place (the person's top-ranked other row of that event: the active one, or
 * the latest withdrawn). Only rows inside `rows` are considered — pass every
 * row of the scope being counted (a moved-out row whose other row is outside
 * the scope counts there).
 */
export function findMovedOutRows<R extends EventPlayerRow>(rows: readonly R[]): Map<string, R> {
  const byEvent = new Map<string, R[]>();
  for (const r of rows) {
    if (!r.eventId) continue;
    const list = byEvent.get(r.eventId);
    if (list) list.push(r);
    else byEvent.set(r.eventId, [r]);
  }

  const out = new Map<string, R>();
  for (const list of byEvent.values()) {
    if (list.length < 2) continue;
    for (const r of list) {
      if (!isWithdrawn(r)) continue;
      let keeper: R | null = null;
      for (const o of list) {
        if (o === r || o.id === r.id || o.tournamentId === r.tournamentId) continue;
        if (!outranks(o, r) || !isSamePerson(o, r)) continue;
        if (!keeper || outranks(o, keeper)) keeper = o;
      }
      if (keeper) out.set(r.id, keeper);
    }
  }
  return out;
}

/** How many rows count: `rows` minus the moved-out ones. */
export function countWithoutMovedOut(rows: readonly EventPlayerRow[]): number {
  return rows.length - findMovedOutRows(rows).size;
}

/** The columns `findMovedOutRows` reads (with `tournament: { select: { eventId: true } }`). */
export const MOVED_OUT_PLAYER_SELECT = {
  id: true,
  active: true,
  tournamentId: true,
  withdrawnAt: true,
  name: true,
  birthDate: true,
  userId: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  dwzIndex: true,
  email: true,
  tournament: { select: { eventId: true } },
} as const;

/** A row selected with `MOVED_OUT_PLAYER_SELECT`, flattened for `findMovedOutRows`. */
export function toEventPlayerRow<
  P extends Omit<EventPlayerRow, "eventId"> & { tournament: { eventId: string | null } },
>(p: P): P & { eventId: string | null } {
  return { ...p, eventId: p.tournament.eventId };
}
