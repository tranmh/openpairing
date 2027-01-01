import { db } from "@/lib/db";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import type { EntrantValues } from "./manage";

/**
 * The form filled in for the account itself: its latest own entry in a
 * tournament (players in its care left out), else the name alone.
 */
export async function loadPrefill(userId: string, accountName: string): Promise<Partial<EntrantValues>> {
  const rows = await db.player.findMany({
    where: { userId, ...ON_REAL_TOURNAMENT },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { name: true, title: true, ratingNational: true, ratingInternational: true, fideId: true, nationalId: true, birthDate: true, federation: true, sex: true, club: true, clubNumber: true, pkz: true, dwzIndex: true, registeredBy: true },
  });
  const own = rows.find((r) => {
    const relationship = (r.registeredBy as { registrantRelationship?: string } | null)?.registrantRelationship;
    return !relationship || relationship === "SELF";
  });
  if (!own) return { name: accountName };
  const { registeredBy: _registeredBy, birthDate, ...player } = own;
  return Object.fromEntries(Object.entries({ ...player, birthDate: birthDate?.toISOString().slice(0, 10) }).filter(([, v]) => v != null));
}
