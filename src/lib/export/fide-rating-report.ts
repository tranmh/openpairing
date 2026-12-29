// src/lib/export/fide-rating-report.ts
// FIDE rating report (RTG — docs/plans/fide-endorsement.md, Workstream C).
//
// Pure builder: per player the opponent list with Rc (opponent rating),
// per-game W and We (Table 8.1a, 400-point rule), the K used, and the ΔR
// total, plus the tournament header (name, federation, dates, time-control
// flavor → which FIDE list the K applies to).
//
// FIDE rates game-by-game, so the report is type-agnostic across all seven
// tournament types: individual types feed their pairings directly, team types
// (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) feed their board-level games — both
// arrive here as the same flat `FideRatingReportGameInput` list.
//
// All the rating math is delegated to `src/lib/fide/elo-change.ts` so the
// report can never disagree with the in-app ΔR.

import {
  computeEloChange,
  expectedScoreB02,
  type EloGame,
} from "@/lib/fide/elo-change";
import {
  getScoreForWhite,
  getScoreForBlack,
  isForfeit,
} from "@/lib/tiebreak/score";
import { selectReportedPlayers } from "@/lib/player-participation";
import type { GameResult } from "@/generated/prisma/client";

export interface FideRatingReportTournament {
  name: string;
  federation: string | null;
  location: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  timeControl: string | null;
  /** STANDARD / RAPID / BLITZ — which FIDE rating list the report feeds. */
  timeControlType: string | null;
}

export interface FideRatingReportPlayer {
  id: string;
  name: string;
  fideId: string | null;
  federation: string | null;
  /** Ro — FIDE rating at the start of the tournament (0 = FIDE-unrated). */
  rating: number;
  /** Explicit K-factor; null/0 falls back to DEFAULT_K (as computeEloChange). */
  kFactor: number | null;
  /**
   * False for a withdrawn (deactivated) player. Their games stay rated — for
   * them and their opponents — and they keep a row if they played at all;
   * never-paired inactive players get no row. Absent = active.
   */
  active?: boolean;
}

/**
 * One game — an individual pairing or a team event's board game. Byes have no
 * black player and never appear in the report.
 */
export interface FideRatingReportGameInput {
  roundNumber: number;
  whitePlayerId: string | null;
  blackPlayerId: string | null;
  result: GameResult;
}

export interface FideRatingReportGameRow {
  roundNumber: number;
  opponentName: string;
  opponentFideId: string | null;
  /** Rc — opponent's rating (0 = FIDE-unrated). */
  rc: number;
  color: "white" | "black";
  /** W — actual score on the normalized 1 / 0.5 / 0 scale. */
  w: number;
  /**
   * We per Table 8.1a with the 400-point rule; null when the game is not
   * rated (forfeit, unrated opponent, or the player has no rating).
   */
  we: number | null;
  /** False for forfeits and games against FIDE-unrated opponents. */
  counted: boolean;
}

export interface FideRatingReportPlayerRow {
  playerId: string;
  name: string;
  fideId: string | null;
  federation: string | null;
  /** Ro. */
  ratingOld: number;
  /** K actually used (explicit, or DEFAULT_K). */
  k: number;
  games: FideRatingReportGameRow[];
  gamesCounted: number;
  /** Σ W over rated games. */
  w: number;
  /** Σ We over rated games. */
  we: number;
  /** ΔR = K · Σ(W − We), fractional (B.02 rounds once at the end). */
  deltaRaw: number;
  /** ΔR rounded to the nearest whole number. */
  delta: number;
  ratingNew: number;
  /** No FIDE rating, or no rated games — the report shows dashes. */
  insufficient: boolean;
}

export interface FideRatingReport {
  tournament: FideRatingReportTournament;
  players: FideRatingReportPlayerRow[];
}

/**
 * Build the FIDE rating report. Player order is preserved (callers pass
 * starting-rank order). Games not involving a listed player are ignored;
 * byes (no opponent) and NOT_PLAYED games never appear. Callers pass the
 * whole roster including withdrawn players, so games against them still
 * count; see {@link selectReportedPlayers} for who gets a row.
 */
export function buildFideRatingReport(
  tournament: FideRatingReportTournament,
  players: FideRatingReportPlayer[],
  games: FideRatingReportGameInput[],
): FideRatingReport {
  const byId = new Map(players.map((p) => [p.id, p]));

  interface TrackedGame {
    row: FideRatingReportGameRow;
    forfeit: boolean;
  }
  const gamesByPlayer = new Map<string, TrackedGame[]>();
  for (const p of players) gamesByPlayer.set(p.id, []);

  for (const game of games) {
    if (game.result === "NOT_PLAYED") continue;
    if (!game.whitePlayerId || !game.blackPlayerId) continue; // bye — no opponent
    const forfeit = isForfeit(game.result);

    for (const color of ["white", "black"] as const) {
      const playerId =
        color === "white" ? game.whitePlayerId : game.blackPlayerId;
      const opponentId =
        color === "white" ? game.blackPlayerId : game.whitePlayerId;
      const rows = gamesByPlayer.get(playerId);
      if (!rows) continue;
      const player = byId.get(playerId)!;
      const opponent = byId.get(opponentId);
      if (!opponent) continue;

      const w =
        color === "white"
          ? getScoreForWhite(game.result)
          : getScoreForBlack(game.result);
      const counted = !forfeit && opponent.rating > 0 && player.rating > 0;
      rows.push({
        row: {
          roundNumber: game.roundNumber,
          opponentName: opponent.name,
          opponentFideId: opponent.fideId,
          rc: opponent.rating,
          color,
          w,
          we: counted
            ? expectedScoreB02(player.rating, opponent.rating)
            : null,
          counted,
        },
        forfeit,
      });
    }
  }

  const reported = selectReportedPlayers(
    players,
    games.filter((game) => game.result !== "NOT_PLAYED"),
  );
  const playerRows: FideRatingReportPlayerRow[] = reported.map((player) => {
    const tracked = gamesByPlayer.get(player.id) ?? [];
    const rows = tracked.map((t) => t.row);
    // Totals via the one shared implementation — the report can never
    // disagree with the in-app ΔR.
    const eloGames: EloGame[] = tracked.map((t) => ({
      opponentRating: t.row.rc,
      score: t.row.w,
      isForfeit: t.forfeit,
      isBye: false,
      roundNumber: t.row.roundNumber,
    }));
    const snapshot = computeEloChange({
      ratingOld: player.rating,
      kFactor: player.kFactor,
      games: eloGames,
    });

    return {
      playerId: player.id,
      name: player.name,
      fideId: player.fideId,
      federation: player.federation,
      ratingOld: player.rating,
      k: snapshot.K,
      games: rows,
      gamesCounted: snapshot.gamesCounted,
      w: snapshot.W,
      we: snapshot.We,
      deltaRaw: snapshot.deltaRaw,
      delta: snapshot.delta,
      ratingNew: snapshot.ratingNew,
      insufficient: snapshot.insufficient,
    };
  });

  return { tournament, players: playerRows };
}
