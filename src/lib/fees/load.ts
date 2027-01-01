/** Reads of the entry fees: the arbiter's list, and a player's own receipts. */
import type { FeeStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { playerFee } from "./payment";
import type { ReceiptContent } from "./receipt";
import type { FeeQuote } from "./tiers";

export interface ReceiptLink {
  id: string;
  number: string;
  /** Set on a cancellation: the receipt it takes back. */
  cancels: string | null;
}

export async function receiptLinks(playerIds: readonly string[]): Promise<Map<string, ReceiptLink[]>> {
  const out = new Map<string, ReceiptLink[]>();
  if (playerIds.length === 0) return out;
  const rows = await db.receipt.findMany({ where: { playerId: { in: [...playerIds] } }, orderBy: [{ year: "asc" }, { number: "asc" }] });
  for (const r of rows) {
    const { number, cancels } = r.content as unknown as ReceiptContent;
    out.set(r.playerId, [...(out.get(r.playerId) ?? []), { id: r.id, number, cancels: cancels ?? null }]);
  }
  return out;
}

/** What a visitor's own players pay, with their receipts. */
export async function loadOwnFees(playerIds: readonly string[], tournament: Parameters<typeof playerFee>[1]): Promise<Map<string, { fee: FeeQuote | null; receipts: ReceiptLink[] }>> {
  const [players, receipts] = await Promise.all([
    db.player.findMany({ where: { id: { in: [...playerIds] } }, select: { id: true, title: true, birthDate: true, createdAt: true, feeAmount: true, feeTier: true } }),
    receiptLinks(playerIds),
  ]);
  return new Map(players.map((p) => [p.id, { fee: playerFee(p, tournament), receipts: receipts.get(p.id) ?? [] }]));
}

export interface FeeRow {
  id: string;
  name: string;
  active: boolean;
  fee: FeeQuote | null;
  status: FeeStatus;
  method: "CASH" | "TRANSFER" | null;
  paidAt: string | null;
  receipts: ReceiptLink[];
}

export async function loadFeeRows(tournamentId: string): Promise<FeeRow[]> {
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { entryFeeAmount: true, entryFeeTiers: true, dateFrom: true } });
  const players = await db.player.findMany({
    where: { tournamentId },
    orderBy: { name: "asc" },
    select: { id: true, name: true, active: true, title: true, birthDate: true, createdAt: true, feeAmount: true, feeTier: true, feeMethod: true, feePaidAt: true, entryFeeStatus: true },
  });
  const receipts = await receiptLinks(players.map((p) => p.id));
  return players.map((p) => {
    const fee = playerFee(p, tournament);
    // Nothing to pay and nothing written down: free, not open.
    const status = p.entryFeeStatus === "UNPAID" && fee?.amount === 0 ? "WAIVED" : p.entryFeeStatus;
    return { id: p.id, name: p.name, active: p.active, fee, status, method: p.feeMethod, paidAt: p.feePaidAt?.toISOString() ?? null, receipts: receipts.get(p.id) ?? [] };
  });
}
