/**
 * What the PATCH / DELETE actions of `rounds/[roundNumber]` share
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3): the context of a
 * PATCH action, the refusal and validation answers, and the round as the
 * pairing views read it back. Route-level code (responses, translations),
 * not lib. `_actions` is a private folder: not a route segment.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import type { ResultValidationError } from "@/lib/results/validate";
import type { RoundEntryRefusal } from "@/lib/results/entry";
import type { userActor } from "@/lib/audit";
import { blocked, exit } from "@/lib/api/route";
import { db } from "@/lib/db";
import { loadRound } from "@/lib/rounds/load-round";

/** The round as the pairing views read it back (src/lib/rounds/load-round.ts). */
export function getRound(tournamentId: string, roundNumber: number) {
  return loadRound(tournamentId, roundNumber, { teamMatches: true });
}

// ---------------------------------------------------------------------------
// PATCH paths. The two result paths are: parse -> validate (src/lib/results)
// -> backup (overrides only) -> transaction { writers (src/lib/results/apply);
// round status; audit } -> status sync -> respond with the re-read round.
// The lineup path stops at the transaction (no backup, audit or sync), and
// reopen is a status write with its own audit entry.
// ---------------------------------------------------------------------------

export type PatchContext = {
  id: string;
  roundNumber: number;
  session: Parameters<typeof userActor>[0];
  tApi: Awaited<ReturnType<typeof getTranslations<"tournamentApi">>>;
  round: Prisma.RoundGetPayload<{ include: { pairings: true } }>;
};

/** The 400 answer for a failed result / lineup validation. */
export function resultValidationResponse(ctx: PatchContext, err: ResultValidationError) {
  return NextResponse.json(
    { error: ctx.tApi(err.code, err.params) },
    { status: 400 }
  );
}

/**
 * Answers a refusal of a result / lineup write (src/lib/results/entry.ts).
 * Throws: inside the transaction the exit rolls back what was written.
 */
export async function refuse(ctx: PatchContext, refusal: RoundEntryRefusal): Promise<never> {
  switch (refusal.code) {
    case "ROUND_GONE":
      return exit(roundGoneResponse(ctx));
    case "ROUND_COMPLETED":
      return exit(
        NextResponse.json(
          { error: ctx.tApi("roundAlreadyCompleted") },
          { status: 400 }
        ),
      );
    case "INVALID":
      return exit(resultValidationResponse(ctx, refusal.error));
    case "OVERRIDE_SEEN_UNDER_LOCK":
      return exit(await overrideSeenUnderLockResponse());
    case "BLOCKED":
      return blocked(refusal.block, ctx.id);
  }
}

/**
 * Answers a refusal of the pre-checks a result / lineup write runs before its
 * round lock, on rows read outside a transaction. Those reads are separate
 * statements: Prisma runs the PATCH's `include: { pairings: true }` as its own
 * SELECT after the round's, and the team paths read their matches after the
 * round. A round deletion committed in between leaves the round read without
 * its rows, and every id the client sent is "not in this round" (400
 * pairingNotInRound) although it was right. The deletion removes the round
 * with its rows in one transaction: a round row still there means the refusal
 * is real; a gone one gets the 404 roundNotFound the lock answers
 * (ROUND_GONE) — the rule of src/lib/CLAUDE.md, "Round lock order".
 */
export async function refusePreCheck(ctx: PatchContext, refusal: RoundEntryRefusal): Promise<never> {
  const roundStillThere = await db.round.findUnique({ where: { id: ctx.round.id }, select: { id: true } });
  return refuse(ctx, roundStillThere ? refusal : { ok: false, code: "ROUND_GONE" });
}

/**
 * 409 for an override that only the read under the round lock shows: another
 * writer entered a result on one of these games while this PATCH waited, so
 * this entry would overwrite it. The pre-transaction read classified it as a
 * first entry, so no auto-backup was taken — and the backup must stay before
 * the transaction. Rather than override without a backup, nothing is written;
 * the client rolls the cell back and reloads the round
 * (src/components/pairing/result-entry.ts), and a retry takes the normal
 * override path with its backup.
 */
async function overrideSeenUnderLockResponse() {
  const tE = await getTranslations("apiError");
  return NextResponse.json({ error: tE("resultAlreadyEntered") }, { status: 409 });
}

/**
 * 404 roundNotFound (the pre-check's answer) when the round row is gone once
 * the lock is granted: a concurrent deletion removed it with its games while
 * this PATCH waited. Without it the writes below hit P2025 (a 500).
 */
export function roundGoneResponse(ctx: PatchContext) {
  return NextResponse.json({ error: ctx.tApi("roundNotFound") }, { status: 404 });
}
