import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/auth-helpers";
import { apiTokenCreateSchema, serializeApiToken } from "@/lib/validations/api-token";
import { createApiTokenForUser, listApiTokensForUser } from "@/lib/api-token/manage";
import { authed, parseBody, route } from "@/lib/api/route";

/**
 * Personal API tokens of the signed-in user (docs/plans/mcp-full-surface.md A7).
 * GET lists them (any role, cookie or token); POST mints one and is
 * cookie-only — a token can never mint tokens (also enforced by the proxy
 * and resolveApiSession via src/lib/api-token/scope.ts).
 */
export const GET = route(
  "GET /api/me/tokens",
  { ns: "apiError" },
  async () => {
    const { user } = authed(await requireAuth());

    const rows = await listApiTokensForUser(user.id);
    const now = new Date();
    return NextResponse.json({ tokens: rows.map((r) => serializeApiToken(r, now)) });
  },
);

export const POST = route(
  "POST /api/me/tokens",
  { ns: "apiError" },
  async (request) => {
    const te = await getTranslations("apiError");

    const { session, user, authKind } = authed(await requireAuth());

    if (authKind === "token") {
      return NextResponse.json({ error: te("apiTokenCookieOnly") }, { status: 403 });
    }
    // An admin impersonating a user must not mint credentials that outlive
    // the impersonation session.
    if (session.user.impersonatedBy) {
      return NextResponse.json({ error: te("apiTokenImpersonationDenied") }, { status: 403 });
    }

    const data = await parseBody(request, apiTokenCreateSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    const result = await createApiTokenForUser({ id: user.id, email: user.email }, data);
    if (!result.ok) {
      return NextResponse.json({ error: te("apiTokenLimitReached") }, { status: 409 });
    }

    return NextResponse.json(
      { token: result.plaintext, apiToken: serializeApiToken(result.row) },
      { status: 201 },
    );
  },
);
