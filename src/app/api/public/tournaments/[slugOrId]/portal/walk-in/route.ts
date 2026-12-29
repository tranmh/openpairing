import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { route } from "@/lib/api/route";
import { setPortalWalkInCookie } from "@/lib/portal-auth";
import { requestAddress } from "@/lib/access-slips/sign-in";
import { findSlipForPlayer } from "@/lib/access-slips/store";
import { setSlipSession } from "@/lib/access-slips/session";
import { exchangeWalkInToken, walkInRedirectPath } from "@/lib/access-slips/walk-in";

type Params = { slugOrId: string };

/**
 * The walk-in link's token exchange (docs/plans/offline-single-binary.md,
 * finding 85; rules in `src/lib/access-slips/walk-in.ts`): GET `?t=<token>`
 * → the portal cookie of that player (and the session of the slip issued with
 * the link) and a 303 to the clean portal URL; any
 * failure → a 303 to the access page with the one explanation. The Location
 * is relative (the host the browser used: the LAN address in the binary),
 * never carries the token; `Referrer-Policy: no-referrer`, no caching.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/portal/walk-in", { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) {
    const t = await getTranslations("apiError");
    return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404, headers: { "Referrer-Policy": "no-referrer" } });
  }
  const outcome = await exchangeWalkInToken({
    tournamentId: tournament.id,
    token: new URL(request.url).searchParams.get("t"),
    address: requestAddress(request),
  });
  if (outcome.ok) {
    // The link is issued with the player's slip: that slip's session (the portal opens for the player) and the
    // walk-in cookie (online-play seat, own report, highlights) BOUND to the slip — re-issue / revoke end both
    // at once (finding 91; an unbound cookie only when the player has no usable slip).
    const slip = await findSlipForPlayer(tournament.id, outcome.playerId);
    await setPortalWalkInCookie(tournament.id, outcome.playerId, slip ? { slipId: slip.slipId } : {});
    if (slip) await setSlipSession(tournament.id, slip);
  }
  const headers: Record<string, string> = {
    Location: walkInRedirectPath(slugOrId, outcome),
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };
  if (!outcome.ok && outcome.reason === "limited") headers["Retry-After"] = String(outcome.retryAfterSeconds);
  return new Response(null, { status: 303, headers });
});
