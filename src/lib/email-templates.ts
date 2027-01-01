import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";

const baseStyle = `
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  max-width: 560px;
  margin: 0 auto;
  padding: 24px;
  color: #1a1a1a;
`;

const buttonStyle = `
  display: inline-block;
  padding: 12px 24px;
  background-color: #18181b;
  color: #ffffff;
  text-decoration: none;
  border-radius: 6px;
  font-weight: 500;
`;

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrap(content: string): string {
  return `<div style="${baseStyle}">${content}</div>`;
}

export async function magicLinkEmail(
  tournamentName: string,
  portalUrl: string
): Promise<string> {
  const t = await getTranslations("email");
  return wrap(`
    <h2>${t("magicLinkTitle")}</h2>
    <p>${t("magicLinkRequested")} <strong>${escapeHtml(tournamentName)}</strong>.</p>
    <p>${t("magicLinkAction")}</p>
    <p style="text-align: center; margin: 32px 0;">
      <a href="${portalUrl}" style="${buttonStyle}">${t("magicLinkButton")}</a>
    </p>
  `);
}

export async function registrationReceivedEmail(
  tournamentName: string,
  playerName: string,
  /** The page to change or withdraw each entry on: the tournament's for an account, else a personal link. */
  manage: readonly { name: string; url: string }[] = [],
  /** Entries that went on the waiting list, with their place in it. */
  waiting: readonly { name: string; place: number }[] = [],
): Promise<string> {
  const t = await getTranslations("email");
  const links = [...new Map(manage.map((m) => [m.url, m])).values()];
  return wrap(`
    <h2>${t("registrationReceivedTitle")}</h2>
    <p>${t("registrationReceivedBody")} <strong>${escapeHtml(playerName)}</strong> ${t("registrationReceivedIn")} <strong>${escapeHtml(tournamentName)}</strong> ${t("registrationReceivedStatus")}</p>
    ${waiting.map((w) => `<p><strong>${escapeHtml(t("waitlistJoined", { name: w.name, place: w.place }))}</strong></p>`).join("")}
    <p>${t("registrationReceivedNote")}</p>
    ${links.length > 0 ? `<p>${t("registrationManageNote")}</p>` : ""}
    ${links.map((m) => `<p style="text-align: center; margin: 24px 0;"><a href="${escapeHtml(m.url)}" style="${buttonStyle}">${t("registrationManageButton")}${links.length > 1 ? `: ${escapeHtml(m.name)}` : ""}</a></p>`).join("")}
  `);
}

/** A place came up for somebody on the waiting list; the link opens the entry, to give the place back. */
export async function waitlistPromotedEmail(locale: Locale, tournamentName: string, playerName: string, url: string): Promise<string> {
  const t = await getTranslations({ locale, namespace: "email" });
  return wrap(`
    <h2>${t("waitlistPromotedSubject")}</h2>
    <p>${escapeHtml(t("waitlistPromotedBody", { name: playerName, tournament: tournamentName }))}</p>
    <p>${t("waitlistPromotedCancel")}</p>
    <p style="text-align: center; margin: 24px 0;"><a href="${escapeHtml(url)}" style="${buttonStyle}">${t("waitlistPromotedButton")}</a></p>
  `);
}

/** To the owner: the mail above did not go out. */
export async function waitlistMailFailedEmail(locale: Locale, tournamentName: string, playerName: string, address: string, url: string): Promise<string> {
  const t = await getTranslations({ locale, namespace: "email" });
  return wrap(`
    <h2>${t("waitlistMailFailedSubject")}</h2>
    <p>${escapeHtml(t("waitlistMailFailedBody", { name: playerName, tournament: tournamentName, email: address }))}</p>
    <p style="text-align: center; margin: 24px 0;"><a href="${escapeHtml(url)}" style="${buttonStyle}">${t("waitlistOpen")}</a></p>
  `);
}

export async function registrationApprovedEmail(
  tournamentName: string,
  playerName: string,
  portalUrl: string
): Promise<string> {
  const t = await getTranslations("email");
  return wrap(`
    <h2>${t("registrationApprovedTitle")}</h2>
    <p>${t("registrationReceivedBody")} <strong>${escapeHtml(playerName)}</strong> ${t("registrationReceivedIn")} <strong>${escapeHtml(tournamentName)}</strong> ${t("registrationApprovedBody")}</p>
    <p>${t("registrationApprovedPortal")}</p>
    <p style="text-align: center; margin: 32px 0;">
      <a href="${portalUrl}" style="${buttonStyle}">${t("magicLinkButton")}</a>
    </p>
  `);
}

export async function registrationRejectedEmail(
  tournamentName: string,
  playerName: string,
  note?: string
): Promise<string> {
  const t = await getTranslations("email");
  const noteHtml = note
    ? `<p><strong>${t("registrationRejectedReason")}</strong> ${escapeHtml(note)}</p>`
    : "";
  return wrap(`
    <h2>${t("registrationRejectedTitle")}</h2>
    <p>${t("registrationReceivedBody")} <strong>${escapeHtml(playerName)}</strong> ${t("registrationReceivedIn")} <strong>${escapeHtml(tournamentName)}</strong> ${t("registrationRejectedBody")}</p>
    ${noteHtml}
    <p>${t("registrationRejectedNote")}</p>
  `);
}

export async function passwordResetEmail(
  resetUrl: string
): Promise<string> {
  const t = await getTranslations("email");
  return wrap(`
    <h2>${t("passwordResetTitle")}</h2>
    <p>${t("passwordResetBody")}</p>
    <p>${t("passwordResetAction")}</p>
    <p style="text-align: center; margin: 32px 0;">
      <a href="${resetUrl}" style="${buttonStyle}">${t("passwordResetButton")}</a>
    </p>
    <p style="color: #666; font-size: 14px;">${t("passwordResetExpiry")}</p>
  `);
}

export async function resultConfirmationRequestEmail(
  tournamentName: string,
  opponentName: string,
  claimedResult: string,
  portalUrl: string
): Promise<string> {
  const t = await getTranslations("email");
  return wrap(`
    <h2>${t("resultConfirmTitle")}</h2>
    <p>${t("resultConfirmOpponent")} <strong>${escapeHtml(opponentName)}</strong> ${t("resultConfirmBody")} <strong>${escapeHtml(tournamentName)}</strong>:</p>
    <p style="text-align: center; font-size: 18px; font-weight: bold; margin: 24px 0;">${escapeHtml(claimedResult)}</p>
    <p>${t("resultConfirmAction")}</p>
    <p style="text-align: center; margin: 32px 0;">
      <a href="${portalUrl}" style="${buttonStyle}">${t("resultConfirmButton")}</a>
    </p>
  `);
}
