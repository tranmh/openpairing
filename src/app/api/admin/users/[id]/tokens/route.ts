import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { serializeApiToken } from "@/lib/validations/api-token";
import { listApiTokensForUser } from "@/lib/api-token/manage";
import { resolveAdminTokenTarget } from "@/lib/api-token/admin-target";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/** List any user's API tokens (ADMIN; admin-tier targets need SUPER_ADMIN). */
export const GET = route<Params>(
  "GET /api/admin/users/[id]/tokens",
  { ns: "common" },
  async (_request, { id }) => {
    const authResult = authed(await requireAdmin());

    const resolved = authed(await resolveAdminTokenTarget(id, authResult.user));

    const rows = await listApiTokensForUser(resolved.target.id);
    const now = new Date();
    return NextResponse.json({ tokens: rows.map((r) => serializeApiToken(r, now)) });
  },
);
