/**
 * The team pairing editor's save (PATCH …/rounds/[n]/team-pairings) as pure
 * rules — docs/plans/arbiter-flexibility.md, Phase 2. The route keeps the
 * guard, the lock, the backup, the writes and the audit.
 *
 * A "match" is what the editor shows: one team against another (or a team
 * bye). Outside knockout a match is one `TeamPairing` row. In a knockout
 * round a match may have several game rows (`koGamesPerMatch`, alternating
 * home/away, one `koBracketSlot`); the editor addresses it by its first row.
 */
import type { ColorForHome, GameResult, KoTiebreakStage } from "@/generated/prisma/client";
import { teamTiebreakGames } from "@/lib/knockout/team-tiebreak";
import {
  buildMatchBoards,
  byeBoardSeats,
  type LineupMember,
  type MatchBoards,
} from "@/lib/pairing/team-board-generator";

export interface TeamPairingRow {
  id: string;
  homeTeamId: string;
  awayTeamId: string | null;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  isManual: boolean;
}

export interface TeamMatchEdit {
  homeTeamId: string;
  awayTeamId: string | null;
  /** 1-based place of the match in the editor's list (knockout: its bracket slot order). */
  position?: number;
}

export interface TeamPairingMutation {
  additions: readonly TeamMatchEdit[];
  deletions: readonly string[];
  updates: readonly (TeamMatchEdit & { teamPairingId: string })[];
}

/** A match of the round: its rows (games) under the id of its first row. */
export interface TeamMatch {
  id: string;
  homeTeamId: string;
  awayTeamId: string | null;
  rowIds: string[];
  koBracketSlot: number | null;
  isManual: boolean;
}

/** The round's rows grouped into matches (knockout: by slot; otherwise one row each). */
export function groupTeamMatches(rows: readonly TeamPairingRow[], knockout: boolean): TeamMatch[] {
  if (!knockout) {
    return rows.map((r) => ({
      id: r.id,
      homeTeamId: r.homeTeamId,
      awayTeamId: r.awayTeamId,
      rowIds: [r.id],
      koBracketSlot: r.koBracketSlot,
      isManual: r.isManual,
    }));
  }
  const ordered = [...rows].sort(
    (a, b) => (a.koBracketSlot ?? 0) - (b.koBracketSlot ?? 0) || (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1),
  );
  const bySlot = new Map<string, TeamMatch>();
  for (const r of ordered) {
    const key = r.koBracketSlot !== null ? `s${r.koBracketSlot}` : `r${r.id}`;
    const match = bySlot.get(key);
    if (match) {
      match.rowIds.push(r.id);
      match.isManual = match.isManual && r.isManual;
    } else {
      bySlot.set(key, {
        id: r.id,
        homeTeamId: r.homeTeamId,
        awayTeamId: r.awayTeamId,
        rowIds: [r.id],
        koBracketSlot: r.koBracketSlot,
        isManual: r.isManual,
      });
    }
  }
  return [...bySlot.values()];
}

/** ROUND_NOT_PAIRED of both pairing editors (`@/lib/pairing/locked-games`). */
export { roundNotPairedBlock } from "@/lib/pairing/locked-games";

/**
 * Whether an edit of a match keeps who plays it (team leagues, Phase 3 review
 * finding 5): the same two teams, home and away swapped or not. Such a match
 * keeps its facts (date, venue, host, remarks, postponed marker) and its
 * postponement requests; a match whose teams change is another match and
 * starts without them.
 */
export function keepsPairing(match: Pick<TeamMatch, "homeTeamId" | "awayTeamId">, edit: TeamMatchEdit): boolean {
  if (match.awayTeamId === null || edit.awayTeamId === null) return false;
  return (
    (match.homeTeamId === edit.homeTeamId && match.awayTeamId === edit.awayTeamId) ||
    (match.homeTeamId === edit.awayTeamId && match.awayTeamId === edit.homeTeamId)
  );
}

/** The matches an edit removes or gives other teams (their facts and requests are dropped). */
export function matchesChangingPairing(matches: readonly TeamMatch[], mutation: TeamPairingMutation): TeamMatch[] {
  const deleted = new Set(mutation.deletions);
  const updates = new Map(mutation.updates.map((u) => [u.teamPairingId, u]));
  return matches.filter((m) => {
    if (deleted.has(m.id)) return true;
    const u = updates.get(m.id);
    return u !== undefined && !keepsPairing(m, u);
  });
}

export type TeamEditErrorCode =
  | "teamPairingNotInRound"
  | "teamCannotPlayItself"
  | "teamsNotInTournament"
  | "duplicateTeamInRound"
  | "koTiebreakPairNotInMatch";

/** Every `tournamentApi` key `validateTeamPairingEdit` answers, for the i18n key test. */
export const TEAM_EDIT_ERROR_CODES: readonly TeamEditErrorCode[] = [
  "teamPairingNotInRound",
  "teamCannotPlayItself",
  "teamsNotInTournament",
  "duplicateTeamInRound",
  "koTiebreakPairNotInMatch",
];

/** A match of a tiebreak sub-round's chain head (its classical bracket round). */
export interface TiebreakHeadRow {
  homeTeamId: string;
  awayTeamId: string | null;
  koBracketSlot: number | null;
}

/**
 * The bracket slot of a match placed in a team tiebreak sub-round (D3.5):
 * the slot of the chain head's match between the same two teams (either
 * home), or null — a tiebreak match is only played between the two teams of
 * a match of its classical round (a bye, a new pairing or a changed team
 * would break the chain's aggregation).
 */
export function tiebreakSlotOf(
  edit: Pick<TeamMatchEdit, "homeTeamId" | "awayTeamId">,
  headRows: readonly TiebreakHeadRow[],
): number | null {
  if (edit.awayTeamId === null) return null;
  const head = headRows.find(
    (r) =>
      r.koBracketSlot !== null &&
      r.awayTeamId !== null &&
      ((r.homeTeamId === edit.homeTeamId && r.awayTeamId === edit.awayTeamId) ||
        (r.homeTeamId === edit.awayTeamId && r.awayTeamId === edit.homeTeamId)),
  );
  return head?.koBracketSlot ?? null;
}

export interface TeamEditVerdict {
  error: { code: TeamEditErrorCode; params?: Record<string, string> } | null;
  /** Withdrawn teams the edit seats (TEAM_WITHDRAWN: accepting reinstates them). */
  withdrawnTeamIds: string[];
}

/**
 * The structural checks of an edit against the round's matches as read (and
 * again as locked): deleted / updated matches belong to the round, a team
 * does not meet itself, every team belongs to the tournament, and no team
 * plays twice in the round after the edit. Withdrawn teams the edit seats
 * are reported, not refused (an acknowledgeable block).
 */
export function validateTeamPairingEdit(
  matches: readonly TeamMatch[],
  mutation: TeamPairingMutation,
  teams: readonly { id: string; active: boolean }[],
  /** A tiebreak sub-round: its chain head's matches (`tiebreakSlotOf`). */
  tiebreakHeadRows?: readonly TiebreakHeadRow[] | null,
): TeamEditVerdict {
  const fail = (code: TeamEditErrorCode, params?: Record<string, string>): TeamEditVerdict => ({
    error: { code, ...(params ? { params } : {}) },
    withdrawnTeamIds: [],
  });
  const matchIds = new Set(matches.map((m) => m.id));
  for (const id of [...mutation.deletions, ...mutation.updates.map((u) => u.teamPairingId)]) {
    if (!matchIds.has(id)) return fail("teamPairingNotInRound", { teamPairingId: id });
  }
  const edits = [...mutation.additions, ...mutation.updates];
  for (const e of edits) {
    if (e.awayTeamId !== null && e.homeTeamId === e.awayTeamId) return fail("teamCannotPlayItself");
  }
  if (tiebreakHeadRows && edits.some((e) => tiebreakSlotOf(e, tiebreakHeadRows) === null)) {
    return fail("koTiebreakPairNotInMatch");
  }
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const seated = edits.flatMap((e) => (e.awayTeamId ? [e.homeTeamId, e.awayTeamId] : [e.homeTeamId]));
  if (seated.some((id) => !teamById.has(id))) return fail("teamsNotInTournament");

  const replaced = new Set([...mutation.deletions, ...mutation.updates.map((u) => u.teamPairingId)]);
  const inRound = [
    ...matches.filter((m) => !replaced.has(m.id)).flatMap((m) => (m.awayTeamId ? [m.homeTeamId, m.awayTeamId] : [m.homeTeamId])),
    ...seated,
  ];
  const seen = new Set<string>();
  for (const id of inRound) {
    if (seen.has(id)) return fail("duplicateTeamInRound", { teamId: id });
    seen.add(id);
  }
  const withdrawn = [...new Set(seated)].filter((id) => teamById.get(id)?.active === false);
  return { error: null, withdrawnTeamIds: withdrawn };
}

/** A team's roster as the board builders see it. */
export type Roster = readonly LineupMember[];

/** The boards of a match placed by hand: see `buildMatchBoards`. */
export type ManualMatchBoards = MatchBoards;

/**
 * The boards of a match placed by hand: the same builder the generators use
 * (withdrawn members skipped, reserves move up, colours from the tournament's
 * home-colour settings). A board a short roster cannot staff is lost by
 * forfeit (final review, finding 12); how many are missing per side is
 * reported so the editor can say so, and the score of the forfeited boards
 * is the match's starting score.
 */
export function buildManualMatchBoards(
  home: Roster,
  away: Roster,
  settings: { boardCount: number; colorForHome: ColorForHome; allBoardsSameColor: boolean },
): ManualMatchBoards {
  return buildMatchBoards(home, away, settings);
}

/** The board rows of a team bye placed by hand (active members, the bye result). */
export function buildManualByeBoards(
  roster: Roster,
  boardCount: number,
  byeResult: GameResult,
): { boardNumber: number; whitePlayerId: string; blackPlayerId: null; result: GameResult; whiteIsHome: true }[] {
  return byeBoardSeats(roster, boardCount).map((seat) => ({
    boardNumber: seat.boardNumber,
    whitePlayerId: seat.playerId,
    blackPlayerId: null,
    result: byeResult,
    whiteIsHome: true,
  }));
}

/**
 * The game rows of a knockout match placed by hand: `gamesPerMatch` games,
 * home and away alternating (game 1 as placed), one row for a bye.
 */
export function knockoutGameRows(
  edit: Pick<TeamMatchEdit, "homeTeamId" | "awayTeamId">,
  gamesPerMatch: number,
): { homeTeamId: string; awayTeamId: string | null; koMatchNumber: number }[] {
  if (edit.awayTeamId === null) return [{ homeTeamId: edit.homeTeamId, awayTeamId: null, koMatchNumber: 1 }];
  const games = Math.max(1, gamesPerMatch);
  return Array.from({ length: games }, (_, i) =>
    i % 2 === 0
      ? { homeTeamId: edit.homeTeamId, awayTeamId: edit.awayTeamId, koMatchNumber: i + 1 }
      : { homeTeamId: edit.awayTeamId!, awayTeamId: edit.homeTeamId, koMatchNumber: i + 1 },
  );
}

/** The game rows of a match placed in a team tiebreak sub-round, with their board settings. */
export interface TiebreakGameRow {
  homeTeamId: string;
  awayTeamId: string;
  koMatchNumber: number;
  /** null = the tournament's boards; an Armageddon: board 1 only, the home team White. */
  boards: { boardCount: number; colorForHome: ColorForHome; allBoardsSameColor: boolean } | null;
}

/**
 * The game rows of a match placed by hand in a team tiebreak sub-round of
 * stage `stage`: the generator's shape (`teamTiebreakGames`) — rapid / blitz
 * two matches on every board, home and away reversed; Armageddon one game on
 * board 1, the placed home team White, a draw to the away team. The placed
 * home team is home in the first match.
 */
export function tiebreakGameRows(
  edit: { homeTeamId: string; awayTeamId: string },
  slot: number,
  stage: KoTiebreakStage,
): TiebreakGameRow[] {
  return teamTiebreakGames([{ slotNumber: slot, homeTeamId: edit.homeTeamId, awayTeamId: edit.awayTeamId }], stage).map(
    (g) => ({ homeTeamId: g.homeTeamId, awayTeamId: g.awayTeamId, koMatchNumber: g.matchNumber, boards: g.boards }),
  );
}
