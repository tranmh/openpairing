import { WHOLE_STATUS_SELECT, wholeStatus } from "@/lib/main-tournament/where";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import { sendEmail } from "@/lib/email";
import { isOptedOut, makeUnsubscribeUrl } from "@/lib/email/preferences";
import { getEmailTranslations } from "@/lib/email/locale";
import { escapeHtml } from "@/lib/email-templates";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { groupByNormalizedEmail } from "./recipient-groups";
import { logAudit, systemActor, hashEmail } from "@/lib/audit";

/**
 * The players a finished tournament reports to (docs/plans/player-journey-bundle.md,
 * C1): every player with an email who is still active, and a withdrawn player
 * who played at least one game (a pairing against an opponent, or a board of
 * a team match). The Player rows of SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM are
 * the board players, so one predicate covers all seven types. The portal's
 * personal-report card lists the same players.
 */
export function completedMailRecipientsWhere(tournamentId: string): Prisma.PlayerWhereInput {
  return {
    tournamentId,
    email: { not: null },
    OR: [
      { active: true },
      { whitePairings: { some: { blackPlayerId: { not: null } } } },
      { blackPairings: { some: {} } },
      { whiteBoardPairings: { some: {} } },
      { blackBoardPairings: { some: {} } },
    ],
  };
}

/**
 * A finished tournament reports to its players only while it is COMPLETED
 * (not reopened meanwhile) and published (`PUBLISHED_TOURNAMENT_WHERE`): a
 * DRAFT tournament has no public portal or report, and a test copy
 * (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
 */
function isMailable(t: { status: string; visibility: string; isTestCopy: boolean }): boolean {
  return (
    t.status === "COMPLETED" &&
    t.visibility === PUBLISHED_TOURNAMENT_WHERE.visibility &&
    t.isTestCopy === PUBLISHED_TOURNAMENT_WHERE.isTestCopy
  );
}

export interface CompletedMailResult {
  /** Email addresses mailed by this call. */
  sent: number;
  /** Addresses already claimed (ReminderSent row) or opted out. */
  skipped: number;
  /**
   * Addresses whose mail failed; their claim is released, so the button or a
   * daily run while the tournament is in the cron's window (completed 2 hours
   * to 7 days ago) tries again.
   */
  failed: number;
}

type Recipient = { id: string; name: string; email: string | null; preferredLocale: string };

/**
 * Sends the tournament-completed mail: one per normalized email of the
 * recipients (`groupByNormalizedEmail`: trim + lowercase, the group's most
 * frequent locale), listing the email's players and linking to the
 * tournament's portal page, where the personal reports are. The mail carries
 * no login: the recipient requests a sign-in link on that page. Once per
 * (tournament, email), claim then send: the ReminderSent row of kind
 * TOURNAMENT_COMPLETED is created first (a unique violation → skipped), the
 * mail sent, and the row deleted again when the send failed, so a later call
 * retries: the button at any time, the cron only while the tournament is in
 * its window (completed 2 hours to 7 days ago). A release that fails itself
 * leaves the row: that address is not retried. Called by the daily cron
 * (`runTournamentCompletedMails`) and by the arbiter's "send now"
 * (`POST /api/tournaments/[id]/notify-completed`). Only a published,
 * COMPLETED real tournament mails (`isMailable`).
 */
export async function notifyTournamentCompleted(tournamentId: string): Promise<CompletedMailResult> {
  const result: CompletedMailResult = { sent: 0, skipped: 0, failed: 0 };
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, name: true, publicSlug: true, isTestCopy: true, status: true, visibility: true, followUpOf: { select: { id: true } }, ...WHOLE_STATUS_SELECT },
  });
  // One mail for the whole tournament, after its last stage.
  if (!tournament || tournament.followUpOf || !isMailable({ ...tournament, status: wholeStatus(tournament) })) return result;

  const players: Recipient[] = await db.player.findMany({
    where: completedMailRecipientsWhere(tournamentId),
    select: { id: true, name: true, email: true, preferredLocale: true },
  });

  const slug = tournament.publicSlug || tournament.id;
  const baseUrl = getServerBaseUrl();
  for (const { email, locale, players: group } of groupByNormalizedEmail(players)) {
    // Claim, then send: the ReminderSent row is written first, so the cron
    // and the arbiter's button running at once never both mail; a unique
    // violation means another sender has (or had) the address.
    const key = { tournamentId, email, kind: "TOURNAMENT_COMPLETED" as const };
    try {
      if (await isOptedOut(email, "TOURNAMENT_COMPLETED")) {
        result.skipped++;
        continue;
      }
      await db.reminderSent.create({ data: key });
    } catch (err) {
      if (isUniqueViolation(err)) {
        result.skipped++;
        continue;
      }
      console.error(`[TournamentCompleted] claim failed for tournament ${tournamentId}:`, err);
      result.failed++;
      continue;
    }
    let ok = false;
    try {
      ({ ok } = await sendEmail({
        to: email,
        subject: (await getEmailTranslations(locale, "email.tournamentCompleted"))("subject", {
          tournament: tournament.name,
        }),
        html: await mailHtml(tournament, slug, baseUrl, email, locale, group),
      }));
    } catch (err) {
      console.error(`[TournamentCompleted] mail failed for tournament ${tournamentId}:`, err);
    }
    if (!ok) {
      // Release the claim: the button, or the cron within its window, tries again. One
      // recipient's failure never costs the others their mail.
      await db.reminderSent.deleteMany({ where: key }).catch((err: unknown) => {
        console.error(`[TournamentCompleted] releasing the claim failed for tournament ${tournamentId}:`, err);
      });
      result.failed++;
      continue;
    }
    result.sent++;
    // Audited like the tournament reminders; best-effort, the mail is out.
    try {
      await logAudit({
        tournamentId,
        actor: systemActor("tournament-completed-mail"),
        type: "SYSTEM_REMINDER_SENT",
        meta: { kind: "TOURNAMENT_COMPLETED", emailHash: hashEmail(email), playerCount: group.length },
      });
    } catch (auditErr) {
      console.error(`[TournamentCompleted] audit row failed for tournament ${tournamentId}:`, auditErr);
    }
  }
  return result;
}

async function mailHtml(
  tournament: { id: string; name: string },
  slug: string,
  baseUrl: string,
  email: string,
  locale: string,
  group: Recipient[],
): Promise<string> {
  const t = await getEmailTranslations(locale, "email.tournamentCompleted");
  const tCommon = await getEmailTranslations(locale, "common");
  // No login in the mail (it is forwarded, archived, read on shared
  // devices): the tournament's portal page, where the recipient asks for
  // their own sign-in link. The email is not in the URL.
  const portalUrl = `${baseUrl}/public/tournaments/${encodeURIComponent(slug)}/portal`;
  const unsubUrl = makeUnsubscribeUrl(baseUrl, email, "TOURNAMENT_COMPLETED");
  // player.name / tournament.name come from public self-registration &
  // arbiter input — never raw-interpolate into HTML. Any unescaped name
  // reaching the email body is stored XSS / phishing-link injection
  // landing in every recipient mailbox.
  const playerList = group.map((p) => `<li>${escapeHtml(p.name)}</li>`).join("");
  return `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
        <h2>${t("title", { tournament: escapeHtml(tournament.name) })}</h2>
        <p>${t("intro")}</p>
        <ul>${playerList}</ul>
        <p>${t("signInHint")}</p>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${portalUrl}" style="display: inline-block; padding: 12px 24px; background: #18181b; color: #fff; text-decoration: none; border-radius: 6px;">${tCommon("openPortal")}</a>
        </p>
        <p style="font-size: 12px; color: #666; margin-top: 32px;">
          <a href="${unsubUrl}" style="color: #666;">${t("unsubscribe")}</a>
        </p>
      </div>
    `;
}
