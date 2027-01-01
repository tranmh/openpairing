import { localeFormat } from "@/lib/locale-format";
import { Cron } from "croner";
import { db } from "@/lib/db";
import { REAL_TOURNAMENT } from "@/lib/test-copy";
import { ALL_STAGES_COMPLETED, LISTED_TOURNAMENT_WHERE, MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import { sendEmail } from "@/lib/email";
import { isOptedOut, makeUnsubscribeUrl } from "@/lib/email/preferences";
import { getEmailTranslations } from "@/lib/email/locale";
import { escapeHtml } from "@/lib/email-templates";
import type { Prisma, ReminderKind } from "@/generated/prisma/client";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { sendSurveyMails } from "@/lib/survey/mail";
import { notifyTournamentCompleted, type CompletedMailResult } from "@/lib/notify/tournament-completed";
import { groupByNormalizedEmail } from "@/lib/notify/recipient-groups";
import { isUniqueViolation } from "@/lib/db-errors";
import { notifyAdmin } from "@/lib/notify/notify-admin";

let job: Cron | null = null;

interface ReminderWindow {
  kind: ReminderKind;
  daysAhead: number;
  windowHours: number;
}

const WINDOWS: ReminderWindow[] = [
  { kind: "SEVEN_DAYS", daysAhead: 7, windowHours: 12 },
  { kind: "ONE_DAY", daysAhead: 1, windowHours: 12 },
];

/**
 * One admin alert for a mail run in which every attempted send failed (final
 * review, finding 7): the transport is down or refuses, and nobody else would
 * notice. One per run, not per recipient; notifyAdmin honours
 * notify.adminEnabled and dedups by the fingerprint.
 */
async function alertIfEverySendFailed(job: string, run: { sent: number; failed: number }): Promise<void> {
  if (run.failed === 0 || run.sent > 0) return;
  await notifyAdmin({
    category: "CRON_FAILED",
    fingerprintKey: `${job}-sends`,
    subject: `[OpenPairing] ${job}: every mail of the run failed`,
    context: { job, failed: run.failed },
  });
}

/** One admin alert for a mail run that threw (the cron's catch), as the other crons do. */
function alertCronFailed(job: string, error: unknown): void {
  void notifyAdmin({
    category: "CRON_FAILED",
    fingerprintKey: `${job}-cron`,
    subject: `[OpenPairing] ${job} cron failed`,
    error,
  });
}

/**
 * Daily nightly cron at 06:00 Europe/Berlin — bundles per-registrant reminders
 * (T-7 days and T-1 day), then the tournament-completed mails and the surveys. Idempotent via
 * ReminderSent. A run that throws, or whose every attempted send failed,
 * alerts an admin once.
 */
export function startTournamentRemindersCron(): void {
  if (job) return;

  job = new Cron("0 6 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await runTournamentReminders();
    } catch (error) {
      console.error("[Reminders] Cron failed:", error);
      alertCronFailed("tournament reminders", error);
    }
    try {
      await runTournamentCompletedMails();
    } catch (error) {
      console.error("[TournamentCompleted] Cron failed:", error);
      alertCronFailed("tournament-completed mails", error);
    }
    try {
      await runSurveyMails();
    } catch (error) {
      console.error("[Survey] Cron failed:", error);
      alertCronFailed("survey mails", error);
    }
  });

  console.log("[Reminders] Cron scheduled: daily 06:00 Europe/Berlin");
}

export async function runTournamentReminders(now: Date = new Date()): Promise<void> {
  // Sends attempted in this run: through, or failed (refused, thrown, or a
  // recipient's processing failed).
  const run = { sent: 0, failed: 0 };
  for (const window of WINDOWS) {
    const target = new Date(now.getTime() + window.daysAhead * 24 * 60 * 60 * 1000);
    const lo = new Date(target.getTime() - window.windowHours * 60 * 60 * 1000);
    const hi = new Date(target.getTime() + window.windowHours * 60 * 60 * 1000);

    const tournaments = await db.tournament.findMany({
      where: {
        dateFrom: { gte: lo, lte: hi },
        status: { in: ["SETUP", "IN_PROGRESS"] },
        // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
        ...REAL_TOURNAMENT,
        ...MAIN_TOURNAMENT,
      },
      include: {
        roundSchedules: { orderBy: { roundNumber: "asc" } },
      },
    });

    for (const tournament of tournaments) {
      const players = await db.player.findMany({
        where: {
          tournamentId: tournament.id,
          active: true,
          email: { not: null },
        },
        select: {
          id: true,
          name: true,
          email: true,
          preferredLocale: true,
        },
      });

      // One reminder per normalized address (all its players, its most
      // frequent locale): never one per casing or locale of one parent.
      const groups = groupByNormalizedEmail(players);

      for (const group of groups) {
        // Each (tournament, email, kind) reminder is single-shot: the ±windowHours
        // match is only true on the one nightly run whose "now" lands inside it,
        // so a failure here is NOT retried tomorrow (the window has moved on).
        // An unrelated recipient's transient DB/lookup error must not abort
        // processing of every other tournament/recipient still queued in this
        // run — isolate per-group so one failure can only cost that one
        // reminder, not the whole night's batch.
        try {
          if (await isOptedOut(group.email, "REMINDER")) continue;

          // Claim, then send: the ReminderSent row first (a unique violation
          // = already reminded, or another run has the address), released
          // again when the send fails.
          const key = { tournamentId: tournament.id, email: group.email, kind: window.kind };
          try {
            await db.reminderSent.create({ data: key });
          } catch (claimErr) {
            if (isUniqueViolation(claimErr)) continue;
            throw claimErr;
          }

          // A refused mail (sendEmail resolves { ok: false }) or any error
          // after the claim releases it; neither is audited.
          const sent = await (async () => {
            const t = await getEmailTranslations(group.locale, "email.reminder");
            const tCommon = await getEmailTranslations(group.locale, "common");
            const baseUrl = getServerBaseUrl();
            const portalUrl = `${baseUrl}/public/tournaments/${tournament.publicSlug || tournament.id}/portal`;
            const unsubUrl = makeUnsubscribeUrl(baseUrl, group.email, "REMINDER");

            // player.name / tournament.name / tournament.location come from public
            // self-registration & arbiter input — never raw-interpolate into HTML.
            // Any unescaped value reaching the email body is stored XSS / phishing-
            // link injection landing in every recipient mailbox. The subject below
            // is a plaintext mail header (not HTML), so it is intentionally left
            // unescaped, matching tournament-completed.ts precedent.
            const playerList = group.players.map((p) => `<li>${escapeHtml(p.name)}</li>`).join("");
            const subject = window.kind === "SEVEN_DAYS"
              ? t("subjectSevenDays", { tournament: tournament.name })
              : t("subjectOneDay", { tournament: tournament.name });

            const html = `
              <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
                <h2>${t("title")}</h2>
                <p>${t("intro", { tournament: escapeHtml(tournament.name) })}</p>
                <ul>${playerList}</ul>
                ${tournament.dateFrom ? `<p><strong>${t("startsOn")}</strong> ${localeFormat(group.locale).day(tournament.dateFrom)}</p>` : ""}
                ${tournament.location ? `<p><strong>${t("location")}</strong> ${escapeHtml(tournament.location)}</p>` : ""}
                <p style="text-align: center; margin: 32px 0;">
                  <a href="${portalUrl}" style="display: inline-block; padding: 12px 24px; background: #18181b; color: #fff; text-decoration: none; border-radius: 6px;">${tCommon("openPortal")}</a>
                </p>
                <p style="font-size: 12px; color: #666; margin-top: 32px;">
                  <a href="${unsubUrl}" style="color: #666;">${t("unsubscribe")}</a>
                </p>
              </div>
            `;

            return (await sendEmail({ to: group.email, subject, html })).ok;
          })().catch((sendErr: unknown) => {
            console.error(`[Reminders] send failed for tournament ${tournament.id} (${window.kind}):`, sendErr);
            return false;
          });
          if (!sent) {
            console.error(`[Reminders] reminder not sent for tournament ${tournament.id} (${window.kind})`);
            await db.reminderSent.deleteMany({ where: key });
            run.failed++;
            continue;
          }
          run.sent++;

          try {
            const { logAudit, systemActor, hashEmail } = await import("@/lib/audit");
            await logAudit({
              tournamentId: tournament.id,
              actor: systemActor("reminder-cron"),
              type: "SYSTEM_REMINDER_SENT",
              meta: { kind: window.kind, emailHash: hashEmail(group.email), playerCount: group.players.length },
            });
          } catch (auditErr) {
            console.error("[Reminders] audit row failed:", auditErr);
          }
        } catch (groupErr) {
          console.error(
            `[Reminders] failed to process reminder for tournament ${tournament.id} (${window.kind}, recipient hash unavailable pre-audit):`,
            groupErr,
          );
          run.failed++;
        }
      }
    }
  }
  await alertIfEverySendFailed("tournament reminders", run);
}

/** A finished tournament is mailed while its completedAt lies within this window... */
export const COMPLETED_MAIL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** ...and at least this long ago (time for result corrections: a reopen clears completedAt). */
export const COMPLETED_MAIL_GRACE_MS = 2 * 60 * 60 * 1000;

export interface CompletedMailsRun {
  tournaments: number;
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * The tournament-completed mail (docs/plans/player-journey-bundle.md, C1),
 * sent from this cron instead of from the writers of COMPLETED: every real,
 * published COMPLETED tournament whose `completedAt` — stamped by the writers of
 * COMPLETED, cleared when the status leaves it, never set by an import or a
 * copy — lies between 7 days and 2 hours ago (a result corrected right after
 * the end reopens the tournament and clears the clock). Tournaments
 * finished before the column existed hold NULL and are never mailed
 * automatically. `notifyTournamentCompleted` mails each email once; a mail
 * the transport refused is not recorded and is tried again by the next run
 * while the tournament is in the window.
 */
export function runTournamentCompletedMails(now: Date = new Date()): Promise<CompletedMailsRun> {
  return mailFinished("tournament-completed mails", {}, notifyTournamentCompleted, now);
}

/** The survey of a finished tournament, in the same days after its end. */
export function runSurveyMails(now: Date = new Date()): Promise<CompletedMailsRun> {
  return mailFinished("survey mails", { survey: { isNot: null } }, sendSurveyMails, now);
}

async function mailFinished(job: string, only: Prisma.TournamentWhereInput, send: (tournamentId: string) => Promise<CompletedMailResult>, now: Date): Promise<CompletedMailsRun> {
  // The end of the last stage is the end.
  const since = new Date(now.getTime() - COMPLETED_MAIL_WINDOW_MS);
  const until = new Date(now.getTime() - COMPLETED_MAIL_GRACE_MS);
  const tournaments = await db.tournament.findMany({
    where: {
      // The whole tournament, all its stages.
      ...ALL_STAGES_COMPLETED,
      // Published only (its portal and reports are public), never a test copy
      // (docs/plans/arbiter-flexibility.md, Phase 6).
      ...LISTED_TOURNAMENT_WHERE,
      ...only,
      AND: [{ OR: [{ completedAt: { gte: since } }, { stageLinks: { some: { target: { completedAt: { gte: since } } } } }] }, { stageLinks: { none: { target: { completedAt: { gt: until } } } } }],
      completedAt: { lte: until },
    },
    select: { id: true },
  });

  const run: CompletedMailsRun = { tournaments: tournaments.length, sent: 0, skipped: 0, failed: 0 };
  for (const { id } of tournaments) {
    try {
      const r = await send(id);
      run.sent += r.sent;
      run.skipped += r.skipped;
      run.failed += r.failed;
    } catch (error) {
      console.error(`[TournamentCompleted] ${job}: tournament ${id} failed:`, error);
      run.failed++;
    }
  }
  await alertIfEverySendFailed(job, run);
  return run;
}
