import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, canManageTournaments, isAdminTier } from "@/lib/auth-helpers";
import { eventFormSchema } from "@/lib/validations/event";
import { toEventDbData } from "@/lib/validations/event-data";
import { generateSlug } from "@/lib/slug";
import { getTranslations } from "next-intl/server";
import { authed, exit, isUniqueViolation, route } from "@/lib/api/route";

const PAGE_SIZE = 50;

/** Owner's events (admin tier sees all). Lightweight projection for pickers + admin list. */
export const GET = route(
  "GET /api/events",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");
    const { user } = authed(await requireAuth());
    if (!canManageTournaments(user.role)) {
      return NextResponse.json({ error: tApi("forbidden") }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, parseInt(searchParams.get("pageSize") ?? String(PAGE_SIZE), 10) || PAGE_SIZE),
    );
    const q = (searchParams.get("q") ?? "").trim();

    const where = isAdminTier(user.role) ? {} : { createdById: user.id };
    const filtered = q
      ? {
          ...where,
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { location: { contains: q, mode: "insensitive" as const } },
            { organizer: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : where;

    const [items, total] = await Promise.all([
      db.event.findMany({
        where: filtered,
        orderBy: [{ dateFrom: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          name: true,
          publicSlug: true,
          location: true,
          dateFrom: true,
          dateTo: true,
          organizer: true,
          createdById: true,
          _count: { select: { tournaments: true } },
        },
      }),
      db.event.count({ where: filtered }),
    ]);

    return NextResponse.json({
      items: items.map((e) => ({
        id: e.id,
        name: e.name,
        publicSlug: e.publicSlug,
        location: e.location,
        dateFrom: e.dateFrom,
        dateTo: e.dateTo,
        organizer: e.organizer,
        createdById: e.createdById,
        tournamentCount: e._count.tournaments,
      })),
      total,
      page,
      pageSize,
    });
  },
);

/**
 * Create an event. A given publicSlug another event holds: 409 slugAlreadyInUse
 * (field publicSlug). Absent: generated, generated again on collision.
 */
export const POST = route(
  "POST /api/events",
  { ns: "apiError" },
  async (request) => {
    const tApi = await getTranslations("apiError");
    const { user } = authed(await requireAuth());
    if (!canManageTournaments(user.role)) {
      return NextResponse.json({ error: tApi("forbidden") }, { status: 403 });
    }

    // Coalesce an unparseable body to {} so the Zod schema (which requires
    // `name`) answers a normal 400 instead of a bare SyntaxError 500 —
    // same fix as the malformed-JSON class swept elsewhere (BUG-025).
    const body = await request.json().catch(() => ({}));
    const validated = eventFormSchema.parse(body);
    const data = toEventDbData(validated);

    const slugTaken = () =>
      NextResponse.json({ error: tApi("slugAlreadyInUse"), details: { field: "publicSlug" } }, { status: 409 });

    // A slug the user chose is theirs or refused (decision 2026-12-13,
    // as the event PUT answers): never silently replaced by another one.
    // A generated slug is generated again on collision, up to a few times.
    let slug = data.publicSlug;
    if (validated.publicSlug) {
      if (await db.event.findUnique({ where: { publicSlug: slug } })) return slugTaken();
    } else {
      let attempt = 0;
      while (attempt < 5) {
        const existing = await db.event.findUnique({ where: { publicSlug: slug } });
        if (!existing) break;
        slug = generateSlug(validated.name);
        attempt += 1;
      }
    }

    // Another event took the slug after the probe: 409 (no admin alert),
    // as the event PUT answers a taken slug.
    const event = await db.event
      .create({
        data: {
          ...data,
          publicSlug: slug,
          createdById: user.id,
        },
      })
      .catch((err: unknown) => {
        if (isUniqueViolation(err)) exit(slugTaken());
        throw err;
      });

    return NextResponse.json(event, { status: 201 });
  },
);
