/**
 * The mail to a tournament's owner about a new online registration
 * (docs/plans/knockout-live-tree.md): tournament, player or team, club, time,
 * and the link to the registrations. One mail per submit, sent after the
 * commit. Never throws: a registration stands whatever becomes of the mail.
 */
import { getTranslations } from "next-intl/server";
import { defaultLocale } from "@/i18n/config";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { localeFormat } from "@/lib/locale-format";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

export interface NewRegistration {
  tournamentId: string;
  /** The team of a team registration. */
  team?: string;
  /** `fideCheck`: NAME_DIFFERS and UNCHECKED are for the arbiter to look at. */
  players: readonly { name: string; club?: string; fideCheck?: string | null }[];
  /** An entry changed or withdrawn by whoever made it; absent: a new one. */
  change?: "update" | "withdraw";
  at: Date;
}

const SUBJECT = { new: "email.registrationNoticeSubject", update: "email.registrationChangedSubject", withdraw: "email.registrationWithdrawnSubject" } as const;

export async function notifyNewRegistration(registration: NewRegistration): Promise<void> {
  try {
    const tournament = await db.tournament.findUnique({
      where: { id: registration.tournamentId },
      select: { name: true, createdBy: { select: { email: true } } },
    });
    if (!tournament?.createdBy.email) return;
    // An account stores no language: the site's own.
    const t = await getTranslations({ locale: defaultLocale });
    const names = registration.players.map((p) => (p.club?.trim() ? `${p.name} (${p.club.trim()})` : p.name));
    const rows: [string, string][] = [
      [t("tournament.tournament"), tournament.name],
      ...(registration.team ? [[t("team.team"), registration.team] as [string, string]] : []),
      [t("player.players"), names.join(", ")],
      ...registration.players
        .filter((p) => p.fideCheck === "NAME_DIFFERS" || p.fideCheck === "UNCHECKED")
        .map((p) => [t("registration.fideCheck"), `${p.name}: ${t(p.fideCheck === "UNCHECKED" ? "registration.fideUnchecked" : "registration.fideNameDiffers")}`] as [string, string]),
      [t("admin.auditColTime"), localeFormat(defaultLocale).dateTime(registration.at)],
    ];
    const subject = t(SUBJECT[registration.change ?? "new"], { name: registration.team ?? registration.players[0]?.name ?? "", tournament: tournament.name });
    const link = `${getServerBaseUrl()}/tournaments/${registration.tournamentId}/registrations`;
    await sendEmail({
      to: tournament.createdBy.email,
      subject,
      html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1a1a;"><h2>${escapeHtml(subject)}</h2>${rows
        .map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`)
        .join("")}<p style="margin: 32px 0;"><a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 24px; background-color: #18181b; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 500;">${escapeHtml(
        t("registration.registrations"),
      )}</a></p></div>`,
    });
  } catch (err) {
    console.error("[new-registration] mail to the owner failed", err);
  }
}
