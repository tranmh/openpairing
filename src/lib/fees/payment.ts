/**
 * What the arbiter writes down about a player's entry fee
 * (docs/plans/waitlist-fees-nearby-hotels.md): paid, refunded or open. A
 * payment gets its receipt at once; whatever is no longer true is cancelled.
 */
import { z } from "zod";
import type { Player, Prisma, Tournament } from "@/generated/prisma/client";
import { logAudit, type Actor } from "@/lib/audit";
import { db } from "@/lib/db";
import { cancelReceipt, issueReceipt, type IssueOutcome } from "./receipt";
import { feeSettings, quoteFee, readReason, type FeeQuote } from "./tiers";

export const paymentSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("paid"), method: z.enum(["CASH", "TRANSFER"]) }),
  z.object({ action: z.literal("refunded") }),
  z.object({ action: z.literal("open") }),
  // A new receipt for the same payment: the first one, or a corrected one.
  z.object({ action: z.literal("receipt") }),
]);
export type PaymentAction = z.infer<typeof paymentSchema>;

type FeePlayerRow = Pick<Player, "feeAmount" | "feeTier" | "birthDate" | "title" | "createdAt">;
type FeeTournament = Pick<Tournament, "entryFeeAmount" | "entryFeeTiers" | "dateFrom">;

/** The price fixed at registration; for a player the arbiter entered, the one the prices give. */
export function playerFee(player: FeePlayerRow, tournament: FeeTournament): FeeQuote | null {
  if (player.feeAmount !== null) return { amount: Number(player.feeAmount), reason: readReason(player.feeTier) };
  return quoteFee(feeSettings(tournament), { birthDate: player.birthDate?.toISOString(), title: player.title }, player.createdAt);
}

export type PaymentOutcome = { kind: "notFound" } | { kind: "noFee" } | { kind: "notPaid" } | { kind: "ok"; receipt: IssueOutcome | null };

export async function recordPayment(tournamentId: string, playerId: string, body: PaymentAction, actor: Actor): Promise<PaymentOutcome> {
  return db.$transaction(async (tx): Promise<PaymentOutcome> => {
    await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ${playerId} FOR UPDATE`;
    const player = await tx.player.findFirst({ where: { id: playerId, tournamentId }, include: { tournament: true } });
    if (!player) return { kind: "notFound" };
    const fee = playerFee(player, player.tournament);
    if (!fee) return { kind: "noFee" };
    if (body.action === "receipt") {
      if (player.entryFeeStatus !== "PAID" || !player.feePaidAt) return { kind: "notPaid" };
      if (!player.tournament.organizer?.trim() || !player.tournament.organizerAddress?.trim()) return { kind: "ok", receipt: "noOrganizer" };
      await cancelReceipt(tx, playerId);
      return { kind: "ok", receipt: await issueReceipt(tx, playerId) };
    }
    // Only money that came in can go back.
    if (body.action === "refunded" && player.entryFeeStatus !== "PAID") return { kind: "notPaid" };
    const paid = body.action === "paid";
    // Said twice: one payment, one receipt.
    if (paid && player.entryFeeStatus === "PAID" && player.feePaidAt && player.feeMethod === body.method) return { kind: "ok", receipt: null };
    const data: Prisma.PlayerUncheckedUpdateInput = {
      feeAmount: fee.amount,
      feeTier: fee.reason,
      entryFeeStatus: paid ? "PAID" : body.action === "refunded" ? "REFUNDED" : fee.amount === 0 ? "WAIVED" : "UNPAID",
      feeMethod: paid ? body.method : null,
      feePaidAt: paid ? new Date() : null,
    };
    await cancelReceipt(tx, playerId);
    await tx.player.update({ where: { id: playerId }, data });
    await logAudit(
      { tournamentId, actor, type: "PLAYER_UPDATED", entity: { type: "player", id: playerId }, before: { entryFeeStatus: player.entryFeeStatus, feeMethod: player.feeMethod }, after: { entryFeeStatus: data.entryFeeStatus as string, feeMethod: data.feeMethod as string | null }, meta: { name: player.name } },
      tx,
    );
    return { kind: "ok", receipt: paid ? await issueReceipt(tx, playerId) : null };
  });
}
