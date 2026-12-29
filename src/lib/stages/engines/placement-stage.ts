import {
  loadPlacementStageState,
  placementPartialRanking,
} from "../placement";
import {
  StageError,
  type StageContext,
  type StageEngine,
  type StageRanking,
  type StageRoundGenerationResult,
} from "../types";

/**
 * Placement-bracket stage engine (docs/plans/multi-stage-pipeline.md §Placement
 * bracket). Replaces the NOT_IMPLEMENTED placeholder that lived in
 * `engines/unwired.ts` (since removed: WAM was wired too, A9).
 *
 * Deliberately shaped like `knockout-stage.ts`:
 *
 * - `isComplete` is NOT a round count. `Stage.rounds` stays 0 for a placement
 *   stage ("derived"); the bracket is finished when all `log2(bracketSize)` rounds
 *   are played, which the reconstruction in `../placement.ts` answers exactly.
 * - `rankStage` reports `score: 0` and no tiebreaks, because a placement bracket
 *   has no score column at all — the PLACE is the result. `rank` therefore carries
 *   the whole outcome, which is also what the `sameRank` cut-tie definition in
 *   `transition.ts` needs (a placement stage feeding another stage only "ties"
 *   inside a genuinely shared place range).
 * - `generateNextRound` still belongs to POST /rounds, like every other system.
 *
 * Unlike a knockout, a finished placement bracket decides EVERY place 1..N, so its
 * ranking is a complete permutation — that is the whole point of the format and
 * what makes it a valid terminal stage for a pipeline's final standings.
 */
export function createPlacementStageEngine(): StageEngine {
  return {
    system: "PLACEMENT_BRACKET",

    async generateNextRound(): Promise<StageRoundGenerationResult> {
      throw new StageError(
        "NOT_IMPLEMENTED",
        "Round generation for PLACEMENT_BRACKET lives in POST /api/tournaments/[id]/rounds, like every other stage system",
      );
    },

    async isComplete(ctx: StageContext): Promise<boolean> {
      return (await loadPlacementStageState(ctx)).complete;
    },

    async rankStage(ctx: StageContext): Promise<StageRanking> {
      const state = await loadPlacementStageState(ctx);
      // Finished → the decoded places. Mid-bracket → the place RANGE each entrant
      // is still competing in, taken from the most recently reconstructed round.
      const entries =
        state.ranking ??
        placementPartialRanking(state.rounds[state.rounds.length - 1]);

      return entries.map((entry) => ({
        playerId: entry.playerId,
        rank: entry.rank,
        score: 0,
        tiebreaks: [],
        group: null,
      }));
    },
  };
}
