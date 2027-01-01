import { LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { MOVED_OUT_PLAYER_SELECT, findMovedOutRows, toEventPlayerRow } from "@/lib/event/moved-out";

/**
 * Resolves a public event by slug or id (mirrors resolvePublicTournament).
 * Returns the event with its sub-tournaments included; calls notFound() if missing.
 *
 * Only PUBLISHED sub-tournaments are listed — the same rule as
 * resolvePublicTournament and the public sibling strip, so the hub never
 * names or links a DRAFT tournament (which 404s publicly). An event whose
 * tournaments are all DRAFT still resolves and shows the empty state.
 */
export async function resolvePublicEvent(slugOrId: string) {
  const event = await db.event.findFirst({
    where: { OR: [{ publicSlug: slugOrId }, { id: slugOrId }] },
    include: {
      tournaments: {
        where: LISTED_TOURNAMENT_WHERE,
        select: {
          id: true,
          name: true,
          type: true,
          isMatch: true,
          status: true,
          publicSlug: true,
          dateFrom: true,
          dateTo: true,
          location: true,
          registrationOpen: true,
          timeControlType: true,
          rounds: true,
          _count: { select: { players: true } },
        },
        orderBy: { name: "asc" },
      },
    },
  });

  if (!event) notFound();
  return event;
}

export type ResolvedPublicEvent = Awaited<ReturnType<typeof resolvePublicEvent>>;

/**
 * The event's participant total over the listed tournaments: the sum of
 * their player counts, minus moved-out rows (src/lib/event/moved-out.ts) —
 * a person moved from A to B after the start has a withdrawn row in A and a
 * row in B and counts once. The rows are loaded only when a listed
 * tournament has a withdrawn row at all.
 */
export async function countEventParticipants(
  tournaments: readonly { id: string; _count: { players: number } }[],
): Promise<number> {
  if (tournaments.length === 0) return 0;
  const sum = tournaments.reduce((s, t) => s + (t._count.players ?? 0), 0);
  const tournamentId = { in: tournaments.map((t) => t.id) };
  const withdrawn = await db.player.count({ where: { tournamentId, active: false } });
  if (withdrawn === 0) return sum;
  const rows = await db.player.findMany({ where: { tournamentId }, select: MOVED_OUT_PLAYER_SELECT });
  return sum - findMovedOutRows(rows.map(toEventPlayerRow)).size;
}
