import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireClubOfficialAccess } from "@/lib/auth-helpers";
import { authed, exit, isUniqueViolation, parseBody, route } from "@/lib/api/route";
import { clubVenueSchema, toClubVenueData } from "@/lib/validations/league";
import { refreshVenueSnapshots } from "@/lib/league/match-facts-apply";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string; venueId: string };

async function venueNotFound(): Promise<never> {
  const tL = await getTranslations("leagueApi");
  exit(NextResponse.json({ error: tL("venueNotFound") }, { status: 404 }));
}

/**
 * Edit a club venue. The matches and central rounds that name it get its
 * new snapshot and change stamp (`refreshVenueSnapshots`, review finding 6).
 */
export const PUT = route<Params>(
  "PUT /api/league/clubs/[id]/venues/[venueId]",
  { ns: "common" },
  async (request, { id, venueId }) => {
    authed(await requireClubOfficialAccess(id, { allowOwner: true }));
    const body = await parseBody(request, clubVenueSchema, { ns: "common", key: "validationFailed" });
    const now = new Date();
    // Review finding 6: the matches and central rounds naming the venue get
    // its new snapshot and a new change stamp (calendar SEQUENCE, offline
    // copies), in the venue's transaction.
    const updated = await db
      .$transaction(async (tx) => {
        const { count } = await tx.clubVenue.updateMany({
          where: { id: venueId, clubId: id },
          data: { ...toClubVenueData(body), ...(body.number !== undefined ? { number: body.number } : {}) },
        });
        if (count === 0) return null;
        const venue = await tx.clubVenue.findUniqueOrThrow({ where: { id: venueId } });
        await refreshVenueSnapshots(tx, venue, now);
        return venue;
      }, TOURNAMENT_WRITE_TX)
      .catch(async (err: unknown) => {
        if (isUniqueViolation(err)) {
          const tL = await getTranslations("leagueApi");
          exit(NextResponse.json({ error: tL("venueNumberTaken", { number: body.number ?? 0 }) }, { status: 409 }));
        }
        throw err;
      });
    if (!updated) await venueNotFound();
    return NextResponse.json(updated);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/league/clubs/[id]/venues/[venueId]",
  { ns: "common" },
  async (_request, { id, venueId }) => {
    authed(await requireClubOfficialAccess(id, { allowOwner: true }));
    const { count } = await db.clubVenue.deleteMany({ where: { id: venueId, clubId: id } });
    if (count === 0) await venueNotFound();
    return NextResponse.json({ success: true });
  },
);
