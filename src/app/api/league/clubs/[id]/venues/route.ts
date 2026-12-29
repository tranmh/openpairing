import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireClubOfficialAccess } from "@/lib/auth-helpers";
import { authed, exit, isUniqueViolation, parseBody, route } from "@/lib/api/route";
import { clubVenueSchema, toClubVenueData } from "@/lib/validations/league";

type Params = { id: string };

/** Adds a venue to a club; without a number it takes the next free one. */
export const POST = route<Params>(
  "POST /api/league/clubs/[id]/venues",
  { ns: "common" },
  async (request, { id }) => {
    authed(await requireClubOfficialAccess(id, { allowOwner: true }));
    const body = await parseBody(request, clubVenueSchema, { ns: "common", key: "validationFailed" });
    const venue = await db.$transaction(async (tx) => {
      // The club row serializes concurrent adds (the next free number).
      await tx.$queryRaw`SELECT "id" FROM "LeagueClub" WHERE "id" = ${id} FOR UPDATE`;
      const used = await tx.clubVenue.findMany({ where: { clubId: id }, select: { number: true } });
      const taken = new Set(used.map((v) => v.number));
      let number = body.number ?? 1;
      if (body.number === undefined) while (taken.has(number)) number++;
      else if (taken.has(number)) {
        const tL = await getTranslations("leagueApi");
        exit(NextResponse.json({ error: tL("venueNumberTaken", { number }) }, { status: 409 }));
      }
      return tx.clubVenue.create({ data: { ...toClubVenueData(body), number, clubId: id } });
    }).catch(async (err: unknown) => {
      if (isUniqueViolation(err)) {
        const tL = await getTranslations("leagueApi");
        exit(NextResponse.json({ error: tL("venueNumberTaken", { number: body.number ?? 0 }) }, { status: 409 }));
      }
      throw err;
    });
    return NextResponse.json(venue, { status: 201 });
  },
);
