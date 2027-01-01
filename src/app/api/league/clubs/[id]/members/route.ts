import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { clubMemberSchema } from "@/lib/validations/club-rating";

type Params = { id: string };

/** Add a member (club admins). The member links an account later through an invitation link. */
export const POST = route<Params>("POST /api/league/clubs/[id]/members", { ns: "common" }, async (request, { id }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const { name, fideId, nationalId } = await parseBody(request, clubMemberSchema, { ns: "common", key: "validationFailed" });
  const member = await db.clubMember.create({
    data: { clubId: id, name, fideId: fideId || null, nationalId: nationalId || null },
    select: { id: true, name: true, fideId: true, nationalId: true, active: true },
  });
  return NextResponse.json(member, { status: 201 });
});
