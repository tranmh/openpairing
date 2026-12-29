import { NextResponse } from "next/server";
import type { getTranslations } from "next-intl/server";
import type { db } from "@/lib/db";
import { exit } from "@/lib/api/route";
import { penaltyRefusal } from "@/lib/league/penalty-rules";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/**
 * The rules of a deduction written by the POST or the PUT
 * (`penaltyRefusal`, src/lib/league/penalty-rules.ts), read inside the
 * route's transaction: 404 without the tournament, 400 with the reason.
 */
export async function checkPenaltyRules(
  tx: Tx,
  tournamentId: string,
  body: { matchPoints: number; fromRound?: number | null },
  tL: Awaited<ReturnType<typeof getTranslations>>,
): Promise<void> {
  const tournament = await tx.tournament.findUnique({
    where: { id: tournamentId },
    select: { type: true, pairingsAccordingTo: true, rounds: true },
  });
  if (!tournament) exit(NextResponse.json({ error: tL("tournamentNotFound") }, { status: 404 }));
  const last = await tx.round.findFirst({
    where: { tournamentId },
    orderBy: { roundNumber: "desc" },
    select: { roundNumber: true },
  });
  const refusal = penaltyRefusal(tournament!, last?.roundNumber ?? 0, body);
  if (refusal) {
    exit(NextResponse.json({ error: tL(refusal.key, "params" in refusal ? refusal.params : undefined) }, { status: 400 }));
  }
}
