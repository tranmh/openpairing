import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { wholeStatusWhere } from "./where";

/** The status filter's counts, by the state of the whole tournament; a status without one is left out. */
export async function countByWholeStatus(where: Prisma.TournamentWhereInput): Promise<Record<string, number>> {
  const statuses = ["SETUP", "IN_PROGRESS", "COMPLETED"] as const;
  const counts = await Promise.all(statuses.map((s) => db.tournament.count({ where: { AND: [where, wholeStatusWhere([s])] } })));
  return Object.fromEntries(statuses.flatMap((s, i) => (counts[i] > 0 ? [[s, counts[i]]] : [])));
}
