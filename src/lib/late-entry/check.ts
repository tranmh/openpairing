/**
 * The decision every late-entry route makes before it writes (add player /
 * team, bulk import, registration approval, the missed-rounds edit, the
 * player move): is the requested set of missed rounds valid, does FIDE mode
 * refuse it (an explained block whose acceptance revokes the mode), and
 * which notice goes with the answer. Pure; the route translates and writes.
 */
import { isAcknowledged } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import type { LateEntryContext } from "./context";
import {
  fideLateEntryViolations,
  lateEntryNotice,
  validateMissedRounds,
  type LateEntryNotice,
  type LateEntryResult,
  type LateEntryViolation,
} from "./missed-rounds";

export type LateEntryDecision =
  | { kind: "invalid"; violation: LateEntryViolation }
  | { kind: "blocked"; block: BlockInstance }
  | { kind: "ok"; fideRevoke: boolean; notice: LateEntryNotice | null };

export function decideLateEntry(input: {
  ctx: LateEntryContext;
  missedRounds: readonly { roundNumber: number; result: LateEntryResult | null }[];
  /** Round numbers where the entrant has a game against an opponent (edit / move back). */
  gameRounds?: ReadonlySet<number>;
  acks: ReadonlySet<string>;
}): LateEntryDecision {
  const { ctx, missedRounds } = input;
  const violation = validateMissedRounds({
    kind: ctx.situation.kind,
    rounds: ctx.rounds,
    missedRounds,
    gameRounds: input.gameRounds,
  });
  if (violation) return { kind: "invalid", violation };

  let fideRevoke = false;
  if (ctx.fideMode === "ACTIVE") {
    const rounds = fideLateEntryViolations(missedRounds, ctx.pointsForRequestedBye);
    if (rounds.length > 0) {
      const block: BlockInstance = {
        code: "LATE_ENTRY_FIDE_BYE",
        error: { ns: "tournamentApi", key: "fideModeActionBlocked" },
        legacyCode: "FIDE_MODE_LOCKED",
        params: { rounds: rounds.join(", ") },
      };
      if (!isAcknowledged(block, input.acks)) return { kind: "blocked", block };
      fideRevoke = true;
    }
  }
  return {
    kind: "ok",
    fideRevoke,
    notice: lateEntryNotice(ctx.situation, { system: ctx.system, koFirstRoundPaired: ctx.koFirstRoundPaired }),
  };
}
