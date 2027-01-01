/**
 * Route helpers of the late-entry routes (docs/plans/arbiter-flexibility.md,
 * Phase 4): add player / team, bulk import, registration approval, the
 * missed-rounds edit, the player move. The decision itself is pure
 * (`decideLateEntry`, src/lib/late-entry/check.ts); these turn it into
 * answers.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { blockPayload, type BlockPayload } from "@/lib/blocks/response";
import { isLateEntryConflict } from "@/lib/late-entry/apply";
import { entryCompletedBlock, isEntryClosedError, MatchFull } from "@/lib/late-entry/completed";
import type { LateEntryDecision } from "@/lib/late-entry/check";
import type { LateEntryNotice, LateEntryViolation } from "@/lib/late-entry/missed-rounds";
import { blockResponse, blockTranslator, blocked, exit } from "./route";

/** Machine-readable `code` of a refused set of missed rounds (400) or a conflict under the lock (409). */
export const MISSED_ROUNDS_INVALID = "MISSED_ROUNDS_INVALID";
export const MISSED_ROUNDS_CONFLICT = "MISSED_ROUNDS_CONFLICT";

async function violationBody(violation: LateEntryViolation, code: string) {
  const tApi = await getTranslations("tournamentApi");
  return { error: tApi(violation.key, violation.params), code };
}

/**
 * Leaves the handler unless the decision is `ok`: 400 for an invalid set of
 * missed rounds, the explained 409 for a FIDE-mode block. Returns the `ok`
 * decision.
 */
export async function requireLateEntryOk(
  decision: LateEntryDecision,
  tournamentId: string,
): Promise<Extract<LateEntryDecision, { kind: "ok" }>> {
  if (decision.kind === "invalid") {
    exit(NextResponse.json(await violationBody(decision.violation, MISSED_ROUNDS_INVALID), { status: 400 }));
  }
  if (decision.kind === "blocked") blocked(decision.block, tournamentId);
  return decision;
}

/**
 * `onError` mapping of a writer's conflict under the round lock: 409, nothing
 * written. Also an entry into a finished tournament (`EntryClosed`, thrown
 * under the Tournament row): the explained 409 ENTRY_TOURNAMENT_COMPLETED.
 */
export async function lateEntryConflictResponse(err: unknown): Promise<Response | undefined> {
  if (isEntryClosedError(err)) return blockResponse(entryCompletedBlock(err.tournament), err.tournament.id);
  if (err instanceof MatchFull) {
    return NextResponse.json({ error: (await getTranslations("tournamentApi"))("matchNeedsTwoPlayers"), code: "MATCH_FULL" }, { status: 409 });
  }
  if (!isLateEntryConflict(err)) return undefined;
  return NextResponse.json(
    await violationBody({ key: err.key, params: err.params }, MISSED_ROUNDS_CONFLICT),
    { status: 409 },
  );
}

/** The explained notice of a 2xx answer (the `block` shape, without a refusal). */
export async function noticePayload(
  notice: LateEntryNotice | null,
  tournamentId: string,
): Promise<BlockPayload | null> {
  if (!notice) return null;
  return blockPayload(
    { code: notice.code, error: { text: "" }, params: notice.params, workarounds: notice.workarounds },
    await blockTranslator(),
    tournamentId,
  );
}
