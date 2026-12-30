// src/lib/tiebreak/unplayed-rounds.ts
//
// Unplayed rounds in Buchholz and Sonneborn-Berger: FIDE C.07 (Play-Off and
// Tie-Break Regulations, effective 1 March 2026), art. 15 and 16
// (handbook.fide.com/chapter/TieBreakRegulations032026).
//
// - Pre-determined pairings (art. 15.2; here: a round of a schedule written in
//   one go, `RoundData.scheduled` — round robin, WAM group phase): a forfeit
//   is a regular game; a round without an opponent (the bye of an odd round
//   robin) adds nothing.
// - Swiss (art. 16; every other round):
//   - categories (16.2): pairing-allocated / full-point bye, forfeit win,
//     requested bye (half- or zero-point bye; a round not paired, e.g. a late
//     entrant's or after a withdrawal, is a zero-point bye, 16.1.1) followed
//     by a round the player was available for, forfeit loss, requested bye
//     followed only by voluntary unplayed rounds (VURs: requested byes and
//     forfeit losses) or in the last round;
//   - for the OPPONENTS' tiebreaks (16.3) the player's score is adjusted: a
//     requested bye of the last category counts as a draw, every other
//     unplayed round with the points awarded;
//   - for the player's OWN tiebreak (16.4) each unplayed round is a game
//     against a dummy with the result the points awarded, the dummy's score
//     being the player's own score, but at most the scheduled opponent's
//     adjusted score for a forfeit and at most draw value × rounds otherwise;
//   - Cut-1 exception (16.5): a cut of the least significant value of a
//     player with VURs cuts the lowest VUR contribution instead.
//
// The points are the tournament's scale (1/½/0, 2/1/0, 3/1/0); the score is
// the score column (with the arbiter's points adjustment, `pointsAdd`).
// "Rounds in the tournament" and "the last round" are the folded rounds of
// the table (`ctx.rounds`): standings after round 5 treat round 5 as the last.
import { drawPoints, rowPoints } from "./round-points";
import { isGameNotPlayed } from "./score";
import { creditsUnplayed } from "./withdrawal";
import type { GameResult } from "@/generated/prisma/client";
import type { TournamentContext } from "./types";

/** One round of one player as the tiebreaks of art. 15 / 16 read it. */
export type RoundEntry =
  /** A game at the board, or a forfeit of a pre-determined round (15.2). */
  | { kind: "game"; opponentId: string; points: number }
  /** A pre-determined round without an opponent: adds nothing. */
  | { kind: "none" }
  /** An unplayed round of a Swiss round (art. 16). */
  | {
      kind: "unplayed";
      /** Points awarded (tournament scale; 0 when a withdrawal cut it). */
      points: number;
      /** A forfeit (16.2.2 / 16.2.4): the dummy is capped by this scheduled opponent. */
      scheduledOpponentId: string | null;
      /** Voluntary unplayed round (16.1.2): a requested bye or a forfeit loss. */
      vur: boolean;
      /** Requested bye (16.2.3 / 16.2.5). */
      requestedBye: boolean;
      /** 16.2.5: requested bye followed only by VURs, or in the last round. */
      countsAsDraw: boolean;
    };

interface UnplayedIndex {
  entries: Map<string, RoundEntry[]>;
  adjusted: Map<string, number>;
  /** The score of a player who drew every round (the dummy's cap, 16.4). */
  allDrawn: number;
}

const cache = new WeakMap<TournamentContext, UnplayedIndex>();

/** A forfeit the player lost (incl. a double forfeit). */
function lostByForfeit(result: GameResult, isWhite: boolean): boolean {
  if (result === "DOUBLE_FORFEIT") return true;
  return isWhite ? result === "BLACK_WIN_FORFEIT" : result === "WHITE_WIN_FORFEIT";
}

function buildIndex(ctx: TournamentContext): UnplayedIndex {
  const drawValues = ctx.rounds.map((round) => drawPoints(ctx.tournament, round));
  const entries = new Map<string, RoundEntry[]>();

  for (const playerId of ctx.players.keys()) {
    const list: RoundEntry[] = [];
    for (const round of ctx.rounds) {
      const pairing = round.pairings.find(
        (p) => p.whitePlayerId === playerId || p.blackPlayerId === playerId,
      );
      const cutoff = ctx.creditCutoffs?.get(playerId);
      if (!pairing) {
        // Not paired: no round in a schedule; a zero-point bye in Swiss (16.1.1).
        list.push(
          round.scheduled
            ? { kind: "none" }
            : { kind: "unplayed", points: 0, scheduledOpponentId: null, vur: true, requestedBye: true, countsAsDraw: false },
        );
        continue;
      }
      const isWhite = pairing.whitePlayerId === playerId;
      const awarded = rowPoints(ctx.tournament, round, pairing, isWhite || pairing.blackPlayerId === null);
      const points = creditsUnplayed(pairing.result, round.roundNumber, cutoff) ? awarded : 0;

      if (pairing.blackPlayerId === null) {
        if (round.scheduled) {
          list.push({ kind: "none" });
          continue;
        }
        // A pairing-allocated / full-point bye (16.2.1) unless it is a half- or
        // zero-point bye, or a bye a withdrawal left without points.
        const requested =
          pairing.result === "HALF_POINT_BYE" || pairing.result === "ZERO_POINT_BYE" || points === 0;
        list.push({
          kind: "unplayed",
          points,
          scheduledOpponentId: null,
          vur: requested,
          requestedBye: requested,
          countsAsDraw: false,
        });
        continue;
      }

      const opponentId = isWhite ? pairing.blackPlayerId : pairing.whitePlayerId;
      if (round.scheduled || !isGameNotPlayed(pairing.result)) {
        list.push({ kind: "game", opponentId, points });
        continue;
      }
      list.push({
        kind: "unplayed",
        points,
        scheduledOpponentId: opponentId,
        vur: lostByForfeit(pairing.result, isWhite),
        requestedBye: false,
        countsAsDraw: false,
      });
    }

    // 16.2.5: a requested bye followed only by VURs, or in the last round.
    let onlyVursAfter = true;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (entry.kind === "unplayed" && entry.requestedBye && onlyVursAfter) {
        list[i] = { ...entry, countsAsDraw: true };
      }
      if (!(entry.kind === "unplayed" && entry.vur)) onlyVursAfter = false;
    }
    entries.set(playerId, list);
  }

  // 16.3: the score the opponents' tiebreaks read.
  const adjusted = new Map<string, number>();
  for (const [playerId, list] of entries) {
    let score = ctx.playerScores.get(playerId) ?? 0;
    // One entry per round, in `ctx.rounds` order.
    list.forEach((entry, i) => {
      if (entry.kind === "unplayed" && entry.countsAsDraw) score += drawValues[i] - entry.points;
    });
    adjusted.set(playerId, score);
  }

  return { entries, adjusted, allDrawn: drawValues.reduce((sum, value) => sum + value, 0) };
}

function indexOf(ctx: TournamentContext): UnplayedIndex {
  let index = cache.get(ctx);
  if (!index) {
    index = buildIndex(ctx);
    cache.set(ctx, index);
  }
  return index;
}

/** The player's rounds as art. 15 / 16 read them, in `ctx.rounds` order. */
export function roundEntries(ctx: TournamentContext, playerId: string): RoundEntry[] {
  return indexOf(ctx).entries.get(playerId) ?? [];
}

/**
 * The player's score as the opponents' Buchholz / Sonneborn-Berger read it
 * (16.3): the score, with a requested bye of category 16.2.5 counted as a draw.
 * A player outside the context: their score, else 0.
 */
export function adjustedScore(ctx: TournamentContext, playerId: string): number {
  return indexOf(ctx).adjusted.get(playerId) ?? ctx.playerScores.get(playerId) ?? 0;
}

/** The dummy's score for one unplayed round of the player (16.4). */
export function dummyScore(
  ctx: TournamentContext,
  playerId: string,
  entry: Extract<RoundEntry, { kind: "unplayed" }>,
): number {
  const own = ctx.playerScores.get(playerId) ?? 0;
  const cap =
    entry.scheduledOpponentId !== null
      ? adjustedScore(ctx, entry.scheduledOpponentId)
      : indexOf(ctx).allDrawn;
  return Math.min(own, cap);
}

/** One round's contribution to a sum tiebreak, marked when it comes from a VUR (16.5). */
export interface Contribution {
  value: number;
  vur: boolean;
}

/**
 * Buchholz contributions (art. 8.1 with 15.2 / 16): an opponent's adjusted
 * score per game, the dummy's score per unplayed Swiss round; nothing for a
 * pre-determined round without an opponent.
 */
export function buchholzContributions(ctx: TournamentContext, playerId: string): Contribution[] {
  const out: Contribution[] = [];
  for (const entry of roundEntries(ctx, playerId)) {
    if (entry.kind === "game") out.push({ value: adjustedScore(ctx, entry.opponentId), vur: false });
    else if (entry.kind === "unplayed") out.push({ value: dummyScore(ctx, playerId, entry), vur: entry.vur });
  }
  return out;
}

/**
 * Sonneborn-Berger contributions (art. 9.1 with 15.2 / 16): the opponent's
 * adjusted score × the points scored against them; for an unplayed Swiss
 * round the dummy's score × the points awarded.
 */
export function sonnebornBergerContributions(ctx: TournamentContext, playerId: string): Contribution[] {
  const out: Contribution[] = [];
  for (const entry of roundEntries(ctx, playerId)) {
    if (entry.kind === "game") {
      out.push({ value: adjustedScore(ctx, entry.opponentId) * entry.points, vur: false });
    } else if (entry.kind === "unplayed") {
      out.push({ value: dummyScore(ctx, playerId, entry) * entry.points, vur: entry.vur });
    }
  }
  return out;
}

/**
 * Sum after the cut modifiers (art. 14): `cutWorst` least significant values
 * (each time the lowest VUR contribution instead while the player has one
 * left, the Cut-1 exception 16.5 for Buchholz), then `cutBest` most
 * significant values.
 */
export function sumWithCuts(contributions: readonly Contribution[], cutWorst: number, cutBest: number): number {
  const rest = [...contributions].sort((a, b) => a.value - b.value);
  for (let i = 0; i < cutWorst && rest.length > 0; i++) {
    const vurAt = rest.findIndex((c) => c.vur);
    rest.splice(vurAt >= 0 ? vurAt : 0, 1);
  }
  for (let i = 0; i < cutBest && rest.length > 0; i++) rest.pop();
  return rest.reduce((sum, c) => sum + c.value, 0);
}
