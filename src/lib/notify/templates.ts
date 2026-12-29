import { getTranslations } from "next-intl/server";
import type { NotifyCategory } from "./categories";
import { defaultLocale } from "@/i18n/config";

// These notify templates are invoked from crons / background jobs (daily
// summary, backup purge, FIDE/DWZ sync, watchdog) and from fire-and-forget
// `void notifyAdmin(...)` calls that may resolve after the request scope is
// torn down. The request-scoped positional form of getTranslations calls
// `headers()` under the hood and throws "headers() called outside request
// scope" in those contexts. Pin the locale explicitly so the translations
// resolve regardless of where the email is rendered. Admin alerts go to a
// small operator group; sending in defaultLocale (German) is the right
// default — recipient-specific localization can layer on later if needed.
const notifyT = () =>
  getTranslations({ locale: defaultLocale, namespace: "notifications" });

const baseStyle = `
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  max-width: 720px;
  margin: 0 auto;
  padding: 24px;
  color: #1a1a1a;
`;

const badgeStyle = `
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
`;

const infoBadgeStyle = `
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  background: #dcfce7;
  color: #166534;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
`;

const codeBlockStyle = `
  background: #f4f4f5;
  border: 1px solid #e4e4e7;
  border-radius: 6px;
  padding: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-x: auto;
`;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface AdminAlertInput {
  category: NotifyCategory;
  subject: string;
  errorMessage?: string;
  context?: Record<string, unknown>;
  occurrenceCount?: number;
}

export async function adminAlertEmail(input: AdminAlertInput): Promise<string> {
  const t = await notifyT();
  const env = process.env.NODE_ENV ?? "unknown";
  const host = process.env.HOSTNAME || process.env.HOST || "unknown";
  const sha = process.env.SOURCE_COMMIT || process.env.GIT_SHA || null;
  const ts = new Date().toISOString();

  const ctxJson = input.context
    ? escapeHtml(JSON.stringify(input.context, null, 2))
    : null;
  const errorBlock = input.errorMessage
    ? `<p><strong>${t("errorLabel")}</strong></p><pre style="${codeBlockStyle}">${escapeHtml(input.errorMessage)}</pre>`
    : "";
  const ctxBlock = ctxJson
    ? `<p><strong>${t("contextLabel")}</strong></p><pre style="${codeBlockStyle}">${ctxJson}</pre>`
    : "";
  const occurrenceLine = input.occurrenceCount && input.occurrenceCount > 1
    ? `<p style="color:#6b7280;font-size:13px;">${t("occurrenceCount", { count: input.occurrenceCount })}</p>`
    : "";

  return `<div style="${baseStyle}">
    <p><span style="${badgeStyle}">${escapeHtml(input.category)}</span></p>
    <h2 style="margin:8px 0 4px 0;">${escapeHtml(input.subject)}</h2>
    <p style="color:#6b7280;font-size:13px;margin:0 0 16px 0;">${escapeHtml(ts)} · env=${escapeHtml(env)} · host=${escapeHtml(host)}${sha ? ` · sha=${escapeHtml(sha)}` : ""}</p>
    ${errorBlock}
    ${ctxBlock}
    ${occurrenceLine}
    <hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0;" />
    <p style="color:#6b7280;font-size:12px;">${t("footerExplain")}</p>
  </div>`;
}

export async function categorySubject(
  category: NotifyCategory,
  context?: Record<string, unknown>,
): Promise<string> {
  const t = await notifyT();
  const ctx = context ? ` — ${shortContext(context)}` : "";
  switch (category) {
    case "BACKUP_FAILED":
      return `[OpenPairing] ${t("backupFailedSubject")}${ctx}`;
    case "BACKUP_MISSING":
      return `[OpenPairing] ${t("backupMissingSubject")}${ctx}`;
    case "HTTP_5XX":
      return `[OpenPairing] ${t("http5xxSubject")}${ctx}`;
    case "HTTP_4XX":
      return `[OpenPairing] ${t("http4xxSubject")}${ctx}`;
    case "IMPORT_FAILED":
      return `[OpenPairing] ${t("importFailedSubject")}${ctx}`;
    case "CRON_FAILED":
      return `[OpenPairing] ${t("cronFailedSubject")}${ctx}`;
    case "STARTUP_FAILED":
      return `[OpenPairing] ${t("startupFailedSubject")}${ctx}`;
    case "UNCAUGHT_EXCEPTION":
      return `[OpenPairing] ${t("uncaughtExceptionSubject")}${ctx}`;
  }
}

function shortContext(ctx: Record<string, unknown>): string {
  const candidates = ["route", "source", "name", "tournamentId", "filename"];
  for (const k of candidates) {
    const v = ctx[k];
    if (typeof v === "string" && v.length > 0) return v.slice(0, 80);
  }
  return "";
}

export type NewUserRole = "ARBITER" | "PLAYER";

export interface NewUserEmailInput {
  name: string;
  email: string;
  role: NewUserRole;
  totalUsers: number;
  registeredAt: Date;
}

export async function newUserEmail(input: NewUserEmailInput): Promise<string> {
  const t = await notifyT();
  const ts = input.registeredAt.toISOString();
  const env = process.env.NODE_ENV ?? "unknown";
  const host = process.env.HOSTNAME || process.env.HOST || "unknown";

  const isArbiter = input.role === "ARBITER";
  const badgeLabel = isArbiter ? "NEW ARBITER" : "NEW PLAYER";
  const greetingKey = isArbiter ? "newArbiterGreeting" : "newPlayerGreeting";
  const totalsKey = isArbiter ? "newArbiterTotalUsers" : "newPlayerTotalUsers";

  return `<div style="${baseStyle}">
    <p><span style="${infoBadgeStyle}">${badgeLabel}</span></p>
    <h2 style="margin:8px 0 4px 0;">${escapeHtml(t(greetingKey))}</h2>
    <p style="color:#6b7280;font-size:13px;margin:0 0 16px 0;">${escapeHtml(ts)} · env=${escapeHtml(env)} · host=${escapeHtml(host)}</p>
    <p><strong>${escapeHtml(t("newArbiterDetailsLabel"))}</strong></p>
    <pre style="${codeBlockStyle}">${escapeHtml(`name:  ${input.name}\nemail: ${input.email}\nrole:  ${input.role}\nwhen:  ${ts}\nusers: ${input.totalUsers}`)}</pre>
    <p style="color:#166534;font-weight:600;">${escapeHtml(t(totalsKey, { count: input.totalUsers }))}</p>
    <hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0;" />
    <p style="color:#6b7280;font-size:12px;">${escapeHtml(t("newArbiterFooter"))}</p>
  </div>`;
}

export interface DailySummaryInput {
  rows: Array<{
    category: string;
    subject: string;
    pendingCount: number;
    lastSeenAt: Date;
  }>;
}

export async function dailySummaryEmail(input: DailySummaryInput): Promise<string> {
  const t = await notifyT();
  if (input.rows.length === 0) {
    return `<div style="${baseStyle}"><h2>${t("dailySummaryEmptyTitle")}</h2><p>${t("dailySummaryEmptyBody")}</p></div>`;
  }
  const items = input.rows
    .map(
      (r) => `<li>
        <strong>${escapeHtml(r.category)}</strong> · ${escapeHtml(r.subject)} · ${r.pendingCount}× · ${escapeHtml(r.lastSeenAt.toISOString())}
      </li>`,
    )
    .join("");
  return `<div style="${baseStyle}">
    <h2>${t("dailySummaryTitle")}</h2>
    <p>${t("dailySummaryBody", { count: input.rows.length })}</p>
    <ul>${items}</ul>
  </div>`;
}
