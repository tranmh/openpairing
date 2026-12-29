import { GameResult, RoundStatus, type ColorForHome } from "@/generated/prisma/client";
import { isByeDummy, TEAM_OPPONENT_BASE, type SwtCard, type SwtEntry, type SwtFile } from "./decode";
import { SwtParseError } from "./types";

/** A game of one round, by entry numbers of the file. */
export interface SwtGame {
  board: number;
  white: number;
  black: number;
  /** `NOT_PLAYED` while both result bytes are 0 (a paired, open game). */
  result: GameResult;
}

export type SwtByeResult =
  | typeof GameResult.BYE
  | typeof GameResult.HALF_POINT_BYE
  | typeof GameResult.ZERO_POINT_BYE;

export interface SwtBye {
  entry: number;
  result: SwtByeResult;
}

export interface SwtRound {
  number: number;
  /**
   * From the paired cards only: `PAIRED` when no game has a result yet,
   * `IN_PROGRESS` when some have, else `COMPLETED`. An absent player (no card)
   * does not make a round incomplete.
   */
  status: RoundStatus;
  /** Sorted by board. */
  games: SwtGame[];
  byes: SwtBye[];
  /** Entries without a card in this round (withdrawn or not paired): no pairing row. */
  absent: number[];
}

const WHITE = new Set([1, 2]);
const FORFEIT_COLOUR = new Set([2, 4]);
const MAX_COLOUR = 4;
const MAX_RESULT = 3;

/**
 * The game result of two result codes on the individual scale (3 win, 2 draw,
 * 1 loss, 0 none), white's first; `null` when they do not mirror each other.
 */
function resultOfCodes(w: number, b: number, forfeit: boolean): GameResult | null {
  if (w === 0 && b === 0) return GameResult.NOT_PLAYED;
  // Both lose: with the no-game flag a double forfeit; without it a game both
  // players lost (an arbiter's decision, "MJOT 6 2026"), 0-0 like a double forfeit.
  if (w === 1 && b === 1) return GameResult.DOUBLE_FORFEIT;
  // A forfeit whose absent side has no result code (a WVMM team file of
  // 2024: the withdrawn player's card holds 0, the opponent's a win).
  if (forfeit && w === 3 && b === 0) return GameResult.WHITE_WIN_FORFEIT;
  if (forfeit && w === 0 && b === 3) return GameResult.BLACK_WIN_FORFEIT;
  if (w === 0 || b === 0 || w + b !== 4) return null;
  if (w === 3) return forfeit ? GameResult.WHITE_WIN_FORFEIT : GameResult.WHITE_WIN;
  if (w === 1) return forfeit ? GameResult.BLACK_WIN_FORFEIT : GameResult.BLACK_WIN;
  return forfeit ? GameResult.DRAW_FORFEIT : GameResult.DRAW;
}

function isForfeit(...cards: SwtCard[]): boolean {
  return cards.some((c) => FORFEIT_COLOUR.has(c.colour) || c.noGame);
}

function gameResult(whiteCard: SwtCard, blackCard: SwtCard, round: number, white: SwtEntry, black: SwtEntry): GameResult {
  const w = whiteCard.result;
  const b = blackCard.result;
  const context = { entries: who(white, black), board: whiteCard.board, found: `${w} / ${b}` };
  if (w > MAX_RESULT || b > MAX_RESULT) {
    throw new SwtParseError(
      "RESULT_MISMATCH",
      `Round ${round}: entries ${white.number} and ${black.number} carry an unknown result code (${w} / ${b}).`,
      round,
      context,
    );
  }
  const result = resultOfCodes(w, b, isForfeit(whiteCard, blackCard));
  if (result === null) {
    throw new SwtParseError(
      "RESULT_MISMATCH",
      `Round ${round}: the results of entries ${white.number} (${w}) and ${black.number} (${b}) do not mirror each other.`,
      round,
      context,
    );
  }
  return result;
}

/** The entries of a refusal, as the file names them (`SwtErrorContext.entries`). */
function who(...entries: SwtEntry[]): { number: number; name: string }[] {
  return entries.map((e) => ({ number: e.number, name: e.name }));
}

/** The teams of a refusal (`SwtErrorContext.teams`). */
function teamsOf(file: SwtFile, ...numbers: number[]): { number: number; name: string }[] {
  return numbers
    .filter((n) => n >= 1 && n <= file.teams.length)
    .map((n) => ({ number: n, name: file.teams[n - 1].name }));
}

/**
 * A point without a game against the bye dummy. Result 0 (no result yet) is
 * read as a full-point bye: SwissChess's default for the pairing-allocated bye
 * (inferred, not seen in a real file).
 */
function byeResult(card: SwtCard): SwtByeResult {
  if (card.result === 3 || card.result === 0) return GameResult.BYE;
  if (card.result === 2) return GameResult.HALF_POINT_BYE;
  return GameResult.ZERO_POINT_BYE;
}

/**
 * Every card against the bye dummy of round `r` (0-based), checked (decision
 * D8). SwissChess writes the pairing-allocated bye as a game against
 * "spielfrei" whose own card points back on the same board (every real file
 * does). The dummy can name one player per round:
 *  - the dummy's card names a player: that player's card must point at the
 *    dummy, on the same board (else OPPONENT_MISMATCH / BOARD_MISMATCH);
 *  - another card against the dummy is a bye the pairing did not make (a
 *    requested half- or zero-point bye): accepted;
 *  - another full-point bye (result 3, or 0 = no result, read as a full
 *    point) while the dummy names someone else: a second pairing-allocated
 *    bye in one round, which a pairing never gives (FIDE C.04.1: at most one
 *    player gets the pairing-allocated bye) — refused as OPPONENT_MISMATCH.
 */
function checkByeCards(file: SwtFile, r: number): void {
  const round = r + 1;
  const n = file.entries.length;
  for (const dummy of file.entries.filter(isByeDummy)) {
    const own = dummy.cards[r];
    const cards = file.entries.filter((e) => !isByeDummy(e) && e.cards[r].colour !== 0 && e.cards[r].opponent === dummy.number);
    const named = own.colour !== 0 && own.opponent >= 1 && own.opponent <= n ? file.entries[own.opponent - 1] : null;
    if (named && !isByeDummy(named)) {
      const back = named.cards[r];
      if (back.colour === 0 || back.opponent !== dummy.number) {
        throw new SwtParseError(
          "OPPONENT_MISMATCH",
          `Round ${round}: the bye dummy ${dummy.number} is paired against ${named.number}, but ${named.number} against ${back.colour === 0 ? "nobody" : back.opponent}.`,
          round,
          { entries: who(dummy, named), board: own.board },
        );
      }
      if (back.board !== own.board) {
        throw new SwtParseError("BOARD_MISMATCH", `Round ${round}: entry ${named.number} and the bye dummy disagree on the board.`, round, {
          entries: who(named, dummy),
          board: back.board,
          found: `${back.board} / ${own.board}`,
        });
      }
    }
    if (!named) continue;
    for (const e of cards) {
      if (e.number === named.number) continue;
      if (byeResult(e.cards[r]) !== GameResult.BYE) continue;
      throw new SwtParseError(
        "OPPONENT_MISMATCH",
        `Round ${round}: entry ${e.number} has a full-point bye against the bye dummy, but the dummy is paired against ${named.number}: a second pairing-allocated bye in one round.`,
        round,
        { entries: who(e, dummy, named), board: e.cards[r].board },
      );
    }
  }
}

function roundStatus(games: SwtGame[]): RoundStatus {
  const open = games.filter((g) => g.result === GameResult.NOT_PLAYED).length;
  if (open === 0) return RoundStatus.COMPLETED;
  return open === games.length ? RoundStatus.PAIRED : RoundStatus.IN_PROGRESS;
}

/**
 * The paired rounds (1…`roundsPaired`) of one file, keyed by entry numbers.
 * Checks every card of those rounds (colour code, opponent in range) and that
 * both cards of every game agree on opponent, colour, board and result.
 * Throws `SwtParseError` only.
 */
export function extractRounds(file: SwtFile): SwtRound[] {
  const n = file.entries.length;
  const out: SwtRound[] = [];
  for (let r = 0; r < file.roundsPaired; r++) {
    const round = r + 1;
    for (const e of file.entries) {
      const card = e.cards[r];
      if (card.colour > MAX_COLOUR) {
        throw new SwtParseError("BAD_COLOUR", `Round ${round}: entry ${e.number} has the unknown colour code ${card.colour}.`, round, {
          entries: who(e),
          board: card.board,
          found: card.colour,
        });
      }
      if (card.colour !== 0 && (card.opponent < 1 || card.opponent > n)) {
        throw new SwtParseError(
          "UNKNOWN_OPPONENT",
          `Round ${round}: entry ${e.number} is paired against entry ${card.opponent}, which does not exist.`,
          round,
          { entries: who(e), board: card.board, found: card.opponent, expected: n },
        );
      }
    }

    const games: SwtGame[] = [];
    const byes: SwtBye[] = [];
    const absent: number[] = [];
    for (const e of file.entries) {
      if (isByeDummy(e)) continue;
      const card = e.cards[r];
      if (card.colour === 0) {
        absent.push(e.number);
        continue;
      }
      const opp = file.entries[card.opponent - 1];
      if (isByeDummy(opp)) {
        byes.push({ entry: e.number, result: byeResult(card) });
        continue;
      }
      const oppCard = opp.cards[r];
      if (opp.number === e.number || oppCard.colour === 0 || oppCard.opponent !== e.number) {
        throw new SwtParseError(
          "OPPONENT_MISMATCH",
          `Round ${round}: entry ${e.number} is paired against ${opp.number}, but ${opp.number} against ${oppCard.colour === 0 ? "nobody" : oppCard.opponent}.`,
          round,
          {
            entries: who(e, opp, ...(oppCard.colour !== 0 && oppCard.opponent >= 1 && oppCard.opponent <= n ? [file.entries[oppCard.opponent - 1]] : [])),
            board: card.board,
          },
        );
      }
      if (WHITE.has(card.colour) === WHITE.has(oppCard.colour)) {
        throw new SwtParseError("SAME_COLOUR", `Round ${round}: entries ${e.number} and ${opp.number} have the same colour.`, round, {
          entries: who(e, opp),
          board: card.board,
        });
      }
      if (card.board !== oppCard.board) {
        throw new SwtParseError("BOARD_MISMATCH", `Round ${round}: entries ${e.number} and ${opp.number} disagree on the board.`, round, {
          entries: who(e, opp),
          board: card.board,
          found: `${card.board} / ${oppCard.board}`,
        });
      }
      if (!WHITE.has(card.colour)) continue; // recorded once, from white's card
      games.push({
        board: card.board,
        white: e.number,
        black: opp.number,
        result: gameResult(card, oppCard, round, e, opp),
      });
    }
    checkByeCards(file, r);
    if (games.length === 0 && byes.length === 0) {
      throw new SwtParseError("EMPTY_ROUND", `Round ${round} is marked as paired but no player has a pairing.`, round);
    }
    games.sort((a, b) => a.board - b.board);
    out.push({ number: round, status: roundStatus(games), games, byes, absent });
  }
  return out;
}

/** Rounds whose opponent numbers SwissChess left from an older starting list (`renumberOpponentsByBoard`). */
export interface SwtRenumberedRounds {
  /** 1-based, inclusive. */
  fromRound: number;
  toRound: number;
  /** Records whose number in those rounds' opponent fields differs from their place. */
  moved: number;
}

/**
 * The opponent numbers of a file that SwissChess sorted again after a round
 * was paired (a late entry inserted into the starting list: "5. MJOT 2023
 * Blitzschach", a new player and an earlier late entrant moved into the list
 * after round 4). The records and their cards move to their new places, but
 * the opponent field of a game card keeps the number the opponent had when
 * that round was paired: rounds 1-4 hold the old numbers, rounds 5-7 the new
 * ones. The cards against the bye dummy are the exception: the dummy's own
 * cards and the pointers at it hold the new places in every round.
 *
 * Recovery: in a paired round the two cards of one game share the board, so
 * the board tells which record the opponent is; the colours, the board and
 * the mirrored results are then checked by `extractRounds` as for any file.
 * The opponent fields must still fit one numbering: in a run of consecutive
 * rounds every record has one number (the opponent field of its board
 * partner's card), no two records share a number, no record has the dummy's
 * place. A round that does not fit the run's numbering starts the next run
 * (one more re-sort); a round that fits no numbering at all, a board with
 * other than two cards, or two dummies on one board: `null`, and the caller
 * keeps the original refusal. On success a copy of the file whose game cards
 * name the opponent's record, and the runs whose numbering is not the places.
 */
export function renumberOpponentsByBoard(
  file: SwtFile,
): { file: SwtFile; renumbered: SwtRenumberedRounds[] } | null {
  if (file.kind !== "individual") return null;
  const n = file.entries.length;
  const dummy = file.entries.find(isByeDummy)?.number ?? 0;

  type Numbering = { numberOf: Map<number, number>; recordOf: Map<number, number> };
  const fresh = (): Numbering => ({ numberOf: new Map(), recordOf: new Map() });
  /** Applies one round's pairs to a copy of `base`; `null` when they conflict. */
  const apply = (base: Numbering, pairs: readonly [number, number][]): Numbering | null => {
    const next: Numbering = { numberOf: new Map(base.numberOf), recordOf: new Map(base.recordOf) };
    for (const [entry, number] of pairs) {
      if (number < 1 || number > n || number === dummy) return null;
      const had = next.numberOf.get(entry);
      if (had !== undefined) {
        if (had !== number) return null;
        continue;
      }
      const holder = next.recordOf.get(number);
      if (holder !== undefined && holder !== entry) return null;
      next.numberOf.set(entry, number);
      next.recordOf.set(number, entry);
    }
    return next;
  };

  const partners: Map<number, number>[] = [];
  const runs: { fromRound: number; toRound: number; numbering: Numbering }[] = [];
  for (let r = 0; r < file.roundsPaired; r++) {
    const byBoard = new Map<number, SwtEntry[]>();
    for (const e of file.entries) {
      const c = e.cards[r];
      if (c.colour === 0) continue;
      const list = byBoard.get(c.board) ?? [];
      list.push(e);
      byBoard.set(c.board, list);
    }
    const partner = new Map<number, number>();
    const pairs: [number, number][] = [];
    for (const list of byBoard.values()) {
      if (list.length !== 2) return null;
      const [a, b] = list;
      partner.set(a.number, b.number);
      partner.set(b.number, a.number);
      const aBye = isByeDummy(a);
      const bBye = isByeDummy(b);
      if (aBye && bBye) return null;
      if (aBye || bBye) {
        // the pointer at the dummy and the dummy's own card hold the places
        const [player, bye] = aBye ? [b, a] : [a, b];
        if (player.cards[r].opponent !== bye.number || bye.cards[r].opponent !== player.number) return null;
        continue;
      }
      pairs.push([a.number, b.cards[r].opponent], [b.number, a.cards[r].opponent]);
    }
    partners.push(partner);
    const last = runs.at(-1);
    const extended = last ? apply(last.numbering, pairs) : null;
    if (last && extended) {
      last.numbering = extended;
      last.toRound = r + 1;
      continue;
    }
    const own = apply(fresh(), pairs);
    if (!own) return null;
    runs.push({ fromRound: r + 1, toRound: r + 1, numbering: own });
  }

  const renumbered = runs
    .map((run) => ({
      fromRound: run.fromRound,
      toRound: run.toRound,
      moved: [...run.numbering.numberOf].filter(([entry, number]) => entry !== number).length,
    }))
    .filter((run) => run.moved > 0);
  if (renumbered.length === 0) return null;
  const entries = file.entries.map((e) => ({
    ...e,
    cards: e.cards.map((c, r) => {
      if (r >= file.roundsPaired || c.colour === 0 || isByeDummy(e)) return c;
      return { ...c, opponent: partners[r].get(e.number)! };
    }),
  }));
  return { file: { ...file, entries }, renumbered };
}

/**
 * `extractRounds`, and for a file whose only fault is opponent numbers left
 * from an older starting list (`renumberOpponentsByBoard`) the rounds of the
 * recovered cards. `renumbered` lists the rounds read by board (empty when
 * the file was read as it is). The original `OPPONENT_MISMATCH` stands when
 * the recovery does not fit or its rounds fail another check.
 */
export function extractRoundsRecovering(file: SwtFile): { rounds: SwtRound[]; renumbered: SwtRenumberedRounds[] } {
  try {
    return { rounds: extractRounds(file), renumbered: [] };
  } catch (error) {
    if (!(error instanceof SwtParseError) || error.code !== "OPPONENT_MISMATCH") throw error;
    const recovered = renumberOpponentsByBoard(file);
    if (!recovered) throw error;
    try {
      return { rounds: extractRounds(recovered.file), renumbered: recovered.renumbered };
    } catch {
      throw error;
    }
  }
}

// ------------------------------------------------------------- team files

/** A board of a team match, by entry (player) numbers. */
export interface SwtTeamBoard {
  board: number;
  white: number;
  /** `null`: a board only the white player's team staffs, won by forfeit (inferred encoding). */
  black: number | null;
  result: GameResult;
  /** Whether the white player plays for the home team (`BoardPairing.whiteIsHome`). */
  whiteIsHome: boolean;
}

export interface SwtTeamMatch {
  table: number;
  /** Team numbers (`SwtTeam.number`). Home = team colour 1 (see `decode.ts`). */
  home: number;
  /** `null`: a team bye (inferred encoding). */
  away: number | null;
  /** Sorted by board; empty for a bye (the importer seats the roster). */
  boards: SwtTeamBoard[];
}

export interface SwtTeamRound {
  number: number;
  /**
   * From the boards both teams staff: `PAIRED` when none has a result yet,
   * `IN_PROGRESS` when some have, else `COMPLETED` (a round of byes and
   * one-sided boards only is `COMPLETED`, as the app's team rule has it).
   */
  status: RoundStatus;
  /** By table; byes last. */
  matches: SwtTeamMatch[];
  /** Teams whose team card has no colour this round (not paired). */
  absentTeams: number[];
}

/** An encoding the one sample does not show, read by inference (warning `INFERRED_TEAM_ENCODING`). */
export type SwtInferredKind =
  /** A team card with a colour and opponent 0, or a match against a team named "spielfrei". */
  | "TEAM_BYE"
  /** A board with the forfeit colours 2 / 4 (or the no-game byte), as in individual files. */
  | "FORFEIT_BOARD"
  /** A board one team (or neither) does not staff: won by forfeit by the other side. */
  | "SHORT_TEAM"
  /** A board both teams staff without a result yet (both result bytes 0). */
  | "OPEN_ROUND"
  /** A board with results but no colours or opponents: colours from the file's board-colour rule. */
  | "BOARD_WITHOUT_COLOURS";

export interface SwtInferredCase {
  kind: SwtInferredKind;
  round: number;
  /** The home team of the match (the bye team for a bye). */
  team?: number;
  board?: number;
}

/** The board-colour rule of a team tournament (`Tournament.colorForHome` / `allBoardsSameColor`). */
export interface SwtBoardColours {
  colorForHome: ColorForHome;
  allBoardsSameColor: boolean;
}

export interface SwtTeamExtraction {
  rounds: SwtTeamRound[];
  /** Team number → entry numbers in roster order (`SwtEntry.team.position`). */
  rosters: Map<number, number[]>;
  /** The rule every board with colours follows; `null` when no board has colours or the rule is ambiguous. */
  colours: SwtBoardColours | null;
  inferred: SwtInferredCase[];
  /** The highest board number of any board (0 when nothing is paired). */
  maxBoard: number;
}

/** Team result bytes (15 win, 10 draw, 5 loss, 0 none) → the individual scale (3 / 2 / 1 / 0). */
const TEAM_RESULT = new Map([
  [0, 0],
  [5, 1],
  [10, 2],
  [15, 3],
]);

/** The schema's upper limit of `Tournament.boardCount`. */
const MAX_BOARDS = 99;

const COLOUR_RULES: readonly SwtBoardColours[] = [
  { colorForHome: "WHITE", allBoardsSameColor: false },
  { colorForHome: "BLACK", allBoardsSameColor: false },
  { colorForHome: "WHITE", allBoardsSameColor: true },
  { colorForHome: "BLACK", allBoardsSameColor: true },
];

/** Whether the home player has white on `board` under `rule` (as `generateBoardPairings` seats a match). */
export function homeIsWhiteOn(rule: SwtBoardColours, board: number): boolean {
  if (rule.allBoardsSameColor) return rule.colorForHome === "WHITE";
  return board % 2 === 1 ? rule.colorForHome === "WHITE" : rule.colorForHome !== "WHITE";
}

/**
 * The one colour rule all observed boards follow. Several fit (boards of one
 * parity only): the alternating one, if that leaves one. None or still
 * several: `null`.
 */
export function deriveBoardColours(observed: readonly { board: number; homeWhite: boolean }[]): SwtBoardColours | null {
  const fits = COLOUR_RULES.filter((rule) => observed.every((o) => homeIsWhiteOn(rule, o.board) === o.homeWhite));
  if (fits.length === 1) return fits[0];
  const alternating = fits.filter((rule) => !rule.allBoardsSameColor);
  return alternating.length === 1 ? alternating[0] : null;
}

/** The tournament defaults' rule, used when the file shows none. */
const DEFAULT_COLOURS: SwtBoardColours = { colorForHome: "WHITE", allBoardsSameColor: false };

/**
 * The rosters of a team file: team number → entry numbers in roster order.
 * Checks the team records against the players (record number = place,
 * every player in one existing team, roster places unique, the declared
 * player count and first-player index). Throws `SwtParseError` only.
 */
export function teamRosters(file: SwtFile): Map<number, number[]> {
  const count = file.teams.length;
  const members = new Map<number, SwtEntry[]>(file.teams.map((t) => [t.number, []]));
  for (const t of file.teams) {
    if (t.recordNumber !== t.number) {
      throw new SwtParseError("TEAM_MISMATCH", `Team record ${t.number} stores the team number ${t.recordNumber}.`, undefined, {
        teams: teamsOf(file, t.number),
        found: t.recordNumber,
        expected: t.number,
      });
    }
  }
  // Players "spielfrei" of a "spielfrei" team: the bye team's line-up (the
  // WVMM files of 2024 and 2026 and one tandem file hold them). They count in
  // the team record's player count and first-player index, but are no roster.
  const dummies = new Map<number, number>();
  for (const e of file.entries) {
    const team = e.team?.number ?? 0;
    if (isByeDummy(e)) {
      if (team < 1 || team > count || !isByeDummy(file.teams[team - 1])) {
        throw new SwtParseError(
          "UNSUPPORTED_TEAM_ENCODING",
          `Player ${e.number} is the bye dummy "spielfrei" outside a "spielfrei" team, which the known team layout does not have.`,
          undefined,
          { entries: who(e), teams: teamsOf(file, team) },
        );
      }
      dummies.set(team, (dummies.get(team) ?? 0) + 1);
      continue;
    }
    if (team === 0) {
      throw new SwtParseError("UNSUPPORTED_TEAM_ENCODING", `Player ${e.number} belongs to no team.`, undefined, { entries: who(e) });
    }
    if (team > count) {
      throw new SwtParseError(
        "TEAM_MISMATCH",
        `Player ${e.number} belongs to team ${team}, but the file has ${count} teams.`,
        undefined,
        { entries: who(e), found: team, expected: count },
      );
    }
    members.get(team)!.push(e);
  }
  const out = new Map<number, number[]>();
  let first = 0;
  for (const t of file.teams) {
    const list = members.get(t.number)!.sort((a, b) => a.team!.position - b.team!.position);
    list.forEach((m, i) => {
      const place = m.team!.position;
      if (place < 1 || (i > 0 && list[i - 1].team!.position === place)) {
        throw new SwtParseError(
          "TEAM_MISMATCH",
          `Team ${t.number}: player ${m.number} has the roster place ${place}${place < 1 ? "" : ", which another player has too"}.`,
          undefined,
          { entries: who(m, ...(i > 0 ? [list[i - 1]] : [])), teams: teamsOf(file, t.number), found: place },
        );
      }
    });
    if (isByeDummy(t) && list.length > 0) {
      throw new SwtParseError("UNSUPPORTED_TEAM_ENCODING", `The bye dummy team ${t.number} has players.`, undefined, {
        teams: teamsOf(file, t.number),
        entries: who(...list),
      });
    }
    const held = list.length + (dummies.get(t.number) ?? 0);
    if (t.playerCount !== held) {
      throw new SwtParseError(
        "TEAM_MISMATCH",
        `Team ${t.number} declares ${t.playerCount} players, but ${held} players belong to it.`,
        undefined,
        { teams: teamsOf(file, t.number), found: held, expected: t.playerCount },
      );
    }
    if (t.firstPlayer !== first) {
      throw new SwtParseError(
        "TEAM_MISMATCH",
        `Team ${t.number}: its first-player index ${t.firstPlayer} does not follow the ${first} players of the teams before it.`,
        undefined,
        { teams: teamsOf(file, t.number), found: t.firstPlayer, expected: first },
      );
    }
    first += held;
    out.set(t.number, list.map((m) => m.number));
  }
  return out;
}

/** A board both teams staff without colours, resolved once the file's colour rule is known. */
interface ColourlessBoard {
  target: SwtTeamBoard[];
  board: number;
  home: SwtEntry;
  away: SwtEntry;
  round: number;
}

/**
 * The paired rounds of a team file. Matches come from the team cards (both
 * cards of a match name each other, share the table and have the colours 1
 * and 3; home = colour 1), boards from the player cards: board k of a match
 * is the two teams' line-up place k (`SwtCard.lineup`); both cards must name
 * each other, have opposite colours and mirrored results (team scale). Every
 * player card with a game must be a board of its team's match. The inferred
 * encodings are accepted and listed in `inferred`; anything else unknown is
 * refused. Throws `SwtParseError` only.
 */
export function extractTeamRounds(file: SwtFile): SwtTeamExtraction {
  const rosters = teamRosters(file);
  const boardCount = file.boardsPerTeam;
  if (boardCount < 1 || boardCount > MAX_BOARDS) {
    throw new SwtParseError(
      "UNSUPPORTED_TEAM_ENCODING",
      `The file declares ${boardCount} boards per team (1-${MAX_BOARDS} are supported).`,
      undefined,
      { found: boardCount, expected: `1-${MAX_BOARDS}` },
    );
  }
  const n = file.entries.length;
  const teamCount = file.teams.length;
  const entry = (num: number) => file.entries[num - 1];
  const teamOf = new Map<number, number>();
  for (const [team, list] of rosters) for (const num of list) teamOf.set(num, team);
  const isDummyTeam = (team: number) => isByeDummy(file.teams[team - 1]);

  const out: SwtTeamRound[] = [];
  const inferred: SwtInferredCase[] = [];
  const observed: { board: number; homeWhite: boolean }[] = [];
  const colourless: ColourlessBoard[] = [];
  let maxBoard = 0;

  for (let r = 0; r < file.roundsPaired; r++) {
    const round = r + 1;
    // A team paired against nobody or the "spielfrei" team: its players'
    // cards are not boards (seen: colour 2 / 0, opponent 0, result code 13,
    // no-game flag); the importer seats the bye from the roster.
    const byeTeams = new Set<number>();
    for (const t of file.teams) {
      const c = t.cards[r];
      if (isByeDummy(t) || c.colour === 0) continue;
      const opp = c.opponent === 0 ? 0 : c.opponent - TEAM_OPPONENT_BASE;
      if (opp === 0 || (opp >= 1 && opp <= teamCount && isDummyTeam(opp))) byeTeams.add(t.number);
    }
    const skipped = (e: SwtEntry) => isByeDummy(e) || byeTeams.has(teamOf.get(e.number) ?? 0);
    for (const e of file.entries) {
      if (skipped(e)) continue;
      const card = e.cards[r];
      if (card.colour > MAX_COLOUR) {
        throw new SwtParseError("BAD_COLOUR", `Round ${round}: player ${e.number} has the unknown colour code ${card.colour}.`, round, {
          entries: who(e),
          teams: teamsOf(file, teamOf.get(e.number) ?? 0),
          found: card.colour,
        });
      }
      if (!TEAM_RESULT.has(card.result)) {
        throw new SwtParseError(
          "RESULT_MISMATCH",
          `Round ${round}: player ${e.number} carries the unknown result code ${card.result} (team files use 15 / 10 / 5).`,
          round,
          { entries: who(e), teams: teamsOf(file, teamOf.get(e.number) ?? 0), found: card.result, expected: "15 / 10 / 5" },
        );
      }
      // Opponent 0 with a forfeit colour: a board the other team does not staff (checked per board).
      const unstaffed = card.opponent === 0 && FORFEIT_COLOUR.has(card.colour);
      if (card.colour !== 0 && !unstaffed && (card.opponent < 1 || card.opponent > n)) {
        throw new SwtParseError(
          "UNKNOWN_OPPONENT",
          `Round ${round}: player ${e.number} is paired against player ${card.opponent}, who does not exist.`,
          round,
          { entries: who(e), teams: teamsOf(file, teamOf.get(e.number) ?? 0), found: card.opponent, expected: n },
        );
      }
    }

    // Line-up place → player, per team.
    const lineups = new Map<number, Map<number, SwtEntry>>();
    for (const [team, list] of rosters) {
      const places = new Map<number, SwtEntry>();
      for (const num of byeTeams.has(team) ? [] : list) {
        const place = entry(num).cards[r].lineup ?? 0;
        if (place < 1 || place > boardCount) continue;
        if (places.has(place)) {
          throw new SwtParseError(
            "TEAM_MISMATCH",
            `Round ${round}: players ${places.get(place)!.number} and ${num} of team ${team} both have line-up place ${place}.`,
            round,
            { entries: who(places.get(place)!, entry(num)), teams: teamsOf(file, team), board: place },
          );
        }
        places.set(place, entry(num));
      }
      lineups.set(team, places);
    }

    const matches: SwtTeamMatch[] = [];
    const absentTeams: number[] = [];
    const seated = new Set<number>();
    let open = false;
    for (const t of file.teams) {
      if (isByeDummy(t)) continue;
      const card = t.cards[r];
      if (card.colour === 0) {
        if (card.opponent !== 0) {
          throw new SwtParseError("TEAM_MISMATCH", `Round ${round}: team ${t.number} has an opponent but no team colour.`, round, {
            teams: teamsOf(file, t.number),
          });
        }
        absentTeams.push(t.number);
        continue;
      }
      if (card.colour !== 1 && card.colour !== 3) {
        throw new SwtParseError(
          "UNSUPPORTED_TEAM_ENCODING",
          `Round ${round}: team ${t.number} has the team colour ${card.colour} (known: 1 home, 3 away).`,
          round,
          { teams: teamsOf(file, t.number), board: card.table, found: card.colour, expected: "1 / 3" },
        );
      }
      const opp = card.opponent === 0 ? 0 : card.opponent - TEAM_OPPONENT_BASE;
      if (card.opponent !== 0 && (opp < 1 || opp > teamCount || opp === t.number)) {
        throw new SwtParseError(
          "TEAM_MISMATCH",
          `Round ${round}: team ${t.number} is paired against the unknown team code ${card.opponent}.`,
          round,
          { teams: teamsOf(file, t.number), board: card.table, found: card.opponent },
        );
      }
      if (opp === 0 || isDummyTeam(opp)) {
        inferred.push({ kind: "TEAM_BYE", round, team: t.number });
        matches.push({ table: card.table, home: t.number, away: null, boards: [] });
        continue;
      }
      if (card.result !== 0) {
        throw new SwtParseError(
          "UNSUPPORTED_TEAM_ENCODING",
          `Round ${round}: the team card of team ${t.number} carries the match result ${card.result}; the known layout takes the score from the boards.`,
          round,
          { teams: teamsOf(file, t.number), board: card.table, found: card.result },
        );
      }
      const oppCard = file.teams[opp - 1].cards[r];
      if (
        oppCard.opponent !== TEAM_OPPONENT_BASE + t.number ||
        oppCard.colour === card.colour ||
        (oppCard.colour !== 1 && oppCard.colour !== 3) ||
        oppCard.table !== card.table
      ) {
        throw new SwtParseError(
          "TEAM_MISMATCH",
          `Round ${round}: the team cards of teams ${t.number} and ${opp} do not name each other with opposite colours on one table.`,
          round,
          { teams: teamsOf(file, t.number, opp), board: card.table },
        );
      }
      if (card.colour !== 1) continue; // recorded once, from the home team

      const match: SwtTeamMatch = { table: card.table, home: t.number, away: opp, boards: [] };
      const home = lineups.get(t.number)!;
      const away = lineups.get(opp)!;
      for (let k = 1; k <= boardCount; k++) {
        const h = home.get(k);
        const a = away.get(k);
        if (!h && !a) {
          inferred.push({ kind: "SHORT_TEAM", round, team: t.number, board: k });
          continue;
        }
        if (!h || !a) {
          const present = (h ?? a)!;
          const pc = present.cards[r];
          if (pc.opponent !== 0) {
            throw new SwtParseError(
              "BOARD_OUTSIDE_MATCH",
              `Round ${round}: player ${present.number} on board ${k} of teams ${t.number} - ${opp} is paired against player ${pc.opponent}, but the other team has nobody on that board.`,
              round,
              { entries: who(present), teams: teamsOf(file, t.number, opp), board: k },
            );
          }
          const code = TEAM_RESULT.get(pc.result)!;
          if ((pc.colour !== 0 && !FORFEIT_COLOUR.has(pc.colour)) || (code !== 0 && code !== 3)) {
            throw new SwtParseError(
              "UNSUPPORTED_TEAM_ENCODING",
              `Round ${round}: board ${k} of teams ${t.number} - ${opp} has only player ${present.number} (colour ${pc.colour}, result ${pc.result}); an unstaffed board is known only as won by forfeit.`,
              round,
              { entries: who(present), teams: teamsOf(file, t.number, opp), board: k, found: `${pc.colour} / ${pc.result}` },
            );
          }
          if (pc.colour !== 0) seated.add(present.number);
          inferred.push({ kind: "SHORT_TEAM", round, team: t.number, board: k });
          match.boards.push({
            board: k,
            white: present.number,
            black: null,
            result: GameResult.WHITE_WIN_FORFEIT,
            whiteIsHome: present === h,
          });
          maxBoard = Math.max(maxBoard, k);
          continue;
        }
        const hc = h.cards[r];
        const ac = a.cards[r];
        maxBoard = Math.max(maxBoard, k);
        if (hc.colour === 0 && ac.colour === 0 && hc.opponent === 0 && ac.opponent === 0) {
          inferred.push({ kind: "BOARD_WITHOUT_COLOURS", round, team: t.number, board: k });
          colourless.push({ target: match.boards, board: k, home: h, away: a, round });
          if (hc.result === 0 && ac.result === 0) open = true;
          continue;
        }
        if (hc.colour === 0 || ac.colour === 0) {
          throw new SwtParseError(
            "UNSUPPORTED_TEAM_ENCODING",
            `Round ${round}: on board ${k} of teams ${t.number} - ${opp} one player has a colour and the other none.`,
            round,
            { entries: who(h, a), teams: teamsOf(file, t.number, opp), board: k },
          );
        }
        if (hc.opponent !== a.number || ac.opponent !== h.number) {
          throw new SwtParseError(
            "BOARD_OUTSIDE_MATCH",
            `Round ${round}: board ${k} of teams ${t.number} - ${opp} seats players ${h.number} and ${a.number}, but their cards name players ${hc.opponent} and ${ac.opponent}.`,
            round,
            { entries: who(h, a), teams: teamsOf(file, t.number, opp), board: k },
          );
        }
        if (WHITE.has(hc.colour) === WHITE.has(ac.colour)) {
          throw new SwtParseError("SAME_COLOUR", `Round ${round}: players ${h.number} and ${a.number} have the same colour.`, round, {
            entries: who(h, a),
            teams: teamsOf(file, t.number, opp),
            board: k,
          });
        }
        seated.add(h.number);
        seated.add(a.number);
        const homeWhite = WHITE.has(hc.colour);
        observed.push({ board: k, homeWhite });
        const forfeit = isForfeit(hc, ac);
        if (forfeit) inferred.push({ kind: "FORFEIT_BOARD", round, team: t.number, board: k });
        const [w, b] = homeWhite ? [h, a] : [a, h];
        const result = teamBoardResult(w, b, r, forfeit);
        if (result === GameResult.NOT_PLAYED) open = true;
        match.boards.push({ board: k, white: w.number, black: b.number, result, whiteIsHome: homeWhite });
      }
      matches.push(match);
    }

    for (const e of file.entries) {
      const card = e.cards[r];
      if (card.colour !== 0 && !seated.has(e.number) && !skipped(e)) {
        throw new SwtParseError(
          "BOARD_OUTSIDE_MATCH",
          `Round ${round}: player ${e.number} of team ${teamOf.get(e.number)} has a game against player ${card.opponent}, which is not a board of the team's match.`,
          round,
          {
            entries: who(e, ...(card.opponent >= 1 && card.opponent <= n ? [entry(card.opponent)] : [])),
            teams: teamsOf(file, teamOf.get(e.number) ?? 0),
          },
        );
      }
    }
    if (matches.length === 0) {
      throw new SwtParseError("EMPTY_ROUND", `Round ${round} is marked as paired but no team has a pairing.`, round);
    }
    if (open) inferred.push({ kind: "OPEN_ROUND", round });
    matches.sort((x, y) => Number(x.away === null) - Number(y.away === null) || x.table - y.table || x.home - y.home);
    out.push({ number: round, status: RoundStatus.PAIRED, matches, absentTeams });
  }

  const colours = deriveBoardColours(observed);
  const rule = colours ?? DEFAULT_COLOURS;
  for (const c of colourless) {
    const homeWhite = homeIsWhiteOn(rule, c.board);
    const [w, b] = homeWhite ? [c.home, c.away] : [c.away, c.home];
    c.target.push({
      board: c.board,
      white: w.number,
      black: b.number,
      result: teamBoardResult(w, b, c.round - 1, isForfeit(w.cards[c.round - 1], b.cards[c.round - 1])),
      whiteIsHome: homeWhite,
    });
    c.target.sort((x, y) => x.board - y.board);
  }
  for (const r of out) r.status = teamRoundStatus(r.matches);
  return { rounds: out, rosters, colours, inferred, maxBoard };
}

/** The result of a team board from both cards (team scale), white's first. */
function teamBoardResult(white: SwtEntry, black: SwtEntry, r: number, forfeit: boolean): GameResult {
  const wc = white.cards[r];
  const bc = black.cards[r];
  const result = resultOfCodes(TEAM_RESULT.get(wc.result)!, TEAM_RESULT.get(bc.result)!, forfeit);
  if (result === null) {
    throw new SwtParseError(
      "RESULT_MISMATCH",
      `Round ${r + 1}: the results of players ${white.number} (${wc.result}) and ${black.number} (${bc.result}) do not mirror each other.`,
      r + 1,
      { entries: who(white, black), found: `${wc.result} / ${bc.result}` },
    );
  }
  return result;
}

function teamRoundStatus(matches: readonly SwtTeamMatch[]): RoundStatus {
  const games = matches.flatMap((m) => m.boards).filter((b) => b.black !== null);
  const open = games.filter((b) => b.result === GameResult.NOT_PLAYED).length;
  if (open === 0) return RoundStatus.COMPLETED;
  return open === games.length ? RoundStatus.PAIRED : RoundStatus.IN_PROGRESS;
}
