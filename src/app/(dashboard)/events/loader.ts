import { db } from "@/lib/db";
import { isAdminTier } from "@/lib/roles";
import type { Prisma } from "@/generated/prisma/client";

export const EVENTS_PAGE_SIZE = 24;

interface LoadArgs {
  role: string | undefined;
  userId: string;
  page: number;
}

export async function loadEventsPage({ role, userId, page }: LoadArgs) {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.trunc(page) : 1;

  const where: Prisma.EventWhereInput =
    isAdminTier(role ?? "") ? {} : { createdById: userId };

  const [items, total] = await Promise.all([
    db.event.findMany({
      where,
      orderBy: [{ dateFrom: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (safePage - 1) * EVENTS_PAGE_SIZE,
      take: EVENTS_PAGE_SIZE,
      select: {
        id: true,
        name: true,
        publicSlug: true,
        location: true,
        dateFrom: true,
        dateTo: true,
        organizer: true,
        _count: { select: { tournaments: true } },
      },
    }),
    db.event.count({ where }),
  ]);

  return { items, total, page: safePage, pageSize: EVENTS_PAGE_SIZE };
}
