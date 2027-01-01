import type { Prisma, RatingListType, TimeControlType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { buildFormatFiles, hasFormatGames } from "./format-files";

const LIST: Record<TimeControlType, RatingListType> = { STANDARD: "FIDE_STANDARD", RAPID: "FIDE_RAPID", BLITZ: "FIDE_BLITZ" };

/** What a round gives its format files. */
const FORMAT_ROUNDS = {
  where: { status: "COMPLETED" },
  orderBy: { roundNumber: "asc" },
  select: {
    roundNumber: true,
    koTiebreakStage: true,
    koBracketType: true,
    pairings: {
      select: {
        whitePlayerId: true, blackPlayerId: true, result: true, koBracketSlot: true, koMatchNumber: true,
        encounterResults: true, gameFormat: true, gameTimeControl: true, gameWeight: true,
      },
    },
    teamPairings: {
      orderBy: TEAM_MATCH_ORDER,
      select: {
        koMatchNumber: true, gameFormat: true, gameTimeControl: true, gameWeight: true,
        boardPairings: { orderBy: { boardNumber: "asc" }, select: { whitePlayerId: true, blackPlayerId: true, result: true, withdrawalForfeit: true } },
      },
    },
  },
} satisfies Prisma.Tournament$roundsListArgs;

/** The files of a tournament (format-files.ts); null: none of its games was played in sections. */
export async function loadFormatFiles(tournamentId: string, { includeAfterDecision }: { includeAfterDecision: boolean }) {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      name: true, location: true, federation: true, chiefArbiter: true, deputyChiefArbiter: true, dateFrom: true, dateTo: true,
      timeControl: true, timeControlType: true, remarks: true, fideEventCode: true, fideMode: true, ratedFide: true, fideRatingType: true,
      players: {
        orderBy: { startingRank: "asc" },
        select: { id: true, name: true, startingRank: true, title: true, ratingInternational: true, fideId: true, birthDate: true, federation: true, sex: true, active: true },
      },
      roundsList: FORMAT_ROUNDS,
    },
  });
  if (!t || !hasFormatGames(t.roundsList)) return null;

  // The tournament stores one FIDE rating per player; the other formats come from the imported lists.
  const fideIds = t.players.flatMap((p) => (p.fideId?.trim() ? [p.fideId.trim()] : []));
  const entries = fideIds.length === 0 ? [] : await db.ratingListEntry.findMany({
    where: { fideId: { in: fideIds }, ratingList: { type: { in: Object.values(LIST) } } },
    orderBy: { ratingList: { importedAt: "asc" } },
    select: { fideId: true, rating: true, ratingList: { select: { type: true } } },
  });
  // The latest import last: it wins.
  const listed = new Map(entries.map((e) => [`${e.ratingList.type}:${e.fideId}`, e.rating]));
  const players = new Map(t.players.map((p) => [p.id, p]));
  return buildFormatFiles({
    tournament: { ...t, city: t.location, deputyArbiter: t.deputyChiefArbiter },
    players: t.players,
    rounds: t.roundsList,
    includeAfterDecision,
    ratingOf: (playerId, format) => {
      const p = players.get(playerId)!;
      if (t.fideRatingType === LIST[format] && p.ratingInternational > 0) return p.ratingInternational;
      return listed.get(`${LIST[format]}:${p.fideId?.trim()}`) ?? 0;
    },
  });
}
