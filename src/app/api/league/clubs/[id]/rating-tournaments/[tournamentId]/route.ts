import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { clubTournamentUpdateSchema } from "@/lib/validations/club-rating";

type Params = { id: string; tournamentId: string };

/** Whether the tournament's games count for the club rating. */
export const PATCH = route<Params>(
  "PATCH /api/league/clubs/[id]/rating-tournaments/[tournamentId]",
  { ns: "common" },
  async (request, { id, tournamentId }) => {
    authed(await requireClubRatingAccess(id, { adminOnly: true }));
    const data = await parseBody(request, clubTournamentUpdateSchema, { ns: "common", key: "validationFailed" });
    const { count } = await db.clubTournament.updateMany({ where: { clubId: id, tournamentId }, data });
    if (count === 0) await clubRowNotFound();
    return NextResponse.json(data);
  },
);

/** Take the tournament out of the club (the tournament itself stays). */
export const DELETE = route<Params>(
  "DELETE /api/league/clubs/[id]/rating-tournaments/[tournamentId]",
  { ns: "common" },
  async (_request, { id, tournamentId }) => {
    authed(await requireClubRatingAccess(id, { adminOnly: true }));
    const { count } = await db.clubTournament.deleteMany({ where: { clubId: id, tournamentId } });
    if (count === 0) await clubRowNotFound();
    return NextResponse.json({ success: true });
  },
);
