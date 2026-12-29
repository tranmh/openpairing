import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { serializeApiToken } from "@/lib/validations/api-token";
import { revokeApiTokenForUser } from "@/lib/api-token/manage";
import { resolveAdminTokenTarget } from "@/lib/api-token/admin-target";
import { authed, route } from "@/lib/api/route";

type Params = { id: string; tokenId: string };

/**
 * Revoke any user's API token (ADMIN; admin-tier targets need SUPER_ADMIN).
 * Audited as API_TOKEN_REVOKED with `by: "admin"`. Idempotent.
 */
export const DELETE = route<Params>(
  "DELETE /api/admin/users/[id]/tokens/[tokenId]",
  { ns: "apiError" },
  async (_request, { id, tokenId }) => {
    const te = await getTranslations("apiError");
    const authResult = authed(await requireAdmin());

    const resolved = authed(await resolveAdminTokenTarget(id, authResult.user));

    const row = await revokeApiTokenForUser({
      tokenId,
      target: { id: resolved.target.id, email: resolved.target.email },
      actor: { id: authResult.user.id, email: authResult.user.email },
      by: "admin",
    });
    if (!row) {
      return NextResponse.json({ error: te("apiTokenNotFound") }, { status: 404 });
    }
    return NextResponse.json({ apiToken: serializeApiToken(row) });
  },
);
