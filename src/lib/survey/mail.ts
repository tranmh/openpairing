/** The survey's mail: one per address, with a personal link for each of its players (docs/plans/score-sheets-dwz-surveys-readability.md). */
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import { hashEmail, logAudit, systemActor } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { getEmailTranslations } from "@/lib/email/locale";
import { isOptedOut, makeUnsubscribeUrl } from "@/lib/email/preferences";
import { groupByNormalizedEmail } from "@/lib/notify/recipient-groups";
import { completedMailRecipientsWhere, type CompletedMailResult } from "@/lib/notify/tournament-completed";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { surveyKey } from "./store";

/**
 * Once per address (`ReminderSent`, claimed before the mail is sent and
 * released when it fails). Who has answered already is mailed too: leaving
 * them out would tell from the mails who took part.
 */
export async function sendSurveyMails(tournamentId: string): Promise<CompletedMailResult> {
  const result: CompletedMailResult = { sent: 0, skipped: 0, failed: 0 };
  const tournament = await db.tournament.findFirst({ where: { ...PUBLISHED_TOURNAMENT_WHERE, id: tournamentId, status: "COMPLETED", survey: { isNot: null } }, select: { id: true, name: true, publicSlug: true } });
  if (!tournament) return result;
  const players = await db.player.findMany({ where: completedMailRecipientsWhere(tournamentId), select: { id: true, name: true, email: true, preferredLocale: true } });
  const page = `${getServerBaseUrl()}/public/tournaments/${encodeURIComponent(tournament.publicSlug || tournament.id)}/survey`;
  for (const { email, locale, players: group } of groupByNormalizedEmail(players)) {
    const key = { tournamentId, email, kind: "SURVEY" as const };
    try {
      if (await isOptedOut(email, "TOURNAMENT_COMPLETED")) {
        result.skipped++;
        continue;
      }
      await db.reminderSent.create({ data: key });
    } catch (err) {
      if (isUniqueViolation(err)) result.skipped++;
      else {
        console.error(`[Survey] claim failed for tournament ${tournamentId}:`, err);
        result.failed++;
      }
      continue;
    }
    const ok = await (async () => {
      const t = await getEmailTranslations(locale, "email.survey");
      const links = group.map((p) => `<li><a href="${page}?key=${encodeURIComponent(surveyKey(tournament.id, p.id))}">${t("link", { name: escapeHtml(p.name) })}</a></li>`).join("");
      const unsubscribe = (await getEmailTranslations(locale, "email.tournamentCompleted"))("unsubscribe");
      const html = `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
        <h2>${t("title", { tournament: escapeHtml(tournament.name) })}</h2>
        <p>${t("intro")}</p>
        <ul>${links}</ul>
        <p style="font-size: 12px; color: #666; margin-top: 32px;"><a href="${makeUnsubscribeUrl(getServerBaseUrl(), email, "TOURNAMENT_COMPLETED")}" style="color: #666;">${unsubscribe}</a></p>
      </div>`;
      return (await sendEmail({ to: email, subject: t("subject", { tournament: tournament.name }), html })).ok;
    })().catch((err: unknown) => {
      console.error(`[Survey] mail failed for tournament ${tournamentId}:`, err);
      return false;
    });
    if (!ok) {
      await db.reminderSent.deleteMany({ where: key }).catch((err: unknown) => console.error(`[Survey] releasing the claim failed for tournament ${tournamentId}:`, err));
      result.failed++;
      continue;
    }
    result.sent++;
    await logAudit({ tournamentId, actor: systemActor("survey-mail"), type: "SYSTEM_REMINDER_SENT", meta: { kind: "SURVEY", emailHash: hashEmail(email), playerCount: group.length } }).catch((err: unknown) => console.error(`[Survey] audit row failed for tournament ${tournamentId}:`, err));
  }
  return result;
}
