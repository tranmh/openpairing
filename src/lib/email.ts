import nodemailer from "nodemailer";
import { offlineMailNotSent } from "@/lib/offline/mail";

interface EmailAttachment {
  filename: string;
  content: string | Buffer;
  contentType?: string;
}

interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  attachments?: EmailAttachment[];
}

function createTransport() {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host) {
    // In development, log to console instead of sending
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user && pass ? { user, pass } : undefined,
  });
}

/**
 * Defensive header sanitiser. Tournament names, player names, and other
 * arbiter/user-supplied values flow into the Subject: header. CRLF in those
 * values is treated by some MTAs as a header break — even with nodemailer's
 * own encoding, it's safer to refuse the bytes outright. We also enforce
 * a reasonable length cap so a 10 KB tournament name doesn't reach SMTP.
 */
function sanitizeHeaderValue(value: string): string {
  // Drop CR / LF / NUL — header injection vectors.
  // Collapse other ASCII control characters to a space.
  // Cap at 200 chars so a pathological tournament name can't bloat headers.
  return value.replace(/[\r\n\0]/g, "").replace(/[\x00-\x1F\x7F]/g, " ").slice(0, 200);
}

/**
 * What became of a mail. `ok: false` = the transport refused it (the error
 * is logged here, never thrown). A caller that records a mail as sent
 * (ReminderSent) must check it; the others may ignore it.
 */
export interface SendEmailResult {
  ok: boolean;
}

export async function sendEmail({ to, subject, html, attachments }: SendEmailOptions): Promise<SendEmailResult> {
  // The offline profile sends no mail and logs nothing of it: not sent, so
  // `ok: false` (a caller that records a mail as sent must not record it).
  const offline = offlineMailNotSent();
  if (offline) return offline;
  const transport = createTransport();
  const from = process.env.EMAIL_FROM || "noreply@openpairing2.local";
  // Belt-and-suspenders: every call site is supposed to be safe (most pass
  // i18n strings + a tournament.name), but enforcing the sanitiser at this
  // boundary means a single missed escape upstream can't ship as an
  // injection. The cost is one tiny string scan per email.
  subject = sanitizeHeaderValue(subject);
  to = sanitizeHeaderValue(to);

  if (!transport) {
    console.log(`[Email] To: ${to} | Subject: ${subject}`);
    // Magic-link URLs in HTML are bearer tokens. Extracting them for
    // "easy dev testing" puts them in stdout/log files of any tier that
    // happens to lack SMTP config (preview, staging, CI), where any
    // developer with log access can sign in as the recipient. Gate the
    // extraction behind an explicit opt-in flag, default OFF.
    if (process.env.EMAIL_DEV_LOG_LINKS === "1") {
      const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      if (links.length > 0) {
        console.log(`[Email] Links:\n${links.map((l) => `  → ${l}`).join("\n")}`);
      }
    }
    if (attachments?.length) {
      console.log(`[Email] Attachments: ${attachments.map((a) => a.filename).join(", ")}`);
    }
    return { ok: true };
  }

  try {
    const info = await transport.sendMail({ from, to, subject, html, attachments });
    console.log(`[Email] Sent to ${to} | Subject: ${subject} | Response: ${info.response}`);
    return { ok: true };
  } catch (error) {
    console.error(`[Email] Failed to send to ${to}:`, error);
    return { ok: false };
  }
}
