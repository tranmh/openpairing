import { db } from "@/lib/db";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  nextPowerOf2,
  seedPlayers as seedKoPlayers,
  toKoSeedingPlayers,
} from "@/lib/knockout";
import { koGamesOfRound } from "@/lib/knockout/round-games";
import { isPlayableSplit, splitStart } from "@/lib/knockout/split-start";
import type { KoSeedingMethod } from "@/generated/prisma/client";
import type { KoStandalonePlayer } from "@/lib/knockout/types";
import { refusalAnswer } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { koMatchRows } from "./knockout-individual";
import { makePlan, plannedRound, refused, type PlannedRound, type PlanResult } from "./plan";

type SplitPlayer = { id: string; koBracket: string | null };
interface StartOrder {
  upper: string[];
  lower: string[];
}

/**
 * Who starts in which bracket, each in its seeding order. The better seeded
 * start above, as many as `upperCount` says (null: half) — by rating also where the draw is random: then only the
 * places inside each bracket are drawn. `koPlayers` null: the seeding came
 * from the stage before and is taken as it is.
 */
export function splitOrder(
  players: readonly SplitPlayer[],
  orderedIds: readonly string[],
  koPlayers: KoStandalonePlayer[] | null,
  method: KoSeedingMethod | null,
  upperCount: number | null,
): StartOrder {
  const random = koPlayers !== null && method === "RANDOM";
  const byId = new Map(players.map((p) => [p.id, p]));
  const seeded = (random ? seedKoPlayers(koPlayers, "BY_RATING").map((p) => p.playerId) : orderedIds).map((id) => byId.get(id)!);
  const { upper, lower } = splitStart(seeded, upperCount);
  const place = new Map(orderedIds.map((id, i) => [id, i]));
  const inOrder = (half: SplitPlayer[]) => half.map((p) => p.id).sort((a, b) => place.get(a)! - place.get(b)!);
  return { upper: inOrder(upper), lower: inOrder(lower) };
}

/** Both brackets' first rounds, played side by side. An empty place is a bye of the best seeded. */
export function planSplitStart(ctx: RoundGenerationContext, order: StartOrder): PlanResult {
  if (!isPlayableSplit(order)) return refused(refusalAnswer(ctx, "koSplitNeedsTwoPerBracket"));
  const koTotalRounds = Math.max(1, Math.log2(nextPowerOf2(order.upper.length)));
  return makePlan(
    "knockout-individual",
    "first",
    ctx.nextRoundNumber,
    [
      firstRound(ctx, "WINNER", order.upper, ctx.nextRoundNumber, koTotalRounds),
      firstRound(ctx, "LOSER", order.lower, ctx.nextRoundNumber + 1, koTotalRounds),
    ],
    { koTotalRounds },
  );
}

/**
 * The loser bracket's first round alone, when it was deleted while the winner
 * bracket's stayed: everybody without a place there.
 */
export async function planMissingLowerStart(ctx: RoundGenerationContext): Promise<PlanResult> {
  const { id, tournament } = ctx;
  const [players, upperGames] = await Promise.all([
    db.player.findMany({ where: { tournamentId: id, active: true }, orderBy: { startingRank: "asc" } }),
    db.pairing.findMany({
      where: { round: { tournamentId: id, koBracketType: "WINNER", koRoundIndex: 0 } },
      select: { whitePlayerId: true, blackPlayerId: true },
    }),
  ]);
  const upper = new Set(upperGames.flatMap((g) => [g.whitePlayerId, g.blackPlayerId]));
  const lower = seedKoPlayers(
    toKoSeedingPlayers(players.filter((p) => !upper.has(p.id)), tournament.sortingDisplay, tournament),
    tournament.koSeedingMethod ?? "BY_RATING",
  ).map((p) => p.playerId);
  if (lower.length < 2) return refused(refusalAnswer(ctx, "koSplitNeedsTwoPerBracket"));
  return makePlan("knockout-double-elim", "advance", ctx.nextRoundNumber, [
    firstRound(ctx, "LOSER", lower, ctx.nextRoundNumber, tournament.koTotalRounds ?? 0),
  ]);
}

function firstRound(
  ctx: RoundGenerationContext,
  koBracketType: "WINNER" | "LOSER",
  seededIds: string[],
  roundNumber: number,
  koTotalRounds: number,
): PlannedRound {
  const games = koGamesOfRound({ ...ctx.tournament, koTotalRounds }, { koBracketType, koRoundIndex: 0 });
  const { matches } = generateKoRoundPairings(generateBracketFromPlayerIds(seededIds), games);
  // The matches first, then the byes: a bye needs no board.
  const rows = [...matches.filter((m) => m.blackPlayerId !== null), ...matches.filter((m) => m.blackPlayerId === null)].map((m, i) => ({
    ...m,
    boardNumber: i + 1,
  }));
  return plannedRound(roundNumber, { koBracketType, koRoundIndex: 0 }, koMatchRows(rows, ctx.byeResult));
}
