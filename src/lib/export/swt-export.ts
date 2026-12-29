/**
 * SwissChess (WinSwiss) `.SWT` export — the inverse of the importer in
 * `src/lib/parsers/swt/`. Pure (no DB, no `next/*`): tournament data in,
 * `{ bytes, notes }` out. Individual Swiss / round robin
 * (`buildSwtExport`) and Swiss team / team round robin (`buildSwtTeamExport`);
 * a WAM is exported one group at a time as a round robin
 * (`./swt-export-rows.ts`). Knockout types are refused: no bracket layout is
 * known.
 *
 * Every field the decoder reads is written so that `parseSwt(export(x))`
 * gives back `x`; the caches SwissChess keeps beside them (ranks, Buchholz,
 * colour data, float marks) follow the formulas the byte study proved
 * (`src/lib/parsers/swt/LAYOUT.md`); bytes of unproven meaning keep the
 * template's value (`./swt-templates/`). The cases the one team sample does
 * not show (team bye, forfeited board, short team, open round) are written in
 * the encodings the importer infers, and flagged in the notes.
 */
import type { GameResult } from "@/generated/prisma/client";
import { utcDateParts } from "@/lib/date-format";
import { MAX_PLAYERS, MAX_ROUNDS } from "@/lib/trf/validation";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";
import { splitDsbNationalId } from "./dwz-export";
import {
  writeSwt,
  type SwtTextChange,
  type SwtWriteCard,
  type SwtWriteEntry,
  type SwtWriteFile,
  type SwtWriteTeam,
  type SwtWriteTeamCard,
} from "./swt-writer";

// ================================================================== inputs

export interface SwtTournamentData {
  name: string;
  /** `TournamentType`: SWISS / ROUND_ROBIN (individual), SWISS_TEAM / RR_TEAM (team). */
  type: string;
  location: string | null;
  federation: string | null;
  chiefArbiter: string | null;
  deputyArbiter: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  /** Free text; " plus …" is split into SwissChess's addendum slot. */
  timeControl: string | null;
  /** Rounds planned (raised to the exported rounds when lower). */
  rounds: number;
}

export interface SwtTeamTournamentData extends SwtTournamentData {
  boardCount: number;
}

export interface SwtPlayer {
  id: string;
  name: string;
  startingRank: number;
  club: string | null;
  ratingNational: number;
  ratingInternational: number;
  fideId: string | null;
  /** DSB membership "<ZPS>-<member number>" (the importer's form); anything else is not written. */
  nationalId: string | null;
  /** DSB person id. */
  pkz: string | null;
  birthDate: Date | null;
  federation: string | null;
  /** "M", "F" / "W"; "D" and others cannot be written. */
  sex: string | null;
  /** FIDE / national title; the layout slot is not known — not written (noted). */
  title?: string | null;
  /** `false` = withdrawn: written with SwissChess's withdrawn mark. Absent = active. */
  active?: boolean;
}

export interface SwtPairing {
  whitePlayerId: string;
  /** `null`: a bye (the bye dummy "spielfrei" is the opponent in the file). */
  blackPlayerId: string | null;
  result: GameResult | string;
  boardNumber: number;
}

export interface SwtRound {
  roundNumber: number;
  /** `RoundStatus`; the leading COMPLETED rounds are the file's rounds played. */
  status: string;
  pairings: SwtPairing[];
}

export interface SwtTeam {
  id: string;
  name: string;
  startingRank: number;
  /** Player ids in roster (board) order. */
  members: string[];
}

export interface SwtBoard {
  boardNumber: number;
  whitePlayerId: string;
  /** `null`: a board the other team does not staff (won by forfeit) or a bye board. */
  blackPlayerId: string | null;
  result: GameResult | string;
  whiteIsHome: boolean;
}

export interface SwtTeamMatch {
  homeTeamId: string;
  /** `null`: a team bye. */
  awayTeamId: string | null;
  boards: SwtBoard[];
}

export interface SwtTeamRound {
  roundNumber: number;
  status: string;
  /** In match (table) order. */
  matches: SwtTeamMatch[];
}

// =================================================================== output

export type SwtExportNoteCode =
  /** A text was longer than its slot and cut. */
  | "TEXT_TRUNCATED"
  /** A text had characters outside cp1252 (folded to the closest letter or "?"). */
  | "TEXT_FOLDED"
  /** Data the layout cannot hold (sex "D", a member number longer than four characters, a non-DSB national id, titles). */
  | "NOT_REPRESENTABLE"
  /** Written in an encoding no real file shows (team bye, forfeited board, short team, open round, several byes in one round). */
  | "INFERRED_ENCODING"
  /** Bytes of unproven meaning kept from the template (always present). */
  | "UNPROVEN_FIELDS";

export interface SwtExportNote {
  code: SwtExportNoteCode;
  message: string;
  context?: Record<string, unknown>;
}

export interface SwtExportResult {
  bytes: Uint8Array;
  notes: SwtExportNote[];
}

export type SwtExportRefusal =
  /** KNOCKOUT / KNOCKOUT_TEAM / WAM (as a whole) / an unknown type. */
  | "TYPE"
  | "TOO_MANY_PLAYERS"
  | "TOO_MANY_ROUNDS"
  /** A team match with more boards than the format's 99 or than the tournament's board count. */
  | "BOARDS"
  /** A pairing names a player (or team) not in the export. */
  | "UNKNOWN_PARTICIPANT";

/** A tournament (or part of one) the `.SWT` layout cannot express. */
export class SwtExportNotSupportedError extends Error {
  readonly code = "SWT_EXPORT_NOT_SUPPORTED" as const;
  constructor(
    readonly reason: SwtExportRefusal,
    message: string,
  ) {
    super(message);
    this.name = "SwtExportNotSupportedError";
  }
}

/** Bytes kept from the template whose meaning the byte study could not prove (`LAYOUT.md`). */
export const SWT_UNPROVEN_FIELDS: readonly string[] = [
  "header @11, @573, @1328 (flags), @609 (copied into every record @266), @626-631 (a value and a date), @700-789 (window geometry), @12218-12267 (timestamps), @12502",
  "card @0-1: rank after the round (written 0 = not computed, a state SwissChess writes itself)",
  "player records: DWZ index / K-factor / region fields (@96-104, @109, @139-152), category @350 (not stored by the app)",
  "team-file player records: the board ranking @221 / @223 and its Buchholz @296 (approximated), @219 (a creation counter; the entry number is written)",
  "team records: @70-83 (average ratings, not written)",
];

const MAX_BOARDS = 99;
/** SwissChess's code for "rounds played" counts the leading completed rounds. */
const COMPLETED = "COMPLETED";

// ================================================================= helpers

function swissDate(d: Date | null): string {
  if (!d) return "";
  const { yyyy, mm, dd } = utcDateParts(d);
  return `${dd}.${mm}.${yyyy}`;
}

/** Birth slot text: the year alone for a 1 January date (a year-only birth), else DD.MM.YYYY — `parseBirth`'s inverse. */
function birthText(d: Date | null): string {
  if (!d) return "";
  const { yyyy, mm, dd } = utcDateParts(d);
  return mm === "01" && dd === "01" ? yyyy : `${dd}.${mm}.${yyyy}`;
}

/** "alle/0,5 plus 30 Sekunden" → base and the "plus …" addendum, as SwissChess keeps them. */
function splitTimeControl(tc: string | null): { base: string; extra: string } {
  const text = (tc ?? "").trim();
  const at = text.indexOf(" plus ");
  return at < 0 ? { base: text, extra: "" } : { base: text.slice(0, at), extra: text.slice(at + 1) };
}

function rating(v: number): string {
  return v > 0 ? String(v) : "";
}

function sexLetter(sex: string | null, notes: NoteSink, who: string): "M" | "W" | null {
  switch (sex?.trim().toUpperCase()) {
    case "M":
      return "M";
    case "F":
    case "W":
      return "W";
    case undefined:
    case "":
      return null;
    default:
      notes.notRepresentable(`${who}: sex "${sex}" has no SwissChess code and is left blank.`, { player: who, sex });
      return null;
  }
}

class NoteSink {
  readonly notes: SwtExportNote[] = [];
  private inferred = new Map<string, Set<number>>();
  private notRep: { message: string; context: Record<string, unknown> }[] = [];

  notRepresentable(message: string, context: Record<string, unknown>): void {
    this.notRep.push({ message, context });
  }

  infer(kind: string, round: number): void {
    const set = this.inferred.get(kind) ?? new Set<number>();
    set.add(round);
    this.inferred.set(kind, set);
  }

  finish(changes: SwtTextChange[]): SwtExportNote[] {
    // The short title repeats the title in a narrower slot; its cut is expected.
    const relevant = changes.filter((c) => c.field !== "shortTitle");
    const truncated = relevant.filter((c) => c.truncated).map((c) => c.field);
    const folded = relevant.filter((c) => c.folded).map((c) => c.field);
    if (truncated.length > 0) {
      this.notes.push({
        code: "TEXT_TRUNCATED",
        message: `${truncated.length} text(s) were longer than their SwissChess field and were cut: ${truncated.join(", ")}.`,
        context: { fields: truncated },
      });
    }
    if (folded.length > 0) {
      this.notes.push({
        code: "TEXT_FOLDED",
        message: `${folded.length} text(s) had characters outside the Windows-1252 code page, replaced by the closest letter or "?": ${folded.join(", ")}.`,
        context: { fields: folded },
      });
    }
    for (const n of this.notRep) this.notes.push({ code: "NOT_REPRESENTABLE", ...n });
    if (this.inferred.size > 0) {
      const rounds = Object.fromEntries([...this.inferred].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
      this.notes.push({
        code: "INFERRED_ENCODING",
        message:
          "Written in an encoding no real SwissChess file shows (the importer reads it back the same way): " +
          Object.entries(rounds)
            .map(([k, v]) => `${k} in round ${v.join(", ")}`)
            .join("; ") +
          ". Check these rounds in SwissChess.",
        context: { rounds },
      });
    }
    this.notes.push({
      code: "UNPROVEN_FIELDS",
      message: `Bytes of unproven meaning are kept from a real SwissChess file (template): ${SWT_UNPROVEN_FIELDS.join("; ")}.`,
      context: { fields: SWT_UNPROVEN_FIELDS },
    });
    return this.notes;
  }
}

function header(t: SwtTournamentData): SwtWriteFile["header"] {
  const tc = splitTimeControl(t.timeControl);
  return {
    title: t.name,
    shortTitle: t.name,
    place: t.location ?? "",
    chiefArbiter: t.chiefArbiter ?? "",
    deputyArbiter: t.deputyArbiter ?? "",
    timeControl: tc.base,
    timeControlExtra: tc.extra,
    startDate: swissDate(t.dateFrom),
    endDate: swissDate(t.dateTo),
    federation: t.federation ?? "",
  };
}

function playerEntry(p: SwtPlayer, rounds: number, notes: NoteSink, who: string): SwtWriteEntry {
  let zps = "";
  let memberNumber = "";
  if (p.nationalId) {
    const split = splitDsbNationalId(p.nationalId);
    if (!split) {
      notes.notRepresentable(`${who}: the national id is not a DSB membership "<ZPS>-<member number>" and is not written.`, {
        player: who,
      });
    } else {
      zps = split.zps;
      memberNumber = split.member;
      if (memberNumber.length > 4) {
        notes.notRepresentable(`${who}: the member number has more than the four characters SwissChess holds; it is not written.`, {
          player: who,
        });
        memberNumber = "";
      }
    }
  }
  if (p.title) notes.notRepresentable(`${who}: the title "${p.title}" is not written (its SwissChess field is not known).`, { player: who });
  return {
    dummy: false,
    name: p.name,
    club: p.club ?? "",
    elo: rating(p.ratingInternational),
    dwz: rating(p.ratingNational),
    federation: p.federation ?? "",
    birth: birthText(p.birthDate),
    sex: sexLetter(p.sex, notes, who),
    withdrawn: p.active === false,
    zps,
    memberNumber,
    fideId: p.fideId ?? "",
    dsbId: p.pkz ?? "",
    cards: Array.from({ length: rounds }, emptyCard),
  };
}

function emptyCard(): SwtWriteCard {
  return { colour: 0, opponent: 0, result: 0, board: 0, noGame: false };
}

const BYE_CODE: Record<string, number> = { BYE: 3, HALF_POINT_BYE: 2, ZERO_POINT_BYE: 1 };

/** A game's result codes (3 / 2 / 1 / 0), white's first, and whether it was not played over the board. */
function gameCodes(result: string): { white: number; black: number; forfeit: boolean } {
  switch (result) {
    case "WHITE_WIN":
      return { white: 3, black: 1, forfeit: false };
    case "BLACK_WIN":
      return { white: 1, black: 3, forfeit: false };
    case "DRAW":
      return { white: 2, black: 2, forfeit: false };
    case "WHITE_WIN_FORFEIT":
      return { white: 3, black: 1, forfeit: true };
    case "BLACK_WIN_FORFEIT":
      return { white: 1, black: 3, forfeit: true };
    case "DOUBLE_FORFEIT":
      return { white: 1, black: 1, forfeit: true };
    case "DRAW_FORFEIT":
      return { white: 2, black: 2, forfeit: true };
    default:
      return { white: 0, black: 0, forfeit: false };
  }
}

/** The rounds in play order, renumbered 1…n (SwissChess's cards are positional). */
function ordered<T extends { roundNumber: number }>(rounds: readonly T[]): T[] {
  return [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);
}

function roundsPlayed(rounds: readonly { status: string }[]): number {
  let n = 0;
  while (n < rounds.length && rounds[n].status === COMPLETED) n++;
  return n;
}

function checkLimits(players: number, rounds: number): void {
  if (players > MAX_PLAYERS) {
    throw new SwtExportNotSupportedError("TOO_MANY_PLAYERS", `${players} players exceed the limit of ${MAX_PLAYERS}.`);
  }
  if (rounds > MAX_ROUNDS) {
    throw new SwtExportNotSupportedError("TOO_MANY_ROUNDS", `${rounds} rounds exceed the limit of ${MAX_ROUNDS}.`);
  }
}

// ============================================================== individual

/**
 * An individual Swiss or round-robin tournament as a `.SWT` file. Players
 * keep the order of `startingRank` (withdrawn ones included, with
 * SwissChess's withdrawn mark); a "spielfrei" entry is appended when a round
 * has a bye. `rounds` are the paired rounds (any order; renumbered 1…n).
 */
export function buildSwtExport(tournament: SwtTournamentData, players: SwtPlayer[], rounds: SwtRound[]): SwtExportResult {
  if (!isSystem(tournament.type, "SWISS", "ROUND_ROBIN")) {
    throw new SwtExportNotSupportedError(
      "TYPE",
      `The SwissChess individual export takes Swiss and round-robin tournaments (received: ${tournament.type}).`,
    );
  }
  const notes = new NoteSink();
  const list = ordered(rounds);
  const R = Math.max(tournament.rounds, list.length, 1);
  checkLimits(players.length, R);
  const sorted = [...players].sort((a, b) => a.startingRank - b.startingRank);
  const index = new Map(sorted.map((p, i) => [p.id, i]));
  const entries = sorted.map((p, i) => playerEntry(p, R, notes, `player ${i + 1}`));
  const hasBye = list.some((r) => r.pairings.some((g) => g.blackPlayerId === null));
  if (hasBye) {
    entries.push({
      dummy: true,
      name: "spielfrei",
      club: "",
      elo: "",
      dwz: "",
      federation: "",
      birth: "",
      sex: null,
      withdrawn: false,
      zps: "",
      memberNumber: "",
      fideId: "",
      dsbId: "",
      cards: Array.from({ length: R }, emptyCard),
    });
  }
  const dummy = entries.length; // entry number of the dummy
  const at = (id: string, round: number) => {
    const i = index.get(id);
    if (i === undefined) {
      throw new SwtExportNotSupportedError("UNKNOWN_PARTICIPANT", `Round ${round} pairs a player who is not in the export.`);
    }
    return i;
  };

  list.forEach((round, r) => {
    const games = round.pairings.filter((g) => g.blackPlayerId !== null).sort((a, b) => a.boardNumber - b.boardNumber);
    const byes = round.pairings
      .filter((g) => g.blackPlayerId === null)
      .sort((a, b) => at(a.whitePlayerId, r + 1) - at(b.whitePlayerId, r + 1));
    games.forEach((g, k) => {
      const w = at(g.whitePlayerId, r + 1);
      const b = at(g.blackPlayerId!, r + 1);
      const codes = gameCodes(g.result);
      if (codes.white === 0 && g.result !== "NOT_PLAYED") {
        throw new SwtExportNotSupportedError("TYPE", `Round ${r + 1}: the game result ${g.result} has no SwissChess code.`);
      }
      entries[w].cards[r] = { colour: codes.forfeit ? 2 : 1, opponent: b + 1, result: codes.white, board: k + 1, noGame: codes.forfeit };
      entries[b].cards[r] = { colour: codes.forfeit ? 4 : 3, opponent: w + 1, result: codes.black, board: k + 1, noGame: codes.forfeit };
    });
    if (byes.length > 1) notes.infer("several byes against the one bye entry", r + 1);
    byes.forEach((g, k) => {
      const w = at(g.whitePlayerId, r + 1);
      const code = BYE_CODE[g.result] ?? (gameCodes(g.result).white || 3);
      const board = games.length + k + 1;
      entries[w].cards[r] = { colour: 1, opponent: dummy, result: code, board, noGame: true };
      // The dummy's card always holds a loss, whatever the bye is worth
      // (154 / 154 bye cards of the corpus, two of them half-point byes).
      if (k === 0) entries[dummy - 1].cards[r] = { colour: 3, opponent: w + 1, result: 1, board, noGame: true };
    });
  });

  const file: SwtWriteFile = {
    kind: "individual",
    roundRobin: isSystem(tournament.type, "ROUND_ROBIN"),
    rounds: R,
    roundsPlayed: roundsPlayed(list),
    roundsPaired: list.length,
    header: header(tournament),
    entries,
    teams: [],
    boardsPerTeam: 0,
  };
  const { bytes, textChanges } = writeSwt(file);
  return { bytes, notes: notes.finish(textChanges) };
}

// ==================================================================== team

/**
 * A Swiss team or team round-robin tournament as a `.SWT` team file. Teams
 * keep the order of `startingRank`, players too (players in no team are left
 * out); the roster place is the member's place in `SwtTeam.members`. Home = team colour 1; board
 * colours come from each board's `whiteIsHome`. Byes, forfeited boards,
 * short teams and open rounds use the encodings the importer infers.
 */
export function buildSwtTeamExport(
  tournament: SwtTeamTournamentData,
  players: SwtPlayer[],
  teams: SwtTeam[],
  rounds: SwtTeamRound[],
): SwtExportResult {
  if (!isTeamSystem(tournament.type) || !isSystem(tournament.type, "SWISS_TEAM", "RR_TEAM")) {
    throw new SwtExportNotSupportedError(
      "TYPE",
      `The SwissChess team export takes Swiss team and team round-robin tournaments (received: ${tournament.type}).`,
    );
  }
  const boards = tournament.boardCount;
  if (boards < 1 || boards > MAX_BOARDS) {
    throw new SwtExportNotSupportedError("BOARDS", `${boards} boards per team: SwissChess files hold 1-${MAX_BOARDS}.`);
  }
  const notes = new NoteSink();
  const list = ordered(rounds);
  const R = Math.max(tournament.rounds, list.length, 1);
  const sortedTeams = [...teams].sort((a, b) => a.startingRank - b.startingRank);
  const byId = new Map(players.map((p) => [p.id, p]));
  const teamIndex = new Map(sortedTeams.map((t, i) => [t.id, i]));
  // Team and roster place of every member (a player listed twice keeps the first place).
  const membership = new Map<string, { team: number; position: number }>();
  sortedTeams.forEach((t, ti) => {
    t.members.forEach((id, place) => {
      if (byId.has(id) && !membership.has(id)) membership.set(id, { team: ti, position: place + 1 });
    });
  });
  // Entries keep the players' starting order (SwissChess's own entry order
  // need not group teams: the real sample has a late member at the end).
  const index = new Map<string, number>();
  const entries: SwtWriteEntry[] = [];
  for (const p of [...players].sort((a, b) => a.startingRank - b.startingRank)) {
    const m = membership.get(p.id);
    if (!m) continue;
    index.set(p.id, entries.length);
    const e = playerEntry(p, R, notes, `player ${entries.length + 1}`);
    e.team = { number: m.team + 1, position: m.position };
    entries.push(e);
  }
  const rosterOf: number[][] = sortedTeams.map((t) =>
    t.members.filter((id) => membership.get(id)?.team === teamIndex.get(t.id)).map((id) => index.get(id)!),
  );
  const left = players.filter((p) => !index.has(p.id)).length;
  if (left > 0) {
    notes.notRepresentable(`${left} player(s) belong to no team; a SwissChess team file has no place for them.`, { count: left });
  }
  checkLimits(entries.length, R);
  const teamCards: SwtWriteTeamCard[][] = sortedTeams.map(() => Array.from({ length: R }, () => ({ colour: 0, opponent: 0, table: 0 })));
  const entryOf = (id: string, round: number) => {
    const i = index.get(id);
    if (i === undefined) {
      throw new SwtExportNotSupportedError("UNKNOWN_PARTICIPANT", `Round ${round} seats a player who is in no team of the export.`);
    }
    return i;
  };
  const teamOf = (id: string, round: number) => {
    const i = teamIndex.get(id);
    if (i === undefined) throw new SwtExportNotSupportedError("UNKNOWN_PARTICIPANT", `Round ${round} pairs a team that is not in the export.`);
    return i;
  };

  list.forEach((round, r) => {
    const rn = r + 1;
    // Player cards of round 1 carry table 0 (87 of 87 in the sample).
    const tableOnCards = (table: number) => (r === 0 ? 0 : table);
    round.matches.forEach((m, mi) => {
      const table = mi + 1;
      const home = teamOf(m.homeTeamId, rn);
      if (m.awayTeamId === null) {
        notes.infer("team bye", rn);
        teamCards[home][r] = { colour: 1, opponent: 0, table };
        rosterOf[home].forEach((e, k) => {
          entries[e].cards[r] = { colour: 0, opponent: 0, result: 0, board: tableOnCards(table), noGame: false, lineup: k + 1 };
        });
        return;
      }
      const away = teamOf(m.awayTeamId, rn);
      teamCards[home][r] = { colour: 1, opponent: away + 1, table };
      teamCards[away][r] = { colour: 3, opponent: home + 1, table };
      const seated = new Set<number>();
      const usedPlaces = [new Set<number>(), new Set<number>()];
      const sorted = [...m.boards].sort((a, b) => a.boardNumber - b.boardNumber);
      for (const b of sorted) {
        if (b.boardNumber < 1 || b.boardNumber > boards) {
          throw new SwtExportNotSupportedError("BOARDS", `Round ${rn}: board ${b.boardNumber} is outside the ${boards} boards per team.`);
        }
        const w = entryOf(b.whitePlayerId, rn);
        const k = b.boardNumber;
        const codes = gameCodes(b.result);
        if (b.blackPlayerId === null) {
          // A board the other team does not staff: the present player wins by forfeit (inferred encoding).
          notes.infer("short team (board won by forfeit)", rn);
          entries[w].cards[r] = { colour: 2, opponent: 0, result: 3, board: tableOnCards(table), noGame: true, lineup: k };
          seated.add(w);
          usedPlaces[b.whiteIsHome ? 0 : 1].add(k);
          continue;
        }
        const bl = entryOf(b.blackPlayerId, rn);
        if (codes.forfeit) notes.infer("forfeited board", rn);
        if (b.result === "NOT_PLAYED") notes.infer("open round (no result yet)", rn);
        entries[w].cards[r] = { colour: codes.forfeit ? 2 : 1, opponent: bl + 1, result: codes.white, board: tableOnCards(table), noGame: codes.forfeit, lineup: k };
        entries[bl].cards[r] = { colour: codes.forfeit ? 4 : 3, opponent: w + 1, result: codes.black, board: tableOnCards(table), noGame: codes.forfeit, lineup: k };
        seated.add(w);
        seated.add(bl);
        usedPlaces[0].add(k);
        usedPlaces[1].add(k);
      }
      // Reserves: the other members, line-up places after the boards in roster order.
      [home, away].forEach((ti) => {
        let next = boards + 1;
        for (const e of rosterOf[ti]) {
          if (seated.has(e)) continue;
          entries[e].cards[r] = { colour: 0, opponent: 0, result: 0, board: tableOnCards(table), noGame: false, lineup: next++ };
        }
      });
      const missing = Array.from({ length: boards }, (_, i) => i + 1).filter((k) => !usedPlaces[0].has(k) && !usedPlaces[1].has(k));
      if (missing.length > 0) notes.infer("short team (board neither team staffs)", rn);
    });
  });

  const writeTeams: SwtWriteTeam[] = sortedTeams.map((t, i) => ({ name: t.name, cards: teamCards[i] }));
  const file: SwtWriteFile = {
    kind: "team",
    roundRobin: isSystem(tournament.type, "RR_TEAM"),
    rounds: R,
    roundsPlayed: roundsPlayed(list),
    roundsPaired: list.length,
    header: header(tournament),
    entries,
    teams: writeTeams,
    boardsPerTeam: boards,
  };
  const { bytes, textChanges } = writeSwt(file);
  return { bytes, notes: notes.finish(textChanges) };
}
