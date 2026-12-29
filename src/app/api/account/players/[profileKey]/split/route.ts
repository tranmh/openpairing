import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-helpers";
import { splitPlayer } from "@/lib/profile/split-player";
import { authed, route } from "@/lib/api/route";

const bodySchema = z.object({
  email: z.string().email(),
  name: z.string().trim().max(200).optional(),
});

type Params = { profileKey: string };

/**
 * Phase B §B11: Split a player off into their own User account.
 *
 * Authorization: caller must be authenticated. PLAYER callers must own at
 * least one Player row whose derived `profileKey` matches the route param;
 * ADMIN callers can split any profileKey (admin override path).
 *
 * Request body:
 *   { email: string, name?: string }
 *
 * Response shapes:
 *   200 { ok: true, newUserId, transferred: { players, profileClaim } }
 *   400 { error: "split_to_self" | "validation" }
 *   401 { error: <apiError.unauthorized> } (or an apiToken* error for Bearer callers)
 *   403 { error: "no_matching_players" }
 *   409 { error: "profile_claimed_by_other" | "target_email_is_staff" | "concurrent_modification" }
 */
export const POST = route<Params>(
  "POST /api/account/players/[profileKey]/split",
  { ns: "common" },
  async (request, { profileKey }) => {
    // Cookie session or API token (destructive: requires allowDestructive,
    // see src/lib/api-token/scope.ts). Role/email come from the DB-verified
    // user, not the JWT claim.
    const { user: caller } = authed(await requireAuth());

    // Malformed JSON and a schema miss share the literal machine code
    // "validation" (documented above), so this stays a local catch.
    let parsed: z.infer<typeof bodySchema>;
    try {
      parsed = bodySchema.parse(await request.json());
    } catch {
      return NextResponse.json({ error: "validation" }, { status: 400 });
    }

    const role = caller.role as "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN";

    const result = await splitPlayer({
      callerUserId: caller.id,
      callerRole: role,
      callerEmail: caller.email,
      profileKey,
      newEmail: parsed.email,
      newName: parsed.name,
    });

    if (!result.ok) {
      const status =
        result.error === "split_to_self"
          ? 400
          : result.error === "no_matching_players"
            ? 403
            : 409;
      return NextResponse.json({ error: result.error }, { status });
    }

    return NextResponse.json(result);
  },
);
