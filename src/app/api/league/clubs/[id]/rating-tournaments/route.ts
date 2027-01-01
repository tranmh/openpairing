import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess, requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, isUniqueViolation, parseBody, route } from "@/lib/api/route";
import { refuseClubRating } from "@/lib/api/club-rating";
import { clubTournamentSchema } from "@/lib/validations/club-rating";

type Params = { id: string };

/** Make a tournament one of the club's: an admin of the club who also runs the tournament. */
export const POST = route<Params>("POST /api/league/clubs/[id]/rating-tournaments", { ns: "common" }, async (request, { id }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const { tournamentId, countsForRating } = await parseBody(request, clubTournamentSchema, { ns: "common", key: "validationFailed" });
  authed(await requireTournamentAccess(tournamentId));
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { isTestCopy: true } });
  if (tournament.isTestCopy) await refuseClubRating("tournamentIsTestCopy");
  try {
    await db.clubTournament.create({ data: { clubId: id, tournamentId, countsForRating } });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    await refuseClubRating("tournamentTaken");
  }
  return NextResponse.json({ tournamentId, countsForRating }, { status: 201 });
});
