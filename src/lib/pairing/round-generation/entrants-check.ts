/**
 * A Swiss generation pairs the players it read before the engine ran. A
 * player withdrawn or moved out (docs/plans/arbiter-flexibility.md, Phase 4)
 * while it ran must not end up in the new round. The two meet at the
 * Tournament row (src/lib/rounds/lock.ts): the move locks it before its last
 * check, the generation in `markStageActive`. Called right after that lock,
 * this sees a withdrawal or move that committed first and refuses (409, the
 * throw rolls the round back); a move that comes second finds the new
 * round's game under its own re-check (MOVE_OPEN_GAME).
 */
import type { Prisma } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api-error";

/** `tournamentApi` key (and `code`) of the refusal; exported for the i18n key test. */
export const ENTRANTS_CHANGED_KEY = "entrantsChangedDuringGeneration";
export const ENTRANTS_CHANGED_CODE = "ENTRANTS_CHANGED_DURING_GENERATION";

/**
 * Refuses when the new round holds a withdrawn player: in a game (an opponent
 * on the board), or in a bye the round allocated — the engine's bye of the
 * odd player out, or the bye row a round made by hand seeds for every active
 * player (final review of docs/plans/arbiter-flexibility.md, finding 7: a
 * withdrawn player would get the bye's point). A requested bye is not
 * refused here: the plans write it only for players active when they read
 * them (D4 Q6), so one here means a withdrawal raced the generation; it is
 * the player's own announced absence and the arbiter can delete it. Late-
 * entry byes live in COMPLETED rounds, never in the new one.
 */
export async function refuseWithdrawnInNewRound(
  tx: Pick<Prisma.TransactionClient, "pairing">,
  roundId: string,
): Promise<void> {
  const withdrawn = await tx.pairing.count({
    where: {
      roundId,
      OR: [
        {
          blackPlayerId: { not: null },
          OR: [{ whitePlayer: { active: false } }, { blackPlayer: { active: false } }],
        },
        {
          blackPlayerId: null,
          whitePlayer: {
            active: false,
            excludedRounds: { none: { roundId, status: { in: ["AUTO", "APPROVED"] } } },
          },
        },
      ],
    },
  });
  if (withdrawn > 0) throw new ApiError(409, ENTRANTS_CHANGED_KEY, ENTRANTS_CHANGED_CODE);
}

/**
 * The team generators' twin (`Team.active`, docs/plans/arbiter-flexibility.md
 * Phase 2): a team withdrawn after the plan read the teams must not be newly
 * paired. Called right after the Tournament row lock (`markStageActive`) of
 * Swiss team, the team round-robin schedule / pre-filled manual round and the
 * first team-knockout round — the plans that leave withdrawn teams out.
 *
 * Every row counts, a bye included: a team plan writes rows only for the
 * teams it pairs (teams have no requested-bye rows), and a bye scores match
 * points (Swiss team, round robin) or advances in a bracket.
 */
export async function refuseWithdrawnTeamsInNewRounds(
  tx: Pick<Prisma.TransactionClient, "teamPairing">,
  roundIds: string[],
): Promise<void> {
  if (roundIds.length === 0) return;
  const withdrawn = await tx.teamPairing.count({
    where: {
      roundId: { in: roundIds },
      OR: [{ homeTeam: { active: false } }, { awayTeam: { active: false } }],
    },
  });
  if (withdrawn > 0) throw new ApiError(409, ENTRANTS_CHANGED_KEY, ENTRANTS_CHANGED_CODE);
}
