import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { rankMembers } from "@/lib/club-rating/elo";
import { loadClubRatings } from "@/lib/club-rating/load";
import { clubRatingSettingsSchema } from "@/lib/validations/club-rating";

type Params = { id: string };

/** The club's rating tables, ranked, without the histories. Members and admins of the club. */
export const GET = route<Params>("GET /api/league/clubs/[id]/rating", { ns: "common" }, async (_request, { id }) => {
  authed(await requireClubRatingAccess(id));
  const { config, members, ratings } = await loadClubRatings(id);
  const active = members.filter((m) => m.active);
  return NextResponse.json({
    settings: config,
    tables: [...ratings].map(([scope, table]) => ({
      scope,
      rows: rankMembers(table, active).map(({ memberId, name, rank, rating, games, wins, draws, losses }) => ({
        memberId, name, rank, rating: Math.round(rating), games, wins, draws, losses,
      })),
    })),
  });
});

/** The club's rating rules. The ratings follow on the next read: they are computed from the games. */
export const PUT = route<Params>("PUT /api/league/clubs/[id]/rating", { ns: "common" }, async (request, { id }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const data = await parseBody(request, clubRatingSettingsSchema, { ns: "common", key: "validationFailed" });
  await db.clubRatingSettings.upsert({ where: { clubId: id }, create: { clubId: id, ...data }, update: data });
  return NextResponse.json(data);
});
