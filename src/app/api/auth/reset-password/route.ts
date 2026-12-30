import { addressMayTry } from "@/lib/address-limit";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getTranslations } from "next-intl/server";
import { consumePasswordResetToken } from "@/lib/password-reset";
import { db } from "@/lib/db";
import { revokeAllApiTokensForUser } from "@/lib/api-token/manage";
import { readJson, route } from "@/lib/api/route";

export const POST = route(
  "POST /api/auth/reset-password",
  { ns: "apiError" },
  async (request) => {
    if (!(await addressMayTry(request, "password-reset"))) {
      return NextResponse.json({ error: (await getTranslations("apiError"))("tooManyRequests") }, { status: 429 });
    }
    const ta = await getTranslations("auth");
    const te = await getTranslations("apiError");

    // Schema-less on purpose (manual checks below); a malformed body gets the
    // same bad-input answer as a missing token or short password.
    const body = (await readJson(request, { ns: "apiError", key: "invalidRequest" })) as {
      token?: string;
      password?: string;
    };
    const { token, password } = body;

    if (!token || !password || password.length < 8) {
      return NextResponse.json(
        { error: te("invalidRequest") },
        { status: 400 }
      );
    }

    const result = await consumePasswordResetToken(token);
    if (!result) {
      return NextResponse.json(
        { error: ta("invalidOrExpiredToken") },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);

    // Password + API-token revocation commit together: a reset usually means
    // the old credential is lost or compromised, so tokens minted under it go.
    await db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { email: result.email },
        // Clear the force-change flag — the user just chose their own credential.
        // Final review M2: the mailed link proves the address with the new
        // credential — sessions signed in before lose the league grants.
        data: { passwordHash, mustChangePassword: false, addressConfirmedAt: new Date() },
        select: { id: true, email: true },
      });
      await revokeAllApiTokensForUser(tx, user, "password-reset");
    });

    return NextResponse.json({ success: true });
  },
);
