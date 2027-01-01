/**
 * The planner of a SwissChess `.SWT` overwrite of a running tournament
 * (docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase A2): which
 * player and team of the file is which row here, what the upload changes,
 * what it refuses and what it asks the arbiter to confirm. Pure: no DB, no
 * translation. The route's preview and the write both call it (the write
 * plans again inside its locks, from the rows it then holds).
 *
 * Principles (the plan's "no headaches" rules):
 * - **Never guess.** A player of the file is a player here only when one key
 *   says so with certainty, strongest first: FIDE id → DSB person id (PKZ) →
 *   national id (ZPS-member) → name + birth date → name, when it is unique on
 *   both sides among the rows not yet matched. A key conflict on a stronger
 *   key (both rows carry it and it differs; for the name keys also a birth
 *   date that differs) means two people, whatever a weaker key says. A name
 *   several rows share is told apart by evidence that is certain, not
 *   guessed (`resolveSameName`): the other owned fields, the game history,
 *   or rows here so alike that pairing them in starting-rank order has no
 *   observable effect. Two rows of the file for one row here (or the
 *   reverse) that nothing tells apart refuse the upload
 *   (`SWT_OVERWRITE_AMBIGUOUS`) and name the rows.
 * - **The mirror follows the file.** A player here that the file does not
 *   have is removed, one the file has and this tournament does not is added;
 *   matched players keep their row (id, account link, claim code, e-mail,
 *   consent, check-in) and take the file's values of the fields the file owns
 *   (`OWNED_PLAYER_FIELDS`). Rounds, pairings and results are the file's.
 * - **Show before write.** The report names every change; `unchanged` is true
 *   only when nothing at all differs.
 */
import type { GameResult, Prisma, RoundStatus, TournamentStatus, TournamentType } from "@/generated/prisma/client";
import type { TeamImportInput } from "@/lib/ingest/team-import";
import type { TrfImportInput, TrfImportPlayer, TrfWarning } from "@/lib/trf/transform";
import { decideTournamentStatus } from "@/lib/tournament-status";
import { isRoundRobinSystem, isSwissSystem, isSystem, isTeamSystem } from "@/lib/tournament-types";

// ───────────────────────────────────────────────────────────── inputs

export type OverwriteIncoming =
  | { kind: "individual"; input: TrfImportInput }
  | { kind: "team"; input: TeamImportInput };

/** A player row here, as the planner reads it. `birthDate`: ISO "YYYY-MM-DD" or null. */
export interface CurrentPlayer {
  id: string;
  name: string;
  fideId: string | null;
  pkz: string | null;
  nationalId: string | null;
  birthDate: string | null;
  club: string | null;
  ratingNational: number;
  ratingInternational: number;
  federation: string | null;
  sex: string | null;
  startingRank: number;
  active: boolean;
  /** Links a removal would lose (`SWT_OVERWRITE_REMOVES_LINKED`). */
  linked: { user: boolean; registration: boolean; checkIn: boolean };
  /**
   * The row holds data of its own the file does not own (`hasOwnPlayerData`:
   * a remark, an e-mail, a claim code, forbidden pairs, …). Only the boolean:
   * the values themselves (the staff remark) never reach the planner.
   */
  ownData: boolean;
}

export interface CurrentTeam {
  id: string;
  name: string;
  shortName: string | null;
  startingRank: number;
  /** Player ids in board (roster) order. */
  memberIds: string[];
}

export interface CurrentPairing {
  board: number;
  white: string;
  black: string | null;
  result: GameResult;
}

export interface CurrentBoard {
  board: number;
  white: string;
  black: string | null;
  result: GameResult;
  whiteIsHome: boolean | null;
}

export interface CurrentMatch {
  home: string;
  away: string | null;
  boards: CurrentBoard[];
}

export interface CurrentRound {
  roundNumber: number;
  status: RoundStatus;
  /** Individual tournaments: by board. */
  pairings: CurrentPairing[];
  /** Team tournaments: in match order. */
  matches: CurrentMatch[];
}

export interface OverwriteCurrent {
  tournament: {
    type: TournamentType;
    status: TournamentStatus;
    rounds: number;
    boardCount: number | null;
    externalSource: string | null;
    /** The tournament's stages: their count, and whether the one stage pairs as the type says. */
    stages: { count: number; playoff: boolean; systemMatchesType: boolean };
  };
  players: CurrentPlayer[];
  teams: CurrentTeam[];
  rounds: CurrentRound[];
  /**
   * Team leagues (final review M4): what the rounds of a team tournament hold
   * beyond the file — the update deletes every round. Absent: none / an
   * individual tournament.
   */
  league?: CurrentLeagueData;
}

/** League data an update would delete or carry (final review M4; counts only). */
export interface CurrentLeagueData {
  /** Matches with an own date, venue, host club or remark (carried where the same two teams meet in the same round). */
  matchFacts: number;
  /** Submitted lineups (deleted). */
  lineups: number;
  /** Match reports past OPEN: entered, confirmed, disputed, approved (deleted; the file's results stand). */
  reports: number;
  /** Postponement requests (deleted). */
  postponements: number;
  /** Teams with a club link or officials: removed with their team when the file drops it. */
  linkedTeamIds: string[];
}

// ───────────────────────────────────────────────────────────── outputs

/** The Player columns the file owns: an overwrite writes these (and only these) of a matched player. */
export const OWNED_PLAYER_FIELDS = [
  "name",
  "ratingNational",
  "ratingInternational",
  "club",
  "fideId",
  "pkz",
  "nationalId",
  "federation",
  "sex",
  "birthDate",
  "startingRank",
  "active",
] as const;
export type OwnedPlayerField = (typeof OWNED_PLAYER_FIELDS)[number];

/** Player columns that carry no data of a person: ids, timestamps, the rating-at-start snapshots. */
type TechnicalPlayerColumn =
  | "id"
  | "tournamentId"
  | "createdAt"
  | "updatedAt"
  | "ratingNationalAtStart"
  | "ratingInternationalAtStart";

/**
 * Every other Player column, with its schema default: data a row holds that
 * the file does not own (`hasOwnPlayerData`). `userId` is `linked.user`.
 * Checked against Prisma's columns: a new Player column fails to compile
 * until it is classified here, in `OWNED_PLAYER_FIELDS` or as technical.
 */
export const OWN_DATA_COLUMN_DEFAULTS = {
  email: null,
  title: null,
  clubNumber: null,
  klassenstufe: null,
  publicRemark: null,
  staffRemark: null,
  dwzIndex: null,
  kFactor: null,
  group: null,
  type: null,
  boardNumberPair: null,
  rankCorrection: null,
  pointsAdd: null,
  koBracket: null,
  subgroupId: null,
  registeredBy: null,
  preferredLocale: "de",
  profileConsent: "NONE",
  claimCode: null,
  entryFeeStatus: "UNPAID",
  feeAmount: null,
  feeTier: null,
  feeMethod: null,
  feePaidAt: null,
  withdrawnAt: null,
  withdrawnReason: null,
  acceptedRulesVersion: null,
  acceptedPrivacyVersion: null,
  photoConsent: false,
  firstPortalVisitAt: null,
  // Team leagues, Phase 4: the squad entry a league player was materialised from.
  squadEntryId: null,
  // Set by the director for the WAM draw, not in a file.
  wamRatingBoost: 0,
} as const satisfies Record<
  Exclude<keyof typeof Prisma.PlayerScalarFieldEnum, OwnedPlayerField | TechnicalPlayerColumn | "userId">,
  string | number | boolean | null
>;
export type OwnDataColumn = keyof typeof OWN_DATA_COLUMN_DEFAULTS;

/**
 * The Player relations, classified: `own` = child rows of a person's own
 * (counted, `hasOwnPlayerData`); `linked` = `CurrentPlayer.linked`; `file` =
 * rows the overwrite deletes and writes again from the file (games, rosters,
 * stage slots); `column` = the relation of an own-data column (`subgroup`:
 * `subgroupId`); `parent` = the tournament. A new relation fails to compile
 * until it is classified.
 */
const PLAYER_RELATIONS = {
  tournament: "parent",
  user: "linked",
  registration: "linked",
  checkIn: "linked",
  subgroup: "column",
  teamMember: "file",
  whitePairings: "file",
  blackPairings: "file",
  whiteBoardPairings: "file",
  blackBoardPairings: "file",
  stageSlots: "file",
  armageddonBids: "file",
  playerReports: "file",
  excludedRounds: "own",
  forbiddenAs1: "own",
  forbiddenAs2: "own",
  highlights: "own",
  raisedDisputes: "own",
  magicLinkTokens: "own",
  uploadedImages: "own",
  // Web push follows of the row: paired by order they would notify the followers about the wrong namesake.
  pushFollows: "own",
} as const satisfies Record<Exclude<keyof Prisma.PlayerInclude, "_count">, "parent" | "linked" | "column" | "file" | "own">;

type OwnDataRelation = {
  [K in keyof typeof PLAYER_RELATIONS]: (typeof PLAYER_RELATIONS)[K] extends "own" ? K : never;
}[keyof typeof PLAYER_RELATIONS];

/** The relations whose rows count as a person's own data (`_count` of the loader). */
export const OWN_DATA_RELATIONS = (Object.keys(PLAYER_RELATIONS) as (keyof typeof PLAYER_RELATIONS)[]).filter(
  (k): k is OwnDataRelation => PLAYER_RELATIONS[k] === "own",
);

/** A player row as the loader reads it for `hasOwnPlayerData`. */
export type OwnDataRow = { [K in OwnDataColumn]: unknown } & { _count: Record<OwnDataRelation, number> };

function atDefault(value: unknown, fallback: string | number | boolean | null): boolean {
  if (fallback !== null) return value === fallback;
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

/**
 * The row holds data the file does not own: a column of
 * `OWN_DATA_COLUMN_DEFAULTS` off its default, or a child row of
 * `OWN_DATA_RELATIONS`.
 */
export function hasOwnPlayerData(row: OwnDataRow): boolean {
  const columns = Object.keys(OWN_DATA_COLUMN_DEFAULTS) as OwnDataColumn[];
  return (
    columns.some((c) => !atDefault(row[c], OWN_DATA_COLUMN_DEFAULTS[c])) ||
    OWN_DATA_RELATIONS.some((r) => (row._count[r] ?? 0) > 0)
  );
}

export type OwnedValue = string | number | boolean | null;
export type OwnedPlayerValues = Record<OwnedPlayerField, OwnedValue>;

export interface FieldChange {
  field: OwnedPlayerField;
  from: OwnedValue;
  to: OwnedValue;
}

/**
 * How a player of the file was recognised here. The ids, name + birth date,
 * a unique name; for a name several rows share (`resolveSameName`):
 * `nameFields` (club, ratings, sex and federation agree with one row only),
 * `nameGames` (the same games), `nameOrder` (rows here interchangeable,
 * paired in starting-rank order); `games`: another name, the same games — one
 * player renamed (`matchRenamesByGames`).
 */
export type MatchKey =
  | "fideId"
  | "pkz"
  | "nationalId"
  | "nameBirth"
  | "name"
  | "nameFields"
  | "nameGames"
  | "nameOrder"
  | "games";

export interface KeptPlayer {
  id: string;
  pairingNumber: number;
  name: string;
  matchedBy: MatchKey;
  /** Empty when nothing changes. */
  changes: FieldChange[];
}

export interface AddedPlayer {
  pairingNumber: number;
  name: string;
}

export interface RemovedPlayer {
  id: string;
  name: string;
  startingRank: number;
  /** The links the removal loses. */
  linked: CurrentPlayer["linked"];
}

export interface PlayerName {
  id: string;
  name: string;
}

export interface PossibleRename {
  removed: PlayerName;
  added: AddedPlayer;
}

export interface TeamChange {
  id: string;
  /** The team's name in the file. */
  name: string;
  /** Present when the name changes. */
  renamedFrom?: string;
  startingRank?: { from: number; to: number };
  /** The member list (order included) changes. */
  membersChanged: boolean;
  matchedBy: "name" | "shortName" | "members";
}

export interface RoundChange {
  roundNumber: number;
  pairingsChanged: boolean;
  /** Games (individual) or boards (team) present on both sides whose result differs. */
  resultsChanged: number;
}

export interface OverwriteReport {
  kind: "individual" | "team";
  players: {
    kept: KeptPlayer[];
    added: AddedPlayer[];
    removed: RemovedPlayer[];
    withdrawn: PlayerName[];
    reinstated: PlayerName[];
    possibleRenames: PossibleRename[];
  };
  teams: {
    kept: TeamChange[];
    added: { startingRank: number; name: string }[];
    removed: { id: string; name: string }[];
  };
  rounds: {
    added: number[];
    removed: number[];
    changed: RoundChange[];
    /** Paired rounds in the file / here. */
    inFile: number;
    here: number;
  };
  plannedRounds: { from: number; to: number };
  status: { from: TournamentStatus; to: TournamentStatus };
  counts: {
    kept: number;
    keptChanged: number;
    added: number;
    removed: number;
    withdrawn: number;
    reinstated: number;
    roundsAdded: number;
    roundsRemoved: number;
    roundsChanged: number;
  };
  /** Nothing differs: the route writes nothing. */
  unchanged: boolean;
}

export type OverwriteParams = Record<string, string | number>;

/** Refusals: nothing can be written; the arbiter changes the file (or the tournament). */
export type OverwriteRefusalCode =
  | "SWT_OVERWRITE_AMBIGUOUS"
  | "SWT_OVERWRITE_KIND_MISMATCH"
  | "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT"
  | "SWT_OVERWRITE_EMPTY";

/** Confirmations: class i blocks, the arbiter may accept them. */
export type OverwriteConfirmationCode =
  | "SWT_OVERWRITE"
  | "SWT_OVERWRITE_OTHER_TOURNAMENT"
  | "SWT_OVERWRITE_FILE_BEHIND"
  | "SWT_OVERWRITE_REMOVES_LINKED"
  | "SWT_OVERWRITE_COMPLETED"
  | "SWT_OVERWRITE_LEAGUE_DATA";

/**
 * One refusal. `variant` selects the sentence of the explanation (ICU
 * `select`); `params` fill it. `rows` names the rows concerned as the file
 * and this tournament show them.
 */
export interface OverwriteRefusal {
  code: OverwriteRefusalCode;
  variant: string;
  params: OverwriteParams;
  rows?: { side: "file" | "here"; name: string; pairingNumber?: number; startingRank?: number }[];
}

export interface OverwriteConfirmation {
  code: OverwriteConfirmationCode;
  params: OverwriteParams;
}

/** What the sink writes. */
export interface OverwriteWritePlan {
  /** File pairing number → the id of the matched player here. */
  playerMap: Map<number, string>;
  /** File pairing number → its owned values (every player of the file). */
  values: Map<number, OwnedPlayerValues>;
  /** Matched players whose owned values change. */
  updates: { id: string; data: Partial<OwnedPlayerValues> }[];
  /** File pairing numbers to create. */
  creates: number[];
  removedPlayerIds: string[];
  /** File team starting rank → the id of the matched team here. */
  teamMap: Map<number, string>;
  teamUpdates: { id: string; name: string; startingRank: number }[];
  teamCreates: number[];
  removedTeamIds: string[];
  /** The tournament's planned rounds after the write (the file's). */
  rounds: number;
  /** The tournament status after the write (`decideTournamentStatus` on the file's rounds). */
  status: TournamentStatus;
}

export type OverwritePlan =
  | {
      ok: true;
      report: OverwriteReport;
      confirmations: OverwriteConfirmation[];
      warnings: TrfWarning[];
      write: OverwriteWritePlan;
    }
  | { ok: false; refusals: OverwriteRefusal[] };

/** The tournament types an `.SWT` overwrite supports (see `planSwtOverwrite`). */
export function overwriteSupportsType(type: TournamentType): boolean {
  return isSystem(type, "SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM");
}

// ───────────────────────────────────────────────────────────── normalisation

/** Trimmed id; "" for none, a run of zeros and "-" count as none. */
export function normId(v: string | null | undefined): string {
  const s = (v ?? "").trim();
  return /^[0\s-]*$/.test(s) ? "" : s;
}

/** Name for comparing: NFC, lowercase, single spaces, no space around a comma. */
export function normName(v: string | null | undefined): string {
  return (v ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ",")
    .toLowerCase();
}

/**
 * Two birth dates of one person? Equal, or one is a year only (stored as
 * 1 January, `parseBirth`) of the same year as the other. Absent on either
 * side: no conflict.
 */
export function birthCompatible(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return true;
  if (a === b) return true;
  const yearOnly = (d: string) => d.slice(5) === "01-01";
  return a.slice(0, 4) === b.slice(0, 4) && (yearOnly(a) || yearOnly(b));
}

/** The file's owned values of one player (what a fresh import would store). */
export function ownedValuesOf(p: TrfImportPlayer): OwnedPlayerValues {
  return {
    name: p.name,
    ratingNational: p.ratingNational ?? 0,
    ratingInternational: p.ratingInternational ?? 0,
    club: p.club || null,
    fideId: p.fideId || null,
    pkz: p.pkz || null,
    nationalId: p.nationalId || null,
    federation: p.federation || null,
    sex: p.sex || null,
    birthDate: p.birthDate || null,
    startingRank: p.startingRank,
    active: p.active ?? true,
  };
}

function ownedValuesHere(p: CurrentPlayer): OwnedPlayerValues {
  return {
    name: p.name,
    ratingNational: p.ratingNational,
    ratingInternational: p.ratingInternational,
    club: p.club || null,
    fideId: p.fideId || null,
    pkz: p.pkz || null,
    nationalId: p.nationalId || null,
    federation: p.federation || null,
    sex: p.sex || null,
    birthDate: p.birthDate || null,
    startingRank: p.startingRank,
    active: p.active,
  };
}

// ───────────────────────────────────────────────────────────── player matching

interface Side {
  key: number | string;
  name: string;
  fideId: string;
  pkz: string;
  nationalId: string;
  birth: string | null;
  pairingNumber?: number;
  startingRank?: number;
  /** The owned values (what the file would write / what this row holds). */
  owned: OwnedPlayerValues;
  /** Rows here: the row itself. */
  here?: CurrentPlayer;
}

const ID_KEYS = ["fideId", "pkz", "nationalId"] as const;
type IdKey = (typeof ID_KEYS)[number];

/** Both rows carry `key` and it differs. */
function idConflict(a: Side, b: Side, key: IdKey): boolean {
  return a[key] !== "" && b[key] !== "" && a[key] !== b[key];
}

function anyIdConflict(a: Side, b: Side, keys: readonly IdKey[]): boolean {
  return keys.some((k) => idConflict(a, b, k));
}

interface MatchOutcome {
  /** incoming pairing number → current id */
  pairs: Map<number, { id: string; by: MatchKey }>;
  refusals: OverwriteRefusal[];
}

const FIELD_FOR_KEY: Record<MatchKey, string> = {
  fideId: "fideId",
  pkz: "pkz",
  nationalId: "nationalId",
  nameBirth: "birthDate",
  name: "birthDate",
  nameFields: "birthDate",
  nameGames: "birthDate",
  nameOrder: "birthDate",
  games: "birthDate",
};

// ───────────────────────────────────────────────────────────── game history

/** One game of a round as the matching compares it: black null is a bye (or a board the team did not staff). */
interface HistoryGame<K> {
  white: K;
  black: K | null;
  result: GameResult;
}

/**
 * The games of every paired round, here (player ids) and in the file
 * (pairing numbers); a team round's games are its boards.
 */
export interface GameHistory {
  here: Map<number, HistoryGame<string>[]>;
  file: Map<number, HistoryGame<number>[]>;
}

const NO_HISTORY: GameHistory = { here: new Map(), file: new Map() };

export function gameHistory(current: OverwriteCurrent, incoming: OverwriteIncoming): GameHistory {
  const here = new Map<number, HistoryGame<string>[]>();
  for (const r of current.rounds) {
    here.set(
      r.roundNumber,
      incoming.kind === "individual"
        ? r.pairings.map((p) => ({ white: p.white, black: p.black, result: p.result }))
        : r.matches.flatMap((m) => m.boards.map((b) => ({ white: b.white, black: b.black, result: b.result }))),
    );
  }
  const file = new Map<number, HistoryGame<number>[]>();
  if (incoming.kind === "individual") {
    for (const r of incoming.input.rounds) {
      file.set(
        r.roundNumber,
        r.pairings.map((p) => ({ white: p.whitePairingNumber, black: p.blackPairingNumber, result: p.result })),
      );
    }
  } else {
    for (const r of incoming.input.rounds) {
      file.set(
        r.roundNumber,
        r.matches.flatMap((m) => m.boards.map((b) => ({ white: b.whitePairingNumber, black: b.blackPairingNumber, result: b.result }))),
      );
    }
  }
  return { here, file };
}

/**
 * The row here (`id`) and the row of the file (`pairingNumber`) played the
 * same games: in every round both sides have, the same colour, the same
 * opponent (compared through the rows already matched, `playerMap`) and the
 * same result — a result entered since (here not yet played, the file has
 * one) counts as the same game: the seat is the same. At least one game
 * against a recognised opponent. SwissChess renaming an entry (a tandem's
 * pair name, a corrected name) looks like this, and so does one of two
 * same-named players.
 */
export function sameGames(history: GameHistory, playerMap: ReadonlyMap<number, string>, id: string, pairingNumber: number): boolean {
  let games = 0;
  for (const [roundNumber, hereGames] of history.here) {
    const fileGames = history.file.get(roundNumber);
    if (!fileGames) continue;
    const here = hereGames.find((g) => g.white === id || g.black === id);
    const file = fileGames.find((g) => g.white === pairingNumber || g.black === pairingNumber);
    if (!here && !file) continue;
    if (!here || !file) return false;
    if (here.result !== file.result && here.result !== "NOT_PLAYED") return false;
    const hereWhite = here.white === id;
    const fileWhite = file.white === pairingNumber;
    if (hereWhite !== fileWhite) return false;
    const hereOpp = hereWhite ? here.black : here.white;
    const fileOppPn = fileWhite ? file.black : file.white;
    const fileOpp = fileOppPn === null ? null : (playerMap.get(fileOppPn) ?? `file:${fileOppPn}`);
    if (hereOpp !== fileOpp) return false;
    if (hereOpp !== null) games++;
  }
  return games > 0;
}

/**
 * Nothing in the games says the row here (`id`) and the row of the file
 * (`pairingNumber`) are two people: in every round both sides have, both
 * have an entry or neither, with the same colour and result (a result
 * entered since counts as the same) and a bye on both sides or a game on
 * both; an opponent already matched must be the same, an opponent not yet
 * matched must be open on the other side too. At least one entry (game or
 * bye). Weaker than `sameGames` (the opponent may still be unknown): used
 * only for rows of one name, where it rules the other rows out.
 */
function gamesCompatible(
  history: GameHistory,
  playerMap: ReadonlyMap<number, string>,
  matchedHere: ReadonlySet<string>,
  id: string,
  pairingNumber: number,
): boolean {
  let entries = 0;
  for (const [roundNumber, hereGames] of history.here) {
    const fileGames = history.file.get(roundNumber);
    if (!fileGames) continue;
    const here = hereGames.find((g) => g.white === id || g.black === id);
    const file = fileGames.find((g) => g.white === pairingNumber || g.black === pairingNumber);
    if (!here && !file) continue;
    if (!here || !file) return false;
    if (here.result !== file.result && here.result !== "NOT_PLAYED") return false;
    const hereWhite = here.white === id;
    const fileWhite = file.white === pairingNumber;
    if (hereWhite !== fileWhite) return false;
    const hereOpp = hereWhite ? here.black : here.white;
    const fileOppPn = fileWhite ? file.black : file.white;
    if ((hereOpp === null) !== (fileOppPn === null)) return false;
    if (hereOpp !== null && fileOppPn !== null) {
      const fileOpp = playerMap.get(fileOppPn);
      if (fileOpp !== undefined ? fileOpp !== hereOpp : matchedHere.has(hereOpp)) return false;
    }
    entries++;
  }
  return entries > 0;
}

/** A row's games here as one string (rounds in order): equal for rows the games cannot tell apart. */
function hereGameSignature(history: GameHistory, id: string): string {
  return [...history.here]
    .sort((a, b) => a[0] - b[0])
    .map(([n, games]) => {
      const g = games.find((x) => x.white === id || x.black === id);
      if (!g) return `${n}:-`;
      const white = g.white === id;
      return `${n}:${white ? "w" : "b"}:${(white ? g.black : g.white) ?? "-"}:${g.result}`;
    })
    .join("|");
}

/**
 * Data a row here carries that the file does not own and that pairing two
 * interchangeable rows in starting-rank order could hand to the wrong person
 * (`resolveSameName`, step c): such a row is never paired by order. The
 * links, and every other column or child row the file does not own
 * (`ownData`, from `hasOwnPlayerData`: remarks, e-mail, claim code, fee,
 * consent, forbidden pairs, …).
 */
export function carriesAttachedData(p: CurrentPlayer): boolean {
  return p.linked.user || p.linked.registration || p.linked.checkIn || p.ownData;
}

/** The owned fields of evidence a (`resolveSameName`): besides the name, what tells two namesakes apart. */
const SECONDARY_FIELDS = ["club", "ratingNational", "ratingInternational", "sex", "federation"] as const;

function secondaryFieldsAgree(a: Side, b: Side): boolean {
  return SECONDARY_FIELDS.every((f) => {
    const x = a.owned[f];
    const y = b.owned[f];
    return typeof x === "string" && typeof y === "string" ? normName(x) === normName(y) : x === y;
  });
}

/** The owned values except the starting rank, for "identical rows". */
function ownedButRank(v: OwnedPlayerValues): string {
  return JSON.stringify(OWNED_PLAYER_FIELDS.filter((f) => f !== "startingRank").map((f) => v[f]));
}

function rowOf(s: Side, side: "file" | "here") {
  return side === "file"
    ? { side, name: s.name, pairingNumber: s.pairingNumber }
    : { side, name: s.name, startingRank: s.startingRank };
}

/**
 * One-to-one matching of the file's players onto the rows here, strongest key
 * first (module doc). Pure.
 */
export function matchPlayers(
  incoming: readonly TrfImportPlayer[],
  current: readonly CurrentPlayer[],
  history: GameHistory = NO_HISTORY,
): MatchOutcome {
  const inc: Side[] = incoming.map((p) => ({
    key: p.pairingNumber,
    name: p.name,
    fideId: normId(p.fideId),
    pkz: normId(p.pkz),
    nationalId: normId(p.nationalId),
    birth: p.birthDate || null,
    pairingNumber: p.pairingNumber,
    owned: ownedValuesOf(p),
  }));
  const cur: Side[] = current.map((p) => ({
    key: p.id,
    name: p.name,
    fideId: normId(p.fideId),
    pkz: normId(p.pkz),
    nationalId: normId(p.nationalId),
    birth: p.birthDate,
    startingRank: p.startingRank,
    owned: ownedValuesHere(p),
    here: p,
  }));
  const pairs = new Map<number, { id: string; by: MatchKey }>();
  const refusals: OverwriteRefusal[] = [];
  const matchedInc = new Set<number | string>();
  const matchedCur = new Set<number | string>();

  // An id twice on one side: the file (or this tournament) holds one person twice.
  for (const key of ID_KEYS) {
    for (const [side, rows] of [
      ["file", inc],
      ["here", cur],
    ] as const) {
      const byValue = new Map<string, Side[]>();
      for (const r of rows) {
        if (!r[key]) continue;
        byValue.set(r[key], [...(byValue.get(r[key]) ?? []), r]);
      }
      for (const [value, list] of byValue) {
        if (list.length < 2) continue;
        refusals.push({
          code: "SWT_OVERWRITE_AMBIGUOUS",
          variant: side === "file" ? "duplicateIdInFile" : "duplicateIdHere",
          params: { field: key, value, names: list.map((r) => r.name).join(" / ") },
          rows: list.map((r) => rowOf(r, side)),
        });
      }
    }
  }
  if (refusals.length > 0) return { pairs, refusals };

  /**
   * Accept the edges whose two ends have exactly one edge; an end with more
   * refuses (ambiguous). `edges`: incoming key → current keys.
   */
  const settle = (edges: Map<number, Side[]>, by: MatchKey, incByKey: Map<number, Side>) => {
    const curDegree = new Map<string | number, Side[]>();
    for (const [pn, cands] of edges) {
      for (const c of cands) curDegree.set(c.key, [...(curDegree.get(c.key) ?? []), incByKey.get(pn)!]);
    }
    for (const [pn, cands] of edges) {
      const i = incByKey.get(pn)!;
      if (cands.length === 1 && curDegree.get(cands[0].key)!.length === 1) {
        pairs.set(pn, { id: String(cands[0].key), by });
        matchedInc.add(pn);
        matchedCur.add(cands[0].key);
        continue;
      }
      if (cands.length > 1) {
        refusals.push({
          code: "SWT_OVERWRITE_AMBIGUOUS",
          variant: "oneFileRowManyHere",
          params: { name: i.name, field: FIELD_FOR_KEY[by], count: cands.length },
          rows: [rowOf(i, "file"), ...cands.map((c) => rowOf(c, "here"))],
        });
      }
    }
    for (const [ckey, incs] of curDegree) {
      if (incs.length < 2) continue;
      const c = cur.find((x) => x.key === ckey)!;
      refusals.push({
        code: "SWT_OVERWRITE_AMBIGUOUS",
        variant: "manyFileRowsOneHere",
        params: { name: c.name, field: FIELD_FOR_KEY[by], count: incs.length },
        rows: [...incs.map((i) => rowOf(i, "file")), rowOf(c, "here")],
      });
    }
  };

  const incByKey = new Map(inc.map((i) => [i.pairingNumber!, i]));
  const open = () => ({
    i: inc.filter((x) => !matchedInc.has(x.key)),
    c: cur.filter((x) => !matchedCur.has(x.key)),
  });

  // 1-3: the ids, each checked against the stronger ones.
  ID_KEYS.forEach((key, level) => {
    const stronger = ID_KEYS.slice(0, level);
    const { i, c } = open();
    const byValue = new Map<string, Side[]>();
    for (const x of c) if (x[key]) byValue.set(x[key], [...(byValue.get(x[key]) ?? []), x]);
    const edges = new Map<number, Side[]>();
    for (const x of i) {
      if (!x[key]) continue;
      const cands = (byValue.get(x[key]) ?? []).filter((y) => !anyIdConflict(x, y, stronger));
      if (cands.length > 0) edges.set(x.pairingNumber!, cands);
    }
    settle(edges, key, incByKey);
  });
  if (refusals.length > 0) return { pairs, refusals };

  // 4: name + birth date (exact), no id conflict.
  {
    const { i, c } = open();
    const edges = new Map<number, Side[]>();
    for (const x of i) {
      if (!x.birth || !normName(x.name)) continue;
      const cands = c.filter(
        (y) => y.birth === x.birth && normName(y.name) === normName(x.name) && !anyIdConflict(x, y, ID_KEYS),
      );
      if (cands.length > 0) edges.set(x.pairingNumber!, cands);
    }
    settle(edges, "nameBirth", incByKey);
  }
  if (refusals.length > 0) return { pairs, refusals };

  // 5: the name alone, among the rows still open: no id conflict, birth dates compatible.
  const nameCandidate = (x: Side, y: Side) =>
    normName(y.name) === normName(x.name) && !anyIdConflict(x, y, ID_KEYS) && birthCompatible(x.birth, y.birth);
  const accept = (x: Side, y: Side, by: MatchKey) => {
    pairs.set(x.pairingNumber!, { id: String(y.key), by });
    matchedInc.add(x.key);
    matchedCur.add(y.key);
  };
  {
    // A name once on each side: matched. A name several rows share: told
    // apart by certain evidence first (`resolveSameName`).
    const { i, c } = open();
    const groups = new Map<string, { inc: Side[]; cur: Side[] }>();
    for (const x of i) {
      const n = normName(x.name);
      if (!n) continue;
      if (!groups.has(n)) groups.set(n, { inc: [], cur: [] });
      groups.get(n)!.inc.push(x);
    }
    for (const y of c) groups.get(normName(y.name))?.cur.push(y);
    const shared: { inc: Side[]; cur: Side[] }[] = [];
    for (const g of groups.values()) {
      if (g.cur.length === 0) continue;
      if (g.inc.length === 1 && g.cur.length === 1) {
        if (nameCandidate(g.inc[0], g.cur[0])) accept(g.inc[0], g.cur[0], "name");
      } else shared.push(g);
    }
    resolveSameName(shared, {
      history,
      candidate: nameCandidate,
      isOpen: (s) => !(typeof s.key === "number" ? matchedInc : matchedCur).has(s.key),
      playerMap: () => new Map([...pairs].map(([pn, m]) => [pn, m.id])),
      accept,
    });
  }
  {
    // What is still open: a name left once on each side is matched, any other
    // row with several candidates refuses the upload.
    const { i, c } = open();
    const edges = new Map<number, Side[]>();
    for (const x of i) {
      if (!normName(x.name)) continue;
      const cands = c.filter((y) => nameCandidate(x, y));
      if (cands.length > 0) edges.set(x.pairingNumber!, cands);
    }
    settle(edges, "name", incByKey);
  }
  return { pairs, refusals };
}

/**
 * Tell apart the rows of names several rows share (`groups`: the open rows
 * of the file and here with one normalised name), with evidence that
 * identifies a row with certainty, never a guess. Each step accepts only an
 * assignment unique in both directions among the candidates (`candidate`:
 * no id conflict, birth dates compatible), and the steps run again while one
 * of them matches (a match makes an opponent recognised for the games):
 *
 * a. `nameFields` — club, national and international rating, sex and
 *    federation agree with one candidate only, and no candidate elsewhere
 *    played the same games (evidence pointing two ways is no evidence).
 * b. `nameGames` — the same games (`sameGames`) with one candidate only, and
 *    the fields do not point to another candidate alone. Then the same with
 *    the weaker `gamesCompatible` (an opponent not recognised yet, e.g. an
 *    entry renamed in the same upload): the games rule every other row of
 *    the name out, in both directions.
 * c. `nameOrder` — the rows here are interchangeable: as many as in the
 *    file, every row of the file a candidate of every row here, the rows
 *    here identical in every owned field but the starting rank and in their
 *    games, none carrying attached data (`carriesAttachedData`). Pairing them
 *    in starting-rank order then has no observable effect.
 *
 * What stays open goes to the refusal of the caller.
 */
function resolveSameName(
  groups: { inc: Side[]; cur: Side[] }[],
  ctx: {
    history: GameHistory;
    candidate: (x: Side, y: Side) => boolean;
    isOpen: (s: Side) => boolean;
    playerMap: () => Map<number, string>;
    accept: (x: Side, y: Side, by: MatchKey) => void;
  },
): void {
  const uniqueBothWays = (gi: Side[], gc: Side[], rel: (x: Side, y: Side) => boolean, x: Side): Side | null => {
    const ys = gc.filter((y) => rel(x, y));
    if (ys.length !== 1) return null;
    return gi.filter((x2) => rel(x2, ys[0])).length === 1 ? ys[0] : null;
  };
  const { history, candidate, isOpen, accept } = ctx;
  const step = (): boolean => {
    for (const g of groups) {
      const gi = g.inc.filter(isOpen);
      const gc = g.cur.filter(isOpen);
      if (gi.length === 0 || gc.length === 0) continue;
      const map = ctx.playerMap();
      const fields = (x: Side, y: Side) => candidate(x, y) && secondaryFieldsAgree(x, y);
      const games = (x: Side, y: Side) => candidate(x, y) && sameGames(history, map, String(y.key), x.pairingNumber!);
      if (gi.length === 1 && gc.length === 1) {
        // The last two rows of a name: matched by elimination below; named
        // after the evidence that holds for them too, the games first.
        const [x, y] = [gi[0], gc[0]];
        const matchedNow = new Set(map.values());
        if (games(x, y) || gamesCompatible(history, map, matchedNow, String(y.key), x.pairingNumber!)) accept(x, y, "nameGames");
        else if (fields(x, y)) accept(x, y, "nameFields");
        else continue;
        return true;
      }
      // a. the other owned fields
      for (const x of gi) {
        const ys = gc.filter((y) => fields(x, y));
        if (ys.length !== 1) continue;
        const y = ys[0];
        if (gi.filter((x2) => fields(x2, y)).length !== 1) continue;
        if (gc.some((y2) => y2 !== y && games(x, y2)) || gi.some((x2) => x2 !== x && games(x2, y))) continue;
        accept(x, y, "nameFields");
        return true;
      }
      // b. the game history: the same games, then games that rule the others out
      const matchedHere = new Set(map.values());
      const compatible = (x: Side, y: Side) =>
        candidate(x, y) && gamesCompatible(history, map, matchedHere, String(y.key), x.pairingNumber!);
      for (const rel of [games, compatible]) {
        for (const x of gi) {
          const y = uniqueBothWays(gi, gc, rel, x);
          if (!y) continue;
          const fx = gc.filter((y2) => fields(x, y2));
          const fy = gi.filter((x2) => fields(x2, y));
          if ((fx.length === 1 && fx[0] !== y) || (fy.length === 1 && fy[0] !== x)) continue;
          accept(x, y, "nameGames");
          return true;
        }
      }
    }
    // c. interchangeable rows here, paired in starting-rank order
    for (const g of groups) {
      const gi = g.inc.filter(isOpen);
      const gc = g.cur.filter(isOpen);
      if (gi.length < 2 || gi.length !== gc.length) continue;
      if (!gi.every((x) => gc.every((y) => candidate(x, y)))) continue;
      if (gc.some((y) => carriesAttachedData(y.here!))) continue;
      const owned = ownedButRank(gc[0].owned);
      const played = hereGameSignature(history, String(gc[0].key));
      if (!gc.every((y) => ownedButRank(y.owned) === owned && hereGameSignature(history, String(y.key)) === played)) continue;
      const files = [...gi].sort((a, b) => Number(a.owned.startingRank) - Number(b.owned.startingRank) || a.pairingNumber! - b.pairingNumber!);
      const heres = [...gc].sort((a, b) => a.startingRank! - b.startingRank!);
      files.forEach((x, k) => accept(x, heres[k], "nameOrder"));
      return true;
    }
    return false;
  };
  while (step()) {
    // again: a match may make an opponent recognised for the games of another group
  }
}

// ───────────────────────────────────────────────────────────── renames

/**
 * A row of the file and a row here that no key matched, with the same games
 * (`sameGames`: colour, opponent, result in every round both sides have, at
 * least one game against a recognised opponent), uniquely in both
 * directions, no id conflict and compatible birth dates: one player renamed
 * (a corrected name, a tandem's new pair name). Matched by `games` into
 * `pairs`, so the row keeps its id and takes the file's name. Runs again
 * while one matches (a renamed opponent's games compare then). Two rows
 * with those games on a side, or a similar name without shared games, stay
 * removed and added (`possibleRenames`).
 */
export function matchRenamesByGames(
  incoming: readonly TrfImportPlayer[],
  current: readonly CurrentPlayer[],
  history: GameHistory,
  pairs: Map<number, { id: string; by: MatchKey }>,
): void {
  const ids = (p: { fideId?: string | null; pkz?: string | null; nationalId?: string | null }) =>
    ID_KEYS.map((k) => normId(p[k]));
  const idConflictOf = (f: TrfImportPlayer, h: CurrentPlayer) => {
    const [a, b] = [ids(f), ids(h)];
    return a.some((v, i) => v !== "" && b[i] !== "" && v !== b[i]);
  };
  for (;;) {
    const map = new Map([...pairs].map(([pn, m]) => [pn, m.id]));
    const taken = new Set(map.values());
    const files = incoming.filter((p) => !pairs.has(p.pairingNumber));
    const heres = current.filter((p) => !taken.has(p.id));
    const fits = (f: TrfImportPlayer, h: CurrentPlayer) =>
      !idConflictOf(f, h) && birthCompatible(f.birthDate || null, h.birthDate) && sameGames(history, map, h.id, f.pairingNumber);
    const found = files.find((f) => {
      const hs = heres.filter((h) => fits(f, h));
      if (hs.length !== 1 || files.filter((f2) => fits(f2, hs[0])).length !== 1) return false;
      pairs.set(f.pairingNumber, { id: hs[0].id, by: "games" });
      return true;
    });
    if (!found) return;
  }
}

/** Levenshtein distance (small strings). */
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** Names that are probably one person spelled twice: a small edit distance, or the same words in another order. */
export function similarNames(a: string, b: string): boolean {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y || x === y) return false;
  const words = (s: string) => s.split(/[ ,]+/).filter(Boolean).sort().join(" ");
  if (words(x) === words(y)) return true;
  const d = distance(x, y);
  return d <= 2 || d <= Math.floor(Math.max(x.length, y.length) * 0.2);
}

// ───────────────────────────────────────────────────────────── round diff

const ENTERED = (r: GameResult) => r !== "NOT_PLAYED";

/** The planner's view of one round of the file, by player key (current id or "new:<pn>"). */
interface RoundView {
  roundNumber: number;
  /** Individual: "board|white|black" → result. Team: "match|board|white|black|whiteIsHome" → result plus "match|home|away" → "". */
  entries: Map<string, string>;
  /** Results entered (individual games / team boards with an opponent). */
  entered: number;
}

function individualView(r: CurrentRound): RoundView {
  const entries = new Map<string, string>();
  let entered = 0;
  for (const p of r.pairings) {
    entries.set(`${p.board}|${p.white}|${p.black ?? "-"}`, p.result);
    if (p.black !== null && ENTERED(p.result)) entered++;
  }
  return { roundNumber: r.roundNumber, entries, entered };
}

function teamView(r: CurrentRound): RoundView {
  const entries = new Map<string, string>();
  let entered = 0;
  r.matches.forEach((m, i) => {
    entries.set(`${i + 1}|${m.home}|${m.away ?? "-"}`, "");
    for (const b of m.boards) {
      entries.set(`${i + 1}|${b.board}|${b.white}|${b.black ?? "-"}|${b.whiteIsHome ?? "-"}`, b.result);
      if (b.black !== null && ENTERED(b.result)) entered++;
    }
  });
  return { roundNumber: r.roundNumber, entries, entered };
}

function compareRounds(here: RoundView, file: RoundView): RoundChange | null {
  let resultsChanged = 0;
  let pairingsChanged = here.entries.size !== file.entries.size;
  for (const [key, result] of file.entries) {
    const was = here.entries.get(key);
    if (was === undefined) pairingsChanged = true;
    else if (was !== result) resultsChanged++;
  }
  if (!pairingsChanged && resultsChanged === 0) return null;
  return { roundNumber: here.roundNumber, pairingsChanged, resultsChanged };
}

// ───────────────────────────────────────────────────────────── the plan

/** Changes of the owned fields, `from` here → `to` the file. */
function fieldChanges(here: OwnedPlayerValues, file: OwnedPlayerValues): FieldChange[] {
  return OWNED_PLAYER_FIELDS.filter((f) => here[f] !== file[f]).map((field) => ({
    field,
    from: here[field],
    to: file[field],
  }));
}

/** Refusals that depend on the tournament and the file's kind only (no matching). */
function shapeRefusals(current: OverwriteCurrent, incoming: OverwriteIncoming): OverwriteRefusal[] {
  const t = current.tournament;
  if (!overwriteSupportsType(t.type)) {
    return [{ code: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT", variant: "type", params: { type: t.type } }];
  }
  // A tournament a feed keeps in sync (TRF URL, Lichess, chess-results, …):
  // the next sync would overwrite the file's state, or the overwrite would
  // cut the feed's link. Never both sources at once.
  if (t.externalSource !== null && t.externalSource !== "MANUAL_UPLOAD") {
    return [{ code: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT", variant: "feed", params: { source: t.externalSource } }];
  }
  if (t.stages.count > 1 || t.stages.playoff) {
    return [{ code: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT", variant: "multiStage", params: { stages: t.stages.count } }];
  }
  if (t.stages.count === 1 && !t.stages.systemMatchesType) {
    return [{ code: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT", variant: "converted", params: { type: t.type } }];
  }
  const fileType = incoming.input.tournament.type;
  const teamHere = isTeamSystem(t.type);
  if (teamHere !== (incoming.kind === "team")) {
    return [
      {
        code: "SWT_OVERWRITE_KIND_MISMATCH",
        variant: teamHere ? "individualIntoTeam" : "teamIntoIndividual",
        params: { type: t.type, fileType },
      },
    ];
  }
  // Swiss vs round robin: refused, unless this tournament is already a mirror
  // (its type was chosen when it was created from the file, `typeOverride`).
  const swissHere = isSwissSystem(t.type);
  const swissFile = isSwissSystem(fileType);
  if (swissHere !== swissFile && t.externalSource !== "MANUAL_UPLOAD" && (isRoundRobinSystem(t.type) || isRoundRobinSystem(fileType))) {
    return [
      {
        code: "SWT_OVERWRITE_KIND_MISMATCH",
        variant: swissHere ? "roundRobinIntoSwiss" : "swissIntoRoundRobin",
        params: { type: t.type, fileType },
      },
    ];
  }
  if (incoming.kind === "team") {
    const fileBoards = incoming.input.tournament.boardCount ?? 0;
    if (t.boardCount !== null && fileBoards !== t.boardCount) {
      return [
        {
          code: "SWT_OVERWRITE_KIND_MISMATCH",
          variant: "boardCount",
          params: { here: t.boardCount, file: fileBoards },
        },
      ];
    }
  }
  if (incoming.input.players.length === 0 && current.players.length > 0) {
    return [{ code: "SWT_OVERWRITE_EMPTY", variant: "noPlayers", params: { here: current.players.length } }];
  }
  return [];
}

/** Team matching: name, then the short name here, then the members (a renamed team). */
function matchTeams(
  incoming: TeamImportInput,
  current: readonly CurrentTeam[],
  playerMap: Map<number, string>,
): { map: Map<number, { id: string; by: TeamChange["matchedBy"] }>; refusals: OverwriteRefusal[] } {
  const map = new Map<number, { id: string; by: TeamChange["matchedBy"] }>();
  const refusals: OverwriteRefusal[] = [];
  const used = new Set<string>();

  const fileNames = new Map<string, number>();
  for (const t of incoming.teams) fileNames.set(normName(t.name), (fileNames.get(normName(t.name)) ?? 0) + 1);
  for (const [name, count] of fileNames) {
    if (count < 2 || !name) continue;
    const list = incoming.teams.filter((t) => normName(t.name) === name);
    refusals.push({
      code: "SWT_OVERWRITE_AMBIGUOUS",
      variant: "duplicateTeamInFile",
      params: { name: list[0].name, count },
      rows: list.map((t) => ({ side: "file" as const, name: t.name, pairingNumber: t.startingRank })),
    });
  }
  const hereNames = new Map<string, number>();
  for (const t of current) hereNames.set(normName(t.name), (hereNames.get(normName(t.name)) ?? 0) + 1);
  for (const [name, count] of hereNames) {
    if (count < 2 || !name || !fileNames.has(name)) continue;
    const list = current.filter((t) => normName(t.name) === name);
    refusals.push({
      code: "SWT_OVERWRITE_AMBIGUOUS",
      variant: "duplicateTeamHere",
      params: { name: list[0].name, count },
      rows: list.map((t) => ({ side: "here" as const, name: t.name, startingRank: t.startingRank })),
    });
  }
  if (refusals.length > 0) return { map, refusals };

  const tryKey = (key: (t: CurrentTeam) => string, by: TeamChange["matchedBy"]) => {
    for (const t of incoming.teams) {
      if (map.has(t.startingRank)) continue;
      const n = normName(t.name);
      const cands = current.filter((c) => !used.has(c.id) && key(c) !== "" && key(c) === n);
      if (cands.length === 1) {
        map.set(t.startingRank, { id: cands[0].id, by });
        used.add(cands[0].id);
      }
    }
  };
  tryKey((c) => normName(c.name), "name");
  tryKey((c) => normName(c.shortName), "shortName");

  // Members: the team here holding most of the file team's (matched) players,
  // at least half of them, and the best for that team here too.
  const teamOfPlayer = new Map<string, string>();
  for (const c of current) for (const pid of c.memberIds) teamOfPlayer.set(pid, c.id);
  const overlap = (t: TeamImportInput["teams"][number]) => {
    const counts = new Map<string, number>();
    for (const pn of t.members) {
      const pid = playerMap.get(pn);
      const team = pid ? teamOfPlayer.get(pid) : undefined;
      if (team && !used.has(team)) counts.set(team, (counts.get(team) ?? 0) + 1);
    }
    return counts;
  };
  const best = new Map<number, { id: string; n: number }>();
  for (const t of incoming.teams) {
    if (map.has(t.startingRank)) continue;
    const counts = [...overlap(t)].sort((a, b) => b[1] - a[1]);
    if (counts.length === 0) continue;
    if (counts.length > 1 && counts[0][1] === counts[1][1]) continue;
    const [id, n] = counts[0];
    if (n * 2 >= Math.max(1, t.members.length)) best.set(t.startingRank, { id, n });
  }
  for (const [rank, b] of best) {
    const rivals = [...best].filter(([r, x]) => r !== rank && x.id === b.id);
    if (rivals.some(([, x]) => x.n >= b.n)) continue;
    map.set(rank, { id: b.id, by: "members" });
    used.add(b.id);
  }
  return { map, refusals };
}

/** Results entered in a round of the file (games with two players / team boards with two players). */
function enteredInFileRound(incoming: OverwriteIncoming, roundNumber: number): number {
  if (incoming.kind === "individual") {
    const r = incoming.input.rounds.find((x) => x.roundNumber === roundNumber);
    return r ? r.pairings.filter((p) => p.blackPairingNumber !== null && ENTERED(p.result)).length : 0;
  }
  const r = incoming.input.rounds.find((x) => x.roundNumber === roundNumber);
  return r
    ? r.matches.flatMap((m) => m.boards).filter((b) => b.blackPairingNumber !== null && ENTERED(b.result)).length
    : 0;
}

/**
 * Plan an overwrite of `current` with the file `incoming`. Refusals first
 * (unsupported tournament, another kind of file, an empty file, an ambiguous
 * mapping): `{ ok: false }`. Otherwise the report, the confirmations the
 * arbiter must accept (in the order they are asked) and the write plan.
 */
export function planSwtOverwrite(current: OverwriteCurrent, incoming: OverwriteIncoming): OverwritePlan {
  const shape = shapeRefusals(current, incoming);
  if (shape.length > 0) return { ok: false, refusals: shape };

  const input = incoming.input;
  const history = gameHistory(current, incoming);
  const matched = matchPlayers(input.players, current.players, history);
  if (matched.refusals.length > 0) return { ok: false, refusals: matched.refusals };
  const pairs = new Map(matched.pairs);
  matchRenamesByGames(input.players, current.players, history, pairs);
  const playerMap = new Map([...pairs].map(([pn, m]) => [pn, m.id]));

  let teamMatch: ReturnType<typeof matchTeams> | null = null;
  if (incoming.kind === "team") {
    teamMatch = matchTeams(incoming.input, current.teams, playerMap);
    if (teamMatch.refusals.length > 0) return { ok: false, refusals: teamMatch.refusals };
  }

  // ── players
  const hereById = new Map(current.players.map((p) => [p.id, p]));
  const values = new Map(input.players.map((p) => [p.pairingNumber, ownedValuesOf(p)]));
  const kept: KeptPlayer[] = [];
  const added: AddedPlayer[] = [];
  const withdrawn: PlayerName[] = [];
  const reinstated: PlayerName[] = [];
  const updates: OverwriteWritePlan["updates"] = [];
  for (const p of input.players) {
    const m = pairs.get(p.pairingNumber);
    if (!m) {
      added.push({ pairingNumber: p.pairingNumber, name: p.name });
      continue;
    }
    const here = hereById.get(m.id)!;
    const changes = fieldChanges(ownedValuesHere(here), values.get(p.pairingNumber)!);
    kept.push({ id: m.id, pairingNumber: p.pairingNumber, name: p.name, matchedBy: m.by, changes });
    if (changes.length > 0) {
      updates.push({ id: m.id, data: Object.fromEntries(changes.map((c) => [c.field, c.to])) as Partial<OwnedPlayerValues> });
    }
    const active = changes.find((c) => c.field === "active");
    if (active) (active.to ? reinstated : withdrawn).push({ id: m.id, name: p.name });
  }
  const keptIds = new Set(kept.map((k) => k.id));
  const removed: RemovedPlayer[] = current.players
    .filter((p) => !keptIds.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, startingRank: p.startingRank, linked: p.linked }));

  // A removed and an added row with no id on either side and similar names, or
  // the same games without being the only such pair (`matchRenamesByGames`
  // applies the unique ones): probably one person renamed. Shown, never applied.
  const possibleRenames: PossibleRename[] = [];
  const takenAdded = new Set<number>();
  for (const r of removed) {
    const hereRow = hereById.get(r.id)!;
    if (normId(hereRow.fideId) || normId(hereRow.pkz) || normId(hereRow.nationalId)) continue;
    const cand = added.find((a) => {
      if (takenAdded.has(a.pairingNumber)) return false;
      const f = input.players.find((p) => p.pairingNumber === a.pairingNumber)!;
      if (normId(f.fideId) || normId(f.pkz) || normId(f.nationalId)) return false;
      return similarNames(r.name, a.name) || sameGames(history, playerMap, r.id, a.pairingNumber);
    });
    if (cand) {
      takenAdded.add(cand.pairingNumber);
      possibleRenames.push({ removed: { id: r.id, name: r.name }, added: cand });
    }
  }

  // ── teams
  const teamMap = new Map<number, string>();
  const teamKept: TeamChange[] = [];
  const teamAdded: { startingRank: number; name: string }[] = [];
  const teamUpdates: OverwriteWritePlan["teamUpdates"] = [];
  const teamCreates: number[] = [];
  let teamRemoved: { id: string; name: string }[] = [];
  if (incoming.kind === "team" && teamMatch) {
    const hereTeam = new Map(current.teams.map((t) => [t.id, t]));
    for (const t of incoming.input.teams) {
      const m = teamMatch.map.get(t.startingRank);
      if (!m) {
        teamAdded.push({ startingRank: t.startingRank, name: t.name });
        teamCreates.push(t.startingRank);
        continue;
      }
      teamMap.set(t.startingRank, m.id);
      const here = hereTeam.get(m.id)!;
      const members = t.members.map((pn) => playerMap.get(pn) ?? `new:${pn}`);
      const membersChanged = members.join(",") !== here.memberIds.join(",");
      const change: TeamChange = { id: m.id, name: t.name, membersChanged, matchedBy: m.by };
      if (here.name !== t.name) change.renamedFrom = here.name;
      if (here.startingRank !== t.startingRank) change.startingRank = { from: here.startingRank, to: t.startingRank };
      teamKept.push(change);
      if (change.renamedFrom !== undefined || change.startingRank) {
        teamUpdates.push({ id: m.id, name: t.name, startingRank: t.startingRank });
      }
    }
    const keptTeams = new Set(teamMap.values());
    teamRemoved = current.teams.filter((t) => !keptTeams.has(t.id)).map((t) => ({ id: t.id, name: t.name }));
  }

  // ── rounds, in player / team keys of this tournament
  const pid = (pn: number) => playerMap.get(pn) ?? `new:${pn}`;
  const tid = (rank: number) => teamMap.get(rank) ?? `new-team:${rank}`;
  const fileViews = new Map<number, RoundView>();
  if (incoming.kind === "individual") {
    for (const r of incoming.input.rounds) {
      fileViews.set(
        r.roundNumber,
        individualView({
          roundNumber: r.roundNumber,
          status: r.status,
          matches: [],
          pairings: r.pairings.map((p) => ({
            board: p.boardNumber,
            white: pid(p.whitePairingNumber),
            black: p.blackPairingNumber === null ? null : pid(p.blackPairingNumber),
            result: p.result,
          })),
        }),
      );
    }
  } else {
    for (const r of incoming.input.rounds) {
      fileViews.set(
        r.roundNumber,
        teamView({
          roundNumber: r.roundNumber,
          status: r.status,
          pairings: [],
          matches: r.matches.map((m) => ({
            home: tid(m.homeTeam),
            away: m.awayTeam === null ? null : tid(m.awayTeam),
            boards: m.boards.map((b) => ({
              board: b.boardNumber,
              white: pid(b.whitePairingNumber),
              black: b.blackPairingNumber === null ? null : pid(b.blackPairingNumber),
              result: b.result,
              whiteIsHome: b.whiteIsHome,
            })),
          })),
        }),
      );
    }
  }
  const hereViews = new Map(
    current.rounds.map((r) => [r.roundNumber, incoming.kind === "individual" ? individualView(r) : teamView(r)]),
  );
  const roundsAdded = [...fileViews.keys()].filter((n) => !hereViews.has(n)).sort((a, b) => a - b);
  const roundsRemoved = [...hereViews.keys()].filter((n) => !fileViews.has(n)).sort((a, b) => a - b);
  const roundsChanged: RoundChange[] = [];
  for (const [n, file] of [...fileViews].sort((a, b) => a[0] - b[0])) {
    const here = hereViews.get(n);
    if (!here) continue;
    const change = compareRounds(here, file);
    if (change) roundsChanged.push(change);
  }

  // ── tournament
  const fileRounds = input.tournament.rounds;
  const completedInFile =
    incoming.kind === "individual"
      ? incoming.input.rounds.filter((r) => r.status === "COMPLETED").length
      : incoming.input.rounds.filter((r) => r.status === "COMPLETED").length;
  const status = decideTournamentStatus({
    currentStatus: input.inferredStatus,
    totalRounds: fileRounds,
    completedRounds: completedInFile,
  }) as TournamentStatus;

  const keptChanged = kept.filter((k) => k.changes.length > 0).length;
  const teamsChanged =
    teamAdded.length > 0 ||
    teamRemoved.length > 0 ||
    teamKept.some((t) => t.renamedFrom !== undefined || t.startingRank !== undefined || t.membersChanged);
  const unchanged =
    keptChanged === 0 &&
    added.length === 0 &&
    removed.length === 0 &&
    !teamsChanged &&
    roundsAdded.length === 0 &&
    roundsRemoved.length === 0 &&
    roundsChanged.length === 0 &&
    fileRounds === current.tournament.rounds &&
    status === current.tournament.status;

  const report: OverwriteReport = {
    kind: incoming.kind,
    players: { kept, added, removed, withdrawn, reinstated, possibleRenames },
    teams: { kept: teamKept, added: teamAdded, removed: teamRemoved },
    rounds: {
      added: roundsAdded,
      removed: roundsRemoved,
      changed: roundsChanged,
      inFile: fileViews.size,
      here: hereViews.size,
    },
    plannedRounds: { from: current.tournament.rounds, to: fileRounds },
    status: { from: current.tournament.status, to: status },
    counts: {
      kept: kept.length,
      keptChanged,
      added: added.length,
      removed: removed.length,
      withdrawn: withdrawn.length,
      reinstated: reinstated.length,
      roundsAdded: roundsAdded.length,
      roundsRemoved: roundsRemoved.length,
      roundsChanged: roundsChanged.length,
    },
    unchanged,
  };

  // ── confirmations, in the order they are asked
  const confirmations: OverwriteConfirmation[] = [];
  const t = current.tournament;
  if (t.externalSource !== "MANUAL_UPLOAD") {
    confirmations.push({
      code: "SWT_OVERWRITE",
      params: { players: current.players.length, rounds: current.rounds.length, filePlayers: input.players.length, fileRounds: fileViews.size },
    });
  }
  if (t.status === "COMPLETED") {
    confirmations.push({ code: "SWT_OVERWRITE_COMPLETED", params: { rounds: current.rounds.length } });
  }
  if (current.rounds.length > 0 && current.players.length > 0 && kept.length * 2 < current.players.length) {
    confirmations.push({
      code: "SWT_OVERWRITE_OTHER_TOURNAMENT",
      params: { found: kept.length, here: current.players.length, file: input.players.length },
    });
  }
  const behindRound = [...hereViews.values()]
    .filter((h) => fileViews.has(h.roundNumber))
    .find((h) => enteredInFileRound(incoming, h.roundNumber) < h.entered);
  if (fileViews.size < hereViews.size) {
    confirmations.push({
      code: "SWT_OVERWRITE_FILE_BEHIND",
      params: { variant: "rounds", fileRounds: fileViews.size, hereRounds: hereViews.size, round: 0, fileResults: 0, hereResults: 0 },
    });
  } else if (behindRound) {
    confirmations.push({
      code: "SWT_OVERWRITE_FILE_BEHIND",
      params: {
        variant: "results",
        fileRounds: fileViews.size,
        hereRounds: hereViews.size,
        round: behindRound.roundNumber,
        fileResults: enteredInFileRound(incoming, behindRound.roundNumber),
        hereResults: behindRound.entered,
      },
    });
  }
  const linkedRemoved = removed.filter((r) => r.linked.user || r.linked.registration || r.linked.checkIn);
  if (linkedRemoved.length > 0) {
    confirmations.push({
      code: "SWT_OVERWRITE_REMOVES_LINKED",
      params: {
        count: linkedRemoved.length,
        names: linkedRemoved
          .slice(0, 5)
          .map((r) => r.name)
          .join(", ") + (linkedRemoved.length > 5 ? ", …" : ""),
      },
    });
  }

  // Team leagues (final review M4): the rounds go, and with them the
  // lineups, the match reports and the postponement requests; match dates,
  // venues and remarks are carried where the same two teams meet in the same
  // round again (`carryMatchFacts`, overwrite.ts). Named, never silent.
  const league = current.league;
  if (league) {
    const removedTeamIds = new Set(teamRemoved.map((r) => r.id));
    const teams = league.linkedTeamIds.filter((id) => removedTeamIds.has(id)).length;
    if (league.matchFacts + league.lineups + league.reports + league.postponements + teams > 0) {
      confirmations.push({
        code: "SWT_OVERWRITE_LEAGUE_DATA",
        params: { facts: league.matchFacts, lineups: league.lineups, reports: league.reports, postponements: league.postponements, teams },
      });
    }
  }

  const warnings = [...input.warnings];
  return {
    ok: true,
    report,
    confirmations: unchanged ? [] : confirmations,
    warnings,
    write: {
      playerMap,
      values,
      updates,
      creates: added.map((a) => a.pairingNumber),
      removedPlayerIds: removed.map((r) => r.id),
      teamMap,
      teamUpdates,
      teamCreates,
      removedTeamIds: teamRemoved.map((r) => r.id),
      rounds: fileRounds,
      status,
    },
  };
}
