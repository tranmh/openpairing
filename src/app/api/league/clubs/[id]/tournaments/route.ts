import { NextResponse } from "next/server";
import { canManageTournaments, requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { clubRowNotFound, refuseClubRating } from "@/lib/api/club-rating";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import { createClubTournament, seededEntrants } from "@/lib/club-rating/create-tournament";
import { loadClubRatings } from "@/lib/club-rating/load";
import { ensureImplicitStage } from "@/lib/stages/ensure-stage";
import { defaultStageName } from "@/lib/stages/mapping";
import { clubEventSchema } from "@/lib/validations/club-rating";

/**
 * Create a tournament of the club with the chosen members as its players. An
 * admin of the club whose account may run tournaments (`POST /api/tournaments`).
 */
export const POST = route<{ id: string }>("POST /api/league/clubs/[id]/tournaments", { ns: "common" }, async (request, { id }) => {
  const { user, club } = authed(await requireClubRatingAccess(id, { adminOnly: true }));
  if (!canManageTournaments(user.role)) await refuseClubRating("needsArbiter", 403);
  const values = await parseBody(request, clubEventSchema, { ns: "common", key: "validationFailed" });
  const { config, members, ratings } = await loadClubRatings(id);
  const chosen = new Set(values.memberIds);
  const entrants = members.filter((m) => m.active && chosen.has(m.id));
  // Someone left the club since the form was opened.
  if (entrants.length !== chosen.size) await clubRowNotFound();
  const tournament = await createClubTournament({
    clubId: id,
    clubName: club.name,
    createdById: user.id,
    values,
    // A match keeps the order its players were chosen in: the first has the first place of the starting list.
    entrants: values.match ? values.memberIds.map((memberId) => entrants.find((m) => m.id === memberId)!) : seededEntrants(config, ratings, values.timeControlType, entrants),
  });
  // As in POST /api/tournaments: a missing stage is made on first use.
  await getStageNameTranslator(request.headers)
    .then((t) => ensureImplicitStage(tournament, undefined, defaultStageName(t)))
    .catch((e) => console.warn("ensureImplicitStage failed for a club tournament:", e));
  return NextResponse.json({ id: tournament.id, name: tournament.name }, { status: 201 });
});
