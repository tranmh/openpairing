/**
 * Receipts (docs/plans/waitlist-fees-nearby-hotels.md). A receipt is a
 * snapshot, numbered per organiser and year without gaps; the database
 * refuses every change to one. A correction is a cancellation and a new one.
 */
import type { Prisma } from "@/generated/prisma/client";
import { normalizeLocale } from "@/lib/email/locale";
import { leagueDay } from "@/lib/league/league-time";
import { readReason, type FeeReason } from "./tiers";

type Tx = Prisma.TransactionClient;

export interface ReceiptContent {
  number: string;
  /** YYYY-MM-DD, by the clock in Germany, like the other days. */
  issuedOn: string;
  organizer: string;
  organizerAddress: string;
  player: string;
  tournament: string;
  tournamentFrom: string | null;
  tournamentTo: string | null;
  amount: number;
  currency: string;
  reason: FeeReason;
  method: "CASH" | "TRANSFER";
  paidOn: string;
  /** The language it is written in, once and for all. */
  locale: string;
  /** A cancellation: the number of the receipt it takes back. */
  cancels?: string;
}

export const receiptNumber = (year: number, number: number) => `${year}-${String(number).padStart(4, "0")}`;

/** The languages the font of the PDFs can write; everybody else gets English. */
const NO_GLYPHS = new Set(["ar", "hy", "zh", "ja"]);
export const printedLocale = (preferred: string) => {
  const locale = normalizeLocale(preferred);
  return NO_GLYPHS.has(locale) ? "en" : locale;
};

async function write(tx: Tx, issuerId: string, row: { tournamentId: string; playerId: string; kind: "RECEIPT" | "CANCELLATION"; cancelsId?: string }, content: Omit<ReceiptContent, "number" | "issuedOn">) {
  const issuedOn = leagueDay(new Date());
  const year = Number(issuedOn.slice(0, 4));
  // One statement: two receipts at once wait for each other, and one rolled back gives its number back.
  const counter = await tx.receiptCounter.upsert({ where: { issuerId_year: { issuerId, year } }, create: { issuerId, year, last: 1 }, update: { last: { increment: 1 } } });
  const full: ReceiptContent = { number: receiptNumber(year, counter.last), issuedOn, ...content };
  return tx.receipt.create({ data: { ...row, issuerId, year, number: counter.last, content: full as unknown as Prisma.InputJsonValue } });
}

/** The player's receipt that still counts. */
export async function validReceipt(tx: Pick<Tx, "receipt">, playerId: string) {
  const rows = await tx.receipt.findMany({ where: { playerId }, orderBy: { createdAt: "desc" } });
  const cancelled = new Set(rows.map((r) => r.cancelsId));
  return rows.find((r) => r.kind === "RECEIPT" && !cancelled.has(r.id)) ?? null;
}

export async function cancelReceipt(tx: Tx, playerId: string): Promise<void> {
  const receipt = await validReceipt(tx, playerId);
  if (!receipt) return;
  const { number, issuedOn: _issuedOn, ...content } = receipt.content as unknown as ReceiptContent;
  await write(tx, receipt.issuerId, { tournamentId: receipt.tournamentId, playerId, kind: "CANCELLATION", cancelsId: receipt.id }, { ...content, cancels: number });
}

export type IssueOutcome = "issued" | "noOrganizer" | "notPaid";

/** A receipt for a payment the arbiter confirmed; the caller holds the player row and has cancelled an earlier one. */
export async function issueReceipt(tx: Tx, playerId: string): Promise<IssueOutcome> {
  const player = await tx.player.findUniqueOrThrow({ where: { id: playerId }, include: { tournament: true } });
  const { tournament } = player;
  if (player.entryFeeStatus !== "PAID" || !player.feePaidAt || !player.feeMethod || player.feeAmount === null) return "notPaid";
  const [organizer, organizerAddress] = [tournament.organizer?.trim(), tournament.organizerAddress?.trim()];
  if (!organizer || !organizerAddress) return "noOrganizer";
  const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
  await write(tx, tournament.createdById, { tournamentId: tournament.id, playerId, kind: "RECEIPT" }, {
    organizer,
    organizerAddress,
    player: player.name,
    tournament: tournament.name,
    tournamentFrom: day(tournament.dateFrom),
    tournamentTo: day(tournament.dateTo),
    amount: Number(player.feeAmount),
    currency: tournament.prizeCurrency,
    reason: readReason(player.feeTier),
    method: player.feeMethod,
    paidOn: leagueDay(player.feePaidAt),
    locale: printedLocale(player.preferredLocale),
  });
  return "issued";
}
