/**
 * SwissChess (WinSwiss) `.SWT` tournament file → `SwtFile`. Pure: takes the
 * file's bytes, no `node:fs`, no `Buffer`.
 *
 * Layout, little endian, verified against the 28 files of one arbiter (one
 * SwissChess version; the Altbach youth day of 2026-06-14, 5 Swiss files and
 * 23 round-robin groups) by hexdump. Text fields are cp1252, NUL-terminated
 * inside a fixed-width slot; the bytes after the NUL are often a residue of an
 * older, longer value (never read; the fixture scrubber zeroes them).
 *
 *   header, 13384 bytes:
 *     u16 @1 rounds planned, u16 @3 rounds played, u16 @5 rounds paired,
 *     u16 @7 entries (players + the bye dummy);
 *     byte @596 = 1 for a round robin (each WAM group file), 0 for Swiss;
 *     text slots (offset, width in bytes):
 *       @245 (63)  title, the first print header line (font block @177, 131
 *                  bytes per line; lines 2 / 3 @376 / @507 are not read)
 *       @790 (41)  short title, @831 (41) place,
 *       @872 (61)  chief arbiter, @933 (61) a second arbiter (seen only emptied,
 *                  with a name residue; read as the deputy),
 *       @994 (61)  time-control addendum ("plus 30 Sekunden Bronstein pro Zug"),
 *       @1055 (21) start date, @1076 (21) end date ("DD.MM.YYYY"),
 *       @1097 (63) time control ("alle/0,5", "20 min"), @1160 (4) federation.
 *   N × R pairing cards of 19 bytes, entry-major then round:
 *     @8 colour (0 not paired, 1 white, 3 black, 2 / 4 white / black of a
 *     forfeit), u16 @9 opponent entry number (1-based), @11 result (1 loss,
 *     2 draw, 3 win; 0 = no result yet), u16 @13 board, @15 = 2 a point
 *     without a game (bye or forfeit).
 *   N player records of 655 bytes (offset, width):
 *     name @0 (33, "Last,First"), club @33 (37), Elo @70 (5), DWZ @75 (5),
 *     federation @105 (4), birth @128 (11: "YYYY" padded with blanks, or
 *     "DD.MM.YYYY"), ZPS @153 (6), member number @159 (5; repeated @90),
 *     attribute text @184 (17: sex letter M / W at 184; a withdrawn entry reads
 *     "* X   M": '*' @184, 'X' @186, the sex letter moved to @190; the bye
 *     dummy reads "     f"), FIDE id @324 (13), DSB person id (PKZ) @337 (13),
 *     category @350 (12).
 *   size = 13384 + N·R·19 + N·655.
 *
 * A bye is a game against the dummy entry "spielfrei" (see `isByeDummy`).
 *
 * Team files (a SwissChess team championship), pinned by hexdump of the one
 * real sample (a youth team championship of 2026-09-19: 87 players, 18
 * teams, 4 boards, 7 Swiss rounds, finished; the fixture
 * `__tests__/fixtures/real/swisschess/wvmm-u10.swt` is its scrubbed copy).
 * The 28 individual files hold 0 at both team offsets of the header, which is
 * how a file is told apart:
 *
 *   header: u16 @1332 teams T (0 in individual files), u16 @586 boards per
 *     team (0 in individual files). u16 @1330 holds the number of active
 *     players in every file (not read); u16 @7 still counts the players.
 *   blocks: header, N × R player cards, T × R team cards, N player records,
 *     T team records; size = 13384 + (N + T)·R·19 + (N + T)·655.
 *   player card (19 bytes): @8 colour (0 = no game in this round, 1 / 3
 *     white / black), u16 @9 opponent player number, @11 result on the team
 *     scale (15 win, 10 draw, 5 loss, 0 none; individual files use 3 / 2 / 1),
 *     @18 the player's place in this round's line-up (1…boards = the board
 *     played; above = a reserve who did not play, with colour, opponent and
 *     result 0). u16 @13 is the match's table (0 on every card of round 1 —
 *     not read). Seen in round 3 of the sample: one match whose eight board
 *     cards carry results and line-up places but colour 0 and opponent 0 (a
 *     result entered without board pairings) — read as games between the
 *     two line-up places of each board, colours from the file's board-colour
 *     rule; a reserve of that match kept a stale loss (ignored).
 *   team card (19 bytes): @8 colour (1 / 3; 1 = the first-named, home team,
 *     see below), u16 @9 opponent = 998 + the opponent's team number (team 1
 *     → 999; every pair points at each other), u16 @13 table, @11 result
 *     (always 0: the match score comes from the boards). Cached, not read:
 *     int16 @0 = minus the team's rank after the round (126 of 126 cards:
 *     match points, board points, the opponents' match points, team number),
 *     @17 float flag (0x01; 0x21 = paired down, 0x11 = paired up — 126 of
 *     126 cards agree with the match points before the round).
 *   player record (655 bytes, the individual layout plus): u16 @201 team
 *     number, u16 @203 place in the team's roster (1…n, unique per team).
 *     Not read: u16 @205 (equal to @203 except for one late-registered
 *     reserve), u16 @209 (record i: the entry number at place i of the list
 *     sorted by team and roster place, 87 of 87), u16 @217 running number,
 *     u16 @221 final individual rank, u16 @292 points × 2 (87 of 87).
 *   team record (655 bytes): name @0 (33), u16 @201 team number (= its
 *     place), u16 @207 index of its first player in the list sorted by team
 *     and roster place, u16 @213 player count, u16 @221 final rank (read:
 *     it tells the scoring system, `detectTeamScoring`). Not read: @70 / @75
 *     average ratings, u16 @215 team number again, u16 @217 2000 + team
 *     number, u16 @223 place, u16 @225 matches, @227 / @229 / @231 won / drawn
 *     / lost, u16 @292 match points × 2, u16 @296 board points × 2 (18 of 18).
 *
 *   The bytes the decoder skips but an exporter writes (caches, counts,
 *   text areas a template empties) are in `layout.ts`; the byte study behind
 *   them, with the evidence per offset, is `LAYOUT.md`.
 *
 *   Board colours: on every board of the sample the team with team colour 1
 *   has black on the odd boards and white on the even ones (248 of 248
 *   boards with colours) — the DSB convention for the first-named (home)
 *   team. Home is therefore read as team colour 1 (inferred from that
 *   convention: the file has no other home marker).
 *
 *   Not in the sample (inferred, flagged by the importer): a team bye (a team
 *   card with a colour and opponent 0, or a match against a team named
 *   "spielfrei"), forfeited boards (player colours 2 / 4 as in individual
 *   files), a team short of players (a board only one side staffs), an open
 *   round (result bytes 0), a team round robin (flag @596).
 */
import { MAX_PLAYERS, MAX_ROUNDS } from "@/lib/trf/validation";
import { SwtParseError } from "./types";

export const HEADER_SIZE = 13384;
export const CARD_SIZE = 19;
export const RECORD_SIZE = 655;

/** A text slot: offset and width in bytes (the value ends at the first NUL). */
export interface TextSlot {
  at: number;
  width: number;
}

export const OFF = {
  rounds: 1,
  roundsPlayed: 3,
  roundsPaired: 5,
  entries: 7,
  roundRobinFlag: 596,
  /** Team files only (0 in individual files). */
  boardsPerTeam: 586,
  teams: 1332,
  header: {
    title: { at: 245, width: 63 },
    shortTitle: { at: 790, width: 41 },
    place: { at: 831, width: 41 },
    chiefArbiter: { at: 872, width: 61 },
    deputyArbiter: { at: 933, width: 61 },
    timeControlExtra: { at: 994, width: 61 },
    startDate: { at: 1055, width: 21 },
    endDate: { at: 1076, width: 21 },
    timeControl: { at: 1097, width: 63 },
    federation: { at: 1160, width: 4 },
  },
  card: { colour: 8, opponent: 9, result: 11, board: 13, noGame: 15, lineup: 18 },
  teamCard: { colour: 8, opponent: 9, result: 11, table: 13 },
  teamRecord: { name: 0, number: 201, firstPlayer: 207, playerCount: 213, rank: 221 },
  record: {
    name: 0,
    club: 33,
    elo: 70,
    dwz: 75,
    federation: 105,
    birthYear: 128,
    zps: 153,
    memberNumber: 159,
    attributes: 184,
    withdrawnMark: 186,
    sexWhenWithdrawn: 190,
    fideId: 324,
    dsbId: 337,
    category: 350,
    /** Team files only. */
    teamNumber: 201,
    teamPosition: 203,
  },
} as const;

/** Width of the team name slot of a team record. */
export const TEAM_NAME_WIDTH = 33;

/** A team card's opponent field is this plus the opponent's team number. */
export const TEAM_OPPONENT_BASE = 998;

/** Width in bytes of each decoded player-record text slot, by `OFF.record` key. */
export const RECORD_WIDTH = {
  name: 33,
  club: 37,
  elo: 5,
  dwz: 5,
  federation: 4,
  birthYear: 11,
  zps: 6,
  memberNumber: 5,
  attributes: 17,
  fideId: 13,
  dsbId: 13,
  category: 12,
} as const;

/** Byte offset where the member number is stored a second time (not read). */
export const RECORD_MEMBER_NUMBER_COPY = 90;

/** The file size of `entries` players and `teams` teams (0 for an individual file) over `rounds` rounds. */
export function expectedSize(entries: number, rounds: number, teams = 0): number {
  return HEADER_SIZE + (entries + teams) * rounds * CARD_SIZE + (entries + teams) * RECORD_SIZE;
}

export interface SwtCard {
  /** 0 not paired, 1 white, 3 black, 2 / 4 white / black of a forfeit. */
  colour: number;
  /** Opponent entry number (1-based), 0 when not paired. */
  opponent: number;
  /** 1 loss, 2 draw, 3 win, 0 none (yet). */
  result: number;
  board: number;
  /** A point without a game (bye or forfeit): bit 0x02 of byte @15. */
  noGame: boolean;
  /** Team files only: the place in this round's line-up (1…boards = the board played, above = a reserve). */
  lineup?: number;
}

/** A team card of one round (team files). */
export interface SwtTeamCard {
  /** 0 not paired, 1 home (first-named), 3 away; anything else is refused by `extractTeamRounds`. */
  colour: number;
  /** The raw opponent field: `TEAM_OPPONENT_BASE` + team number, 0 = none. */
  opponent: number;
  /** Always 0 in the sample (the match score comes from the boards). */
  result: number;
  table: number;
}

/** A team of a team file. */
export interface SwtTeam {
  /** 1-based place of the team record in the file. */
  number: number;
  name: string;
  /** The team number the record itself stores (u16 @201). */
  recordNumber: number;
  /** Index of its first player in the list sorted by team and roster place (u16 @207). */
  firstPlayer: number;
  /** u16 @213. */
  playerCount: number;
  /** The team's final rank as SwissChess last ranked (u16 @221; 0 = not ranked). */
  rank: number;
  cards: SwtTeamCard[];
}

export interface SwtEntry {
  /** 1-based entry number in the file (the bye dummy included). */
  number: number;
  name: string;
  club: string;
  elo: number | null;
  dwz: number | null;
  federation: string;
  birthYear: number | null;
  /** ISO birth date: "YYYY-MM-DD" for a full date, "YYYY-01-01" for a year only. */
  birthDate: string | null;
  sex: "M" | "W" | null;
  withdrawn: boolean;
  zps: string;
  memberNumber: string;
  fideId: string;
  /** DSB person id (PKZ). */
  dsbId: string;
  category: string;
  cards: SwtCard[];
  /** Team files only: the team number (u16 @201) and the place in its roster (u16 @203). */
  team?: { number: number; position: number };
}

export interface SwtHeader {
  title: string;
  shortTitle: string;
  place: string;
  chiefArbiter: string;
  deputyArbiter: string;
  /** Raw time-control slot. */
  timeControlBase: string;
  /** Raw time-control addendum slot. */
  timeControlExtra: string;
  startDate: string;
  endDate: string;
  federation: string;
}

export interface SwtFile {
  /** "team" when the header declares teams (u16 @1332 > 0). */
  kind: "individual" | "team";
  rounds: number;
  roundsPlayed: number;
  roundsPaired: number;
  roundRobin: boolean;
  /** Time control as SwissChess shows it: the base, plus the addendum when it starts with "plus ". */
  timeControl: string;
  header: SwtHeader;
  entries: SwtEntry[];
  /** Boards per team (u16 @586); 0 in an individual file. */
  boardsPerTeam: number;
  /** Empty in an individual file. */
  teams: SwtTeam[];
}

const cp1252 = new TextDecoder("windows-1252");

/** The text of a slot: up to the first NUL, cp1252, trimmed. */
export function readText(buf: Uint8Array, offset: number, width: number): string {
  let end = offset;
  const limit = Math.min(offset + width, buf.length);
  while (end < limit && buf[end] !== 0) end++;
  return cp1252.decode(buf.subarray(offset, end)).trim();
}

export function u16(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function intOrNull(s: string): number | null {
  if (!/^\d+$/.test(s)) return null;
  const n = parseInt(s, 10);
  return n > 0 ? n : null;
}

function sexOf(c: number): "M" | "W" | null {
  const ch = String.fromCharCode(c);
  return ch === "M" || ch === "W" ? ch : null;
}

/** "2014" (blank padded) or "14.06.2014" → year and ISO date; anything else → nulls. */
export function parseBirth(raw: string): { year: number | null; date: string | null } {
  const s = raw.trim();
  const yearOnly = /^(\d{4})$/.exec(s);
  if (yearOnly) {
    const year = parseInt(yearOnly[1], 10);
    return year > 0 ? { year, date: `${yearOnly[1]}-01-01` } : { year: null, date: null };
  }
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (dmy) {
    const [y, m, d] = [parseInt(dmy[3], 10), parseInt(dmy[2], 10), parseInt(dmy[1], 10)];
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return { year: y, date: `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` };
    }
  }
  return { year: null, date: null };
}

function readHeader(buf: Uint8Array): SwtHeader {
  const H = OFF.header;
  const t = (slot: TextSlot) => readText(buf, slot.at, slot.width);
  return {
    title: t(H.title),
    shortTitle: t(H.shortTitle),
    place: t(H.place),
    chiefArbiter: t(H.chiefArbiter),
    deputyArbiter: t(H.deputyArbiter),
    timeControlBase: t(H.timeControl),
    timeControlExtra: t(H.timeControlExtra),
    startDate: t(H.startDate),
    endDate: t(H.endDate),
    federation: t(H.federation),
  };
}

/**
 * Bytes → `SwtFile`. Checks the counts and the size formula; the pairing cards
 * are returned raw (they are checked by `extractRounds`). Throws
 * `SwtParseError` only.
 */
export function decodeSwt(buf: Uint8Array): SwtFile {
  if (buf.length < HEADER_SIZE) {
    throw new SwtParseError("TOO_SHORT", `File too short for a SwissChess tournament: ${buf.length} bytes.`, undefined, {
      found: buf.length,
      expected: HEADER_SIZE,
    });
  }
  const rounds = u16(buf, OFF.rounds);
  const roundsPlayed = u16(buf, OFF.roundsPlayed);
  const roundsPaired = u16(buf, OFF.roundsPaired);
  const n = u16(buf, OFF.entries);
  if (rounds === 0) throw new SwtParseError("NO_ROUNDS", "The file declares no rounds.");
  if (n === 0) throw new SwtParseError("NO_PLAYERS", "The file declares no players.");
  if (rounds > MAX_ROUNDS) {
    throw new SwtParseError("TOO_MANY_ROUNDS", `Round count ${rounds} exceeds the limit of ${MAX_ROUNDS}.`, undefined, {
      found: rounds,
      expected: MAX_ROUNDS,
    });
  }
  // One entry may be the bye dummy; the exact player count is checked after it is dropped.
  if (n > MAX_PLAYERS + 1) {
    throw new SwtParseError("TOO_MANY_PLAYERS", `Entry count ${n} exceeds the limit of ${MAX_PLAYERS} players.`, undefined, {
      found: n,
      expected: MAX_PLAYERS,
    });
  }
  if (roundsPaired > rounds) {
    throw new SwtParseError(
      "ROUNDS_PAIRED_EXCEED_ROUNDS",
      `The file has ${roundsPaired} rounds paired but only ${rounds} planned.`,
      undefined,
      { found: roundsPaired, expected: rounds },
    );
  }
  const t = u16(buf, OFF.teams);
  const size = expectedSize(n, rounds, t);
  // Two shorter layouts SwissChess writes (the club archive of 2022-2026):
  // no pairing cards at all while no round is paired (3 .SWT files and every
  // .R00 backup), and an individual tournament with teams for a team ranking
  // (u16 @1332 > 0) holds team records but no team cards.
  const cardless = HEADER_SIZE + (n + t) * RECORD_SIZE;
  const rankingTeams = HEADER_SIZE + n * rounds * CARD_SIZE + (n + t) * RECORD_SIZE;
  let cardRounds = rounds;
  let team = t > 0;
  if (buf.length === size) {
    // the full layout
  } else if (roundsPaired === 0 && buf.length === cardless) {
    cardRounds = 0;
  } else if (t > 0 && buf.length === rankingTeams) {
    team = false;
  } else {
    throw new SwtParseError(
      "SIZE_MISMATCH",
      t === 0
        ? `File size ${buf.length} does not match the SwissChess layout (${size} bytes for ${n} entries and ${rounds} rounds).`
        : `File size ${buf.length} does not match the SwissChess team layout (${size} bytes for ${n} players, ${t} teams and ${rounds} rounds).`,
      undefined,
      { found: buf.length, expected: size },
    );
  }

  const header = readHeader(buf);
  const timeControl = header.timeControlExtra.startsWith("plus ")
    ? `${header.timeControlBase} ${header.timeControlExtra}`
    : header.timeControlBase;

  const teamCardsStart = HEADER_SIZE + n * cardRounds * CARD_SIZE;
  const recordsStart = teamCardsStart + (team ? t * cardRounds * CARD_SIZE : 0);
  const teamRecordsStart = recordsStart + n * RECORD_SIZE;
  const R = OFF.record;
  const W = RECORD_WIDTH;
  const entries: SwtEntry[] = [];
  for (let i = 0; i < n; i++) {
    const cards: SwtCard[] = [];
    for (let r = 0; r < rounds; r++) {
      if (cardRounds === 0) {
        cards.push({ colour: 0, opponent: 0, result: 0, board: 0, noGame: false, ...(team ? { lineup: 0 } : {}) });
        continue;
      }
      const c = HEADER_SIZE + (i * rounds + r) * CARD_SIZE;
      const card: SwtCard = {
        colour: buf[c + OFF.card.colour],
        opponent: u16(buf, c + OFF.card.opponent),
        result: buf[c + OFF.card.result],
        board: u16(buf, c + OFF.card.board),
        // A flag byte: bit 0x02 = no game. Individual files hold 2; team
        // files hold 2 on a team bye's boards and 0x22 on a board lost by
        // forfeit (the WVMM files of 2024-2026: 46 cards, always paired with
        // an absent player or an "unbesetzt" placeholder).
        noGame: (buf[c + OFF.card.noGame] & 2) !== 0,
      };
      if (team) card.lineup = buf[c + OFF.card.lineup];
      cards.push(card);
    }
    const rec = recordsStart + i * RECORD_SIZE;
    const withdrawn =
      String.fromCharCode(buf[rec + R.withdrawnMark]) === "X" ||
      String.fromCharCode(buf[rec + R.attributes]) === "*";
    const birth = parseBirth(readText(buf, rec + R.birthYear, W.birthYear));
    const entry: SwtEntry = {
      number: i + 1,
      name: readText(buf, rec + R.name, W.name),
      club: readText(buf, rec + R.club, W.club),
      elo: intOrNull(readText(buf, rec + R.elo, W.elo)),
      dwz: intOrNull(readText(buf, rec + R.dwz, W.dwz)),
      federation: readText(buf, rec + R.federation, W.federation),
      birthYear: birth.year,
      birthDate: birth.date,
      sex: sexOf(buf[rec + R.attributes]) ?? (withdrawn ? sexOf(buf[rec + R.sexWhenWithdrawn]) : null),
      withdrawn,
      zps: readText(buf, rec + R.zps, W.zps),
      memberNumber: readText(buf, rec + R.memberNumber, W.memberNumber),
      fideId: readText(buf, rec + R.fideId, W.fideId),
      dsbId: readText(buf, rec + R.dsbId, W.dsbId),
      category: readText(buf, rec + R.category, W.category),
      cards,
    };
    if (team) entry.team = { number: u16(buf, rec + R.teamNumber), position: u16(buf, rec + R.teamPosition) };
    entries.push(entry);
  }

  const teams: SwtTeam[] = [];
  for (let i = 0; team && i < t; i++) {
    const cards: SwtTeamCard[] = [];
    for (let r = 0; r < rounds; r++) {
      if (cardRounds === 0) {
        cards.push({ colour: 0, opponent: 0, result: 0, table: 0 });
        continue;
      }
      const c = teamCardsStart + (i * rounds + r) * CARD_SIZE;
      cards.push({
        colour: buf[c + OFF.teamCard.colour],
        opponent: u16(buf, c + OFF.teamCard.opponent),
        result: buf[c + OFF.teamCard.result],
        table: u16(buf, c + OFF.teamCard.table),
      });
    }
    const rec = teamRecordsStart + i * RECORD_SIZE;
    const TR = OFF.teamRecord;
    teams.push({
      number: i + 1,
      name: readText(buf, rec + TR.name, TEAM_NAME_WIDTH),
      recordNumber: u16(buf, rec + TR.number),
      firstPlayer: u16(buf, rec + TR.firstPlayer),
      playerCount: u16(buf, rec + TR.playerCount),
      rank: u16(buf, rec + TR.rank),
      cards,
    });
  }

  return {
    kind: team ? "team" : "individual",
    rounds,
    roundsPlayed,
    roundsPaired,
    roundRobin: buf[OFF.roundRobinFlag] === 1,
    timeControl,
    header,
    entries,
    boardsPerTeam: team ? u16(buf, OFF.boardsPerTeam) || boardsFromLineups(entries) : 0,
    teams,
  };
}

/**
 * Boards per team of a team file whose header leaves u16 @586 at 0 (files of
 * an older SwissChess version: the WVMM files of 2025 hold 0 there and
 * line-up places 1-4 on every board played): the highest line-up place held
 * by at least half as many cards with a game as place 1 — a reserve seated on
 * a higher place now and then does not count. 0 when no card carries a
 * line-up place (refused later, as before).
 */
export function boardsFromLineups(entries: readonly SwtEntry[]): number {
  const counts = new Map<number, number>();
  for (const e of entries) {
    for (const c of e.cards) {
      if (c.colour !== 0 && c.lineup) counts.set(c.lineup, (counts.get(c.lineup) ?? 0) + 1);
    }
  }
  const first = counts.get(1) ?? 0;
  if (first === 0) return 0;
  let boards = 1;
  while ((counts.get(boards + 1) ?? 0) * 2 >= first) boards++;
  return boards;
}

/** The bye dummy SwissChess pairs the odd player (or, inferred, the odd team) against ("spielfrei"). */
export function isByeDummy(e: { name: string }): boolean {
  return e.name.trim().toLowerCase() === "spielfrei";
}
