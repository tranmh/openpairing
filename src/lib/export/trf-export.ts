import { stringify } from "@echecs/trf";
import type { ResultCode, Title, Sex, Tournament, Player } from "@echecs/trf";
import { GERMAN_FOLD_PAIRS } from "@/lib/rating-lists/name-normalize";
import { utcDateParts } from "@/lib/date-format";
import { selectReportedPlayers } from "@/lib/player-participation";
import { isSystem } from "@/lib/tournament-types";
import { gameResultToScore, gameResultToBlackScore } from "@/lib/pairing/converter";
import type { GameResult } from "@/generated/prisma/client";
import { creditsUnplayed, unplayedCreditCutoffs } from "@/lib/tiebreak/withdrawal";

/**
 * Fold a free-text string to the ASCII subset the FIDE Rating Server accepts.
 * German umlauts/ß become their canonical two-letter forms (ä→ae … ß→ss, the
 * same table the rating-list matcher uses), other diacritics are stripped via
 * NFD decomposition, and any remaining non-ASCII byte is dropped. Internal
 * whitespace is collapsed. This matches what swisschess writes (`Goeppingen`,
 * `Koelle`) and fixes the FIDE server rejecting umlauts.
 */
function toTrfAscii(value: string): string {
  let out = value;
  for (const [from, to] of GERMAN_FOLD_PAIRS) {
    out = out.split(from).join(to);
  }
  return out
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip combining diacritics
    .replace(/[^\x00-\x7F]/g, "") // drop anything still non-ASCII
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Canonical player-name form for TRF: ASCII-folded, and — when the name
 * carries a "Last, First" comma — normalized to the no-space `Last,First`
 * spelling swisschess uses, so a file never mixes `x, y` and `x,y`. Names
 * without a comma are left as-is (we can't safely guess the first/last split).
 */
function normalizeTrfName(name: string): string {
  const ascii = toTrfAscii(name);
  return ascii.includes(",")
    ? ascii.replace(/\s*,\s*/g, ",").replace(/\s+/g, " ").trim()
    : ascii;
}

/**
 * True when the name keeps a Latin letter after the TRF folding. A name in
 * another script only (Arabic, Cyrillic, Chinese, …) folds to nothing and is
 * written blank: FIDE wants the Latin spelling, which the software does not
 * invent (no transliteration). `trf-missing-data.ts` lists such a player so
 * the arbiter can enter it before sending the file.
 */
export function hasLatinTrfName(name: string): boolean {
  return /[A-Za-z]/.test(normalizeTrfName(name));
}

/** FIDE federation codes are exactly three uppercase letters. Anything else
 *  (empty, a stray `"C"`, a full country name) is omitted rather than written
 *  as a malformed `032`/player federation field. */
export function validFederation(fed: string | null): string | undefined {
  const code = fed?.trim().toUpperCase();
  return code && /^[A-Z]{3}$/.test(code) ? code : undefined;
}

/** FIDE minimum published rating; values below this are not valid Elo and the
 *  FIDE Rating Server rejects them, so we emit a blank rating field instead. */
const MIN_FIDE_RATING = 1400;

export interface TrfTournamentData {
  name: string;
  city: string | null;
  federation: string | null;
  chiefArbiter: string | null;
  deputyArbiter: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  timeControl: string | null;
  rounds: number;
  remarks: string | null;
  /**
   * FIDE-assigned event/registration code issued when a tournament is
   * pre-registered with FIDE. Best-effort TRF16: emitted as a `###` comment
   * header line (`### FIDE Event Code: <code>`) since TRF16 has no dedicated
   * field for it. Null/blank → omitted.
   */
  fideEventCode?: string | null;
  type?: string;
  /** The `092` line in words, for a file that is neither a Swiss nor a round robin (format-files.ts). */
  tournamentType?: string;
  /**
   * FIDE-mode status of the tournament (docs/plans/fide-endorsement.md,
   * Workstream A). Drives the `005` producer line's `FIDE-Mode: YES|NO`
   * stamp, mirroring SwissChess. Only `ACTIVE` stamps YES; `NONE`, `REVOKED`
   * and absent all stamp NO — a revoked tournament makes no conformance
   * claim.
   */
  fideMode?: "NONE" | "ACTIVE" | "REVOKED" | null;
}

/**
 * Tournament types the TRF16 individual format can carry. Swiss and Round-Robin
 * are both individual, round-by-round formats (FIDE C.04 / the ÖSB rates both);
 * the only difference in the file is the `092` type description. Team, knockout
 * and WAM types are excluded — TRF16 is an individual pairing-table format with
 * no representation for team boards, brackets, or WAM groups.
 */
const TRF_SUPPORTED_TYPES = new Set(["SWISS", "ROUND_ROBIN"]);

/** Thrown when caller hands an unsupported tournament type to the TRF builder. */
export class TrfExportNotSupportedError extends Error {
  readonly code = "TRF_EXPORT_NOT_SUPPORTED" as const;
  constructor(public readonly tournamentType: string) {
    super(
      `TRF16 export is only available for individual Swiss and Round-Robin tournaments (received: ${tournamentType}).`,
    );
    this.name = "TrfExportNotSupportedError";
  }
}

/**
 * Stage systems a TRF16 file can carry, i.e. the stage-level mirror of
 * {@link TRF_SUPPORTED_TYPES} (docs/plans/multi-stage-pipeline.md §Exports).
 *
 * A multi-stage pipeline is NOT representable in one TRF file: the format is a
 * single round-by-round pairing table over one player list, and flattening a
 * Swiss qualifier plus a knockout into it would report bracket games as further
 * Swiss rounds against a field most of whose players were already eliminated —
 * i.e. a file the FIDE Rating Server would happily rate WRONG. So the export
 * takes ONE stage and writes it as a self-contained event (federations rate
 * stages as separate events anyway), and every other stage system is gated with
 * the same shape the type-level gate has used since the beginning.
 */
const TRF_EXPORTABLE_STAGE_SYSTEMS = new Set(["SWISS", "ROUND_ROBIN"]);

/** True for the score stage systems a self-contained TRF file can represent. */
export function isTrfExportableStageSystem(system: string): boolean {
  return TRF_EXPORTABLE_STAGE_SYSTEMS.has(system);
}

/**
 * The stages the overview page offers a per-stage TRF button for (M9).
 *
 * Two exclusions on top of the system gate:
 *
 * - a **single-stage** tournament keeps its one classic button (the caller's
 *   original `stages.length > 1` condition), so nothing changes for it;
 * - a **Stichkampf** (`isPlayoff`) is never offered. It is a two-to-four entrant
 *   tiebreak inserted between two real stages; a round-robin playoff would pass
 *   the system gate and produce a "tournament" file of one or two games that no
 *   federation would rate, presented next to the real stages as if it were one.
 */
export function trfExportableStages<
  T extends { pairingSystem: string; isPlayoff: boolean },
>(stages: readonly T[]): T[] {
  if (stages.length <= 1) return [];
  return stages.filter(
    (stage) => !stage.isPlayoff && isTrfExportableStageSystem(stage.pairingSystem),
  );
}

/**
 * `TrfTournamentData.type` for a stage — the value that drives the `092`
 * type-description line. Throws for a bracket/team/WAM stage rather than falling
 * back to "Swiss-System", which would mislabel the event.
 */
export function trfTypeForStageSystem(system: string): string {
  if (!isTrfExportableStageSystem(system)) {
    throw new TrfStageExportNotSupportedError(system);
  }
  return system;
}

/** Thrown when a stage's pairing system cannot be written as a TRF file. */
export class TrfStageExportNotSupportedError extends Error {
  readonly code = "TRF_STAGE_EXPORT_NOT_SUPPORTED" as const;
  constructor(public readonly pairingSystem: string) {
    super(
      `TRF16 export is only available for Swiss and Round-Robin stages (received: ${pairingSystem}).`,
    );
    this.name = "TrfStageExportNotSupportedError";
  }
}

export interface TrfPlayer {
  id: string;
  name: string;
  startingRank: number;
  title: string | null;
  ratingInternational: number;
  fideId: string | null;
  birthDate: Date | null;
  federation: string | null;
  sex: string | null;
  /**
   * False for a withdrawn (deactivated) player. They stay in the file when they
   * were paired in any exported round, since those games are rated for them and
   * their opponents; never-paired inactive players are dropped. Absent = active.
   */
  active?: boolean;
}

export interface TrfRound {
  roundNumber: number;
  /**
   * Written with a whole schedule (round robin): a withdrawn player's byes /
   * forfeits after the withdrawal credit nothing, as in the standings
   * (`tiebreak/withdrawal.ts`). Absent = paired on its own.
   */
  scheduled?: boolean;
  pairings: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
  }[];
  /**
   * Players excused from this round at their request (ExcludedRound, AUTO or
   * APPROVED). Their bye is a requested bye (TRF16 `F` / `H` / `Z`), not the
   * pairing-allocated bye (`U`). Absent = nobody.
   */
  requestedByePlayerIds?: readonly string[];
}

const VALID_TITLES = new Set<string>([
  "GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM",
]);

function validTitle(title: string | null): Title | undefined {
  if (title && VALID_TITLES.has(title)) return title as Title;
  return undefined;
}

/**
 * Map our stored gender code to the FIDE TRF16 sex code (lowercase `m`/`w`).
 * The DB stores DSB/FIDE-style `M`/`F`/`D` (and historically lowercase
 * `m`/`w`); FIDE TRF16 only defines `m` (male) and `w` (woman), so `D` and any
 * unknown value yield an empty column. Previously this only accepted lowercase
 * `m`/`w`, which rejected every real value and left the gender column blank.
 */
function validSex(sex: string | null): Sex | undefined {
  switch (sex?.trim().toUpperCase()) {
    case "M":
      return "m";
    case "F":
    case "W":
      return "w";
    default:
      return undefined;
  }
}

function formatTrfDate(d: Date): string {
  const { yyyy, mm, dd } = utcDateParts(d);
  return `${yyyy}/${mm}/${dd}`;
}

/**
 * Birth date for the 001 record. Rating-list imports only know the birth
 * *year* and store it as `YYYY-01-01`, so a literal `YYYY/01/01` would invent
 * a fake exact date. When the stored date is Jan 1 we therefore emit
 * `YYYY/  /  ` (year + blank month/day, as swisschess does); any other date is
 * a real calendar date and is emitted in full. Always 10 chars wide so the
 * `fixPlayerLineColumns` re-lay into cols 70-79 stays aligned.
 */
function formatTrfBirthDate(d: Date): string {
  const { yyyy, mm, dd } = utcDateParts(d);
  if (mm === "01" && dd === "01") {
    return `${yyyy}/  /  `;
  }
  return formatTrfDate(d);
}

/** `YY/MM/DD` form used in the 132 round-dates line (matches swisschess). */
function formatTrfShortDate(d: Date): string {
  return formatTrfDate(d).slice(2);
}

/** Producer identification, emitted as a `005` header line like swisschess. */
const TRF_PRODUCER = "OpenPairing";

/** Convert GameResult to TRF ResultCode for a played game. */
function gameResultToPlayedCode(result: string, isWhite: boolean): ResultCode {
  if (result === "WHITE_WIN_FORFEIT") return isWhite ? "+" : "-";
  if (result === "BLACK_WIN_FORFEIT") return isWhite ? "-" : "+";
  if (result === "DOUBLE_FORFEIT") return "-";
  // Forfeit draw ("kampfloses Remis"): TRF16 'D' = draw, not rated (unplayed).
  if (result === "DRAW_FORFEIT") return "D";
  if (result === "WHITE_WIN") return isWhite ? "1" : "0";
  if (result === "BLACK_WIN") return isWhite ? "0" : "1";
  if (result === "DRAW") return "=";
  return "Z";
}

/**
 * Convert GameResult to TRF ResultCode for a bye, with the TRF16 bye codes
 * (C.04 Annex 2): `U` the pairing-allocated bye ("At most once for round",
 * "U for player unpaired by the system"), `F` a full-point bye, `H` a
 * half-point bye, `Z` a zero-point bye. A full-point bye is the round's
 * pairing-allocated bye when nobody asked for it and it is the only such bye
 * in the round (`pairingAllocated`); otherwise — a requested bye, or several
 * unrequested ones (a late entrant's credited missed round beside the
 * system's bye: the rows cannot tell which one the system gave) — `F`.
 * JaVaFo's own sample file writes `0000 - U` for the bye it allocates
 * (fixture `trf/__tests__/fixtures/real/javafo/javafo_sample2.trf`).
 */
function gameResultToByeCode(result: string, pairingAllocated: boolean): ResultCode {
  if (result === "BYE") return pairingAllocated ? "U" : "F";
  if (result === "HALF_POINT_BYE") return "H";
  if (result === "ZERO_POINT_BYE") return "Z";
  return "Z";
}

/**
 * The player who holds the round's pairing-allocated bye: the one full-point
 * bye row of a player who did not ask to be excused. None when there is no
 * such row or more than one.
 */
function pairingAllocatedByePlayer(round: TrfRound): string | null {
  const requested = new Set(round.requestedByePlayerIds ?? []);
  const candidates = round.pairings.filter(
    (g) => !g.blackPlayerId && g.result === "BYE" && !requested.has(g.whitePlayerId),
  );
  return candidates.length === 1 ? candidates[0].whitePlayerId : null;
}

/**
 * FIDE TRF16 (C.04 Annex-2) fixes the FIDE number to columns 58-68
 * (11 chars, right-justified) and the birth date to columns 70-79, each
 * followed by a single blank separator. The `@echecs/trf` stringifier instead
 * left-justifies the FIDE number across a 12-wide field (cols 58-69), which
 * also shifts the birth date one column right. We re-lay the 58-80 span of
 * every `001` record from the authoritative player data so the output matches
 * the spec and real swisschess files. Columns 1-57 (id…federation) and 81+
 * (points, rank, round results) already land correctly, so they are preserved
 * verbatim.
 */
function fixPlayerLineColumns(
  output: string,
  byPairing: Map<number, { fideId: string; birthDate: string }>,
): string {
  return output
    .split("\n")
    .map((line) => {
      if (!line.startsWith("001")) return line;
      const pairingNumber = Number(line.slice(4, 8).trim());
      const data = byPairing.get(pairingNumber);
      if (!data) return line;
      const region =
        data.fideId.slice(0, 11).padStart(11) + // cols 58-68
        " " + // col 69 separator
        data.birthDate.slice(0, 10).padEnd(10) + // cols 70-79
        " "; // col 80 separator
      // line is always >= 84 chars (points/rank are always written), so both
      // slices are safe.
      return line.slice(0, 57) + region + line.slice(80);
    })
    .join("\n");
}

/**
 * The players of a round whose bye the pairing system did not allocate
 * (`TrfRound.requestedByePlayerIds`): a requested bye (ExcludedRound AUTO /
 * APPROVED), and a late entrant's credited missed round — a player created
 * after the round was paired (its earliest pairing row). A backup carries
 * both timestamps (`backup-fields.ts`); a restore of a backup taken before
 * pairings carried theirs stamps them anew, nobody is then a late entrant and
 * the export falls back to `F` when a round holds several unrequested
 * full-point byes (`pairingAllocatedByePlayer`).
 */
export function trfRequestedByePlayerIds(
  round: {
    excludedRounds?: readonly { playerId: string }[];
    pairings: readonly { createdAt?: Date | null }[];
  },
  players: readonly { id: string; createdAt?: Date | null }[],
): string[] {
  const ids = (round.excludedRounds ?? []).map((e) => e.playerId);
  const pairedAt = Math.min(...round.pairings.map((g) => g.createdAt?.getTime() ?? Infinity));
  for (const player of players) {
    if (player.createdAt && player.createdAt.getTime() > pairedAt && !ids.includes(player.id)) {
      ids.push(player.id);
    }
  }
  return ids;
}

/**
 * Renumber a stage's rounds to a stage-local `1..n`, preserving play order.
 *
 * Round numbering is tournament-global and continuous across stages (plan
 * §Architecture decisions 3), so a knockout stage's first round may be round 6.
 * A TRF file describing that stage alone must start at round 1: the `132`
 * round-dates line, the `072` round count and every `001` result column are
 * positional, so a file whose first result sits in the round-6 slot claims five
 * unplayed rounds for every player. Renumbering is therefore not cosmetic — it is
 * what makes the stage file a valid standalone event.
 *
 * Pure and total: input order is irrelevant (sorted by `roundNumber` ASC), the
 * pairings themselves are untouched, and the mapping is dense with no gaps even
 * when the stage's global numbers are not contiguous.
 */
export function renumberStageRounds(rounds: TrfRound[]): TrfRound[] {
  return [...rounds]
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .map((round, index) => ({
      roundNumber: index + 1,
      ...(round.scheduled !== undefined ? { scheduled: round.scheduled } : {}),
      pairings: round.pairings,
      ...(round.requestedByePlayerIds !== undefined
        ? { requestedByePlayerIds: round.requestedByePlayerIds }
        : {}),
    }));
}

/**
 * The rank column (086-089) of every `001` line, keyed by pairing number.
 *
 * TRF16 defines it as the player's place in the ranking after the rounds in
 * the file; Swiss-Manager and SwissChess write the final place there (the
 * export once wrote the starting number, Altbach FINDING-02). `standingsRanks`
 * (playerId → rank, `loadTrfRanks`) is the app's own standings of the exported
 * scope, tiebreaks included, so the file agrees with the standings page. A
 * player the standings do not list, or every player when no standings are
 * given, is placed after the listed ones by points (descending), then by
 * pairing number.
 */
export function assignTrfRanks(
  players: readonly { id: string; pairingNumber: number; points: number }[],
  standingsRanks?: ReadonlyMap<string, number>,
): Map<number, number> {
  const ranks = new Map<number, number>();
  let lastListed = 0;
  const unlisted: (typeof players)[number][] = [];
  for (const player of players) {
    const rank = standingsRanks?.get(player.id);
    if (rank !== undefined && Number.isInteger(rank) && rank > 0) {
      ranks.set(player.pairingNumber, rank);
      lastListed = Math.max(lastListed, rank);
    } else {
      unlisted.push(player);
    }
  }
  [...unlisted]
    .sort((a, b) => b.points - a.points || a.pairingNumber - b.pairingNumber)
    .forEach((player, index) => ranks.set(player.pairingNumber, lastListed + index + 1));
  return ranks;
}

export function buildTrfExport(
  tournament: TrfTournamentData,
  players: TrfPlayer[],
  rounds: TrfRound[],
  /** playerId → place in the standings of the exported scope (`loadTrfRanks`). */
  standingsRanks?: ReadonlyMap<string, number>,
): string {
  if (tournament.type && !TRF_SUPPORTED_TYPES.has(tournament.type)) {
    throw new TrfExportNotSupportedError(tournament.type);
  }
  const reported = selectReportedPlayers(
    players,
    rounds.flatMap((round) => round.pairings),
  );
  const sorted = [...reported].sort((a, b) => a.startingRank - b.startingRank);
  // The standings' rule for a withdrawn player: byes / forfeits after the
  // withdrawal credit nothing (written as a zero-point bye / forfeit loss), so
  // the points column equals the standings.
  const creditCutoffs = unplayedCreditCutoffs(
    sorted.filter((p) => p.active === false).map((p) => p.id),
    rounds,
  );
  const credited = (playerId: string, result: string, roundNumber: number) =>
    creditsUnplayed(result, roundNumber, creditCutoffs.get(playerId));
  const idMap = new Map<string, number>();
  sorted.forEach((p, i) => idMap.set(p.id, i + 1));

  // Authoritative FIDE-number / birth-date strings keyed by pairing number,
  // used to re-lay those columns to spec after the library stringifies.
  const columnData = new Map<number, { fideId: string; birthDate: string }>();
  sorted.forEach((p, i) =>
    columnData.set(i + 1, {
      fideId: p.fideId || "",
      birthDate: p.birthDate ? formatTrfBirthDate(p.birthDate) : "",
    }),
  );

  const pabByRound = new Map(
    rounds.map((round) => [round.roundNumber, pairingAllocatedByePlayer(round)]),
  );

  const trfPlayers: Player[] = sorted.map((p, i) => {
    const pairingNumber = i + 1;

    const results = rounds.map((round) => {
      const pairing = round.pairings.find(
        (g) => g.whitePlayerId === p.id || g.blackPlayerId === p.id,
      );

      if (!pairing) {
        return {
          round: round.roundNumber,
          opponentId: null,
          color: "-" as const,
          result: "Z" as ResultCode,
        };
      }

      const isWhite = pairing.whitePlayerId === p.id;

      const isCredited = credited(p.id, pairing.result, round.roundNumber);

      if (!pairing.blackPlayerId) {
        return {
          round: round.roundNumber,
          opponentId: null,
          color: "-" as const,
          result: isCredited
            ? gameResultToByeCode(pairing.result, pabByRound.get(round.roundNumber) === p.id)
            : ("Z" as ResultCode),
        };
      }

      const opponentId = isWhite
        ? pairing.blackPlayerId
        : pairing.whitePlayerId;

      return {
        round: round.roundNumber,
        opponentId: idMap.get(opponentId) ?? null,
        color: (isWhite ? "w" : "b") as "w" | "b",
        result: isCredited ? gameResultToPlayedCode(pairing.result, isWhite) : ("-" as ResultCode),
      };
    });

    let points = 0;
    for (const round of rounds) {
      const pairing = round.pairings.find(
        (g) => g.whitePlayerId === p.id || g.blackPlayerId === p.id,
      );
      if (pairing && credited(p.id, pairing.result, round.roundNumber)) {
        const isWhite = pairing.whitePlayerId === p.id;
        // `TrfRound.result` is a plain string (tests and stage renumbering pass
        // raw values); the route feeds Prisma GameResult values. The cast only
        // satisfies the converters' signature: their switch scores any unknown
        // value 0, as the points column always did (score-equivalence.test.ts).
        const result = pairing.result as GameResult;
        points += isWhite
          ? gameResultToScore(result)
          : gameResultToBlackScore(result);
      }
    }

    return {
      pairingNumber,
      name: normalizeTrfName(p.name),
      rating:
        p.ratingInternational >= MIN_FIDE_RATING
          ? p.ratingInternational
          : undefined,
      title: validTitle(p.title),
      fideId: p.fideId || undefined,
      birthDate: p.birthDate ? formatTrfBirthDate(p.birthDate) : undefined,
      federation: validFederation(p.federation),
      sex: validSex(p.sex),
      points,
      // Placeholder; the place in the ranking is set below, once every
      // player's points are known.
      rank: pairingNumber,
      results,
    };
  });
  const rankByPairing = assignTrfRanks(
    sorted.map((p, i) => ({ id: p.id, pairingNumber: i + 1, points: trfPlayers[i]!.points })),
    standingsRanks,
  );
  for (const player of trfPlayers) {
    player.rank = rankByPairing.get(player.pairingNumber) ?? player.pairingNumber;
  }

  const trfTournament: Tournament = {
    name: toTrfAscii(tournament.name),
    city: tournament.city ? toTrfAscii(tournament.city) : undefined,
    federation: validFederation(tournament.federation),
    chiefArbiter: tournament.chiefArbiter
      ? toTrfAscii(tournament.chiefArbiter)
      : undefined,
    deputyArbiters: tournament.deputyArbiter
      ? [toTrfAscii(tournament.deputyArbiter)]
      : undefined,
    startDate: tournament.dateFrom
      ? formatTrfDate(tournament.dateFrom)
      : undefined,
    endDate: tournament.dateTo ? formatTrfDate(tournament.dateTo) : undefined,
    timeControl: tournament.timeControl
      ? toTrfAscii(tournament.timeControl)
      : undefined,
    numberOfPlayers: sorted.length,
    // TRF16 header fields swisschess always emits (012/022/.../092). Rated =
    // players carrying an international rating; individual tournaments have 0
    // teams; type 092 is a free-text description of the pairing system.
    numberOfRatedPlayers: sorted.filter(
      (p) => p.ratingInternational >= MIN_FIDE_RATING,
    ).length,
    numberOfTeams: 0,
    tournamentType:
      tournament.tournamentType ??
      (isSystem(tournament.type, "ROUND_ROBIN")
        ? "Individual: Round-Robin"
        : "Individual: Swiss-System"),
    // 132 round-dates line. We have no per-round dates, so we repeat the
    // tournament start date for each round (exact for single-day events, which
    // is the common blitz/rapid case; an approximation for multi-day events).
    roundDates: tournament.dateFrom
      ? Array.from({ length: tournament.rounds }, () =>
          formatTrfShortDate(tournament.dateFrom!),
        )
      : undefined,
    players: trfPlayers,
    rounds: tournament.rounds,
    version: "TRF16",
  };

  let output = fixPlayerLineColumns(stringify(trfTournament), columnData);

  // 005 producer-identification header line (swisschess emits 005 lines too;
  // TRF16 has no standard field for it, and the parser ignores unknown numeric
  // codes, so it round-trips harmlessly). The FIDE-Mode stamp mirrors the
  // SwissChess header verbatim (`005 SWISS-CHESS ... / FIDE-Mode: NO`, see
  // src/lib/trf/__tests__/fixtures/real/swisschess/): YES only while the
  // FIDE-mode hard lock is ACTIVE; NONE and REVOKED both stamp NO.
  const fideModeStamp = tournament.fideMode === "ACTIVE" ? "YES" : "NO";
  output = `005 ${TRF_PRODUCER} / FIDE-Mode: ${fideModeStamp}\n${output}`;

  // Prepend the FIDE Event Code as a `###` comment header line. TRF16 has no
  // dedicated field, so this is a best-effort header carrier that round-trips
  // back into a comment via the parser. Null/blank codes are omitted.
  // Collapse any embedded newlines so a code can never inject extra TRF lines.
  const fideEventCode = toTrfAscii(
    tournament.fideEventCode?.replace(/[\r\n]+/g, " ") ?? "",
  );
  if (fideEventCode) {
    output = `### FIDE Event Code: ${fideEventCode}\n${output}`;
  }

  // Append XXR records for #-prefixed remarks
  if (tournament.remarks) {
    const remarksLines = tournament.remarks.split("\n");
    for (const line of remarksLines) {
      const trimmed = toTrfAscii(line);
      if (trimmed.startsWith("#")) {
        output += `\nXXR ${trimmed}`;
      }
    }
  }

  return output;
}
