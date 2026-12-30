import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit, parseBody, route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { clockText } from "@/lib/knockout/armageddon-bid";
import { biddingRound, loadMyBiddingGames, placeBidTx } from "@/lib/knockout/armageddon-bids";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { armageddonBidSchema } from "@/lib/validations/knockout-games";
import { visitorPlayerIds } from "../online/_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string };

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

/** The published tournament and which of its players the visitor is (portal or own account). */
async function visitor(slugOrId: string) {
  const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
  if (!tournament) {
    const t = await getTranslations("apiError");
    exit(NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 }));
  }
  return { tournament, playerIds: await visitorPlayerIds(tournament.id) };
}

/** GET — the visitor's Armageddon games to bid in; nobody else's, and never the opponent's amount before both have bid. */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/armageddon", { ns: "common" }, async (_request, { slugOrId }) => {
  const { tournament, playerIds } = await visitor(slugOrId);
  return NextResponse.json({ games: await loadMyBiddingGames(tournament.id, playerIds) }, NO_STORE);
});

/** PUT — a player's own bid for Black; it may be changed until the opponent has bid. */
export const PUT = route<Params>("PUT /api/public/tournaments/[slugOrId]/armageddon", { ns: "common" }, async (request, { slugOrId }) => {
  const { tournament, playerIds } = await visitor(slugOrId);
  if (isRunOnSite(tournament)) {
    const t = await getTranslations("apiError");
    return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
  }
  const body = await parseBody(request, armageddonBidSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("tournamentApi");
  const round = playerIds.has(body.playerId) ? await biddingRound(tournament.id, body.pairingId) : null;
  if (!round) return NextResponse.json({ error: t("armageddonBidNotOpen") }, { status: 403 });

  const before = await snapshotRoundPush(round.id);
  const placed = await db.$transaction((tx) => placeBidTx(tx, { roundId: round.id, ...body }), ROUND_WRITE_TX);
  if (!placed.ok) {
    return NextResponse.json({ error: t(placed.error, { max: clockText(placed.maxSeconds ?? 0) }) }, { status: placed.error === "armageddonBidRange" ? 400 : 409 });
  }
  if (placed.outcome) fireRoundChanged(before, round.id);
  return NextResponse.json({ games: await loadMyBiddingGames(tournament.id, playerIds) }, NO_STORE);
});
