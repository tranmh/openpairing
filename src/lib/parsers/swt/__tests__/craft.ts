/**
 * Crafted `.SWT` buffers for tests (no real data): the layout of
 * `../decode.ts`, written from a small spec. Shared by the parser tests and
 * `scripts/__tests__/decode-swt.test.ts`.
 */
import {
  CARD_SIZE,
  HEADER_SIZE,
  OFF,
  RECORD_SIZE,
  TEAM_OPPONENT_BASE,
  expectedSize,
  type TextSlot,
} from "../decode";
import { put, putU16 } from "../encode";

export interface CardSpec {
  colour: number;
  opponent: number;
  result: number;
  board: number;
  noGame?: boolean;
  /** The raw flag byte @15 instead of `noGame` (team files write 0x22 on a forfeited board). */
  noGameByte?: number;
  /** Team files: the line-up place (byte @18). */
  lineup?: number;
}

export interface EntrySpec {
  name: string;
  club?: string;
  dwz?: string;
  elo?: string;
  federation?: string;
  birthYear?: string;
  zps?: string;
  memberNumber?: string;
  attributes?: string;
  fideId?: string;
  dsbId?: string;
  category?: string;
  /** One per round; `null` = no card (not paired). */
  cards: (CardSpec | null)[];
}

export interface HeaderSpec {
  roundsPlayed?: number;
  roundsPaired?: number;
  /** Overrides the entry count written into the header (the buffer keeps the real size). */
  entries?: number;
  roundRobin?: boolean;
  title?: string;
  shortTitle?: string;
  place?: string;
  chiefArbiter?: string;
  deputyArbiter?: string;
  timeControl?: string;
  timeControlExtra?: string;
  startDate?: string;
  endDate?: string;
  federation?: string;
}

export { put, putU16 };

/** A crafted file: `entries` × `rounds`, header defaults: everything paired and played, Swiss, "20 min". */
export function craft(entries: EntrySpec[], rounds: number, header: HeaderSpec | boolean = {}): Uint8Array {
  return craftFile(entries, [], rounds, typeof header === "boolean" ? { roundRobin: header } : header);
}

/** A team card: `opponent` is a team number (written as `TEAM_OPPONENT_BASE` + n), 0 = none. */
export interface TeamCardSpec {
  colour: number;
  opponent: number;
  table: number;
  result?: number;
  /** Writes this raw opponent field instead. */
  rawOpponent?: number;
}

export interface TeamSpec {
  name: string;
  /** One per round; `null` = no card (not paired). */
  cards: (TeamCardSpec | null)[];
  /** Override the record's team number / first-player index / player count (default: from the entries). */
  recordNumber?: number;
  firstPlayer?: number;
  playerCount?: number;
  /** The stored final rank (u16 @221); default 0 = not ranked. */
  rank?: number;
}

/** A player of a team file: its team number and roster place (cards carry `lineup`). */
export interface TeamEntrySpec extends EntrySpec {
  team: number;
  position: number;
}

export interface TeamHeaderSpec extends HeaderSpec {
  /** Boards per team (u16 @586), default 2. */
  boards?: number;
}

/**
 * A crafted team file: player cards, team cards, player records, team
 * records (the layout of `../decode.ts`). Each team record's first-player
 * index and player count are derived from the entries unless overridden.
 */
export function craftTeam(
  entries: TeamEntrySpec[],
  teams: TeamSpec[],
  rounds: number,
  header: TeamHeaderSpec = {},
): Uint8Array {
  return craftFile(entries, teams, rounds, header);
}

function craftFile(
  entries: (EntrySpec | TeamEntrySpec)[],
  teams: TeamSpec[],
  rounds: number,
  h: TeamHeaderSpec,
): Uint8Array {
  const buf = new Uint8Array(expectedSize(entries.length, rounds, teams.length));
  if (teams.length > 0) {
    putU16(buf, OFF.teams, teams.length);
    putU16(buf, OFF.boardsPerTeam, h.boards ?? 2);
  }
  putU16(buf, OFF.rounds, rounds);
  putU16(buf, OFF.roundsPlayed, h.roundsPlayed ?? h.roundsPaired ?? rounds);
  putU16(buf, OFF.roundsPaired, h.roundsPaired ?? rounds);
  putU16(buf, OFF.entries, h.entries ?? entries.length);
  buf[OFF.roundRobinFlag] = h.roundRobin ? 1 : 0;
  const H = OFF.header;
  const text = (slot: TextSlot, s: string | undefined) => {
    if (s) put(buf, slot.at, s);
  };
  text(H.title, h.title);
  text(H.shortTitle, h.shortTitle);
  text(H.place, h.place);
  text(H.chiefArbiter, h.chiefArbiter);
  text(H.deputyArbiter, h.deputyArbiter);
  text(H.timeControl, h.timeControl ?? "20 min");
  text(H.timeControlExtra, h.timeControlExtra);
  text(H.startDate, h.startDate);
  text(H.endDate, h.endDate);
  text(H.federation, h.federation);

  entries.forEach((e, i) => {
    e.cards.forEach((c, r) => {
      if (!c) return;
      const at = HEADER_SIZE + (i * rounds + r) * CARD_SIZE;
      buf[at + OFF.card.colour] = c.colour;
      putU16(buf, at + OFF.card.opponent, c.opponent);
      buf[at + OFF.card.result] = c.result;
      putU16(buf, at + OFF.card.board, c.board);
      if (c.noGame) buf[at + OFF.card.noGame] = 2;
      if (c.noGameByte !== undefined) buf[at + OFF.card.noGame] = c.noGameByte;
      if (c.lineup !== undefined) buf[at + OFF.card.lineup] = c.lineup;
    });
    const rec = HEADER_SIZE + (entries.length + teams.length) * rounds * CARD_SIZE + i * RECORD_SIZE;
    const R = OFF.record;
    put(buf, rec + R.name, e.name);
    if (e.club) put(buf, rec + R.club, e.club);
    if (e.elo) put(buf, rec + R.elo, e.elo);
    if (e.dwz) put(buf, rec + R.dwz, e.dwz);
    if (e.federation) put(buf, rec + R.federation, e.federation);
    if (e.birthYear) put(buf, rec + R.birthYear, e.birthYear);
    if (e.zps) put(buf, rec + R.zps, e.zps);
    if (e.memberNumber) put(buf, rec + R.memberNumber, e.memberNumber);
    if (e.attributes) put(buf, rec + R.attributes, e.attributes);
    if (e.fideId) put(buf, rec + R.fideId, e.fideId);
    if (e.dsbId) put(buf, rec + R.dsbId, e.dsbId);
    if (e.category) put(buf, rec + R.category, e.category);
    if ("team" in e) {
      putU16(buf, rec + R.teamNumber, e.team);
      putU16(buf, rec + R.teamPosition, e.position);
    }
  });

  const teamCards = HEADER_SIZE + entries.length * rounds * CARD_SIZE;
  const teamRecords = HEADER_SIZE + (entries.length + teams.length) * rounds * CARD_SIZE + entries.length * RECORD_SIZE;
  let first = 0;
  teams.forEach((t, i) => {
    t.cards.forEach((c, r) => {
      if (!c) return;
      const at = teamCards + (i * rounds + r) * CARD_SIZE;
      buf[at + OFF.teamCard.colour] = c.colour;
      putU16(buf, at + OFF.teamCard.opponent, c.rawOpponent ?? (c.opponent === 0 ? 0 : TEAM_OPPONENT_BASE + c.opponent));
      buf[at + OFF.teamCard.result] = c.result ?? 0;
      putU16(buf, at + OFF.teamCard.table, c.table);
    });
    const rec = teamRecords + i * RECORD_SIZE;
    const count = entries.filter((e) => "team" in e && e.team === i + 1).length;
    put(buf, rec + OFF.teamRecord.name, t.name);
    putU16(buf, rec + OFF.teamRecord.number, t.recordNumber ?? i + 1);
    putU16(buf, rec + OFF.teamRecord.firstPlayer, t.firstPlayer ?? first);
    putU16(buf, rec + OFF.teamRecord.playerCount, t.playerCount ?? count);
    if (t.rank) putU16(buf, rec + OFF.teamRecord.rank, t.rank);
    first += count;
  });
  return buf;
}

/**
 * A team tournament under construction for crafted team files: teams of the
 * given sizes (players numbered team by team, roster place = place in the
 * team), no card yet. `match` / `bye` fill one round.
 */
export class TeamBuilder {
  readonly entries: TeamEntrySpec[] = [];
  readonly teams: TeamSpec[] = [];

  constructor(
    sizes: number[],
    readonly rounds: number,
    readonly boards = 2,
  ) {
    sizes.forEach((size, t) => {
      this.teams.push({ name: `Crafted Team ${t + 1}`, cards: Array.from({ length: rounds }, () => null) });
      for (let p = 0; p < size; p++) {
        const n = this.entries.length + 1;
        this.entries.push({
          name: `Crafted${n},Player`,
          dwz: String(1900 - n * 10),
          attributes: n % 2 ? "M" : "W",
          team: t + 1,
          position: p + 1,
          cards: Array.from({ length: rounds }, () => null),
        });
      }
    });
  }

  /** Player numbers of team `t` (1-based) in roster order. */
  members(t: number): number[] {
    return this.entries.filter((e) => e.team === t).map((e) => this.entries.indexOf(e) + 1);
  }

  /**
   * Round `r` (1-based): `home` (team colour 1) vs `away` on `table`. Board k
   * seats the k-th player of `lineup` (default: the roster) of each team;
   * results on the team scale (15 / 10 / 5 / 0) from the home player's view.
   * Home has black on odd boards (the sample's DSB rule) unless
   * `homeWhiteOdd`. Every other member gets a reserve line-up place.
   */
  match(
    r: number,
    home: number,
    away: number,
    table: number,
    homeResults: number[],
    opts: { homeWhiteOdd?: boolean; homeLineup?: number[]; awayLineup?: number[]; forfeitBoards?: number[] } = {},
  ): this {
    this.teams[home - 1].cards[r - 1] = { colour: 1, opponent: away, table };
    this.teams[away - 1].cards[r - 1] = { colour: 3, opponent: home, table };
    const hl = opts.homeLineup ?? this.members(home);
    const al = opts.awayLineup ?? this.members(away);
    this.reserves(r, home, hl, table);
    this.reserves(r, away, al, table);
    homeResults.forEach((res, i) => {
      const k = i + 1;
      const hp = hl[i];
      const ap = al[i];
      const homeWhite = opts.homeWhiteOdd ? k % 2 === 1 : k % 2 === 0;
      const forfeit = opts.forfeitBoards?.includes(k) ?? false;
      const colour = (white: boolean) => (white ? (forfeit ? 2 : 1) : forfeit ? 4 : 3);
      const mirror = res === 0 ? 0 : 20 - res;
      this.entries[hp - 1].cards[r - 1] = { colour: colour(homeWhite), opponent: ap, result: res, board: table, lineup: k };
      this.entries[ap - 1].cards[r - 1] = { colour: colour(!homeWhite), opponent: hp, result: mirror, board: table, lineup: k };
    });
    return this;
  }

  /** Round `r`: team `t` has a bye (team card colour 1, opponent 0); its members get line-up places, no game. */
  bye(r: number, t: number, table: number): this {
    this.teams[t - 1].cards[r - 1] = { colour: 1, opponent: 0, table };
    this.reserves(r, t, this.members(t), table, 1);
    return this;
  }

  /** Line-up places without a game: from `from` (default: past the boards) for every member not seated. */
  private reserves(r: number, t: number, lineup: number[], table: number, from?: number): void {
    const rest = [...lineup.slice(from === undefined ? this.boards : 0), ...this.members(t).filter((m) => !lineup.includes(m))];
    rest.forEach((p, i) => {
      this.entries[p - 1].cards[r - 1] = {
        colour: 0,
        opponent: 0,
        result: 0,
        board: table,
        lineup: (from ?? this.boards + 1) + i,
      };
    });
  }

  build(header: TeamHeaderSpec = {}): Uint8Array {
    return craftTeam(this.entries, this.teams, this.rounds, { boards: this.boards, ...header });
  }
}

/** The card offset of entry `i` (0-based) in round `r` (0-based). */
export function cardAt(rounds: number, i: number, r: number): number {
  return HEADER_SIZE + (i * rounds + r) * CARD_SIZE;
}

// R1: 1-2 1:0, 3 bye. R2: 3 (white, forfeit) loses to 1, 2 bye. R3: 1-2 ½:½, 3 withdrawn.
export const ENTRIES: EntrySpec[] = [
  {
    name: "Testone,Anna",
    club: "Crafted Chess Club",
    dwz: "1500",
    elo: "1550",
    birthYear: "2014      ",
    attributes: "W",
    fideId: "999000111",
    dsbId: "99900011",
    category: "Kl 3/4",
    cards: [
      { colour: 1, opponent: 2, result: 3, board: 1 },
      { colour: 4, opponent: 3, result: 3, board: 1, noGame: true },
      { colour: 3, opponent: 2, result: 2, board: 1 },
    ],
  },
  {
    name: "Testtwo,Bernd",
    club: "Crafted Chess Club",
    dwz: "1400",
    birthYear: "2015      ",
    attributes: "M",
    cards: [
      { colour: 3, opponent: 1, result: 1, board: 1 },
      { colour: 1, opponent: 4, result: 3, board: 2, noGame: true },
      { colour: 1, opponent: 1, result: 2, board: 1 },
    ],
  },
  {
    name: "Testthree,Carla",
    club: "Other Crafted Club",
    birthYear: "2016      ",
    attributes: "* X   W",
    cards: [
      { colour: 1, opponent: 4, result: 3, board: 2, noGame: true },
      { colour: 2, opponent: 1, result: 1, board: 1, noGame: true },
      null,
    ],
  },
  {
    name: "spielfrei",
    attributes: "     f",
    cards: [
      { colour: 3, opponent: 3, result: 1, board: 2, noGame: true },
      { colour: 3, opponent: 2, result: 1, board: 2, noGame: true },
      null,
    ],
  },
];
