/**
 * A club's ratings from its games (docs/plans/club-rating.md). Pure: the
 * whole history is computed from the first game on, so a corrected result or
 * a changed setting is reflected by computing again.
 */
import type { TimeControlType } from "@/generated/prisma/client";
import { kFactorOf, ratingScopes, scopeOf, type ClubRatingConfig, type RatingScope } from "./settings";

export type RatedResult = "WHITE_WIN" | "BLACK_WIN" | "DRAW";

/** One game between two members. */
export interface RatedGame {
  /** Unique; the last tie-break of the order. */
  id: string;
  mode: TimeControlType;
  whiteId: string;
  blackId: string;
  result: RatedResult;
  /** "2026-12-30". */
  day: string;
  /** Order within a day (ms), then `seq` (round, board, game of a tournament). */
  at: number;
  seq: number;
  /** The tournament's name; null = a game outside a tournament. */
  event: string | null;
}

export interface RatingStep {
  gameId: string;
  day: string;
  mode: TimeControlType;
  event: string | null;
  opponentId: string;
  opponentRating: number;
  colour: "WHITE" | "BLACK";
  score: 0 | 0.5 | 1;
  before: number;
  after: number;
}

export interface MemberRating {
  memberId: string;
  rating: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  history: RatingStep[];
}

export type ClubRatings = Map<RatingScope, Map<string, MemberRating>>;

/** Expected score of `own` against `other` (the Elo formula). */
export function expectedScore(own: number, other: number): number {
  return 1 / (1 + 10 ** ((other - own) / 400));
}

/** Play order: day, time, position in the tournament, id. */
export function compareGames(a: RatedGame, b: RatedGame): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return a.at - b.at || a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const WHITE_SCORE: Record<RatedResult, 0 | 0.5 | 1> = { WHITE_WIN: 1, DRAW: 0.5, BLACK_WIN: 0 };

/** The ratings of `memberIds` (every member starts at the start value) after all games, in play order. */
export function computeClubRatings(config: ClubRatingConfig, memberIds: readonly string[], games: readonly RatedGame[]): ClubRatings {
  const ratings: ClubRatings = new Map(
    ratingScopes(config).map((scope) => [
      scope,
      new Map(memberIds.map((id) => [id, { memberId: id, rating: config.startRating, games: 0, wins: 0, draws: 0, losses: 0, history: [] }])),
    ]),
  );
  for (const game of [...games].sort(compareGames)) {
    const table = ratings.get(scopeOf(game.mode, config))!;
    const white = table.get(game.whiteId);
    const black = table.get(game.blackId);
    if (!white || !black || white === black) continue;
    const k = kFactorOf(game.mode, config);
    const whiteScore = WHITE_SCORE[game.result];
    // Both sides move from the ratings before the game, by the same amount.
    const change = k * (whiteScore - expectedScore(white.rating, black.rating));
    const [whiteBefore, blackBefore] = [white.rating, black.rating];
    addStep(white, game, "WHITE", whiteScore, black.memberId, blackBefore, whiteBefore + change);
    addStep(black, game, "BLACK", (1 - whiteScore) as 0 | 0.5 | 1, white.memberId, whiteBefore, blackBefore - change);
  }
  return ratings;
}

function addStep(member: MemberRating, game: RatedGame, colour: "WHITE" | "BLACK", score: 0 | 0.5 | 1, opponentId: string, opponentRating: number, after: number) {
  member.history.push({ gameId: game.id, day: game.day, mode: game.mode, event: game.event, opponentId, opponentRating, colour, score, before: member.rating, after });
  member.rating = after;
  member.games++;
  if (score === 1) member.wins++;
  else if (score === 0) member.losses++;
  else member.draws++;
}

export interface RankedMember extends MemberRating {
  name: string;
  /** Null: no game yet, listed after the ranked members. */
  rank: number | null;
}

/** The club table: by the shown (rounded) rating, equal ratings share a rank; members without a game last. */
export function rankMembers(table: ReadonlyMap<string, MemberRating>, members: readonly { id: string; name: string }[]): RankedMember[] {
  const rows = members.flatMap((m) => {
    const rating = table.get(m.id);
    return rating ? [{ ...rating, name: m.name }] : [];
  });
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const played = rows.filter((r) => r.games > 0).sort((a, b) => Math.round(b.rating) - Math.round(a.rating) || byName(a, b));
  let rank = 0;
  return [
    ...played.map((row, i) => {
      if (i === 0 || Math.round(played[i - 1].rating) !== Math.round(row.rating)) rank = i + 1;
      return { ...row, rank };
    }),
    ...rows.filter((r) => r.games === 0).sort(byName).map((row) => ({ ...row, rank: null })),
  ];
}
