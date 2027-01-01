// src/lib/dwz/loader.ts
// Shared server-side loader: pulls a player's per-round games (covering both
// individual Pairings and team BoardPairings) and runs computeDwzHistory.
// Used by:
//   - the API route /api/tournaments/[id]/players/[playerId]/dwz-history
//   - the dashboard player-detail page
//   - the public player-detail page
//
// Captain results (team leagues, Phase 6 item 7): a public caller (the
// default) does not see the boards of a match whose report awaits the
// director's approval in a division that does not release results before
// approval (`publicBoardsOf`, src/lib/league/held-results.ts); the dashboard
// passes `{ publicView: false }` and sees every entered result.
import { ageFromBirthDate } from "./age";
import { db } from "@/lib/db";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isQuickGame } from "@/lib/match-format/sections";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import { computeDwzHistory } from "./calculator";
import {
  computeEloHistory,
  type EloGame,
  type EloHistoryRow,
} from "@/lib/fide/elo-change";
import { getPlayerScore, isForfeit } from "@/lib/tiebreak/score";
import type { OpponentGame, DwzHistoryRow } from "./types";
import type { GameResult, SortingDisplay } from "@/generated/prisma/client";
import type { RatingPreviewOrder } from "@/lib/tiebreak/types";
import { publicBoardsOf } from "@/lib/league/held-results";

export interface RawGameRow {
  roundNumber: number;
  opponentId: string | null;
  opponentName: string | null;
  /** Opponent's national (DWZ) rating. */
  opponentRating: number;
  /** Opponent's international (FIDE) rating. */
  opponentRatingInt: number;
  isWhite: boolean;
  result: GameResult;
}

export interface DwzHistoryPayload {
  player: {
    id: string;
    name: string;
    ratingOld: number;
    indexOld: number;
    birthDate: Date | null;
    age: number | null;
    /** The public remark (shown on the public player page); never the staff one. */
    publicRemark: string | null;
  };
  history: DwzHistoryRow[];
  rawGames: RawGameRow[];
  /**
   * FIDE Elo-change history. Present whenever the player has any games; the
   * snapshots are null/empty when the player has no FIDE Elo.
   */
  elo: {
    ratingOld: number;
    history: EloHistoryRow[];
  };
  /** Which preview to show first, from the tournament's sortingDisplay. */
  ratingPreviewOrder: RatingPreviewOrder;
}

function eloLeadingDisplay(sortingDisplay: SortingDisplay): boolean {
  return (
    sortingDisplay === "INTERNATIONAL_RATING" ||
    sortingDisplay === "INTERNATIONAL_RATING_ONLY" ||
    sortingDisplay === "INT_THEN_NAT_RATING"
  );
}

function isByeResult(result: GameResult): boolean {
  return (
    result === "BYE" ||
    result === "HALF_POINT_BYE" ||
    result === "ZERO_POINT_BYE" ||
    // A game without a result is not rated either (types.ts `isBye`; the DWZ
    // engine test leaves it out too).
    result === "NOT_PLAYED"
  );
}

export interface DwzHistoryOptions {
  /**
   * Who looks (Phase 6 item 7): true (the default) = anything an anonymous
   * visitor can open — the public player page, its PDF report and JSON, the
   * player's portal, the public profile; false = the dashboard (the
   * director and the arbiters with read access).
   */
  publicView?: boolean;
}

/**
 * Returns null when the player isn't found or doesn't belong to the tournament.
 */
export async function loadPlayerDwzHistory(
  tournamentId: string,
  playerId: string,
  options: DwzHistoryOptions = {},
): Promise<DwzHistoryPayload | null> {
  const player = await db.player.findFirst({
    where: { id: playerId, tournamentId },
    select: {
      id: true,
      name: true,
      ratingNational: true,
      ratingNationalAtStart: true,
      ratingInternational: true,
      ratingInternationalAtStart: true,
      kFactor: true,
      dwzIndex: true,
      birthDate: true,
      publicRemark: true,
    },
  });
  if (!player) return null;

  // Use the frozen tournament-start DWZ as R₀ once R1 has been generated;
  // pre-R1 (or legacy data) OR a frozen-at-0 snapshot falls back to the live
  // rating. A frozen 0 means "no rating", so it must not pin ratingOld to 0
  // (which would force the unrated first-DWZ performance path).
  // See docs/plans/freeze-rating-at-tournament-start.md.
  const ratingOld = resolveStartRating(
    player.ratingNationalAtStart,
    player.ratingNational,
  );

  const ratingOldInt = resolveStartRating(
    player.ratingInternationalAtStart,
    player.ratingInternational,
  );

  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { dateFrom: true, sortingDisplay: true },
  });
  const refDate = tournament?.dateFrom ?? new Date();
  const ratingPreviewOrder: RatingPreviewOrder =
    tournament && eloLeadingDisplay(tournament.sortingDisplay)
      ? "ELO_FIRST"
      : "DWZ_FIRST";
  const age = ageFromBirthDate(player.birthDate, refDate);

  const rawGames: RawGameRow[] = [];

  const pairings = await db.pairing.findMany({
    where: {
      // Knockout tiebreak sub-rounds (rapid / blitz / Armageddon) are not
      // rated, as in the DWZ export (rated-games.ts): open issue A20.
      round: { tournamentId, status: "COMPLETED", koTiebreakStage: null },
      OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }],
    },
    select: {
      result: true,
      encounterResults: true,
      gameFormat: true,
      whitePlayerId: true,
      blackPlayerId: true,
      round: { select: { roundNumber: true } },
      whitePlayer: { select: { name: true, ratingNational: true, ratingNationalAtStart: true, ratingInternational: true, ratingInternationalAtStart: true } },
      blackPlayer: { select: { name: true, ratingNational: true, ratingNationalAtStart: true, ratingInternational: true, ratingInternationalAtStart: true } },
    },
  });
  for (const p of pairings.flatMap(expandEncounter)) {
    if (isQuickGame(p)) continue;
    const isWhite = p.whitePlayerId === playerId;
    const opponent = isWhite ? p.blackPlayer : p.whitePlayer;
    rawGames.push({
      roundNumber: p.round.roundNumber,
      opponentId: isWhite ? p.blackPlayerId : p.whitePlayerId,
      opponentName: opponent?.name ?? null,
      opponentRating: resolveStartRating(
        opponent?.ratingNationalAtStart ?? null,
        opponent?.ratingNational ?? 0,
      ),
      opponentRatingInt: resolveStartRating(
        opponent?.ratingInternationalAtStart ?? null,
        opponent?.ratingInternational ?? 0,
      ),
      isWhite,
      result: p.result,
    });
  }

  const boardRows = await db.boardPairing.findMany({
    where: {
      teamPairing: { round: { tournamentId, status: "COMPLETED", koTiebreakStage: null } },
      OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }],
    },
    select: {
      result: true,
      whitePlayerId: true,
      blackPlayerId: true,
      teamPairing: {
        select: { reportStatus: true, gameFormat: true, round: { select: { roundNumber: true } } },
      },
      whitePlayer: { select: { name: true, ratingNational: true, ratingNationalAtStart: true, ratingInternational: true, ratingInternationalAtStart: true } },
      blackPlayer: { select: { name: true, ratingNational: true, ratingNationalAtStart: true, ratingInternational: true, ratingInternationalAtStart: true } },
    },
  });
  // A public view leaves out the boards of a held captain report (the flag is
  // read only when a match awaits approval: no query otherwise).
  const boardPairings =
    options.publicView === false ? boardRows : await publicBoardsOf(tournamentId, boardRows, (bp) => bp.teamPairing.reportStatus);
  for (const bp of boardPairings) {
    if (isQuickGame(bp.teamPairing)) continue;
    const isWhite = bp.whitePlayerId === playerId;
    const opponent = isWhite ? bp.blackPlayer : bp.whitePlayer;
    rawGames.push({
      roundNumber: bp.teamPairing.round.roundNumber,
      opponentId: isWhite ? bp.blackPlayerId : bp.whitePlayerId,
      opponentName: opponent?.name ?? null,
      opponentRating: resolveStartRating(
        opponent?.ratingNationalAtStart ?? null,
        opponent?.ratingNational ?? 0,
      ),
      opponentRatingInt: resolveStartRating(
        opponent?.ratingInternationalAtStart ?? null,
        opponent?.ratingInternational ?? 0,
      ),
      isWhite,
      result: bp.result,
    });
  }

  rawGames.sort((a, b) => a.roundNumber - b.roundNumber);

  const games: OpponentGame[] = rawGames.map((g) => ({
    opponentRating: g.opponentRating,
    score: getPlayerScore(g.result, g.isWhite),
    isForfeit: isForfeit(g.result),
    isBye: isByeResult(g.result) || g.opponentId === null,
    roundNumber: g.roundNumber,
    opponentName: g.opponentName ?? undefined,
  }));

  const history = computeDwzHistory({
    ratingOld,
    indexOld: player.dwzIndex ?? 0,
    age,
    games,
  });

  const eloGames: EloGame[] = rawGames.map((g) => ({
    opponentRating: g.opponentRatingInt,
    score: getPlayerScore(g.result, g.isWhite),
    isForfeit: isForfeit(g.result),
    isBye: isByeResult(g.result) || g.opponentId === null,
    roundNumber: g.roundNumber,
    opponentName: g.opponentName ?? undefined,
  }));
  const eloHistory = computeEloHistory({
    ratingOld: ratingOldInt,
    kFactor: player.kFactor,
    games: eloGames,
  });

  return {
    player: {
      id: player.id,
      name: player.name,
      ratingOld,
      indexOld: player.dwzIndex ?? 0,
      birthDate: player.birthDate,
      age,
      publicRemark: player.publicRemark?.trim() || null,
    },
    history,
    rawGames,
    elo: {
      ratingOld: ratingOldInt,
      history: eloHistory,
    },
    ratingPreviewOrder,
  };
}
