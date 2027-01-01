import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { clubMemberSchema } from "@/lib/validations/club-rating";

type Params = { id: string; memberId: string };

export const PUT = route<Params>("PUT /api/league/clubs/[id]/members/[memberId]", { ns: "common" }, async (request, { id, memberId }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const { name, fideId, nationalId, active } = await parseBody(request, clubMemberSchema, { ns: "common", key: "validationFailed" });
  const { count } = await db.clubMember.updateMany({
    where: { id: memberId, clubId: id },
    data: { name, fideId: fideId || null, nationalId: nationalId || null, ...(active === undefined ? {} : { active }) },
  });
  if (count === 0) await clubRowNotFound();
  return NextResponse.json({ success: true });
});

/**
 * Remove a member: deleted when nothing depends on them, else marked as left
 * — their games stay, the ratings of their opponents come from them. The
 * account link ends either way.
 */
export const DELETE = route<Params>("DELETE /api/league/clubs/[id]/members/[memberId]", { ns: "common" }, async (_request, { id, memberId }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const removed = await db.$transaction(async (tx) => {
    const left = await tx.clubMember.updateMany({
      where: { id: memberId, clubId: id },
      data: { active: false, userId: null, inviteTokenHash: null, inviteExpiresAt: null },
    });
    if (left.count === 0) return null;
    // A tournament of the club may hold their games too (matched by identity, not by a key).
    const tournaments = await tx.clubTournament.count({ where: { clubId: id } });
    if (tournaments > 0) return "left";
    const unused = await tx.clubMember.deleteMany({ where: { id: memberId, whiteGames: { none: {} }, blackGames: { none: {} } } });
    return unused.count > 0 ? "deleted" : "left";
  });
  if (!removed) await clubRowNotFound();
  return NextResponse.json({ removed });
});
