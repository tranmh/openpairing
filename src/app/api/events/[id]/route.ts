import { MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireEventAccess } from "@/lib/auth-helpers";
import { parseEventUpdate } from "@/lib/validations/event";
import { toEventDbData } from "@/lib/validations/event-data";
import { getTranslations } from "next-intl/server";
import { authed, exit, isUniqueViolation, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/events/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireEventAccess(id));

    const event = await db.event.findUnique({
      where: { id },
      include: {
        tournaments: {
          where: MAIN_TOURNAMENT,
          select: {
            id: true,
            name: true,
            type: true,
            status: true,
            publicSlug: true,
            dateFrom: true,
            dateTo: true,
            // A league season's divisions (team leagues, Phase 2).
            leagueLevel: true,
            promotionSlots: true,
            relegationSlots: true,
            parentDivisionId: true,
            _count: { select: { players: true } },
          },
          orderBy: { name: "asc" },
        },
      },
    });

    if (!event) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    return NextResponse.json({
      ...event,
      tournaments: event.tournaments.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.type,
        status: t.status,
        publicSlug: t.publicSlug,
        dateFrom: t.dateFrom,
        dateTo: t.dateTo,
        leagueLevel: t.leagueLevel,
        promotionSlots: t.promotionSlots,
        relegationSlots: t.relegationSlots,
        parentDivisionId: t.parentDivisionId,
        playerCount: t._count.players,
      })),
    });
  },
);

export const PUT = route<Params>(
  "PUT /api/events/[id]",
  // The Zod 400 never carried details.
  { ns: "apiError", validation: { ns: "apiError", key: "validationFailed", details: false } },
  async (request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireEventAccess(id, { eventLock: true }));

    // Coalesce an unparseable body to {} so the Zod schema (which requires
    // `name`) answers a normal 400 instead of a bare SyntaxError 500 —
    // same fix as the malformed-JSON class swept elsewhere (BUG-025).
    const body = await request.json().catch(() => ({}));
    // The stored slug: sent back unchanged it keeps saving even when it
    // breaks the slug rule (D5.5); a blank slug keeps it.
    const current = await db.event.findUnique({ where: { id }, select: { publicSlug: true } });
    const validated = parseEventUpdate(body, current?.publicSlug);
    const data = toEventDbData(validated, current);

    // Reject if the new slug is already held by a different event.
    const slugHolder = await db.event.findUnique({
      where: { publicSlug: data.publicSlug },
      select: { id: true },
    });
    const slugTaken = () =>
      NextResponse.json(
        { error: tApi("slugAlreadyInUse"), details: { field: "publicSlug" } },
        { status: 409 },
      );
    if (slugHolder && slugHolder.id !== id) return slugTaken();

    // Team leagues: a season linked to the season before or after it (a
    // rollover) stays a season — switching it back to STANDARD would leave
    // the links pointing at an event that is no season. Checked under the
    // Event row (the rollover writes the link under the same lock).
    const seasonLinked = () =>
      NextResponse.json({ error: tApi("seasonKindLocked"), details: { field: "kind" } }, { status: 409 });

    // Another event took the slug between the check and the update: the
    // same 409 (no admin alert).
    const write =
      data.kind === "STANDARD"
        ? db.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id" = ${id} FOR UPDATE`;
            const links = await tx.event.findUnique({
              where: { id },
              select: { kind: true, previousSeasonId: true, nextSeason: { select: { id: true } } },
            });
            if (links?.kind === "LEAGUE_SEASON" && (links.previousSeasonId || links.nextSeason)) exit(seasonLinked());
            // Final review: nor a season holding live league data — squad
            // lists, team officials, match reports — whose rules (table rule,
            // league pages, squads) would silently stop applying.
            if (links?.kind === "LEAGUE_SEASON") {
              const [squads, officials, reports] = await Promise.all([
                tx.squadEntry.count({ where: { eventId: id } }),
                tx.teamOfficial.count({ where: { team: { tournament: { eventId: id } } } }),
                tx.teamPairing.count({ where: { round: { tournament: { eventId: id } }, reportStatus: { not: "OPEN" } } }),
              ]);
              if (squads + officials + reports > 0) {
                exit(
                  NextResponse.json(
                    { error: tApi("seasonKindHasLeagueData", { squads, officials, reports }), details: { field: "kind", squads, officials, reports } },
                    { status: 409 },
                  ),
                );
              }
            }
            return tx.event.update({ where: { id }, data });
          })
        : db.event.update({ where: { id }, data });
    const event = await write.catch((err: unknown) => {
      if (isUniqueViolation(err)) exit(slugTaken());
      throw err;
    });
    return NextResponse.json(event);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/events/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    // Refused while a tournament of the event runs on the offline app.
    authed(await requireEventAccess(id, { checkoutLock: true }));

    // Tournaments detached automatically by FK SetNull; deleting the event
    // does not cascade to its sub-tournaments.
    await db.event.delete({ where: { id } });
    return NextResponse.json({ success: true });
  },
);
