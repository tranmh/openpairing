import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAdmin, isAdminTier } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { revokeAllApiTokensForUser } from "@/lib/api-token/manage";
import { createPasswordResetTokenForAdmin } from "@/lib/password-reset";
import { sendEmail } from "@/lib/email";
import { isOffInOfflineProfile } from "@/lib/offline/features";
import { passwordResetEmail } from "@/lib/email-templates";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/admin/users/[id]/reset-password",
  { ns: "apiError" },
  async (_request, { id }) => {
    const t = await getTranslations("apiError");
    const ta = await getTranslations("admin");
    const te = await getTranslations("email");
    const authResult = authed(await requireAdmin());

    const target = await db.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true },
    });
    if (!target) {
      return NextResponse.json({ error: t("userNotFound") }, { status: 404 });
    }

    // Self-reset goes through the public /forgot-password page so the token
    // arrives via the user's mailbox (which they may have lost access to from
    // the admin UI session anyway). Avoids the lock-yourself-out footgun.
    // Uses the guard's resolved user (cookie OR API token) — a second auth()
    // call would return null for a Bearer caller and silently skip this check.
    if (authResult.user.id === target.id) {
      return NextResponse.json(
        { error: ta("passwordResetSelfDenied") },
        { status: 403 },
      );
    }

    // Resetting an admin-tier password requires SUPER_ADMIN — same tier rule
    // as PATCH/DELETE. Without SMTP configured this route RETURNS the reset
    // URL to the caller, so letting a plain ADMIN target a SUPER_ADMIN
    // account would be a straight account takeover.
    if (
      isAdminTier(target.role) &&
      authResult.user.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    const tokenResult = await createPasswordResetTokenForAdmin(target.email);
    if (!tokenResult) {
      return NextResponse.json({ error: t("userNotFound") }, { status: 404 });
    }
    if (!("token" in tokenResult)) {
      return NextResponse.json({ error: tokenResult.error }, { status: 429 });
    }

    const baseUrl = getServerBaseUrl();
    const resetUrl = `${baseUrl}/reset-password?token=${tokenResult.token}`;

    const html = await passwordResetEmail(resetUrl);
    await sendEmail({
      to: target.email,
      subject: te("passwordResetSubject"),
      html,
    });

    // SMTP-unconfigured envs (dev, single-user offline admin) fall back to
    // showing the URL in the response so the admin can paste it manually.
    // Matches the existing console-log dev pattern in src/lib/email.ts.
    // The offline profile sends no mail at all: the link, as without SMTP
    // (docs/plans/offline-single-binary.md, finding 11).
    const smtpConfigured = Boolean(process.env.SMTP_HOST) && !isOffInOfflineProfile("mail");

    // An admin-initiated reset signals a lost or compromised credential:
    // revoke the target's API tokens in the same transaction as the audit row.
    const actor = { id: authResult.user.id, email: authResult.user.email };
    const targetParty = { id: target.id, email: target.email };
    await db.$transaction(async (tx) => {
      await revokeAllApiTokensForUser(tx, targetParty, "admin-reset", { actor });
      await logAdminAudit(
        {
          type: "USER_PASSWORD_RESET",
          actor,
          target: targetParty,
          payload: { smtpConfigured },
        },
        tx,
      );
    });
    return NextResponse.json({
      email: target.email,
      smtpConfigured,
      fallbackUrl: smtpConfigured ? null : resetUrl,
    });
  },
);
