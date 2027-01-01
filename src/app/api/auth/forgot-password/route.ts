import { addressMayTry } from "@/lib/address-limit";
import { NextResponse } from "next/server";
import { createPasswordResetToken } from "@/lib/password-reset";
import { sendEmail } from "@/lib/email";
import { passwordResetEmail } from "@/lib/email-templates";
import { getTranslations } from "next-intl/server";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { readJson, route } from "@/lib/api/route";

export const POST = route(
  "POST /api/auth/forgot-password",
  { ns: "common" },
  async (request) => {
    if (!(await addressMayTry(request, "password-forgot"))) {
      return NextResponse.json({ error: (await getTranslations("apiError"))("tooManyRequests") }, { status: 429 });
    }
    // Schema-less on purpose: anything without a usable email gets the same
    // success answer as a known one (no info leak). A malformed body is
    // rejected before any email is looked at.
    const body = (await readJson(request)) as { email?: string };
    const email = body.email?.trim()?.toLowerCase();

    if (!email) {
      return NextResponse.json({ success: true }); // No info leak
    }

    // PLAYER and ARBITER both register with a password (see /api/auth/register),
    // so both use the same reset path. ADMIN is rejected inside
    // createPasswordResetToken to keep anonymous admin probing off the table.
    const result = await createPasswordResetToken(email);

    if (result && "token" in result) {
      const baseUrl = getServerBaseUrl();
      const resetUrl = `${baseUrl}/reset-password?token=${result.token}`;
      const t = await getTranslations("email");
      const html = await passwordResetEmail(resetUrl);

      await sendEmail({
        to: email,
        subject: t("passwordResetSubject"),
        html,
      });
    }

    // Always return success — no info leak about whether email exists
    return NextResponse.json({ success: true });
  },
);
