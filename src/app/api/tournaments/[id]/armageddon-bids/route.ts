import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { clockText } from "@/lib/knockout/armageddon-bid";
import { biddingRound, clearBidsTx, loadBiddingGames, placeBidTx } from "@/lib/knockout/armageddon-bids";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { arbiterBidSchema } from "@/lib/validations/knockout-games";

type Params = { id: string };

/**
 * PUT — the arbiter enters a player's bid for Black in an Armageddon, or has
 * both bid again (`clear`). The amount stays hidden until both have bid
 * (docs/plans/knockout-live-tree.md); the answer is the state of every game.
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/armageddon-bids", { ns: "common" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, arbiterBidSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("tournamentApi");
  const round = await biddingRound(id, body.pairingId);
  if (!round) return NextResponse.json({ error: t("armageddonBidNotOpen") }, { status: 404 });

  const before = await snapshotRoundPush(round.id);
  await db.$transaction(async (tx) => {
    let settled = false;
    if ("clear" in body) {
      const refusal = await clearBidsTx(tx, { roundId: round.id, pairingId: body.pairingId });
      if (refusal) exit(NextResponse.json({ error: t(refusal, { max: "" }) }, { status: 409 }));
    } else {
      const placed = await placeBidTx(tx, { roundId: round.id, ...body });
      if (!placed.ok) exit(NextResponse.json({ error: t(placed.error, { max: clockText(placed.maxSeconds ?? 0) }) }, { status: 409 }));
      settled = placed.outcome !== null;
    }
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "PAIRING_EDITED_MANUALLY",
        entity: { type: "round", id: String(round.roundNumber) },
        // Not the amount: it is secret until both have bid.
        meta: { roundNumber: round.roundNumber, action: "clear" in body ? "ARMAGEDDON_BIDS_CLEARED" : "ARMAGEDDON_BID", pairingId: body.pairingId, settled },
      },
      tx,
    );
  }, ROUND_WRITE_TX);
  fireRoundChanged(before, round.id);
  return NextResponse.json({ games: await loadBiddingGames(id) });
});
