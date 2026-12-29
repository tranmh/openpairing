import { NextResponse } from "next/server";
import { accessSlipSignInSchema as bodySchema } from "@/lib/validations/access-slips";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { parseBody, route } from "@/lib/api/route";
import { findSlipByCode } from "@/lib/access-slips/store";
import { clearSlipSession, setSlipSession } from "@/lib/access-slips/session";
import { recordSlipFailure, requestAddress, slipAttemptGate } from "@/lib/access-slips/sign-in";

type Params = { slugOrId: string };

/**
 * Portal sign-in with an access slip (docs/plans/offline-single-binary.md,
 * Phase 4 D): POST `{ code }` → a slip session for that one player (cookie),
 * `{ playerId, name, expiresAt }`. One answer for an unknown, expired,
 * revoked or finished slip (401 `slipInvalid`: no enumeration); 429 with
 * `Retry-After` over the limits. DELETE ends the slip session.
 */
export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/portal/slip",
  { ns: "common", validation: { ns: "apiError", key: "invalidData", details: false } },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });

    const address = requestAddress(request);
    const wait = await slipAttemptGate(address, tournament.id);
    if (wait !== null) {
      return NextResponse.json({ error: t("slipTooManyAttempts") }, { status: 429, headers: { "Retry-After": String(wait) } });
    }
    const { code } = await parseBody(request, bodySchema, { ns: "apiError", key: "invalidData" });
    const slip = await findSlipByCode(tournament.id, code);
    if (!slip) {
      await recordSlipFailure(address, tournament.id);
      return NextResponse.json({ error: t("slipInvalid") }, { status: 401 });
    }
    const expiresAt = await setSlipSession(tournament.id, slip);
    return NextResponse.json({ playerId: slip.playerId, expiresAt: expiresAt.toISOString() }, { headers: { "Cache-Control": "no-store" } });
  },
);

export const DELETE = route<Params>("DELETE /api/public/tournaments/[slugOrId]/portal/slip", { ns: "common" }, async (_request, { slugOrId }) => {
  const t = await getTranslations("apiError");
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
  await clearSlipSession(tournament.id);
  return NextResponse.json({ ok: true });
});
