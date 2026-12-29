import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { requireCookieSession } from "@/lib/api-token/session";
import { db } from "@/lib/db";
import { revokeAllApiTokensForUser } from "@/lib/api-token/manage";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { readJson, route, validate } from "@/lib/api/route";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

export const POST = route(
  "POST /api/account/change-password",
  { ns: "apiError" },
  async (request) => {
    const ta = await getTranslations("auth");
    const te = await getTranslations("apiError");

    // Cookie-only: a personal API token must never drive this route (the
    // proxy already 403s Bearer requests here; this is defence in depth).
    const session = await requireCookieSession();
    if (!session?.user?.id) {
      return NextResponse.json({ error: te("unauthorized") }, { status: 401 });
    }

    const body = await readJson(request);
    const data = validate(schema, body, { ns: "auth", key: "passwordTooShort", details: false });

    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, email: true, name: true, role: true, passwordHash: true },
    });
    if (!user || !user.passwordHash) {
      return NextResponse.json({ error: te("unauthorized") }, { status: 401 });
    }

    const matches = await bcrypt.compare(data.currentPassword, user.passwordHash);
    if (!matches) {
      return NextResponse.json(
        { error: ta("currentPasswordIncorrect") },
        { status: 400 },
      );
    }

    const sameAsCurrent = await bcrypt.compare(data.newPassword, user.passwordHash);
    if (sameAsCurrent) {
      return NextResponse.json(
        { error: ta("newPasswordSameAsCurrent") },
        { status: 400 },
      );
    }

    const newHash = await bcrypt.hash(data.newPassword, 12);
    // Rotating the password also revokes every personal API token, atomically
    // with the update, so a leaked token cannot outlive the old credential.
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash, mustChangePassword: false },
      });
      await revokeAllApiTokensForUser(tx, { id: user.id, email: user.email }, "password-change");
    });

    // Refresh the session cookie so the JWT-side mustChangePassword flag
    // matches the now-updated DB row. Without this, middleware would keep
    // gating the user until next sign-in.
    try {
      await mintAndSetSessionCookie({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        mustChangePassword: false,
      });
    } catch {
      // Cookie minting failed (likely missing NEXTAUTH_SECRET); the password
      // was still updated. User can sign out + back in.
    }

    return NextResponse.json({ success: true });
  },
);
