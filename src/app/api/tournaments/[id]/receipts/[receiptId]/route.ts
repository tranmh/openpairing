import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import type { ReceiptContent } from "@/lib/fees/receipt";
import { receiptPdf } from "@/lib/fees/receipt-pdf";
import { pdfResponse } from "@/lib/pdf/response";

/** A receipt or its cancellation as PDF, for the arbiter. */
export const GET = route<{ id: string; receiptId: string }>("GET /api/tournaments/[id]/receipts/[receiptId]", { ns: "common" }, async (_request, { id, receiptId }) => {
  authed(await requireTournamentAccess(id));
  const receipt = await db.receipt.findFirst({ where: { id: receiptId, tournamentId: id } });
  if (!receipt) return NextResponse.json({ error: (await getTranslations("apiError"))("notFound") }, { status: 404 });
  const content = receipt.content as unknown as ReceiptContent;
  return pdfResponse(await receiptPdf(content), `${content.number}.pdf`);
});
