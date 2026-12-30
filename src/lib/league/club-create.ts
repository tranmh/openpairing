/**
 * Creating a club: every account may, one per month; the admin tier as many as
 * it likes (docs/plans/club-rating.md, "Club area"). Counted by the clubs the account created itself; a deleted
 * club no longer counts, so a mistake can be put right.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isAdminTier } from "@/lib/roles";

/** The same day a month later; the month's last day when it has no such day. */
export function oneMonthAfter(date: Date): Date {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  if (next.getUTCDate() !== date.getUTCDate()) next.setUTCDate(0);
  return next;
}

/** When the account may create its next club; null: now. */
export async function nextClubAllowedAt(
  user: { id: string; role: string },
  now: Date,
  client: Pick<Prisma.TransactionClient, "leagueClub"> = db,
): Promise<Date | null> {
  if (isAdminTier(user.role)) return null;
  const last = await client.leagueClub.findFirst({
    where: { createdById: user.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const next = last && oneMonthAfter(last.createdAt);
  return next && next > now ? next : null;
}

/** The club, or when the next one is allowed. Two requests at once cannot both pass: the account's row is locked. */
export function createClubOfUser(user: { id: string; name: string; role: string }, data: Omit<Prisma.LeagueClubUncheckedCreateInput, "createdById">, now = new Date()) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
    const nextAt = await nextClubAllowedAt(user, now, tx);
    if (nextAt) return { ok: false as const, nextAt };
    const club = await tx.leagueClub.create({
      data: {
        ...data,
        createdById: user.id,
        // Who creates a club runs it and is one of its members (docs/plans/club-rating.md, "Club area").
        members: { create: { name: user.name, userId: user.id } },
        officials: { create: { userId: user.id, role: "CLUB_ADMIN", createdById: user.id } },
      },
    });
    return { ok: true as const, club };
  });
}
