import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { notifyTournamentCompleted } from "@/lib/notify/tournament-completed";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/**
 * POST: the arbiter's "send reports now" (docs/plans/player-journey-bundle.md,
 * C1). The daily cron sends the tournament-completed mail between 2 hours
 * and 7 days after the tournament reached COMPLETED (completedAt); this
 * sends it at once, with the same once-per-email claim (ReminderSent), so an
 * address already mailed is skipped. Refused (409, with the reason) for a
 * test copy, before the tournament is COMPLETED and while it is unpublished.
 * Answers { sent, skipped, failed } (email addresses); audited as
 * TOURNAMENT_COMPLETED_MAIL_SENT (non-public) with those counts, each mail
 * also as SYSTEM_REMINDER_SENT by the notifier.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/notify-completed",
  { ns: "common" },
  async (_request, { id }) => {
    const { session } = authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { status: true, isTestCopy: true, visibility: true },
    });
    if (!tournament) {
      return NextResponse.json({ error: (await getTranslations("common"))("notFound") }, { status: 404 });
    }
    const t = await getTranslations("tournamentApi");
    if (tournament.isTestCopy) {
      return NextResponse.json(
        { error: t("notifyCompletedTestCopy"), code: "TEST_COPY_NO_MAIL" },
        { status: 409 },
      );
    }
    if (tournament.status !== "COMPLETED") {
      return NextResponse.json(
        { error: t("notifyCompletedNotFinished"), code: "TOURNAMENT_NOT_COMPLETED" },
        { status: 409 },
      );
    }

    // A DRAFT tournament has no public portal or report to link to.
    if (tournament.visibility !== "PUBLISHED") {
      return NextResponse.json(
        { error: t("notifyCompletedNotPublished"), code: "TOURNAMENT_NOT_PUBLISHED" },
        { status: 409 },
      );
    }

    const result = await notifyTournamentCompleted(id);
    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "TOURNAMENT_COMPLETED_MAIL_SENT",
      entity: { type: "tournament", id },
      meta: { ...result },
    });
    return NextResponse.json(result);
  },
);
