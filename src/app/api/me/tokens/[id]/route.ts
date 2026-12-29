import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/auth-helpers";
import { serializeApiToken } from "@/lib/validations/api-token";
import { revokeApiTokenForUser } from "@/lib/api-token/manage";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/**
 * Revoke one of the caller's own API tokens. Works with a cookie session or
 * a READ_WRITE token (a token may revoke itself or a sibling). Idempotent.
 * Refused while impersonating, mirroring POST: an admin acting as the user
 * must not manage the user's credentials.
 */
export const DELETE = route<Params>(
  "DELETE /api/me/tokens/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const te = await getTranslations("apiError");
    const { session, user } = authed(await requireAuth());
    if (session.user.impersonatedBy) {
      return NextResponse.json({ error: te("apiTokenImpersonationDenied") }, { status: 403 });
    }

    const me = { id: user.id, email: user.email };
    const row = await revokeApiTokenForUser({ tokenId: id, target: me, actor: me, by: "self" });
    if (!row) {
      return NextResponse.json({ error: te("apiTokenNotFound") }, { status: 404 });
    }
    return NextResponse.json({ apiToken: serializeApiToken(row) });
  },
);
