/**
 * The /me dashboard's tournament counts and lists over the Player rows
 * linked to the signed-in account.
 *
 * A person moved within an event after the start (Phase 4) has two rows: A's
 * withdrawn row and B's. A's row is a moved-out row (src/lib/event/moved-out.ts):
 * it does not count as a tournament of its own, and it is not an "active
 * tournament" — A's portal shows active players only — so it is listed with
 * the past tournaments (its crosstable still shows the games played there).
 */
import { wholeStatus } from "@/lib/main-tournament/where";
import { findMovedOutRows, type EventPlayerRow } from "@/lib/event/moved-out";

export type MyTournamentRow = Omit<EventPlayerRow, "eventId"> & {
  tournament: { id: string; name: string; status: string; eventId: string | null };
};

interface StageFacts {
  followUpOf: { main: { id: string; name: string; status: string; stageLinks: { target: { status: string } }[] } } | null;
  stageLinks: { target: { status: string } }[];
}

/**
 * One row per tournament: of the stages a person came through, the last one
 * reached stays (its portal shows the games to play), under the tournament's
 * name and its state as a whole. `rows` keeps its order.
 */
export function foldMyStages<R extends { tournament: { id: string; name: string; status: string } & StageFacts }>(rows: readonly R[], sameEntrant: (row: R) => string): R[] {
  const place = new Map<string, number>();
  const out: R[] = [];
  for (const row of rows) {
    const main = row.tournament.followUpOf?.main ?? row.tournament;
    const whole = { ...row, tournament: { ...row.tournament, name: main.name, status: wholeStatus(main) } };
    const key = `${main.id}/${sameEntrant(row)}`;
    const at = place.get(key);
    if (at === undefined || main.stageLinks.length === 0) {
      place.set(key, out.length);
      out.push(whole);
    } else if (row.tournament.followUpOf) out[at] = whole;
  }
  return out;
}

export interface MyTournamentsSummary {
  /** Distinct tournaments, moved-out rows not counted. */
  totalTournaments: number;
  /** Distinct tournaments not COMPLETED, moved-out rows not counted. */
  activeTournamentsCount: number;
  /** Moved-out row id → the name of the tournament the person moved to. */
  movedTo: Map<string, string>;
}

export function summarizeMyTournaments(rows: readonly MyTournamentRow[]): MyTournamentsSummary {
  const flat = rows.map((r) => ({ ...r, eventId: r.tournament.eventId }));
  const movedOut = findMovedOutRows(flat);
  const counted = rows.filter((r) => !movedOut.has(r.id));
  const movedTo = new Map<string, string>();
  for (const [id, keeper] of movedOut) movedTo.set(id, keeper.tournament.name);
  return {
    totalTournaments: new Set(counted.map((r) => r.tournament.id)).size,
    activeTournamentsCount: new Set(
      counted.filter((r) => r.tournament.status !== "COMPLETED").map((r) => r.tournament.id),
    ).size,
    movedTo,
  };
}

/** A player card's rows: active tournaments (with a portal link) and past ones. */
export function partitionMyTournamentRows<R extends { id: string; tournament: { status: string } }>(
  rows: readonly R[],
  movedTo: ReadonlyMap<string, string>,
): { active: R[]; past: R[] } {
  const isPast = (r: R) => r.tournament.status === "COMPLETED" || movedTo.has(r.id);
  return { active: rows.filter((r) => !isPast(r)), past: rows.filter(isPast) };
}
