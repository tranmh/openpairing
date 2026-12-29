/**
 * Pure helpers of the captain pages (Phase 5): the result choices of a
 * board, the body of an entry / dispute from the form, the report status's
 * look. No React, no requests.
 */
import { REPORTABLE_RESULTS, type ReportableResult } from "@/lib/validations/match-report";

export const RESULT_CHOICES = REPORTABLE_RESULTS;

/** A board's result as the form starts it: the stored one when decided, else empty. */
export function initialResult(result: string): ReportableResult | "" {
  return (REPORTABLE_RESULTS as readonly string[]).includes(result) ? (result as ReportableResult) : "";
}

/** The entry body from the form's choices (board id → result); null when a board is still empty. */
export function enterBody(boards: readonly { id: string }[], choices: Readonly<Record<string, string>>) {
  const results: { boardPairingId: string; result: ReportableResult }[] = [];
  for (const b of boards) {
    const r = choices[b.id];
    if (!r || !(REPORTABLE_RESULTS as readonly string[]).includes(r)) return null;
    results.push({ boardPairingId: b.id, result: r as ReportableResult });
  }
  return { action: "enter" as const, results };
}

/** The dispute body: the boards whose claimed result differs from the entered one. */
export function disputeBody(boards: readonly { id: string; result: string }[], claims: Readonly<Record<string, string>>, reason: string) {
  const changed = boards
    .filter((b) => claims[b.id] && claims[b.id] !== b.result && (REPORTABLE_RESULTS as readonly string[]).includes(claims[b.id]))
    .map((b) => ({ boardPairingId: b.id, claimedResult: claims[b.id] as ReportableResult }));
  if (changed.length === 0 || reason.trim() === "") return null;
  return { action: "dispute" as const, reason: reason.trim(), boards: changed };
}

/** The badge colour of a report status. */
export function reportTone(status: string): "neutral" | "pending" | "ok" | "warn" {
  switch (status) {
    case "APPROVED":
      return "ok";
    case "CONFIRMED":
      return "ok";
    case "DISPUTED":
      return "warn";
    case "ENTERED":
      return "pending";
    default:
      return "neutral";
  }
}

export const TONE_CLASS: Record<ReturnType<typeof reportTone>, string> = {
  neutral: "border-muted-foreground/30 text-muted-foreground",
  pending: "border-amber-400 text-amber-800 dark:text-amber-200",
  ok: "border-emerald-500 text-emerald-800 dark:text-emerald-200",
  warn: "border-red-500 text-red-800 dark:text-red-200",
};
