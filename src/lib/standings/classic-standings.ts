/**
 * `loadClassicStandings`: the type-specific standings dispatch.
 *
 * Shared standings loaders (docs/plans/maintainability-refactoring.md, Issue 3,
 * step C2).
 *
 * Two loaders, because the surfaces deliberately use two different calculator
 * families and the characterization tests pin each surface's choice:
 *
 * - `loadClassicStandings` dispatches by `getStandingsCategory` to the
 *   TYPE-SPECIFIC calculators (WAM groups, knockout ranking, team knockout
 *   ranking, team score table, individual score table). Used by the standings
 *   API route (single-stage tail) and the dashboard standings page.
 * - `loadScoreStandings` (`score-standings.ts`) always uses the SCORE
 *   calculators (`calculateStandings` / `calculateTeamStandings`), whatever the
 *   tournament type. Used by surfaces that render a knockout as a Swiss-style
 *   table (public page, kiosk), the crosstable sequences and the stage path.
 *
 * Both are thin: they only choose the calculator and forward arguments with the
 * exact arity the callers used before the extraction (the calculator call log is
 * pinned by the characterization tests). The stage pipeline keeps its own entry
 * point, `loadStageStandings` in `src/lib/stages/standings.ts`.
 *
 * Each loader lives in its own module so a caller that needs only the score
 * tables does not load the WAM and knockout calculators.
 */
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { calculateKoStandings, calculateTeamKoStandings } from "@/lib/knockout/ko-calculator";
import { assertNever, getStandingsCategory } from "@/lib/tournament-types";
import type { TournamentType } from "@/generated/prisma/client";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import type { WamStandingsResult } from "@/lib/wam/wam-calculator";
import type { KoStandingsResult } from "@/lib/knockout/ko-calculator";

/** Result of `loadClassicStandings`, discriminated by standings category. */
export type ClassicStandings =
  | { category: "wam"; standings: WamStandingsResult }
  | { category: "ko"; standings: KoStandingsResult }
  | { category: "ko-team"; standings: KoStandingsResult }
  | { category: "team"; standings: TeamStandingsResult }
  | { category: "individual"; standings: StandingsResult };

export interface ClassicStandingsOptions {
  /**
   * Upper round bound. Forwarded to the score calculators (team and
   * individual) always as the second argument — `(id, undefined)` when
   * omitted —, and to the WAM calculator as `{ upToRound }` when given
   * (`(id)` alone otherwise). The knockout calculators take no round and are
   * called with `(id)` alone.
   */
  round?: number;
}

/**
 * Standings of a single-stage tournament through its type-specific calculator:
 *
 * | category     | call                                  |
 * |--------------|---------------------------------------|
 * | `wam`        | `calculateWamStandings(id[, { upToRound: round }])` |
 * | `ko`         | `calculateKoStandings(id)`            |
 * | `ko-team`    | `calculateTeamKoStandings(id)`        |
 * | `team`       | `calculateTeamStandings(id, round)`   |
 * | `individual` | `calculateStandings(id, round)`       |
 */
export async function loadClassicStandings(
  tournamentId: string,
  type: TournamentType | string,
  options: ClassicStandingsOptions = {},
): Promise<ClassicStandings> {
  const category = getStandingsCategory(type);
  switch (category) {
    case "wam":
      // The selected round reaches the WAM groups too (decision D8): the
      // table "after round n" folds the group rounds up to n. Without a
      // round the call stays `(id)`.
      return {
        category,
        standings:
          options.round === undefined
            ? await calculateWamStandings(tournamentId)
            : await calculateWamStandings(tournamentId, { upToRound: options.round }),
      };
    case "ko":
      return { category, standings: await calculateKoStandings(tournamentId) };
    case "ko-team":
      return { category, standings: await calculateTeamKoStandings(tournamentId) };
    case "team":
      return {
        category,
        standings: await calculateTeamStandings(tournamentId, options.round),
      };
    case "individual":
      return {
        category,
        standings: await calculateStandings(tournamentId, options.round),
      };
    default:
      return assertNever(category, "standings category");
  }
}
