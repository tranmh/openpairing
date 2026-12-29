/**
 * Dev utility for the SwissChess `.SWT` files of the Altbach 2026 youth day.
 * The decoder itself is product code: `src/lib/parsers/swt/` (layout in
 * `decode.ts`). This script keeps only the pseudonymizer, the fixture
 * builders and the CLI. Two modes:
 *
 *   npx tsx scripts/decode-swt.ts <input-dir> <output-dir>
 *     → the pseudonymized JSON replay fixtures of `e2e/fixtures/altbach-2026/`.
 *
 *   npx tsx scripts/decode-swt.ts --scrub-team <team-file.SWT> <output-dir> <out-name>
 *     → the pseudonymized binary of one SwissChess TEAM file (same rule as
 *       `--scrub`; team names become "Team 01…", players get labels "T###"
 *       from their own pseudonymizer) and its entry in the output's
 *       `expectations.json` (merged: the other entries are kept). Also
 *       zeroed: every undecoded byte of the team records; kept: the team
 *       counts of the header, the team / roster fields of the player records,
 *       the team number, first-player index and player count of the team
 *       records, and every team card.
 *
 *   npx tsx scripts/decode-swt.ts --scrub <input-dir> <output-dir>
 *     → pseudonymized `.SWT` binaries plus `expectations.json` for
 *       `src/lib/parsers/swt/__tests__/fixtures/real/swisschess/` (a subset:
 *       the 5 Swiss files and 3 WAM groups). Same size and layout as the
 *       source; in the header and in every player record only the decoded
 *       fields are written (names, clubs and ids through the `Pseudonymizer`,
 *       titles, place and arbiters as neutral text, ratings / birth / sex /
 *       federation / category kept), every other byte is zero; the pairing
 *       cards are copied as they are. The scrubbed file must decode to the
 *       same rounds, counts and numeric fields as its source.
 *
 * Not wired into any route. The source files hold real names and IDs of
 * children — they are never committed; only the pseudonymized output is.
 * After writing, either mode searches its own output (binaries read as
 * cp1252) for every real name token, club name, FIDE / DSB / ZPS id and
 * header person name of the sources (the scrub mode also for every word left
 * as a residue in an unread byte) and fails on a hit. Both modes run the
 * pseudonymizer over all 28 files in the same order, so a pseudonym is the
 * same in the JSON and in the binary fixtures.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  AltbachByeResult,
  AltbachExpectation,
  AltbachExpectations,
  AltbachGame,
  AltbachGameResult,
  AltbachPlayer,
  AltbachRound,
  AltbachTournament,
  AltbachTournamentId,
} from "../e2e/fixtures/altbach-2026/types";
import {
  CARD_SIZE,
  HEADER_SIZE,
  OFF,
  RECORD_MEMBER_NUMBER_COPY,
  RECORD_SIZE,
  RECORD_WIDTH,
  TEAM_NAME_WIDTH,
  decodeSwt,
  extractRounds,
  extractTeamRounds,
  isByeDummy,
  parseSwt,
  readText,
  type SwtEntry,
  type SwtFile,
  type SwtRound,
  type TextSlot,
} from "../src/lib/parsers/swt";
import { writeText } from "../src/lib/parsers/swt/encode";
import { HEADER_DERIVED, HEADER_UI_STATE, HEADER_UNREAD_TEXT, RECORD_DERIVED_BYTES } from "../src/lib/parsers/swt/layout";

// ------------------------------------------------- rounds of a finished file

/** A finished game result (no open game in a fixture source). */
function finishedResult(result: string, round: number): AltbachGameResult {
  if (result === "NOT_PLAYED") throw new Error(`round ${round}: an open game in a fixture source`);
  return result as AltbachGameResult;
}

function byeResultOf(result: string): AltbachByeResult {
  return result as AltbachByeResult;
}

// --------------------------------------------------------- pseudonymizing

function normalize(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/\s*,\s*/g, ",").replace(/\s+/g, " ").trim();
}

/**
 * Deterministic pseudonyms by order of first appearance: the same real person
 * (same name + birth year) always gets the same label; clubs get "Club 01…".
 * Nothing in a label is derived from the name.
 *
 * FIDE / DSB ids are NOT an identity key: in the Altbach WAM two different
 * children share one DSB id (same surname, birth year and club — siblings) and
 * two unrelated children share one FIDE id and one DSB id, so merging on ids
 * would fold distinct players into one.
 */
export class Pseudonymizer {
  private persons = new Map<string, number>();
  private clubs = new Map<string, number>();
  private zpsCodes = new Map<string, number>();

  /** `prefix`: the label letter ("A001"); a separate source (the team file) uses its own. */
  constructor(private readonly prefix = "A") {}

  person(e: Pick<SwtEntry, "name" | "birthYear">): { label: string; personKey: string } {
    const id = `${normalize(e.name)}|${e.birthYear ?? ""}`;
    let n = this.persons.get(id);
    if (n === undefined) {
      n = this.persons.size + 1;
      this.persons.set(id, n);
    }
    const num = String(n).padStart(3, "0");
    return { label: `${this.prefix}${num}`, personKey: `P${num}` };
  }

  /** A ZPS (club code) → "Z0001…", by order of first appearance. */
  zps(code: string): string {
    let n = this.zpsCodes.get(code);
    if (n === undefined) {
      n = this.zpsCodes.size + 1;
      this.zpsCodes.set(code, n);
    }
    return `Z${String(n).padStart(4, "0")}`;
  }

  club(name: string): string | null {
    const k = normalize(name);
    if (!k) return null;
    let n = this.clubs.get(k);
    if (n === undefined) {
      n = this.clubs.size + 1;
      this.clubs.set(k, n);
    }
    return `Club ${String(n).padStart(2, "0")}`;
  }
}

// --------------------------------------------------------- fixture build

export const GROUP_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

interface SourceFile {
  file: SwtFile;
  /** WAM: source group number. */
  groupNumber?: number;
}

function toPlayer(
  e: SwtEntry,
  rounds: SwtRound[],
  pseudo: Pseudonymizer,
  groupNumber?: number,
): AltbachPlayer {
  const { label, personKey } = pseudo.person(e);
  const p: AltbachPlayer = {
    key: label,
    personKey,
    name: `Player ${label}`,
    firstName: "Player",
    lastName: label,
    startingRank: e.number,
    dwz: e.dwz,
    elo: e.elo,
    club: pseudo.club(e.club),
    federation: e.federation || null,
    birthYear: e.birthYear,
    sex: e.sex,
    category: e.category || null,
  };
  if (groupNumber !== undefined) {
    p.group = GROUP_LETTERS[groupNumber - 1];
    p.groupNumber = groupNumber;
  }
  if (e.withdrawn) {
    const played = rounds.filter((r) => !r.absent.includes(e.number)).map((r) => r.number);
    p.withdrawnAfterRound = played.length ? Math.max(...played) : 0;
  }
  return p;
}

export function buildTournament(
  meta: { id: AltbachTournamentId; name: string; date: string },
  sources: SourceFile[],
  pseudo: Pseudonymizer,
): AltbachTournament {
  const first = sources[0].file;
  const roundCount = first.rounds;
  const players: AltbachPlayer[] = [];
  const rounds: AltbachRound[] = Array.from({ length: roundCount }, (_, i) => ({
    number: i + 1,
    games: [],
    byes: [],
    absent: [],
  }));
  for (const src of sources) {
    if (src.file.rounds !== roundCount) throw new Error(`${meta.id}: sources differ in round count`);
    const raw = extractRounds(src.file);
    const keyOf = new Map<number, string>();
    for (const e of src.file.entries) {
      if (isByeDummy(e)) continue;
      const p = toPlayer(e, raw, pseudo, src.groupNumber);
      if (players.some((q) => q.key === p.key)) throw new Error(`${meta.id}: ${p.key} entered twice`);
      players.push(p);
      keyOf.set(e.number, p.key);
    }
    const k = (n: number) => keyOf.get(n)!;
    for (const r of raw) {
      const out = rounds[r.number - 1];
      for (const g of r.games) {
        const game: AltbachGame = {
          board: g.board,
          white: k(g.white),
          black: k(g.black),
          result: finishedResult(g.result, r.number),
        };
        if (src.groupNumber !== undefined) game.group = GROUP_LETTERS[src.groupNumber - 1];
        out.games.push(game);
      }
      for (const b of r.byes) out.byes.push({ player: k(b.entry), result: byeResultOf(b.result) });
      for (const a of r.absent) out.absent.push(k(a));
    }
  }
  const t: AltbachTournament = {
    id: meta.id,
    name: meta.name,
    type: first.roundRobin ? "WAM" : "SWISS",
    date: meta.date,
    roundCount,
    timeControl: first.timeControl,
    players,
    rounds,
  };
  if (sources.some((s) => s.groupNumber !== undefined)) {
    t.groups = sources.map((s) => GROUP_LETTERS[s.groupNumber! - 1]);
  }
  return t;
}

const GAME_POINTS: Record<AltbachGameResult, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
};
const BYE_POINTS: Record<AltbachByeResult, number> = { BYE: 1, HALF_POINT_BYE: 0.5, ZERO_POINT_BYE: 0 };

export function buildExpectation(t: AltbachTournament): AltbachExpectation {
  const scores: Record<string, number> = Object.fromEntries(t.players.map((p) => [p.key, 0]));
  const byesPerRound: Record<string, string[]> = {};
  const forfeits: AltbachExpectation["forfeits"] = [];
  let games = 0;
  for (const r of t.rounds) {
    for (const g of r.games) {
      games++;
      const [w, b] = GAME_POINTS[g.result];
      scores[g.white] += w;
      scores[g.black] += b;
      if (g.result.endsWith("FORFEIT")) forfeits.push({ round: r.number, white: g.white, black: g.black, result: g.result });
    }
    for (const b of r.byes) scores[b.player] += BYE_POINTS[b.result];
    if (r.byes.length) byesPerRound[String(r.number)] = r.byes.map((b) => b.player);
  }
  const withdrawals = t.players
    .filter((p) => p.withdrawnAfterRound !== undefined)
    .map((p) => ({ player: p.key, afterRound: p.withdrawnAfterRound! }));
  const exp: AltbachExpectation = {
    playerCount: t.players.length,
    activeAtEnd: t.players.length - withdrawals.length,
    roundCount: t.roundCount,
    games,
    totalPoints: Object.values(scores).reduce((a, b) => a + b, 0),
    scores,
    withdrawals,
    byesPerRound,
    forfeits,
  };
  if (t.groups) {
    exp.groupCount = t.groups.length;
    exp.groupSize = t.players.length / t.groups.length;
  }
  return exp;
}

/** Throws unless the fixture is internally consistent (every player once per round, points add up). */
export function checkConsistency(t: AltbachTournament, exp: AltbachExpectation): void {
  const keys = new Set(t.players.map((p) => p.key));
  for (const r of t.rounds) {
    const seen = [
      ...r.games.flatMap((g) => [g.white, g.black]),
      ...r.byes.map((b) => b.player),
      ...r.absent,
    ];
    if (seen.length !== keys.size || new Set(seen).size !== keys.size) {
      throw new Error(`${t.id} round ${r.number}: players not covered exactly once`);
    }
    for (const g of r.games) {
      if (t.groups) {
        const gw = t.players.find((p) => p.key === g.white)!.group;
        const gb = t.players.find((p) => p.key === g.black)!.group;
        if (gw !== gb || gw !== g.group) throw new Error(`${t.id} round ${r.number}: cross-group game`);
      }
    }
    for (const a of r.absent) {
      const p = t.players.find((q) => q.key === a)!;
      if (p.withdrawnAfterRound === undefined || p.withdrawnAfterRound >= r.number) {
        throw new Error(`${t.id} round ${r.number}: ${a} absent without a withdrawal`);
      }
    }
  }
  const halfByes = t.rounds.flatMap((r) => r.byes).filter((b) => b.result !== "BYE").length;
  const fullByes = t.rounds.flatMap((r) => r.byes).length - halfByes;
  const decisive = t.rounds.flatMap((r) => r.games).filter((g) => g.result !== "DOUBLE_FORFEIT").length;
  if (halfByes === 0 && exp.totalPoints !== decisive + fullByes) {
    throw new Error(`${t.id}: total points ${exp.totalPoints} != games ${decisive} + byes ${fullByes}`);
  }
}

// -------------------------------------------------------------- privacy

/** The venue: part of a club name and of the (public) tournament names, not personal data. */
const PUBLIC_TOKENS = new Set(["altbach"]);

/**
 * Real name tokens (length >= 4), club names (and their words of length >= 6),
 * team names (and their words of length >= 4), FIDE / DSB / ZPS ids and the
 * header's person and place names of the sources.
 */
export function sensitiveTokens(files: SwtFile[]): string[] {
  const out = new Set<string>();
  const add = (tok: string) => {
    if (!PUBLIC_TOKENS.has(tok.toLowerCase())) out.add(tok);
  };
  for (const f of files) {
    for (const e of f.entries) {
      if (isByeDummy(e)) continue;
      for (const tok of e.name.split(/[\s,.\-]+/)) if (tok.length >= 4) add(tok);
      if (e.club) add(e.club);
      for (const tok of e.club.split(/[\s,.\-]+/)) if (tok.length >= 6) add(tok);
      for (const id of [e.fideId, e.dsbId, e.zps]) if (id.length >= 4) add(id);
    }
    for (const t of f.teams) {
      if (isByeDummy(t)) continue;
      if (t.name) add(t.name);
      for (const tok of t.name.split(/[\s,.\-]+/)) if (tok.length >= 4) add(tok);
    }
    const h = f.header;
    for (const text of [h.chiefArbiter, h.deputyArbiter, h.place]) {
      for (const tok of text.split(/[\s,.\-]+/)) if (tok.length >= 4) add(tok);
    }
  }
  return [...out];
}

const cp1252 = new TextDecoder("windows-1252");

/** A file's text for the privacy search: a `.SWT` binary as cp1252, anything else as UTF-8. */
function searchableText(file: string): string {
  const bytes = fs.readFileSync(file);
  return /\.swt$/i.test(file) ? cp1252.decode(bytes) : bytes.toString("utf8");
}

/**
 * Case-insensitive whole-word hits of `tokens` in every file of `dir` (counts
 * only, never the tokens). Whole words, so a short first name inside an
 * ordinary word of a comment is not a hit. `.SWT` binaries are searched as
 * cp1252 text (their NUL bytes separate the words).
 */
export function privacyHits(dir: string, tokens: string[]): number {
  const bodies: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!fs.statSync(path.join(dir, name)).isFile()) continue;
    bodies.push(searchableText(path.join(dir, name)));
  }
  return textPrivacyHits(bodies, tokens);
}

/** Whole-word, case-insensitive hits of `tokens` in `bodies` (one per token and body; counts only). */
export function textPrivacyHits(bodies: string[], tokens: string[]): number {
  const patterns = tokens.map(
    (t) => new RegExp(`(?<![\\p{L}\\d])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "iu"),
  );
  let hits = 0;
  for (const body of bodies) for (const re of patterns) if (re.test(body)) hits++;
  return hits;
}

// --------------------------------------------------- scrubbed .SWT binaries

export { writeText };

/** Bytes allowed in the attribute slot: blank, the sex letters, the withdrawn marks, the dummy's 'f'. */
const ATTRIBUTE_BYTES = new Set([0, 0x20, ..."MW*Xf"].map((c) => (typeof c === "number" ? c : c.charCodeAt(0))));

export interface ScrubNames {
  /** Neutral title and short title of the scrubbed file. */
  title: string;
  shortTitle: string;
}

/**
 * The scrubbed copy of one source file (see the file comment). `pseudo` must
 * see the files in the same order as the JSON mode so the labels agree.
 */
export function scrubSwt(src: Uint8Array, file: SwtFile, pseudo: Pseudonymizer, names: ScrubNames): Uint8Array {
  const out = new Uint8Array(src.length);
  // Header: the counts (u16 @1, @3, @5, @7), the round-robin flag, the text
  // slots; a team file also its team count (u16 @1332) and boards per team (u16 @586).
  out.set(src.subarray(OFF.rounds, OFF.entries + 2), OFF.rounds);
  out[OFF.roundRobinFlag] = src[OFF.roundRobinFlag];
  out.set(src.subarray(OFF.teams, OFF.teams + 2), OFF.teams);
  out.set(src.subarray(OFF.boardsPerTeam, OFF.boardsPerTeam + 2), OFF.boardsPerTeam);
  const H = OFF.header;
  const h = file.header;
  const slot = (s: TextSlot, text: string) => writeText(out, s.at, s.width, text);
  slot(H.title, names.title);
  slot(H.shortTitle, names.shortTitle);
  slot(H.place, h.place ? "Venue" : "");
  slot(H.chiefArbiter, h.chiefArbiter ? "Arbiter One" : "");
  slot(H.deputyArbiter, h.deputyArbiter ? "Arbiter Two" : "");
  slot(H.timeControlExtra, h.timeControlExtra);
  slot(H.startDate, h.startDate);
  slot(H.endDate, h.endDate);
  slot(H.timeControl, h.timeControlBase);
  slot(H.federation, h.federation);

  // Pairing cards (and a team file's team cards): copied as they are.
  const recordsStart = recordsStartOf(file);
  out.set(src.subarray(HEADER_SIZE, recordsStart), HEADER_SIZE);

  // Player records: the decoded fields only.
  const R = OFF.record;
  const W = RECORD_WIDTH;
  file.entries.forEach((e, i) => {
    const rec = recordsStart + i * RECORD_SIZE;
    const put = (key: keyof typeof W, text: string) => writeText(out, rec + R[key], W[key], text);
    if (isByeDummy(e)) {
      put("name", e.name);
    } else {
      const { label } = pseudo.person(e);
      const club = pseudo.club(e.club);
      const num = parseInt(label.slice(1), 10);
      put("name", `${label},Player`);
      put("club", club ?? "");
      put("fideId", e.fideId ? String(99_000_000 + num) : "");
      put("dsbId", e.dsbId ? String(19_900_000 + num) : "");
      put("zps", e.zps ? pseudo.zps(e.zps) : "");
      put("memberNumber", e.memberNumber ? String(num) : "");
    }
    put("elo", e.elo === null ? "" : String(e.elo));
    put("dwz", e.dwz === null ? "" : String(e.dwz));
    put("federation", e.federation);
    put("birthYear", readText(src, rec + R.birthYear, W.birthYear));
    put("category", e.category);
    const attrs = src.subarray(rec + R.attributes, rec + R.attributes + W.attributes);
    for (const b of attrs) {
      if (!ATTRIBUTE_BYTES.has(b)) throw new Error(`entry ${e.number}: unexpected attribute byte ${b}`);
    }
    out.set(attrs, rec + R.attributes);
    if (file.kind === "team") {
      out.set(src.subarray(rec + R.teamNumber, rec + R.teamNumber + 2), rec + R.teamNumber);
      out.set(src.subarray(rec + R.teamPosition, rec + R.teamPosition + 2), rec + R.teamPosition);
    }
  });

  // Team records: a neutral name by team number, the decoded numbers (the rank tells the scoring system).
  const teamRecordsStart = recordsStart + file.entries.length * RECORD_SIZE;
  const T = OFF.teamRecord;
  file.teams.forEach((t, i) => {
    const rec = teamRecordsStart + i * RECORD_SIZE;
    writeText(out, rec + T.name, TEAM_NAME_WIDTH, isByeDummy(t) ? t.name : teamPseudonym(t.number));
    for (const at of [T.number, T.firstPlayer, T.playerCount, T.rank]) out.set(src.subarray(rec + at, rec + at + 2), rec + at);
  });
  return out;
}

/** The neutral name of team `n` in a scrubbed file. */
export function teamPseudonym(n: number): string {
  return `Team ${String(n).padStart(2, "0")}`;
}

/** Where the player records start (after the player cards and, in a team file, the team cards). */
function recordsStartOf(file: SwtFile): number {
  return HEADER_SIZE + (file.entries.length + file.teams.length) * file.rounds * CARD_SIZE;
}

/** Throws unless the scrubbed file decodes to the same rounds, counts and numeric fields as its source. */
export function checkScrubbed(source: SwtFile, scrubbed: SwtFile): void {
  const pick = (f: SwtFile) => ({
    kind: f.kind,
    boardsPerTeam: f.boardsPerTeam,
    teams: f.teams.map((t) => ({
      dummy: isByeDummy(t),
      recordNumber: t.recordNumber,
      firstPlayer: t.firstPlayer,
      playerCount: t.playerCount,
      rank: t.rank,
      cards: t.cards,
    })),
    rounds: f.rounds,
    roundsPlayed: f.roundsPlayed,
    roundsPaired: f.roundsPaired,
    roundRobin: f.roundRobin,
    timeControl: f.timeControl,
    startDate: f.header.startDate,
    endDate: f.header.endDate,
    federation: f.header.federation,
    entries: f.entries.map((e) => ({
      dummy: isByeDummy(e),
      club: e.club !== "",
      elo: e.elo,
      dwz: e.dwz,
      federation: e.federation,
      birthYear: e.birthYear,
      birthDate: e.birthDate,
      sex: e.sex,
      withdrawn: e.withdrawn,
      ids: [e.fideId, e.dsbId, e.zps, e.memberNumber].map((x) => x !== ""),
      category: e.category,
      cards: e.cards,
      team: e.team,
    })),
    paired: f.kind === "team" ? teamPaired(f) : extractRounds(f),
  });
  if (JSON.stringify(pick(source)) !== JSON.stringify(pick(scrubbed))) {
    throw new Error("the scrubbed file does not decode like its source");
  }
}

/** A team file's paired rounds in a comparable (JSON) shape. */
function teamPaired(f: SwtFile) {
  const x = extractTeamRounds(f);
  return { ...x, rosters: [...x.rosters] };
}

/** Words (>= 4 letters) of the source's header and records (player and team) that the scrubbed file must not contain. */
export function residueTokens(src: Uint8Array, file: SwtFile, keep: string[]): string[] {
  const kept = new Set(
    [...keep, ...PUBLIC_TOKENS, "spielfrei"].flatMap((t) => t.toLowerCase().split(/[^\p{L}]+/u)),
  );
  const recordsStart = recordsStartOf(file);
  const text = cp1252.decode(src.subarray(0, HEADER_SIZE)) + "\0" + cp1252.decode(src.subarray(recordsStart));
  const out = new Set<string>();
  for (const word of text.split(/[^\p{L}]+/u)) {
    if (word.length >= 4 && !kept.has(word.toLowerCase())) out.add(word);
  }
  return [...out];
}

/** The fixture subset: neutral output names, the e2e source id, the source file. */
export const SCRUB_SWISS: { out: string; source: AltbachTournamentId }[] = [
  { out: "wjpt-u08.swt", source: "wjpt-u08" },
  { out: "wjpt-u10.swt", source: "wjpt-u10" },
  { out: "wjpt-u12.swt", source: "wjpt-u12" },
  { out: "ssgt-kl1-2.swt", source: "ssgt-kl1-2" },
  { out: "ssgt-kl3-7.swt", source: "ssgt-kl3-7" },
];
export const SCRUB_WAM_GROUPS = [1, 2, 13];

export interface SwtFixtureExpectation {
  /** The e2e fixture (`e2e/fixtures/altbach-2026/`) the file belongs to. */
  source: AltbachTournamentId;
  /** WAM only: the source group number. */
  group?: number;
  players: number;
  rounds: number;
  roundsPaired: number;
  type: "SWISS" | "ROUND_ROBIN";
  status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
  games: number;
  /** Final score per player label ("A093"; the name is "A093,Player"). */
  scores: Record<string, number>;
  /** Round number → labels with a bye, and the bye result. */
  byes: Record<string, { player: string; result: string }[]>;
  forfeits: { round: number; white: string; black: string; result: string }[];
  /** Labels of the withdrawn (inactive) players. */
  withdrawn: string[];
  warningCodes: string[];
}

const POINTS: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
  BYE: [1, 0],
  HALF_POINT_BYE: [0.5, 0],
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [0, 0],
};

/** The expectation of one scrubbed file, read back through the product parser. */
export function buildSwtExpectation(bytes: Uint8Array, source: AltbachTournamentId, group?: number): SwtFixtureExpectation {
  const parsed = parseSwt(bytes, {});
  if (!parsed.ok) throw new Error(`scrubbed ${source}: ${parsed.error.message}`);
  if (parsed.kind !== "individual") throw new Error(`scrubbed ${source}: read as a team file`);
  const { input } = parsed;
  const label = (pn: number) => input.players[pn - 1].name.split(",")[0];
  const scores: Record<string, number> = Object.fromEntries(input.players.map((p) => [label(p.pairingNumber), 0]));
  const byes: SwtFixtureExpectation["byes"] = {};
  const forfeits: SwtFixtureExpectation["forfeits"] = [];
  let games = 0;
  for (const r of input.rounds) {
    for (const p of r.pairings) {
      const [w, b] = POINTS[p.result];
      scores[label(p.whitePairingNumber)] += w;
      if (p.blackPairingNumber === null) {
        (byes[String(r.roundNumber)] ??= []).push({ player: label(p.whitePairingNumber), result: p.result });
        continue;
      }
      games++;
      scores[label(p.blackPairingNumber)] += b;
      if (p.result.endsWith("FORFEIT")) {
        forfeits.push({
          round: r.roundNumber,
          white: label(p.whitePairingNumber),
          black: label(p.blackPairingNumber),
          result: p.result,
        });
      }
    }
  }
  const exp: SwtFixtureExpectation = {
    source,
    players: input.players.length,
    rounds: input.tournament.rounds,
    roundsPaired: input.rounds.length,
    type: input.tournament.type as SwtFixtureExpectation["type"],
    status: input.inferredStatus as SwtFixtureExpectation["status"],
    games,
    scores,
    byes,
    forfeits,
    withdrawn: input.players.filter((p) => p.active === false).map((p) => label(p.pairingNumber)),
    warningCodes: [...new Set(input.warnings.map((w) => w.code))].sort(),
  };
  if (group !== undefined) exp.group = group;
  return exp;
}

// ------------------------------------------------------------ team files

export interface SwtTeamFixtureExpectation {
  kind: "team";
  players: number;
  teams: number;
  rounds: number;
  roundsPaired: number;
  type: "SWISS_TEAM" | "RR_TEAM";
  status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
  boardCount: number;
  colorForHome: "WHITE" | "BLACK";
  allBoardsSameColor: boolean;
  warningCodes: string[];
  /** Team name → member labels ("T001"; the name is "T001,Player") in board order. */
  rosters: Record<string, string[]>;
  /**
   * Round → its matches in match order: home and away team (away `null` for a
   * bye), the board points of each side, and the boards as
   * "<board> <white>-<black> <result>" (black "-" for a board without one).
   */
  matches: Record<string, { home: string; away: string | null; score: [number, number]; boards: string[] }[]>;
  /** Final standings from the boards: match points 2-1-0 (a bye: 0, the default) and board points. */
  standings: Record<string, { matchPoints: number; boardPoints: number }>;
}

/** The expectation of one scrubbed team file, read back through the product parser. */
export function buildSwtTeamExpectation(bytes: Uint8Array): SwtTeamFixtureExpectation {
  const parsed = parseSwt(bytes, {});
  if (!parsed.ok) throw new Error(`scrubbed team file: ${parsed.error.message}`);
  if (parsed.kind !== "team") throw new Error("scrubbed team file: read as an individual file");
  const { input } = parsed;
  const label = (pn: number) => input.players[pn - 1].name.split(",")[0];
  const teamName = (rank: number) => input.teams[rank - 1].name;
  const standings: SwtTeamFixtureExpectation["standings"] = Object.fromEntries(
    input.teams.map((t) => [t.name, { matchPoints: 0, boardPoints: 0 }]),
  );
  const matches: SwtTeamFixtureExpectation["matches"] = {};
  for (const r of input.rounds) {
    matches[String(r.roundNumber)] = r.matches.map((m) => {
      let home = 0;
      let away = 0;
      for (const b of m.boards) {
        const [w, bl] = POINTS[b.result];
        if (b.whiteIsHome) {
          home += w;
          away += bl;
        } else {
          home += bl;
          away += w;
        }
      }
      if (r.status === "COMPLETED") {
        standings[teamName(m.homeTeam)].boardPoints += home;
        if (m.awayTeam !== null) {
          standings[teamName(m.awayTeam)].boardPoints += away;
          const [mh, ma] = home > away ? [2, 0] : home < away ? [0, 2] : [1, 1];
          standings[teamName(m.homeTeam)].matchPoints += mh;
          standings[teamName(m.awayTeam)].matchPoints += ma;
        }
      }
      return {
        home: teamName(m.homeTeam),
        away: m.awayTeam === null ? null : teamName(m.awayTeam),
        score: [home, away] as [number, number],
        boards: m.boards.map(
          (b) =>
            `${b.boardNumber} ${label(b.whitePairingNumber)}-${b.blackPairingNumber === null ? "-" : label(b.blackPairingNumber)} ${b.result}`,
        ),
      };
    });
  }
  const t = input.tournament;
  return {
    kind: "team",
    players: input.players.length,
    teams: input.teams.length,
    rounds: t.rounds,
    roundsPaired: input.rounds.length,
    type: t.type as SwtTeamFixtureExpectation["type"],
    status: input.inferredStatus as SwtTeamFixtureExpectation["status"],
    boardCount: t.boardCount ?? 0,
    colorForHome: t.colorForHome,
    allBoardsSameColor: input.allBoardsSameColor,
    warningCodes: [...new Set(input.warnings.map((w) => w.code))].sort(),
    rosters: Object.fromEntries(input.teams.map((tm) => [tm.name, tm.members.map(label)])),
    matches,
    standings,
  };
}

/**
 * `--scrub-team`: one team file → its scrubbed binary `<out-name>` in
 * `outputDir` and its entry in `outputDir/expectations.json` (the other
 * entries kept). Players are labelled "T###" by their own pseudonymizer.
 */
function scrubTeamMain(teamFile: string, outputDir: string, outName: string): void {
  const src = new Uint8Array(fs.readFileSync(teamFile));
  const file = decodeSwt(src);
  if (file.kind !== "team") throw new Error(`${teamFile} is not a team file`);
  const id = outName.replace(/\.swt$/i, "");
  const names: ScrubNames = { title: `Fixture ${id}`, shortTitle: id };
  const out = scrubSwt(src, file, new Pseudonymizer("T"), names);
  checkScrubbed(file, decodeSwt(out));
  const h = file.header;
  const keep = [h.timeControlBase, h.timeControlExtra, h.startDate, h.endDate, h.federation, names.title, names.shortTitle];
  keep.push(...file.entries.flatMap((e) => [e.federation, e.category]));
  const tokens = [...new Set([...sensitiveTokens([file]), ...residueTokens(src, file, keep)])];

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, outName), out);
  const expFile = path.join(outputDir, "expectations.json");
  const expectations: Record<string, unknown> = fs.existsSync(expFile) ? JSON.parse(fs.readFileSync(expFile, "utf8")) : {};
  const exp = buildSwtTeamExpectation(out);
  expectations[outName] = exp;
  fs.writeFileSync(expFile, JSON.stringify(expectations, null, 2) + "\n");
  console.log(
    `${outName}: ${exp.players} players, ${exp.teams} teams, ${exp.boardCount} boards, ${exp.roundsPaired}/${exp.rounds} rounds, ` +
      `${exp.type}, ${exp.status}, warnings ${exp.warningCodes.join(", ")}`,
  );

  const hits = privacyHits(outputDir, tokens);
  console.log(`privacy check: ${tokens.length} sensitive tokens, ${hits} hits in ${outputDir}`);
  if (hits > 0) throw new Error("privacy check failed: real names, ids or residue text in the output");
}

// ------------------------------------------------------------- templates

/** The individual file whose header becomes the template: the Swiss file closest to the Swiss majority (13 deviating bytes, all timestamps, dates and window geometry). */
export const TEMPLATE_INDIVIDUAL_SOURCE = "20260614_WJPT_U12_Altbach.SWT";

/** A printable run (>= 3 cp1252 characters) a template may keep, with the reason. */
export interface TemplateAllowance {
  template: keyof SwtTemplateBytes;
  at: number;
  /** The exact text, or `null` for binary values that merely look printable (timestamps). */
  text: string | null;
  width?: number;
  reason: string;
}

/** The printable runs the templates keep. Anything else fails `--templates`. */
export const TEMPLATE_ALLOWLIST: TemplateAllowance[] = [
  ...(["individualHeader", "teamHeader"] as const).flatMap((template) =>
    [184, 315, 446].map((at) => ({ template, at, text: "Arial", reason: "font name of a print header line" })),
  ),
  ...[11347, 11352, 11357, 11362, 11367].map((at, i) => ({
    template: "individualHeader" as const,
    at,
    text: ["2200", "2000", "1800", "1600", "1000"][i],
    reason: "rating-class limits",
  })),
  { template: "teamRecord", at: 128, text: " ".repeat(10), reason: "blank padding of the birth slot of a team record" },
  { template: "teamRecord", at: 183, text: " ".repeat(18), reason: "blank padding of the attribute slot of a team record" },
  { template: "individualHeader", at: 12228, text: null, width: 40, reason: "binary doubles (TDateTime timestamps)" },
  { template: "teamHeader", at: 12218, text: null, width: 50, reason: "binary doubles (TDateTime timestamps)" },
];

/** The template bytes `--templates` derives (all of them sparse-encoded into `src/lib/export/swt-templates/data.ts`). */
export interface SwtTemplateBytes {
  individualHeader: Uint8Array;
  teamHeader: Uint8Array;
  individualRecord: Uint8Array;
  teamPlayerRecord: Uint8Array;
  teamRecord: Uint8Array;
}

export interface SwtTemplateSet extends SwtTemplateBytes {
  /** Header bytes every round-robin file holds and no Swiss file does (offset, value): 23 / 23 vs 0 / 5. */
  roundRobinPatch: [number, number][];
}

/** Empties a header in place: every text slot over its whole width, the counts and the derived fields. */
function emptyHeader(h: Uint8Array): void {
  for (const slot of [...Object.values(OFF.header), ...HEADER_UNREAD_TEXT]) h.fill(0, slot.at, slot.at + slot.width);
  h.fill(0, OFF.rounds, OFF.entries + 2);
  h[OFF.roundRobinFlag] = 0;
  h.fill(0, OFF.boardsPerTeam, OFF.boardsPerTeam + 2);
  h.fill(0, HEADER_DERIVED.activePlayers, HEADER_DERIVED.teamsAgain + 2);
  h.fill(0, HEADER_DERIVED.pairingsPerRound, HEADER_DERIVED.pairingsPerRoundEnd);
}

/** The record text slots and caches a template leaves to the exporter. */
const RECORD_SLOTS: TextSlot[] = [
  ...(Object.keys(RECORD_WIDTH) as (keyof typeof RECORD_WIDTH)[]).map((k) => ({ at: OFF.record[k], width: RECORD_WIDTH[k] })),
  { at: RECORD_MEMBER_NUMBER_COPY, width: RECORD_WIDTH.memberNumber },
  ...RECORD_DERIVED_BYTES,
];

/** Per offset: the byte every record holds, else 0 — with the text slots emptied first. */
function consensusRecord(records: Uint8Array[], slots: TextSlot[]): Uint8Array {
  const out = new Uint8Array(RECORD_SIZE);
  for (let o = 0; o < RECORD_SIZE; o++) {
    if (slots.some((s) => o >= s.at && o < s.at + s.width)) continue;
    const v = records[0][o];
    if (records.every((r) => r[o] === v)) out[o] = v;
  }
  return out;
}

/** Every run of >= 3 printable cp1252 characters (offset, text). */
export function printableRuns(bytes: Uint8Array): { at: number; text: string }[] {
  const printable = (b: number) => (b >= 0x20 && b < 0x7f) || b >= 0xa0;
  const out: { at: number; text: string }[] = [];
  for (let i = 0; i < bytes.length; ) {
    let j = i;
    while (j < bytes.length && printable(bytes[j])) j++;
    if (j - i >= 3) out.push({ at: i, text: cp1252.decode(bytes.subarray(i, j)) });
    i = Math.max(j, i + 1);
  }
  return out;
}

/** The runs of a template the allowlist does not cover. */
export function unallowedRuns(template: keyof SwtTemplateBytes, bytes: Uint8Array): { at: number; text: string }[] {
  return printableRuns(bytes).filter(
    (run) =>
      !TEMPLATE_ALLOWLIST.some(
        (a) =>
          a.template === template &&
          (a.text === null
            ? run.at >= a.at && run.at + run.text.length <= a.at + (a.width ?? 0)
            : run.at === a.at && run.text === a.text),
      ),
  );
}

function recordsOf(bytes: Uint8Array, file: SwtFile): Uint8Array[] {
  const start = recordsStartOf(file);
  return file.entries.map((_, i) => bytes.subarray(start + i * RECORD_SIZE, start + (i + 1) * RECORD_SIZE));
}

/**
 * The templates of `--templates`: the individual header from
 * `TEMPLATE_INDIVIDUAL_SOURCE`, the team header from the team file (both
 * emptied, `emptyHeader`), the round-robin patch (bytes constant within the
 * round-robin files and within the Swiss files, different between them) and
 * one consensus record per kind (`consensusRecord`).
 */
export function buildTemplates(individual: { name: string; bytes: Uint8Array }[], team: Uint8Array): SwtTemplateSet {
  const decoded = individual.map((x) => ({ ...x, file: decodeSwt(x.bytes) }));
  const source = decoded.find((x) => x.name === TEMPLATE_INDIVIDUAL_SOURCE) ?? decoded.find((x) => !x.file.roundRobin);
  if (!source || source.file.roundRobin) throw new Error("no Swiss source file for the individual header template");
  const individualHeader = source.bytes.slice(0, HEADER_SIZE);
  emptyHeader(individualHeader);
  const emptied = decoded.map((x) => {
    const h = x.bytes.slice(0, HEADER_SIZE);
    emptyHeader(h);
    return { rr: x.file.roundRobin, h };
  });
  const roundRobinPatch: [number, number][] = [];
  const swiss = emptied.filter((x) => !x.rr);
  const rr = emptied.filter((x) => x.rr);
  if (rr.length > 0) {
    for (let o = 0; o < HEADER_SIZE; o++) {
      const b = rr[0].h[o];
      if (HEADER_UI_STATE.some((u) => o >= u.at && o < u.at + u.width)) continue;
      // A value every round-robin file holds and no Swiss file does (the Swiss files need not agree among themselves).
      if (rr.every((x) => x.h[o] === b) && swiss.every((x) => x.h[o] !== b)) roundRobinPatch.push([o, b]);
    }
  }
  const teamFile = decodeSwt(team);
  if (teamFile.kind !== "team") throw new Error("the team source is not a team file");
  const teamHeader = team.slice(0, HEADER_SIZE);
  emptyHeader(teamHeader);

  const players = decoded.flatMap((x) => recordsOf(x.bytes, x.file).filter((_, i) => !isByeDummy(x.file.entries[i])));
  const teamPlayers = recordsOf(team, teamFile);
  const teamRecordsStart = recordsStartOf(teamFile) + teamFile.entries.length * RECORD_SIZE;
  const teamRecords = teamFile.teams.map((_, i) =>
    team.subarray(teamRecordsStart + i * RECORD_SIZE, teamRecordsStart + (i + 1) * RECORD_SIZE),
  );
  return {
    individualHeader,
    teamHeader,
    roundRobinPatch,
    individualRecord: consensusRecord(players, RECORD_SLOTS),
    teamPlayerRecord: consensusRecord(teamPlayers, RECORD_SLOTS),
    teamRecord: consensusRecord(teamRecords, [{ at: OFF.teamRecord.name, width: TEAM_NAME_WIDTH }, ...RECORD_DERIVED_BYTES]),
  };
}

/** `[offset, hex]` runs of the non-zero bytes (zero gaps shorter than 8 bytes stay inside a run). */
export function sparseRuns(bytes: Uint8Array): [number, string][] {
  const runs: [number, string][] = [];
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] === 0) {
      i++;
      continue;
    }
    let end = i + 1;
    let zeros = 0;
    for (let j = i + 1; j < bytes.length; j++) {
      if (bytes[j] === 0) {
        if (++zeros >= 8) break;
      } else {
        zeros = 0;
        end = j + 1;
      }
    }
    runs.push([i, Buffer.from(bytes.subarray(i, end)).toString("hex")]);
    i = end;
  }
  return runs;
}

/** The generated TS module of the templates (no `node:fs` at runtime). */
function templatesModule(t: SwtTemplateSet): string {
  const sparse = (b: Uint8Array) =>
    `{ size: ${b.length}, runs: [\n${sparseRuns(b)
      .map(([at, hex]) => `    [${at}, "${hex}"],`)
      .join("\n")}\n  ] }`;
  return [
    "// Generated by `npx tsx scripts/decode-swt.ts --templates <individual-dir> <team-file> src/lib/export/swt-templates`.",
    "// Do not edit by hand: see README.md (source files, emptying rule, allowlist).",
    'import type { SparseBytes } from "./sparse";',
    "",
    `export const INDIVIDUAL_HEADER: SparseBytes = ${sparse(t.individualHeader)};`,
    "",
    `export const TEAM_HEADER: SparseBytes = ${sparse(t.teamHeader)};`,
    "",
    "/** Header bytes of every round-robin file that no Swiss file has (offset, value). */",
    `export const ROUND_ROBIN_PATCH: readonly (readonly [number, number])[] = [\n${t.roundRobinPatch
      .map(([o, v]) => `  [${o}, ${v}],`)
      .join("\n")}\n];`,
    "",
    `export const INDIVIDUAL_RECORD: SparseBytes = ${sparse(t.individualRecord)};`,
    "",
    `export const TEAM_PLAYER_RECORD: SparseBytes = ${sparse(t.teamPlayerRecord)};`,
    "",
    `export const TEAM_RECORD: SparseBytes = ${sparse(t.teamRecord)};`,
    "",
  ].join("\n");
}

/**
 * `--templates`: the templates of `src/lib/export/swt-templates/` from the
 * 28 individual files of `inputDir` and the team file. Lists every
 * printable run left in a template and fails unless the allowlist covers
 * it; then runs the privacy search of `--scrub` over the template bytes.
 */
function templatesMain(inputDir: string, teamFile: string, outputDir: string): void {
  const individual = fs
    .readdirSync(inputDir)
    .filter((f) => /\.swt$/i.test(f))
    .sort()
    .map((name) => ({ name, bytes: new Uint8Array(fs.readFileSync(path.join(inputDir, name))) }));
  const team = new Uint8Array(fs.readFileSync(teamFile));
  const t = buildTemplates(individual, team);
  const keys: (keyof SwtTemplateBytes)[] = ["individualHeader", "teamHeader", "individualRecord", "teamPlayerRecord", "teamRecord"];
  let bad = 0;
  for (const key of keys) {
    const runs = printableRuns(t[key]);
    const unallowed = unallowedRuns(key, t[key]);
    console.log(`${key}: ${runs.length} printable runs, ${unallowed.length} not on the allowlist`);
    for (const run of unallowed) console.log(`  @${run.at} (${run.text.length} chars)`);
    bad += unallowed.length;
  }
  if (bad > 0) throw new Error(`${bad} printable run(s) left in the templates are not on the allowlist`);

  const files = [...individual.map((x) => decodeSwt(x.bytes)), decodeSwt(team)];
  const keep = files.flatMap((f) => [f.header.timeControlBase, f.header.timeControlExtra, f.header.federation]);
  // Residue words of the sources, without the binary ranges the allowlist
  // keeps (a timestamp's bytes may spell a "word"; it is no residue text).
  const binary = TEMPLATE_ALLOWLIST.filter((a) => a.text === null);
  const residues = [...individual.map((x) => x.bytes), team].flatMap((bytes) => {
    const src = bytes.slice();
    for (const a of binary) src.fill(0, a.at, a.at + (a.width ?? 0));
    return residueTokens(src, decodeSwt(src), keep);
  });
  const allowedWords = new Set(TEMPLATE_ALLOWLIST.flatMap((a) => (a.text ? [a.text.toLowerCase()] : [])));
  const tokens = [...new Set([...sensitiveTokens(files), ...residues])].filter((tok) => !allowedWords.has(tok.toLowerCase()));
  const hits = textPrivacyHits(keys.map((k) => cp1252.decode(t[k])), tokens);
  console.log(`privacy check: ${tokens.length} sensitive tokens, ${hits} hits in the templates`);
  if (hits > 0) throw new Error("privacy check failed: real names, ids or residue text in the templates");

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "data.ts"), templatesModule(t));
  console.log(`round-robin patch: ${t.roundRobinPatch.length} bytes; written ${path.join(outputDir, "data.ts")}`);
}

// ------------------------------------------------------------------ CLI

const DATE = "2026-06-14";

const SWISS_SOURCES: { id: AltbachTournamentId; name: string; file: string }[] = [
  { id: "wjpt-u08", name: "WJPT Altbach U08", file: "20260614_WJPT_U08_Altbach.SWT" },
  { id: "wjpt-u10", name: "WJPT Altbach U10", file: "20260614_WJPT_U10_Altbach.SWT" },
  { id: "wjpt-u12", name: "WJPT Altbach U12", file: "20260614_WJPT_U12_Altbach.SWT" },
  { id: "ssgt-kl1-2", name: "SSGT Altbach Kl. 1-2", file: "20260614_SSGT_Kl1-2_Altbach.SWT" },
  { id: "ssgt-kl3-7", name: "SSGT Altbach Kl. 3-7", file: "20260614_SSGT_Kl3-7_Altbach.SWT" },
];

/** WAM group files: "WAM-Altbach-2026-Gr7.SWT", also "…-Gr13 2.SWT" (a re-save of group 13). */
export function wamGroupNumber(fileName: string): number | null {
  const m = /^WAM-Altbach-2026-Gr(\d+)(?: \d+)?\.SWT$/i.exec(fileName);
  return m ? parseInt(m[1], 10) : null;
}

/** WAM group files of a directory, by group number; fails on two files for one group. */
function wamFilesOf(inputDir: string): { f: string; g: number }[] {
  const wamFiles = fs
    .readdirSync(inputDir)
    .map((f) => ({ f, g: wamGroupNumber(f) }))
    .filter((x): x is { f: string; g: number } => x.g !== null)
    .sort((a, b) => a.g - b.g);
  const groups = new Set(wamFiles.map((x) => x.g));
  if (groups.size !== wamFiles.length) throw new Error("two WAM files for one group");
  return wamFiles;
}

function main(inputDir: string, outputDir: string): void {
  const read = (f: string) => decodeSwt(fs.readFileSync(path.join(inputDir, f)));
  const pseudo = new Pseudonymizer();
  const all: SwtFile[] = [];

  const wamSources = wamFilesOf(inputDir).map((x) => ({ file: read(x.f), groupNumber: x.g }));
  all.push(...wamSources.map((s) => s.file));

  const tournaments: AltbachTournament[] = [
    buildTournament({ id: "wam", name: "WAM Altbach 2026", date: DATE }, wamSources, pseudo),
  ];
  for (const s of SWISS_SOURCES) {
    const file = read(s.file);
    all.push(file);
    tournaments.push(buildTournament({ id: s.id, name: s.name, date: DATE }, [{ file }], pseudo));
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const expectations: Partial<AltbachExpectations> = {};
  for (const t of tournaments) {
    const exp = buildExpectation(t);
    checkConsistency(t, exp);
    expectations[t.id] = exp;
    fs.writeFileSync(path.join(outputDir, `${t.id}.json`), JSON.stringify(t, null, 2) + "\n");
    const byes = Object.values(exp.byesPerRound).reduce((a, b) => a + b.length, 0);
    console.log(
      `${t.id}: ${exp.playerCount} players (${exp.activeAtEnd} at the end)` +
        (exp.groupCount ? ` in ${exp.groupCount} groups of ${exp.groupSize}` : "") +
        `, ${exp.roundCount} rounds, ${exp.games} games, ${byes} byes, ` +
        `${exp.forfeits.length} forfeits, ${exp.withdrawals.length} withdrawals, ${exp.totalPoints} points`,
    );
  }
  const byPerson = new Map<string, { key: string; tournaments: AltbachTournamentId[] }>();
  for (const t of tournaments) {
    for (const p of t.players) {
      const e = byPerson.get(p.personKey) ?? { key: p.key, tournaments: [] };
      e.tournaments.push(t.id);
      byPerson.set(p.personKey, e);
    }
  }
  expectations.sharedPersons = [...byPerson]
    .filter(([, v]) => v.tournaments.length > 1)
    .map(([personKey, v]) => ({ personKey, ...v }));
  console.log(`shared persons: ${JSON.stringify(expectations.sharedPersons)}`);
  fs.writeFileSync(path.join(outputDir, "expectations.json"), JSON.stringify(expectations, null, 2) + "\n");

  const tokens = sensitiveTokens(all);
  const hits = privacyHits(outputDir, tokens);
  console.log(`privacy check: ${tokens.length} sensitive tokens, ${hits} hits in ${outputDir}`);
  if (hits > 0) throw new Error("privacy check failed: real names or ids in the output");
}

/**
 * `--scrub`: pseudonymized `.SWT` binaries of the fixture subset and their
 * `expectations.json`. Every source goes through the pseudonymizer in the JSON
 * mode's order (WAM groups 1-23, then the Swiss files), so labels agree with
 * `e2e/fixtures/altbach-2026/`; only the subset is written.
 */
function scrubMain(inputDir: string, outputDir: string): void {
  const pseudo = new Pseudonymizer();
  const all: SwtFile[] = [];
  const residues = new Set<string>();
  const written: { out: string; bytes: Uint8Array; source: AltbachTournamentId; group?: number }[] = [];

  const scrubOne = (fileName: string, names: ScrubNames) => {
    const src = new Uint8Array(fs.readFileSync(path.join(inputDir, fileName)));
    const file = decodeSwt(src);
    all.push(file);
    const out = scrubSwt(src, file, pseudo, names);
    checkScrubbed(file, decodeSwt(out));
    const h = file.header;
    const keep = [h.timeControlBase, h.timeControlExtra, h.startDate, h.endDate, h.federation, names.title, names.shortTitle];
    keep.push(...file.entries.flatMap((e) => [e.federation, e.category]));
    for (const t of residueTokens(src, file, keep)) residues.add(t);
    return out;
  };

  for (const { f, g } of wamFilesOf(inputDir)) {
    const id = `wam-group-${String(g).padStart(2, "0")}`;
    const bytes = scrubOne(f, { title: `Fixture ${id}`, shortTitle: id });
    if (SCRUB_WAM_GROUPS.includes(g)) written.push({ out: `${id}.swt`, bytes, source: "wam", group: g });
  }
  for (const s of SWISS_SOURCES) {
    const target = SCRUB_SWISS.find((x) => x.source === s.id)!;
    const id = target.out.replace(/\.swt$/, "");
    const bytes = scrubOne(s.file, { title: `Fixture ${id}`, shortTitle: id });
    written.push({ out: target.out, bytes, source: s.id });
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const expectations: Record<string, SwtFixtureExpectation> = {};
  for (const w of written) {
    fs.writeFileSync(path.join(outputDir, w.out), w.bytes);
    const exp = buildSwtExpectation(w.bytes, w.source, w.group);
    expectations[w.out] = exp;
    console.log(
      `${w.out}: ${exp.players} players, ${exp.roundsPaired}/${exp.rounds} rounds, ${exp.type}, ${exp.status}, ` +
        `${exp.games} games, ${exp.forfeits.length} forfeits, ${exp.withdrawn.length} withdrawn`,
    );
  }
  fs.writeFileSync(path.join(outputDir, "expectations.json"), JSON.stringify(expectations, null, 2) + "\n");

  const tokens = [...new Set([...sensitiveTokens(all), ...residues])];
  const hits = privacyHits(outputDir, tokens);
  console.log(`privacy check: ${tokens.length} sensitive tokens, ${hits} hits in ${outputDir}`);
  if (hits > 0) throw new Error("privacy check failed: real names, ids or residue text in the output");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === "--templates") {
    const [inputDir, teamFile, outputDir] = args.slice(1);
    if (!inputDir || !teamFile || !outputDir) {
      console.error("usage: npx tsx scripts/decode-swt.ts --templates <individual-dir> <team-file.SWT> <output-dir>");
      process.exit(2);
    }
    templatesMain(inputDir, teamFile, outputDir);
    process.exit(0);
  }
  if (args[0] === "--scrub-team") {
    const [teamFile, outputDir, outName] = args.slice(1);
    if (!teamFile || !outputDir || !outName) {
      console.error("usage: npx tsx scripts/decode-swt.ts --scrub-team <team-file.SWT> <output-dir> <out-name.swt>");
      process.exit(2);
    }
    scrubTeamMain(teamFile, outputDir, outName);
    process.exit(0);
  }
  const scrub = args[0] === "--scrub";
  const [inputDir, outputDir] = scrub ? args.slice(1) : args;
  if (!inputDir || !outputDir) {
    console.error("usage: npx tsx scripts/decode-swt.ts [--scrub] <input-dir> <output-dir>");
    process.exit(2);
  }
  if (scrub) scrubMain(inputDir, outputDir);
  else main(inputDir, outputDir);
}
