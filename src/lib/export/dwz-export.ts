import { createHash, randomUUID } from "crypto";
import { create } from "xmlbuilder2";
import { formatDateISO } from "@/lib/date-format";

/**
 * DWZ tournament-results export for the DSB Wertungsportal.
 *
 * Emits XML conforming to `DSB_DWZ_Tounament_2_5.xsd` (root element
 * `DSB_DWZ_TournamentReport`, format version "2.5", schema revision 2.5.1),
 * the format the new Wertungsportal accepts for DWZ evaluation. It replaced
 * the old DeWIS `<dwz-auswertung>` structure.
 *
 * Key properties of the 2.5 schema:
 *   - Game-centric: a flat <games> list, each <game> naming the white and
 *     black participant by tournamentPlayerNumber (or noneWhitePlayer /
 *     noneBlackPlayer when a side has no opponent).
 *   - No team section. Team events are reported as their individual board
 *     games; `tournamentType` only records the event kind (TR/TW/TC).
 *   - Stable per-tournament UUID (reused on corrections/resends) plus a fresh
 *     per-file UUID on every generation.
 *
 * Schema: https://www.schachbund.de/wertungsportal.html
 */

const NS = "http://www.schachbund.de/XMLSchema";
const FORMAT_VERSION = "2.5";
const DEFAULT_SYSTEM = "OpenPairing2";

/**
 * Fixed namespace for deriving stable tournament UUIDs from our cuid ids.
 * The schema requires the same `tournamentUUID` to be reused for corrected or
 * re-sent files; deriving it deterministically from the immutable tournament
 * id satisfies that without persisting a separate column.
 */
const TOURNAMENT_UUID_NAMESPACE = "7f9c2ba4-1e2d-4b9a-8c3e-5d6f7a8b9c0d";

export interface DwzTournamentData {
  /** Tournament cuid — used to derive the stable tournamentUUID. */
  id: string;
  name: string;
  /** TournamentType enum value. */
  type: string;
  location: string | null;
  timeControl: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  rounds: number;
  website: string | null;
  remarks: string | null;
  ageGroups: string | null;
  /** Submitting party for the header (chief arbiter / organizer). */
  sender: string | null;
}

export interface DwzPlayer {
  /** tournamentPlayerNumber — must be unique and >= 1. */
  startingRank: number;
  /** "Last, First" — split into surname/forename. */
  name: string;
  ratingInternational: number;
  fideId: string | null;
  /** "VKZ-MemberNo", e.g. "C0101-1014". */
  nationalId: string | null;
  /** DSB person identifier (Personenkennziffer). */
  pkz: string | null;
  club: string | null;
  birthDate: Date | null;
  /** "M" | "F" | "D" | null. */
  sex: string | null;
  /** Whether the player is still active in the tournament. */
  active: boolean;
}

export interface DwzGame {
  round: number;
  /** tournamentPlayerNumber of the white participant, or null (no opponent). */
  whiteStartingRank: number | null;
  /** tournamentPlayerNumber of the black participant, or null (no opponent). */
  blackStartingRank: number | null;
  /** GameResult enum value. */
  result: string;
  /** Actual play date, if known. */
  date?: Date | null;
}

export interface DwzExportOptions {
  /** Per-file UUID (random v4 by default; pass a fixed value in tests). */
  fileUUID?: string;
  /** File creation timestamp (now by default). */
  creationDate?: Date;
  /** Producing software name for the header. */
  system?: string;
}

/** Thrown when a tournament type cannot be mapped to the DWZ schema. */
export class DwzExportNotSupportedError extends Error {
  readonly code = "DWZ_EXPORT_NOT_SUPPORTED" as const;
  constructor(public readonly tournamentType: string) {
    super(`DWZ export does not support tournament type: ${tournamentType}.`);
    this.name = "DwzExportNotSupportedError";
  }
}

export type DwzExportIssueCode =
  | "MISSING_LOCATION"
  | "MISSING_TIME_CONTROL"
  | "MISSING_START_DATE"
  | "INVALID_ROUNDS"
  | "INVALID_GAME_ROUND"
  | "TOO_FEW_PLAYERS"
  | "NO_GAMES"
  | "MISSING_BIRTH_YEAR"
  | "INVALID_STARTING_RANK"
  | "DUPLICATE_STARTING_RANK";

export interface DwzExportIssue {
  code: DwzExportIssueCode;
  /** Player display names for player-scoped issues. */
  players?: string[];
}

/** Thrown when the tournament is missing data the DWZ schema requires. */
/**
 * The answer of `GET …/export/dwz?check=1` (the overview's Export DWZ button
 * asks first, altbach-day FINDING-36): `{ ok: true }` when the file can be
 * built, otherwise `{ ok: false, title, issues }` — the texts of the download's
 * plain-text 400, one line per issue with the players named — so the dashboard
 * shows them in place instead of the browser leaving for a raw error page.
 */
export interface DwzExportCheck {
  ok: boolean;
  title?: string;
  issues?: string[];
  /**
   * `ok: true` with notices (team leagues, final review): the file can be
   * built, but carries results the director has not approved yet (captain
   * reports awaiting approval in completed rounds) — the button asks first.
   */
  notices?: string[];
}

export class DwzExportValidationError extends Error {
  readonly code = "DWZ_EXPORT_INVALID" as const;
  constructor(public readonly issues: DwzExportIssue[]) {
    super(
      `DWZ export validation failed: ${issues.map((i) => i.code).join(", ")}.`,
    );
    this.name = "DwzExportValidationError";
  }
}

/** Map our TournamentType to the schema's TurnierType enumeration. */
function mapTournamentType(type: string): string {
  switch (type) {
    case "ROUND_ROBIN":
      return "SR";
    case "SWISS":
      return "SW";
    case "KNOCKOUT":
      return "SC";
    case "RR_TEAM":
      return "TR";
    case "SWISS_TEAM":
      return "TW";
    case "KNOCKOUT_TEAM":
      return "TC";
    // WAM (group phase Swiss + KO) is an individual event; for DWZ it is
    // submitted as a Swiss-system individual tournament.
    case "WAM":
      return "SW";
    default:
      throw new DwzExportNotSupportedError(type);
  }
}

/** Derive a stable RFC 4122 v5 UUID for a tournament from its cuid. */
export function tournamentUuidFromId(id: string): string {
  const ns = Buffer.from(TOURNAMENT_UUID_NAMESPACE.replace(/-/g, ""), "hex");
  const hash = createHash("sha1")
    .update(ns)
    .update(Buffer.from(id, "utf8"))
    .digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Split "Last, First" into [surname, forename].
 *
 * Comma-less single names go into BOTH fields, per the XSD: "Wenn es nur
 * einen Vornamen oder nur einen Nachnamen gibt, dann SOLLTE jeweils in
 * `surname` und `forename` der Name eingetragen werden."
 */
function splitName(name: string): [string, string] {
  const commaIndex = name.indexOf(",");
  if (commaIndex === -1) {
    const single = name.trim();
    return [single, single];
  }
  return [name.slice(0, commaIndex).trim(), name.slice(commaIndex + 1).trim()];
}

/**
 * A DSB membership id "<ZPS>-<member number>" (the form the DWZ list import
 * and the SwissChess import store in `nationalId`) split at its first "-",
 * both parts as written (leading zeros kept); `null` without a "-" or with an
 * empty part.
 */
export function splitDsbNationalId(nationalId: string | null): { zps: string; member: string } | null {
  if (!nationalId) return null;
  const at = nationalId.indexOf("-");
  if (at <= 0 || at === nationalId.length - 1) return null;
  return { zps: nationalId.slice(0, at), member: nationalId.slice(at + 1) };
}

/** Extract the 5-character VKZ (club id) from a nationalId, if valid. */
function extractVkz(nationalId: string | null): string | null {
  if (!nationalId) return null;
  const prefix = nationalId.includes("-")
    ? nationalId.slice(0, nationalId.indexOf("-"))
    : nationalId;
  return /^[A-Za-z0-9]{5}$/.test(prefix) ? prefix : null;
}

/**
 * Resolve the club membership number (1..99999) from the `VKZ-MemberNo`
 * suffix of nationalId. There is deliberately no other source: together with
 * <vkz> the <numberClubMember> forms the DSB person key, and our
 * `Player.clubNumber` identifies the CLUB (Vereins-Nr.), not the member —
 * emitting it here would misidentify players.
 */
function extractMemberNumber(nationalId: string | null): number | null {
  const suffix = splitDsbNationalId(nationalId)?.member;
  if (suffix !== undefined) {
    const n = Number(suffix);
    if (Number.isInteger(n) && n >= 1 && n <= 99999) return n;
  }
  return null;
}

/** Normalize a FIDE id to a positive integer string, or null when absent. */
function normalizeFideId(fideId: string | null): string | null {
  if (!fideId) return null;
  const n = Number(fideId);
  if (!Number.isInteger(n) || n < 1 || n > 99999999999999) return null;
  return String(n);
}

/** Map our sex codes to the schema's Sex_Type (m|w); omit for diverse/unknown. */
function mapSex(sex: string | null): "m" | "w" | null {
  if (!sex) return null;
  const upper = sex.toUpperCase();
  if (upper === "M") return "m";
  if (upper === "F" || upper === "W") return "w";
  return null;
}

/**
 * Resolve the Score_Type pair (pointWhite, pointBlack) for a game, given which
 * sides actually had a participant. Returns null for games that carry no
 * result and should be omitted from the file (e.g. NOT_PLAYED).
 *
 * Score_Type: "0" | "0.5" | "1" (rated) and "+" | "-" (walkover, not rated).
 * The "none" side's point is informational only — the schema ignores it.
 */
// Not a numeric mapping: DWZ Score_Type strings with "+"/"-" walkovers and omitted games (src/lib/__tests__/score-equivalence.test.ts).
function resolveScores(
  result: string,
  whitePresent: boolean,
  blackPresent: boolean,
): { pointWhite: string; pointBlack: string } | null {
  if (whitePresent && blackPresent) {
    switch (result) {
      case "WHITE_WIN":
        return { pointWhite: "1", pointBlack: "0" };
      case "BLACK_WIN":
        return { pointWhite: "0", pointBlack: "1" };
      case "DRAW":
        return { pointWhite: "0.5", pointBlack: "0.5" };
      case "WHITE_WIN_FORFEIT":
        return { pointWhite: "+", pointBlack: "-" };
      case "BLACK_WIN_FORFEIT":
        return { pointWhite: "-", pointBlack: "+" };
      case "DOUBLE_FORFEIT":
        return { pointWhite: "-", pointBlack: "-" };
      case "DRAW_FORFEIT":
        // Kampfloses Remis: Score_Type has no half-point walkover. The game
        // must not be DWZ-rated, and the XSD's own rule for unratable games
        // (engine games) is "-" on both sides regardless of the actual result.
        return { pointWhite: "-", pointBlack: "-" };
      default:
        return null; // NOT_PLAYED or unexpected
    }
  }

  // One side has no opponent (bye, or a team board left unfilled). The present
  // side gets a walkover "+"/"-" — except a half-point bye, which awards 0.5
  // and must not be misstated as a full walkover win. The schema skips rating
  // for none-opponent games regardless of the recorded points; the missing
  // side is filler.
  // The result names the winner by colour: a win of the present side is its
  // walkover "+", a win of the missing side a "-" for the present one (never
  // the other way round).
  const presentPoint = (r: string, presentIsWhite: boolean): string | null => {
    switch (r) {
      case "BYE":
        return "+";
      case "WHITE_WIN":
      case "WHITE_WIN_FORFEIT":
        return presentIsWhite ? "+" : "-";
      case "BLACK_WIN":
      case "BLACK_WIN_FORFEIT":
        return presentIsWhite ? "-" : "+";
      case "HALF_POINT_BYE":
        return "0.5";
      case "ZERO_POINT_BYE":
      case "DOUBLE_FORFEIT":
        return "-";
      default:
        return null;
    }
  };

  if (whitePresent && !blackPresent) {
    const point = presentPoint(result, true);
    if (point === null) return null;
    return { pointWhite: point, pointBlack: "-" };
  }
  if (!whitePresent && blackPresent) {
    const point = presentPoint(result, false);
    if (point === null) return null;
    return { pointWhite: "-", pointBlack: point };
  }
  return null; // neither side present — nothing to report
}

interface RenderableGame {
  round: number;
  date?: Date | null;
  whiteStartingRank: number | null;
  blackStartingRank: number | null;
  pointWhite: string;
  pointBlack: string;
}

/**
 * Build the DWZ tournament report XML (DSB_DWZ_TournamentReport 2.5) for a
 * tournament. Returns a UTF-8 XML string.
 *
 * @throws {DwzExportNotSupportedError} when the tournament type is unknown.
 * @throws {DwzExportValidationError}    when required DWZ data is missing.
 */
export function buildDwzExport(
  tournament: DwzTournamentData,
  players: DwzPlayer[],
  games: DwzGame[],
  options: DwzExportOptions = {},
): string {
  const tournamentType = mapTournamentType(tournament.type);

  const playerByRank = new Map<number, DwzPlayer>();
  for (const p of players) playerByRank.set(p.startingRank, p);

  // Resolve each game's scores; drop games we cannot or should not report.
  const renderable: RenderableGame[] = [];
  for (const g of games) {
    const whitePresent =
      g.whiteStartingRank != null && playerByRank.has(g.whiteStartingRank);
    const blackPresent =
      g.blackStartingRank != null && playerByRank.has(g.blackStartingRank);
    const scores = resolveScores(g.result, whitePresent, blackPresent);
    if (!scores) continue;
    renderable.push({
      round: g.round,
      date: g.date,
      whiteStartingRank: whitePresent ? g.whiteStartingRank : null,
      blackStartingRank: blackPresent ? g.blackStartingRank : null,
      ...scores,
    });
  }

  // A player is included if still active, or referenced by a reported game.
  // Withdrawn players who actually played MUST stay in the file.
  const referenced = new Set<number>();
  for (const g of renderable) {
    if (g.whiteStartingRank != null) referenced.add(g.whiteStartingRank);
    if (g.blackStartingRank != null) referenced.add(g.blackStartingRank);
  }
  const included = players
    .filter((p) => p.active || referenced.has(p.startingRank))
    .sort((a, b) => a.startingRank - b.startingRank);

  // <rounds> must cover every reported game: the XSD forbids a game round
  // above tournament/rounds, but KO brackets create rounds beyond the
  // declared count without ever updating tournament.rounds. Emit whichever
  // is higher; the derived value is what the 1..999 range check applies to.
  const maxGameRound = renderable.reduce((max, g) => Math.max(max, g.round), 0);
  const effectiveRounds = Math.max(tournament.rounds, maxGameRound);

  // ---- Validation -------------------------------------------------------
  const issues: DwzExportIssue[] = [];
  if (!tournament.location || tournament.location.trim() === "") {
    issues.push({ code: "MISSING_LOCATION" });
  }
  // <timecontrol> is mandatory in the schema and validated by the portal
  // (Bedenkzeitregelung); an empty element would slip through silently.
  if (!tournament.timeControl || tournament.timeControl.trim() === "") {
    issues.push({ code: "MISSING_TIME_CONTROL" });
  }
  if (!tournament.dateFrom) {
    issues.push({ code: "MISSING_START_DATE" });
  }
  if (effectiveRounds < 1 || effectiveRounds > 999) {
    issues.push({ code: "INVALID_ROUNDS" });
  }
  // RoundNumber_Type is 1..999. Rounds above the declared count raise
  // effectiveRounds and are caught above; rounds below 1 (or non-integral)
  // would silently emit schema-invalid <round> values.
  if (renderable.some((g) => !Number.isInteger(g.round) || g.round < 1)) {
    issues.push({ code: "INVALID_GAME_ROUND" });
  }
  if (included.length < 2) {
    issues.push({ code: "TOO_FEW_PLAYERS" });
  }
  if (renderable.length < 1) {
    issues.push({ code: "NO_GAMES" });
  }

  const missingBirthYear = included
    .filter((p) => !p.birthDate)
    .map((p) => p.name);
  if (missingBirthYear.length > 0) {
    issues.push({ code: "MISSING_BIRTH_YEAR", players: missingBirthYear });
  }

  // TournamentPlayerNumber_Type: integer 1..999999.
  const invalidRank = included
    .filter(
      (p) =>
        !Number.isInteger(p.startingRank) ||
        p.startingRank < 1 ||
        p.startingRank > 999999,
    )
    .map((p) => p.name);
  if (invalidRank.length > 0) {
    issues.push({ code: "INVALID_STARTING_RANK", players: invalidRank });
  }

  const seenRanks = new Set<number>();
  const dupNames: string[] = [];
  for (const p of included) {
    if (seenRanks.has(p.startingRank)) dupNames.push(p.name);
    seenRanks.add(p.startingRank);
  }
  if (dupNames.length > 0) {
    issues.push({ code: "DUPLICATE_STARTING_RANK", players: dupNames });
  }

  if (issues.length > 0) {
    throw new DwzExportValidationError(issues);
  }

  // ---- XML build --------------------------------------------------------
  const startDate = tournament.dateFrom!;
  const endDate = tournament.dateTo ?? tournament.dateFrom!;

  const doc = create({ version: "1.0", encoding: "UTF-8" });
  const root = doc.ele(NS, "DSB_DWZ_TournamentReport");
  root.att("version", FORMAT_VERSION);

  // header (optional but recommended)
  const header = root.ele(NS, "header");
  header
    .ele(NS, "creationDate")
    .txt((options.creationDate ?? new Date()).toISOString());
  // Empty/whitespace-only senders must fall back too — an empty <sender/>
  // tells the portal nothing about who submitted the file.
  header.ele(NS, "sender").txt(tournament.sender?.trim() || DEFAULT_SYSTEM);
  header.ele(NS, "system").txt(options.system ?? DEFAULT_SYSTEM);
  header.ele(NS, "fileUUID").txt(options.fileUUID ?? randomUUID());

  // tournament
  const turnier = root.ele(NS, "tournament");
  turnier.ele(NS, "tournamentUUID").txt(tournamentUuidFromId(tournament.id));
  turnier.ele(NS, "label").txt(tournament.name);
  turnier.ele(NS, "tournamentType").txt(tournamentType);
  turnier.ele(NS, "timecontrol").txt(tournament.timeControl!.trim());
  turnier.ele(NS, "rounds").txt(String(effectiveRounds));
  turnier.ele(NS, "startDate").txt(formatDateISO(startDate));
  turnier.ele(NS, "endDate").txt(formatDateISO(endDate));
  turnier.ele(NS, "location").txt(tournament.location!);
  if (tournament.website && tournament.website.trim() !== "") {
    turnier.ele(NS, "url").txt(tournament.website.trim());
  }
  if (tournament.remarks && tournament.remarks.trim() !== "") {
    turnier.ele(NS, "notes").txt(tournament.remarks.trim());
  }
  if (tournament.ageGroups && tournament.ageGroups.trim() !== "") {
    turnier.ele(NS, "ageClass").txt(tournament.ageGroups.trim());
  }

  // players
  const playersEl = root.ele(NS, "players");
  for (const p of included) {
    const [surname, forename] = splitName(p.name);
    const player = playersEl.ele(NS, "player");
    player.ele(NS, "tournamentPlayerNumber").txt(String(p.startingRank));
    if (p.pkz && p.pkz.trim() !== "") {
      player.ele(NS, "dsbId").txt(p.pkz.trim());
    }
    player.ele(NS, "surname").txt(surname);
    player.ele(NS, "forename").txt(forename);
    // xs:gYear requires a 4-digit year (pad e.g. 190 → "0190").
    player
      .ele(NS, "dobYear")
      .txt(String(p.birthDate!.getUTCFullYear()).padStart(4, "0"));
    // Year-only birth dates are normalized to Jan-1 UTC on input (see
    // `normalizeBirthDate`). The XSD requires dobDate to be the EXACT birth
    // date (it is used for person identification), so a Jan-1 value is
    // indistinguishable from a fabricated one and must be omitted; the
    // DWZ-relevant <dobYear> is always emitted.
    const isJanFirst =
      p.birthDate!.getUTCMonth() === 0 && p.birthDate!.getUTCDate() === 1;
    if (!isJanFirst) {
      player.ele(NS, "dobDate").txt(formatDateISO(p.birthDate!));
    }
    const vkz = extractVkz(p.nationalId);
    if (vkz) player.ele(NS, "vkz").txt(vkz);
    const memberNo = extractMemberNumber(p.nationalId);
    if (memberNo != null) {
      player.ele(NS, "numberClubMember").txt(String(memberNo));
    }
    if (p.club && p.club.trim() !== "") {
      player.ele(NS, "club").txt(p.club.trim());
    }
    const fideId = normalizeFideId(p.fideId);
    if (fideId) player.ele(NS, "fideId").txt(fideId);
    if (p.ratingInternational >= 1 && p.ratingInternational <= 5000) {
      player.ele(NS, "fideRating").txt(String(p.ratingInternational));
    }
    const sex = mapSex(p.sex);
    if (sex) player.ele(NS, "sex").txt(sex);
  }

  // games
  const gamesEl = root.ele(NS, "games");
  for (const g of renderable) {
    const game = gamesEl.ele(NS, "game");
    game.ele(NS, "round").txt(String(g.round));
    if (g.date) game.ele(NS, "date").txt(formatDateISO(g.date));
    if (g.whiteStartingRank != null) {
      game.ele(NS, "tournamentPlayerNumberWhite").txt(String(g.whiteStartingRank));
    } else {
      game.ele(NS, "noneWhitePlayer").txt("true");
    }
    if (g.blackStartingRank != null) {
      game.ele(NS, "tournamentPlayerNumberBlack").txt(String(g.blackStartingRank));
    } else {
      game.ele(NS, "noneBlackPlayer").txt("true");
    }
    game.ele(NS, "pointWhite").txt(g.pointWhite);
    game.ele(NS, "pointBlack").txt(g.pointBlack);
  }

  return doc.end({ prettyPrint: true });
}
