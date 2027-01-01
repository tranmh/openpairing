import { NextResponse } from "next/server";
import { refuseJoin } from "@/lib/api/club-join";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { mailJoinDecision } from "@/lib/clubs/join-mail";
import { decideJoinRequest } from "@/lib/clubs/join-requests";
import { clubJoinDecisionSchema } from "@/lib/validations/club-rating";

type Params = { id: string; requestId: string };

/** Accept a request (as a new member or as one without an account) or decline it; the requester hears of it. */
export const POST = route<Params>("POST /api/league/clubs/[id]/join-requests/[requestId]/decision", { ns: "common" }, async (request, { id, requestId }) => {
  authed(await requireClubRatingAccess(id, { adminOnly: true }));
  const { action, memberId } = await parseBody(request, clubJoinDecisionSchema, { ns: "common", key: "validationFailed" });
  const result = await decideJoinRequest({ clubId: id, requestId, accept: action === "accept", memberId });
  if ("refused" in result) return refuseJoin(result.refused);
  await mailJoinDecision(id, result.userId, action === "accept");
  return NextResponse.json({ success: true });
});
