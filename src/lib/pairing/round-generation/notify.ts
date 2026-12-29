import { notifyRoundPublished } from "@/lib/notify/round-published";
import { notifyRoundPush } from "@/lib/push/notify-round";
import { logAudit, userActor } from "@/lib/audit";
import type { StartingOrderOverride } from "./context";

/**
 * Fire-and-forget pairing-published notification for a freshly-paired round.
 * Errors are logged but never bubble up — round creation must succeed even
 * if email delivery is broken. The notify function gates on Round.status =
 * PAIRED|IN_PROGRESS, so safe to call for any newly-created round.
 */
export function fireRoundPublished(roundId: string): void {
  fireRoundPublishedEmail(roundId);
  // Push (docs/plans/web-push-notifications.md §3), independent of the
  // email: either failing leaves the other untouched.
  firePairedPush(roundId);
}

function firePairedPush(roundId: string): void {
  notifyRoundPush(roundId, "paired").catch((err) => {
    console.error("[notifyRoundPush] failed for round", roundId, err);
  });
}

/**
 * The email alone. The keep-paired regenerate mails the round again as
 * before, while its push goes through the change flow (`fireRoundChanged`).
 */
export function fireRoundPublishedEmail(roundId: string): void {
  notifyRoundPublished(roundId).catch((err) => {
    console.error("[notifyRoundPublished] failed for round", roundId, err);
  });
}

/**
 * The email and the push of every playable round of a list created at once.
 *
 * `schedule`: a schedule written in one go (round robin, team round robin,
 * the WAM group phase, a playoff round robin). Every round is still mailed,
 * but only its first playable round (lowest round number) is pushed: one
 * notification per round at the same moment would flood the phone. Each later
 * round is pushed when the round before it completes (`fireNextRoundPaired`).
 * Without it (knockout: a final and its third-place match are played at the
 * same time) every playable round is pushed.
 */
export function fireRoundPublishedForList(
  rounds: Array<{ id: string; roundNumber?: number; status?: string }>,
  options: { schedule?: boolean } = {},
): void {
  const playable = rounds.filter((r) => !r.status || r.status === "PAIRED" || r.status === "IN_PROGRESS");
  if (!options.schedule) {
    for (const r of playable) fireRoundPublished(r.id);
    return;
  }
  for (const r of playable) fireRoundPublishedEmail(r.id);
  const first = playable.reduce<(typeof playable)[number] | null>(
    (lowest, r) => (lowest === null || (r.roundNumber ?? 0) < (lowest.roundNumber ?? 0) ? r : lowest),
    null,
  );
  if (first) firePairedPush(first.id);
}

/**
 * `meta.startingOrderOverride` — the "continue anyway over an unsorted round-1
 * starting order" record (docs/plans/pre-r1-sort-transparency.md). Arbiter
 * facing only: `redactForPublic` strips it from the public feed.
 */
export function startingOrderOverrideMeta(override: StartingOrderOverride) {
  return {
    startingOrderOverride: {
      criterion: override.criterion,
      fideRatingType: override.fideRatingType,
      // true = Swiss: this start is not FIDE-conform.
      fideRelevant: override.fideRelevant,
      violations: override.violations,
    },
  };
}

/**
 * Fallback for the generator paths whose ROUND_GENERATED entry does not
 * carry the override: a placement bracket or playoff round robin stage that
 * creates round 1 (every round of the qualifying stage deleted after its
 * transition; both persist with `startingOrder: false`). The route records
 * the override as a ROUND_GENERATED row of its own once the round exists.
 * Every other path that can create round 1 attaches it to its round-1 entry
 * via `auditRoundGenerated`, which marks the override `recorded` (pinned per
 * generator: persist-characterization/invariants.test.ts). Best-effort:
 * never fails the request.
 */
export async function auditStartingOrderOverride(
  tournamentId: string,
  session: Parameters<typeof userActor>[0],
  override: StartingOrderOverride,
): Promise<void> {
  try {
    await logAudit({
      tournamentId,
      actor: userActor(session),
      type: "ROUND_GENERATED",
      entity: { type: "round", id: "1" },
      meta: { roundNumber: 1, ...startingOrderOverrideMeta(override) },
    });
    override.recorded = true;
  } catch (err) {
    console.error("[auditStartingOrderOverride] failed:", err);
  }
}

/**
 * Audit ROUND_GENERATED for freshly-paired round(s). Best-effort and outside
 * the creation transaction — failure must not roll back the round. Wrapped
 * here to keep the per-tournament-type branches readable.
 *
 * `startingOrder` (the prelude's `ctx.startingOrderOverride`): when the batch
 * contains round 1, the override is merged into this one entry and marked
 * `recorded`, so a forced unsorted start never produces a second row.
 */
export async function auditRoundGenerated(
  tournamentId: string,
  session: Parameters<typeof userActor>[0],
  rounds: Array<{ id: string; roundNumber: number }>,
  meta?: Record<string, unknown>,
  startingOrder?: StartingOrderOverride | null,
): Promise<void> {
  const withOverride =
    startingOrder && rounds.some((r) => r.roundNumber === 1)
      ? { ...(meta ?? {}), ...startingOrderOverrideMeta(startingOrder) }
      : meta;
  try {
    if (rounds.length === 1) {
      await logAudit({
        tournamentId,
        actor: userActor(session),
        type: "ROUND_GENERATED",
        entity: { type: "round", id: String(rounds[0].roundNumber) },
        meta: { roundNumber: rounds[0].roundNumber, ...(withOverride ?? {}) },
      });
    } else if (rounds.length > 1) {
      await logAudit({
        tournamentId,
        actor: userActor(session),
        type: "ROUND_GENERATED",
        entity: { type: "tournament", id: tournamentId },
        meta: {
          roundNumbers: rounds.map((r) => r.roundNumber),
          count: rounds.length,
          ...(withOverride ?? {}),
        },
      });
    }
    if (withOverride !== meta && startingOrder) startingOrder.recorded = true;
  } catch (err) {
    console.error("[auditRoundGenerated] failed:", err);
  }
}
