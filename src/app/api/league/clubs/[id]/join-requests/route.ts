import { NextResponse } from "next/server";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { refuseJoin } from "@/lib/api/club-join";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireAuth } from "@/lib/auth-helpers";
import { mailJoinRequest } from "@/lib/clubs/join-mail";
import { openJoinRequest, withdrawJoinRequest } from "@/lib/clubs/join-requests";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clubJoinRequestSchema } from "@/lib/validations/club-rating";

type Params = { id: string };

/** Each request mails the club: no asking and withdrawing in a loop. */
const REQUESTS_PER_HOUR = 10;

/** Ask to join a club: any account that is no member; one open request per club. */
export const POST = route<Params>("POST /api/league/clubs/[id]/join-requests", { ns: "common" }, async (request, { id }) => {
  const { user } = authed(await requireAuth());
  const { message } = await parseBody(request, clubJoinRequestSchema, { ns: "common", key: "validationFailed" });
  const [club, account] = await Promise.all([
    db.leagueClub.findUnique({ where: { id }, select: { id: true } }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true } }),
  ]);
  if (!club) await clubRowNotFound();
  if (!(await consumeRateLimit(`club-join:${user.id}`, REQUESTS_PER_HOUR, 60 * 60 * 1000)).allowed) await refuseJoin("tooMany", 429);
  const refused = await openJoinRequest(id, user.id, message || null);
  if (refused) await refuseJoin(refused);
  await mailJoinRequest(id, account.name, message || null);
  return NextResponse.json({ success: true }, { status: 201 });
});

/** Withdraw the own open request. */
export const DELETE = route<Params>("DELETE /api/league/clubs/[id]/join-requests", { ns: "common" }, async (_request, { id }) => {
  const { user } = authed(await requireAuth());
  if (!(await withdrawJoinRequest(id, user.id))) await refuseJoin("closed");
  return NextResponse.json({ success: true });
});
