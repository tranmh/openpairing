import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { userActor } from "@/lib/audit";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { paymentSchema, recordPayment } from "@/lib/fees/payment";

/** A player's entry fee: paid (cash or transfer), refunded, open, or a new receipt. */
export const PATCH = route<{ id: string; playerId: string }>("PATCH /api/tournaments/[id]/fees/[playerId]", { ns: "common", validation: { ns: "apiError", key: "invalidData" } }, async (request, { id, playerId }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, paymentSchema, { ns: "apiError", key: "invalidData" });
  const outcome = await recordPayment(id, playerId, body, userActor(session));
  if (outcome.kind === "ok") return NextResponse.json({ receipt: outcome.receipt });
  const t = await getTranslations("apiError");
  if (outcome.kind === "notFound") return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });
  return NextResponse.json({ error: t(outcome.kind === "noFee" ? "feeNotSet" : "feeNotPaid") }, { status: 409 });
});
