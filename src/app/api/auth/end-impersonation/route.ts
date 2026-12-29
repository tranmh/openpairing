import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireCookieSession } from "@/lib/api-token/session";
import { isAdminTier } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/api-error";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { route } from "@/lib/api/route";

/**
 * Restore an admin session after impersonation. Reads `impersonatedBy` from
 * the current session, looks up the original admin, verifies they still hold
 * an admin-tier role (defence in depth — the role could have been revoked
 * while impersonating), and mints a fresh session cookie for them.
 */
export const POST = route(
  "POST /api/auth/end-impersonation",
  { ns: "apiError" },
  async () => {
    const ta = await getTranslations("auth");
    const te = await getTranslations("apiError");

    // Cookie-only: a personal API token must never drive this route (the
    // proxy already 403s Bearer requests here; this is defence in depth).
    const session = await requireCookieSession();
    if (!session?.user) {
      return NextResponse.json({ error: te("unauthorized") }, { status: 401 });
    }

    const impersonatedBy = session.user.impersonatedBy;
    if (!impersonatedBy) {
      return NextResponse.json(
        { error: ta("noActiveImpersonation") },
        { status: 400 },
      );
    }

    const admin = await db.user.findUnique({
      where: { id: impersonatedBy.id },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!admin) {
      return NextResponse.json({ error: ta("impersonationAdminGone") }, { status: 404 });
    }
    if (!isAdminTier(admin.role)) {
      return NextResponse.json(
        { error: ta("impersonationAdminRevoked") },
        { status: 403 },
      );
    }

    try {
      await mintAndSetSessionCookie({
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      });
    } catch (err) {
      return errorResponse(500, ta("serverNotConfigured"), {
        route: "POST /api/auth/end-impersonation",
        error: err,
      });
    }

    console.log(
      `AUDIT: admin ${admin.email} (${admin.id}) ended impersonation of user ${session.user.email} (${session.user.id})`,
    );

    return NextResponse.json({ ok: true });
  },
);
