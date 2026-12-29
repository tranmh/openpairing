import type { ColorForHome, GameResult } from "@/generated/prisma/client";
import { calculateTeamMatchScore } from "./team-score";

export interface BoardPairingInput {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string;
  /** The side the white player sits for (`BoardPairing.whiteIsHome`). */
  whiteIsHome: boolean;
}

/**
 * A team member as the board builders see it. `active: false` is a withdrawn
 * player (`Player.active`): never seated. A missing flag counts as active.
 */
export interface LineupMember {
  playerId: string;
  boardNumber: number;
  active?: boolean;
}

/**
 * The members that can be seated, in board order: withdrawn players are
 * skipped, so the members below them move up (a reserve fills the last board).
 */
export function seatableMembers<T extends { boardNumber: number; active?: boolean }>(
  members: readonly T[],
): T[] {
  return members
    .filter((m) => m.active !== false)
    .sort((a, b) => a.boardNumber - b.boardNumber);
}

/**
 * How many of the `boardCount` boards a team cannot staff: the boards beyond
 * its seatable (active) members. A team short of boards is paired anyway —
 * each board it cannot staff is lost by forfeit (`buildMatchBoards`).
 */
export function missingBoards(
  members: readonly { boardNumber: number; active?: boolean }[],
  boardCount: number,
): number {
  return Math.max(0, boardCount - seatableMembers(members).length);
}

/** Whether a team can seat anyone at all (a team without one is not paired by Swiss / round robin). */
export function hasSeatableMember(members: readonly { boardNumber: number; active?: boolean }[]): boolean {
  return seatableMembers(members).length > 0;
}

/**
 * The board rows of a team bye: the first `boardCount` seatable members on
 * boards 1..n (each written with `whiteIsHome: true` — a bye has only the
 * home side).
 */
export function byeBoardSeats(
  members: readonly LineupMember[],
  boardCount: number,
): { boardNumber: number; playerId: string }[] {
  return seatableMembers(members)
    .slice(0, boardCount)
    .map((m, i) => ({ boardNumber: i + 1, playerId: m.playerId }));
}

/**
 * Generate board pairings for a team match.
 * Assigns colors based on colorForHome and allBoardsSameColor settings.
 * Withdrawn members (`active: false`) are skipped — see `seatableMembers`.
 */
export function generateBoardPairings(
  homeMembers: readonly LineupMember[],
  awayMembers: readonly LineupMember[],
  boardCount: number,
  colorForHome: ColorForHome,
  allBoardsSameColor: boolean
): BoardPairingInput[] {
  const homeSorted = seatableMembers(homeMembers);
  const awaySorted = seatableMembers(awayMembers);

  const result: BoardPairingInput[] = [];

  for (let i = 0; i < boardCount; i++) {
    const boardNumber = i + 1;
    const homePlayer = homeSorted[i];
    const awayPlayer = awaySorted[i];

    if (!homePlayer || !awayPlayer) break;

    // Determine if home gets white on this board
    let homeIsWhite: boolean;
    if (allBoardsSameColor) {
      homeIsWhite = colorForHome === "WHITE";
    } else {
      // Odd boards (1, 3, 5...) follow colorForHome; even boards (2, 4, 6...) are opposite
      homeIsWhite =
        boardNumber % 2 === 1
          ? colorForHome === "WHITE"
          : colorForHome !== "WHITE";
    }

    if (homeIsWhite) {
      result.push({
        boardNumber,
        whitePlayerId: homePlayer.playerId,
        blackPlayerId: awayPlayer.playerId,
        whiteIsHome: true,
      });
    } else {
      result.push({
        boardNumber,
        whitePlayerId: awayPlayer.playerId,
        blackPlayerId: homePlayer.playerId,
        whiteIsHome: false,
      });
    }
  }

  return result;
}

/** One board row of a team match as the generators write it. */
export interface MatchBoard {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  /** The side the white player sits for (`BoardPairing.whiteIsHome`). */
  whiteIsHome: boolean;
}

/** The board rows of a team match, how many boards each side cannot staff, and the score they already decide. */
export interface MatchBoards {
  boards: MatchBoard[];
  shortHome: number;
  shortAway: number;
  /** The match score of the forfeited boards (0–0 when both sides are complete). */
  homeScore: number;
  awayScore: number;
}

/**
 * Every board of a team match (final review, finding 12). Boards both sides
 * can staff are paired as `generateBoardPairings` pairs them (colours from
 * `colorForHome` / `allBoardsSameColor`, withdrawn members skipped). A board
 * only one side can staff is lost by forfeit by the other side, as an
 * unoccupied board is (DSB / FIDE practice): a row with the present player
 * as white, no black player and the forfeit win already entered
 * (`WHITE_WIN_FORFEIT`). Like a bye board (no black player) it needs no
 * entry and the round-status rules skip it; the match score counts it from
 * the start. A board neither side can staff has no row (0–0, a double
 * forfeit). The empty boards are the last ones: the seatable members fill
 * boards 1..n in board order.
 *
 * `fixedBoards` (team leagues, Phase 4: boards built from two lineups,
 * src/lib/league/lineup-apply.ts): each member sits on its own
 * `boardNumber` — no moving up — so a board the lineup leaves empty stays
 * empty (lost by forfeit) even above staffed boards (the director accepted
 * LINEUP_EMPTY_NOT_LAST). Without it nothing changes.
 */
export function buildMatchBoards(
  homeMembers: readonly LineupMember[],
  awayMembers: readonly LineupMember[],
  settings: { boardCount: number; colorForHome: ColorForHome; allBoardsSameColor: boolean },
  options: { fixedBoards?: boolean } = {},
): MatchBoards {
  const { boardCount } = settings;
  if (options.fixedBoards) return buildFixedMatchBoards(homeMembers, awayMembers, settings);
  const paired = generateBoardPairings(
    homeMembers,
    awayMembers,
    boardCount,
    settings.colorForHome,
    settings.allBoardsSameColor,
  );
  const home = seatableMembers(homeMembers);
  const away = seatableMembers(awayMembers);
  const boards: MatchBoard[] = paired.map((bp) => ({ ...bp, result: "NOT_PLAYED" }));
  for (let i = paired.length; i < boardCount; i++) {
    const present = home[i] ?? away[i];
    if (!present) continue;
    boards.push({
      boardNumber: i + 1,
      whitePlayerId: present.playerId,
      blackPlayerId: null,
      result: "WHITE_WIN_FORFEIT",
      whiteIsHome: present === home[i],
    });
  }
  const { homeScore, awayScore } = calculateTeamMatchScore(
    boards,
    new Set(home.map((m) => m.playerId)),
  );
  return {
    boards,
    shortHome: missingBoards(homeMembers, boardCount),
    shortAway: missingBoards(awayMembers, boardCount),
    homeScore,
    awayScore,
  };
}

/** Whether the home player has white on a board (`generateBoardPairings`' colour rule). */
function homeIsWhiteOn(boardNumber: number, colorForHome: ColorForHome, allBoardsSameColor: boolean): boolean {
  if (allBoardsSameColor) return colorForHome === "WHITE";
  return boardNumber % 2 === 1 ? colorForHome === "WHITE" : colorForHome !== "WHITE";
}

/** `buildMatchBoards` with every member on its own board (see `fixedBoards`). */
function buildFixedMatchBoards(
  homeMembers: readonly LineupMember[],
  awayMembers: readonly LineupMember[],
  settings: { boardCount: number; colorForHome: ColorForHome; allBoardsSameColor: boolean },
): MatchBoards {
  const { boardCount } = settings;
  const onBoard = (members: readonly LineupMember[]) => {
    const map = new Map<number, LineupMember>();
    for (const m of seatableMembers(members)) {
      if (m.boardNumber >= 1 && m.boardNumber <= boardCount && !map.has(m.boardNumber)) map.set(m.boardNumber, m);
    }
    return map;
  };
  const home = onBoard(homeMembers);
  const away = onBoard(awayMembers);
  const boards: MatchBoard[] = [];
  for (let b = 1; b <= boardCount; b++) {
    const h = home.get(b);
    const a = away.get(b);
    if (h && a) {
      const homeWhite = homeIsWhiteOn(b, settings.colorForHome, settings.allBoardsSameColor);
      boards.push({
        boardNumber: b,
        whitePlayerId: homeWhite ? h.playerId : a.playerId,
        blackPlayerId: homeWhite ? a.playerId : h.playerId,
        result: "NOT_PLAYED",
        whiteIsHome: homeWhite,
      });
    } else if (h || a) {
      boards.push({ boardNumber: b, whitePlayerId: (h ?? a)!.playerId, blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: !!h });
    }
  }
  const { homeScore, awayScore } = calculateTeamMatchScore(boards, new Set([...home.values()].map((m) => m.playerId)));
  return { boards, shortHome: boardCount - home.size, shortAway: boardCount - away.size, homeScore, awayScore };
}
