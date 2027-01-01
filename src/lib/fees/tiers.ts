/**
 * Entry fees: a normal price and any number of reduced ones
 * (docs/plans/waitlist-fees-nearby-hotels.md). Pure: the registration form
 * shows by the same rule what the route writes down.
 */
import { z } from "zod";
import { leagueDay } from "@/lib/league/league-time";

export const CHESS_TITLES = ["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"] as const;

const price = z.number().min(0).max(100_000).multipleOf(0.01);

export const feeTierSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("YOUTH"), maxAge: z.number().int().min(1).max(99), price }),
  z.object({ kind: z.literal("TITLE"), titles: z.array(z.enum(CHESS_TITLES)).min(1), price }),
  z.object({ kind: z.literal("EARLY_BIRD"), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d))), price }),
]);
export const feeTiersSchema = z.array(feeTierSchema).max(20);

/** The tiers of the column's JSON text; what nobody can read counts as none. */
export function readTiers(text: string | null | undefined): FeeTier[] {
  return parseTiers(text) ?? [];
}

function parseTiers(text: string | null | undefined): FeeTier[] | null {
  if (!text) return [];
  try {
    const tiers = feeTiersSchema.safeParse(JSON.parse(text));
    return tiers.success ? tiers.data : null;
  } catch {
    return null;
  }
}

export const isTiersText = (text: string | null | undefined) => parseTiers(text) !== null;

export type FeeTier = z.infer<typeof feeTierSchema>;
export type FeeReason = { kind: "NORMAL" } | FeeTier;
export interface FeeQuote {
  amount: number;
  reason: FeeReason;
}

export interface FeeSettings {
  /** The normal price; null: the tournament asks for none. */
  amount: number | null;
  tiers: readonly FeeTier[];
  /** The day the tournament starts (YYYY-MM-DD): its year decides a player's age. */
  day: string | null;
}

/** What a tournament row holds. */
export function feeSettings(t: { entryFeeAmount?: { toString(): string } | null; entryFeeTiers?: string | null; dateFrom?: Date | null }): FeeSettings {
  return { amount: t.entryFeeAmount == null ? null : Number(t.entryFeeAmount), tiers: readTiers(t.entryFeeTiers), day: t.dateFrom ? t.dateFrom.toISOString().slice(0, 10) : null };
}

export interface FeePlayer {
  /** YYYY or YYYY-MM-DD. */
  birthDate?: string | null;
  title?: string | null;
}

/**
 * Whether a reduced price applies. Youth: the year of the tournament minus the
 * year of birth is at most the limit. Early bird: registered on or before the
 * day, by the clock in Germany.
 */
function applies(tier: FeeTier, player: FeePlayer, registeredAt: Date, day: string | null): boolean {
  if (tier.kind === "TITLE") return !!player.title && (tier.titles as readonly string[]).includes(player.title);
  if (tier.kind === "EARLY_BIRD") return leagueDay(registeredAt) <= tier.until;
  const born = Number(player.birthDate?.slice(0, 4));
  if (!Number.isInteger(born) || born < 1900) return false;
  return Number((day ?? leagueDay(registeredAt)).slice(0, 4)) - born <= tier.maxAge;
}

/** The price a player pays: the lowest that applies, never several reductions together. Null: no entry fee. */
export function quoteFee(fees: FeeSettings, player: FeePlayer, registeredAt: Date): FeeQuote | null {
  if (fees.amount === null) return null;
  let best: FeeQuote = { amount: fees.amount, reason: { kind: "NORMAL" } };
  for (const tier of fees.tiers) {
    if (tier.price < best.amount && applies(tier, player, registeredAt, fees.day)) best = { amount: tier.price, reason: tier };
  }
  return best;
}

/** A reason as it was written down with the price. */
export function readReason(stored: unknown): FeeReason {
  const tier = feeTierSchema.safeParse(stored);
  return tier.success ? tier.data : { kind: "NORMAL" };
}

type Say = (key: "normal" | "youth" | "title" | "earlyBird", values?: Record<string, string | number>) => string;

/** The reason in words; `t` = the messages under `fees.reason`. */
export function reasonText(reason: FeeReason, t: Say, day: (iso: string) => string): string {
  if (reason.kind === "YOUTH") return t("youth", { age: reason.maxAge });
  if (reason.kind === "TITLE") return t("title", { titles: reason.titles.join(", ") });
  if (reason.kind === "EARLY_BIRD") return t("earlyBird", { date: day(reason.until) });
  return t("normal");
}
