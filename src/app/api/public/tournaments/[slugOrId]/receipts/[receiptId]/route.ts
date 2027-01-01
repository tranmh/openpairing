import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import type { ReceiptContent } from "@/lib/fees/receipt";
import { receiptPdf } from "@/lib/fees/receipt-pdf";
import { pdfResponse } from "@/lib/pdf/response";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { registrationContact } from "@/lib/registration/contact";
import { mayManage } from "@/lib/registration/manage";

/**
 * A player's own receipt: for the account or the address the player belongs
 * to, or the holder of the registration's personal link (`?token=`).
 */
export const GET = route<{ slugOrId: string; receiptId: string }>("GET /api/public/tournaments/[slugOrId]/receipts/[receiptId]", { ns: "common" }, async (request, { slugOrId, receiptId }) => {
  const t = await getTranslations("apiError");
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  const receipt = tournament && (await db.receipt.findFirst({ where: { id: receiptId, tournamentId: tournament.id } }));
  if (!receipt) return NextResponse.json({ error: t("notFound") }, { status: 404 });
  const [player, registration, contact] = await Promise.all([
    db.player.findUnique({ where: { id: receipt.playerId }, select: { email: true, userId: true } }),
    db.registration.findFirst({ where: { tournamentId: tournament.id, playerId: receipt.playerId } }),
    registrationContact(tournament.id),
  ]);
  const own =
    (contact?.kind === "account" && player?.userId === contact.userId) ||
    (contact?.kind === "portal" && !!player?.email && player.email.toLowerCase() === contact.email.toLowerCase()) ||
    (registration !== null && (await mayManage(registration, contact, new URL(request.url).searchParams.get("token"))));
  // The same answer for a foreign receipt as for none.
  if (!own) return NextResponse.json({ error: t("notFound") }, { status: 404 });
  const content = receipt.content as unknown as ReceiptContent;
  return pdfResponse(await receiptPdf(content), `${content.number}.pdf`);
});
