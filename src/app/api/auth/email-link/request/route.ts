import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { isAdminTier } from "@/lib/roles";
import { createUserAuthToken } from "@/lib/magic-link";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { parseBody, route } from "@/lib/api/route";

/**
 * Phase C: passwordless sign-in — request a sign-in link.
 *
 * No-info-leak response: returns 200 even when the email is unknown or
 * belongs to an administrator (they sign in with their password). The link
 * goes to every ordinary account.
 */
const schema = z.object({ email: z.string().email() });

export const POST = route(
  "POST /api/auth/email-link/request",
  { ns: "apiError" },
  async (request) => {
    // Malformed JSON and a schema miss share one bad-input answer, as before.
    const parsed = await parseBody(
      request,
      schema,
      { ns: "apiError", key: "invalidRequest", details: false },
      { ns: "apiError", key: "invalidRequest" },
    );
    const email = parsed.email.toLowerCase().trim();

    const user = await db.user.findUnique({ where: { email }, select: { id: true, role: true, name: true } });
    if (!user || isAdminTier(user.role)) {
      // Identical response shape so the form cannot enumerate accounts.
      return NextResponse.json({ ok: true });
    }

    const tokenResult = await createUserAuthToken(email);
    if (!("token" in tokenResult)) {
      // Identical response shape to the unknown-email path above so that
      // an attacker spamming requests cannot enumerate which addresses
      // belong to accounts. Drop the rate-limit hint entirely.
      return NextResponse.json({ ok: true });
    }

    const baseUrl = getServerBaseUrl();
    const url = `${baseUrl}/api/auth/email-link/verify?token=${tokenResult.token}`;
    const subject = "Sign-in link for OpenPairing";
    // user.name is settable during public registration — escape before
    // interpolating into HTML to prevent stored XSS / link injection.
    const html = `<p>Hi ${escapeHtml(user.name)},</p>
    <p>Click the link below to sign in. No password required.</p>
    <p style="text-align: center; margin: 32px 0;">
      <a href="${url}" style="display: inline-block; padding: 12px 24px; background: #18181b; color: #fff; text-decoration: none; border-radius: 6px;">Sign in now</a>
    </p>
    <p style="font-size: 12px; color: #666;">If you didn't request this, you can safely ignore this email.</p>`;

    await sendEmail({ to: email, subject, html });

    return NextResponse.json({ ok: true });
  },
);
