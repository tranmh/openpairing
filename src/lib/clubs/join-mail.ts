/**
 * The mails about a request to join a club: to the club's admins and creator
 * when it arrives, to the requester when it is decided. After the commit;
 * never throws. An account stores no language: the site's own.
 */
import { getTranslations } from "next-intl/server";
import { defaultLocale } from "@/i18n/config";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { groupByNormalizedEmail } from "@/lib/notify/recipient-groups";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

function html(title: string, paragraphs: readonly string[], button: { path: string; label: string } | null): string {
  return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1a1a;"><h2>${escapeHtml(title)}</h2>${paragraphs
    .map((p) => `<p style="white-space: pre-line;">${escapeHtml(p)}</p>`)
    .join("")}${
    button
      ? `<p style="margin: 32px 0;"><a href="${escapeHtml(getServerBaseUrl() + button.path)}" style="display: inline-block; padding: 12px 24px; background-color: #18181b; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 500;">${escapeHtml(button.label)}</a></p>`
      : ""
  }</div>`;
}

export async function mailJoinRequest(clubId: string, name: string, message: string | null): Promise<void> {
  try {
    const PERSON = { select: { email: true, name: true } } as const;
    const club = await db.leagueClub.findUnique({
      where: { id: clubId },
      select: { name: true, createdBy: PERSON, officials: { where: { role: "CLUB_ADMIN" }, select: { user: PERSON } } },
    });
    if (!club) return;
    const t = await getTranslations({ locale: defaultLocale, namespace: "clubJoin.mail" });
    const subject = t("requestSubject", { name, club: club.name });
    const body = html(subject, [...(message ? [message] : []), t("requestBody")], { path: `/league/my/clubs/${clubId}/rating/settings`, label: t("requestButton") });
    const people = [club.createdBy, ...club.officials.map((o) => o.user)].filter((u) => u.email);
    for (const { email } of groupByNormalizedEmail(people.map((u) => ({ ...u, preferredLocale: defaultLocale })))) await sendEmail({ to: email, subject, html: body });
  } catch (err) {
    console.error("[club-join] mail to the club failed", err);
  }
}

export async function mailJoinDecision(clubId: string, userId: string, accepted: boolean): Promise<void> {
  try {
    const [club, user] = await Promise.all([
      db.leagueClub.findUnique({ where: { id: clubId }, select: { name: true } }),
      db.user.findUnique({ where: { id: userId }, select: { email: true } }),
    ]);
    if (!club || !user?.email) return;
    const t = await getTranslations({ locale: defaultLocale, namespace: "clubJoin.mail" });
    const key = accepted ? "accepted" : "declined";
    const subject = t(`${key}Subject`, { club: club.name });
    const button = accepted ? { path: `/league/my/clubs/${clubId}/tournaments`, label: t("acceptedButton") } : null;
    await sendEmail({ to: user.email, subject, html: html(subject, [t(`${key}Body`, { club: club.name })], button) });
  } catch (err) {
    console.error("[club-join] mail to the requester failed", err);
  }
}
