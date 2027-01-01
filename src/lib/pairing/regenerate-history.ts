import { db } from "@/lib/db";

/**
 * The game history a regenerated Swiss round is paired on (full regenerate
 * and "pair the rest", `POST /rounds/[n]/regenerate`): every round before it
 * that was paired — COMPLETED, and also IN_PROGRESS / PAIRED.
 *
 * An earlier round can still be unfinished here: a round made by hand may
 * accept PREVIOUS_ROUND_INCOMPLETE (docs/plans/arbiter-flexibility.md,
 * Phase 2), and regenerate / pair the rest then run the engine on that round
 * (final review, finding 2). Reading COMPLETED rounds only left the
 * unfinished round out: the engine TRF is positional (target round = history
 * length + 1), so the round was paired as if it were the unfinished one and
 * could repeat its games. Its games without a result go to the engine as
 * played 0–0 (`roundsToPastGames`: NOT_PLAYED scores 0 for both sides) —
 * opponent and colour kept, so bbpPairings and JaVaFo count the two as
 * having met (verified with both engines), and no point is invented. A
 * result entered later changes the scores the round was paired on; that is
 * what the arbiter accepted with the unfinished round.
 *
 * PENDING rounds (restore / import placeholders, bye requests) were never
 * paired and stay out, as in generation.
 */
export function loadRegenerateHistory(tournamentId: string, roundNumber: number) {
  return db.round.findMany({
    where: { tournamentId, status: { not: "PENDING" }, roundNumber: { lt: roundNumber } },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: { select: { whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true } },
    },
  });
}
