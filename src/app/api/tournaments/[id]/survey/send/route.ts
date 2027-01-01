import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { sendSurveyMails } from "@/lib/survey/mail";

/** Sends the survey's mails now; an address already mailed is skipped. */
export const POST = route<{ id: string }>("POST /api/tournaments/[id]/survey/send", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  const t = await getTranslations("tournamentApi");
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, select: { status: true, isTestCopy: true, visibility: true } });
  const refused = tournament.isTestCopy ? "notifyCompletedTestCopy" : tournament.status !== "COMPLETED" ? "notifyCompletedNotFinished" : tournament.visibility !== "PUBLISHED" ? "notifyCompletedNotPublished" : null;
  if (refused) return NextResponse.json({ error: t(refused) }, { status: 409 });
  return NextResponse.json(await sendSurveyMails(id));
});
