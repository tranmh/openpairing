import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAdmin, isAdminTier } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { errorResponse } from "@/lib/api-error";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/**
 * Start an impersonation session.
 *
 * Mints a fresh NextAuth session cookie that identifies the *target* user but
 * carries an `impersonatedBy` claim recording the original ADMIN. The target
 * user's role is preserved so the admin sees exactly what that user would.
 *
 * Restrictions: caller must be admin tier; cannot impersonate self; target
 * must exist; target may not be admin tier (impersonation mints a cookie
 * with the target's role, so an ADMIN impersonating a SUPER_ADMIN would
 * escalate privileges).
 */
export const POST = route<Params>(
  "POST /api/admin/users/[id]/impersonate",
  { ns: "apiError" },
  async (_request, { id: targetId }) => {
    const t = await getTranslations("apiError");
    const authResult = authed(await requireAdmin());
    // Impersonation mints a session cookie — never from an API token. The
    // proxy and resolveApiSession already refuse this cookie-only route for
    // Bearer callers; this is defence in depth.
    if (authResult.authKind === "token") {
      return NextResponse.json({ error: t("apiTokenCookieOnly") }, { status: 403 });
    }
    const admin = authResult.user;

    if (targetId === admin.id) {
      return NextResponse.json(
        { error: t("cannotImpersonateSelf") },
        { status: 400 },
      );
    }

    const target = await db.user.findUnique({
      where: { id: targetId },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!target) {
      return NextResponse.json({ error: t("userNotFound") }, { status: 404 });
    }
    // The minted cookie carries the target's role, so impersonating an
    // admin-tier account would hand the caller that account's powers — for a
    // SUPER_ADMIN target that is a straight privilege escalation (promotion
    // rights, destructive jobs). Block the whole tier.
    if (isAdminTier(target.role)) {
      return NextResponse.json(
        { error: t("cannotImpersonateAdmin") },
        { status: 403 },
      );
    }

    try {
      await mintAndSetSessionCookie({
        id: target.id,
        email: target.email,
        name: target.name,
        role: target.role,
        impersonatedBy: {
          id: admin.id,
          name: admin.name,
          email: admin.email,
        },
      });
    } catch (error) {
      return errorResponse(500, t("serverNotConfigured"), {
        route: "POST /api/admin/users/[id]/impersonate",
        error,
      });
    }

    // Persistent, queryable trail — console output disappears with the
    // container; "who acted as whom" must not.
    await logAdminAudit({
      type: "USER_IMPERSONATED",
      actor: { id: admin.id, email: admin.email },
      target: { id: target.id, email: target.email },
      payload: { targetRole: target.role },
    });

    return NextResponse.json({
      ok: true,
      user: { id: target.id, name: target.name, email: target.email, role: target.role },
    });
  },
);
