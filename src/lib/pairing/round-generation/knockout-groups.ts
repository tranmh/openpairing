/**
 * Rounds of a WAM whose groups play a knockout each
 * (docs/plans/live-preview-group-knockout-slips-stats.md, 2). All groups share
 * the rounds of one stored bracket (`lib/wam/group-bracket.ts`); results,
 * tiebreaks and the arbiter's picks are those of every knockout. The plans are
 * written by `persistIndividualKnockoutRound`. Reads nothing.
 */
import { createThirdPlaceSlots, generateKoRoundPairings } from "@/lib/knockout";
import { koGamesOfRound } from "@/lib/knockout/round-games";
import { groupKoRounds, groupMatchesInRound, groupNextSlots, groupStartSlots } from "@/lib/wam/group-bracket";
import { planBracketDecided } from "./bracket-decided";
import type { RoundGenerationContext } from "./context";
import { koMatchRows, type KoOpponentHistory } from "./knockout-individual";
import { makePlan, plannedRound, type PlanResult } from "./plan";

/** Round 1: `groups` in the group order, each by seed. */
export function planGroupBrackets(ctx: RoundGenerationContext, groups: readonly (readonly string[])[]): PlanResult {
  const koTotalRounds = groupKoRounds(groups.map((g) => g.length));
  const round = generateKoRoundPairings(groupStartSlots(groups), koGamesOfRound({ ...ctx.tournament, koTotalRounds }, { koRoundIndex: 0 }));
  return makePlan(
    "knockout-individual",
    "first",
    ctx.nextRoundNumber,
    [plannedRound(ctx.nextRoundNumber, { koBracketType: "WINNER", koRoundIndex: 0 }, koMatchRows(round.matches, ctx.byeResult))],
    { koTotalRounds },
  );
}

interface PlayedGroupRound {
  /** The bracket round just played (0-based). */
  roundIndex: number;
  /** Who goes on, by match slot; null: withdrawn. */
  through: readonly { slot: number; playerId: string | null }[];
  losers: readonly { slot: number; playerId: string | null }[];
  history: KoOpponentHistory;
  /** The answer for a level match for third place, null when none is. */
  openThirdPlace: () => Promise<PlanResult | null>;
}

export async function planNextGroupRound(ctx: RoundGenerationContext, played: PlayedGroupRound): Promise<PlanResult> {
  const { tournament, nextRoundNumber, byeResult } = ctx;
  const koRounds = tournament.koTotalRounds ?? played.roundIndex + 1;
  const next = played.roundIndex + 1;
  if (next >= koRounds) {
    return (tournament.koThirdPlaceMatch ? await played.openThirdPlace() : null) ?? planBracketDecided(ctx);
  }
  const groupCount = Math.ceil(Math.max(0, ...played.through.map((p) => p.slot)) / groupMatchesInRound(koRounds, played.roundIndex));
  const slots = groupNextSlots(played.through, groupCount, koRounds, next);
  const matches = generateKoRoundPairings(slots, koGamesOfRound(tournament, { koRoundIndex: next }), played.history).matches;
  const rounds = [plannedRound(nextRoundNumber, { koBracketType: "WINNER", koRoundIndex: next }, koMatchRows(matches, byeResult))];
  // The semi-finals were just played: per group, both losers for third place.
  if (tournament.koThirdPlaceMatch && groupMatchesInRound(koRounds, next) === 1) {
    const third = Array.from({ length: groupCount }, (_, group) => {
      const pair = [2 * group + 1, 2 * group + 2].map((slot) => played.losers.find((l) => l.slot === slot)?.playerId ?? null);
      return pair[0] && pair[1] ? createThirdPlaceSlots(pair[0], pair[1]).map((s) => ({ ...s, slotNumber: s.slotNumber + 2 * group })) : [];
    }).flat();
    if (third.length > 0) {
      const games = generateKoRoundPairings(third, koGamesOfRound(tournament, { koBracketType: "THIRD_PLACE" }), played.history).matches;
      rounds.push(plannedRound(nextRoundNumber + 1, { koBracketType: "THIRD_PLACE", koRoundIndex: 0 }, koMatchRows(games, byeResult)));
    }
  }
  return makePlan("knockout-individual", "advance", nextRoundNumber, rounds);
}
