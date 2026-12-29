import { GameResult, RoundStatus, TournamentType } from "@/generated/prisma/client";
import type {
  TeamImportBoard,
  TeamImportInput,
  TeamImportMatch,
  TeamImportRound,
  TeamImportTeam,
} from "@/lib/ingest/team-import";
import { getByeResult } from "@/lib/pairing/converter";
import { byeBoardSeats } from "@/lib/pairing/team-board-generator";
import { inferTournamentStatus, type TrfWarning } from "@/lib/trf/transform";
import { MAX_PLAYERS } from "@/lib/trf/validation";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { isTeamSystem } from "@/lib/tournament-types";
import type { TeamScoring } from "@/lib/team/bye-points";
import { isByeDummy, type SwtFile } from "./decode";
import type { SwtInferredCase, SwtTeamExtraction, SwtTeamRound } from "./rounds";
import { importTournament, toPlayer, warnWithdrawn } from "./transform";
import { SwtParseError, type SwtParseOptions } from "./types";

/** SwissChess's team default and the system of the one real sample: assumed when the file does not show its own. */
const DEFAULT_TEAM_SCORING: TeamScoring = "MATCH_POINTS_2_1_0";

/** Inferred kind → the rounds it occurs in. */
function inferredSummary(cases: readonly SwtInferredCase[]): Record<string, number[]> {
  const rounds: Record<string, number[]> = {};
  for (const c of cases) {
    const list = (rounds[c.kind] ??= []);
    if (!list.includes(c.round)) list.push(c.round);
  }
  return rounds;
}

/** Board points (white, black) of a result, `null` for a game without a result. */
const BOARD_POINTS: Partial<Record<GameResult, [number, number]>> = {
  [GameResult.WHITE_WIN]: [1, 0],
  [GameResult.BLACK_WIN]: [0, 1],
  [GameResult.DRAW]: [0.5, 0.5],
  [GameResult.WHITE_WIN_FORFEIT]: [1, 0],
  [GameResult.BLACK_WIN_FORFEIT]: [0, 1],
  [GameResult.DOUBLE_FORFEIT]: [0, 0],
  [GameResult.DRAW_FORFEIT]: [0.5, 0.5],
};

/** The scoring systems a team ranking may follow, in the order they are tried. */
const SCORINGS: readonly TeamScoring[] = ["MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0", "GAME_POINTS_1_HALF_0"];

export interface SwtTeamScoringDetection {
  /** The one scoring system the stored ranks agree with; `null` when unknown. */
  scoring: TeamScoring | null;
  /** Why: RANKS (read from the ranks), NOT_RANKED, IN_PROGRESS, AMBIGUOUS, CONTRADICTED. */
  reason: "RANKS" | "NOT_RANKED" | "IN_PROGRESS" | "AMBIGUOUS" | "CONTRADICTED";
}

/**
 * The scoring system of a finished team file, read from the final team
 * ranks SwissChess stores (team record @221): the system whose primary score
 * never ranks a team above one with a higher score. In the one real sample
 * only 2-1-0 match points fit (board points and 3-1-0 are contradicted,
 * `src/lib/parsers/swt/LAYOUT.md`). Teams with a bye are left out of the
 * comparison (the bye's value is not in the file). Unknown when the file is
 * not ranked, a round is open, or not exactly one system fits.
 */
export function detectTeamScoring(file: SwtFile, rounds: readonly SwtTeamRound[]): SwtTeamScoringDetection {
  const teams = file.teams.filter((t) => !isByeDummy(t));
  if (rounds.some((r) => r.status !== RoundStatus.COMPLETED)) return { scoring: null, reason: "IN_PROGRESS" };
  if (teams.length < 2 || teams.some((t) => t.rank === 0)) return { scoring: null, reason: "NOT_RANKED" };
  const score = new Map(teams.map((t) => [t.number, { mp2: 0, mp3: 0, bp: 0 }]));
  const byeTeams = new Set<number>();
  for (const r of rounds) {
    for (const m of r.matches) {
      if (m.away === null) {
        byeTeams.add(m.home);
        continue;
      }
      let home = 0;
      let away = 0;
      for (const b of m.boards) {
        const pts = BOARD_POINTS[b.result];
        if (!pts) return { scoring: null, reason: "IN_PROGRESS" };
        const [w, bl] = pts;
        home += b.whiteIsHome ? w : bl;
        away += b.whiteIsHome ? bl : w;
      }
      const h = score.get(m.home)!;
      const a = score.get(m.away)!;
      h.bp += home;
      a.bp += away;
      const [hw, aw] = home > away ? [1, 0] : home < away ? [0, 1] : [0.5, 0.5];
      h.mp2 += hw * 2;
      a.mp2 += aw * 2;
      h.mp3 += hw === 0.5 ? 1 : hw * 3;
      a.mp3 += aw === 0.5 ? 1 : aw * 3;
    }
  }
  const ranked = teams.filter((t) => !byeTeams.has(t.number)).sort((x, y) => x.rank - y.rank);
  const key = (scoring: TeamScoring, team: number) => {
    const s = score.get(team)!;
    return scoring === "MATCH_POINTS_2_1_0" ? s.mp2 : scoring === "GAME_POINTS_3_1_0" ? s.mp3 : s.bp;
  };
  const fits = SCORINGS.filter((sc) => ranked.every((t, i) => i === 0 || key(sc, ranked[i - 1].number) >= key(sc, t.number)));
  if (fits.length === 1) return { scoring: fits[0], reason: "RANKS" };
  return { scoring: null, reason: fits.length === 0 ? "CONTRADICTED" : "AMBIGUOUS" };
}

/**
 * A decoded team file and its rounds → the import shape of
 * `persistTeamImportInput`. Players keep the file's order (pairing number =
 * starting rank = place in the file); teams too, without a "spielfrei"
 * dummy team (inferred). A team's members are its roster in roster order
 * (`TeamMember.boardNumber` 1…n). A team bye seats the first `boardCount`
 * active members with the bye result of the tournament's bye points, as the
 * app's generators seat one (`byeBoardSeats`).
 *
 * The scoring system is read from the stored team ranks when exactly one
 * system fits them (`detectTeamScoring`); otherwise 2-1-0 match points are
 * assumed (SwissChess's team default and the one real sample's system). The
 * team bye value is not in the file (the default is used). The board-colour
 * rule is read from the boards when they show one unambiguously. Whatever is
 * assumed is warned about (`TEAM_SCORING_DEFAULTS`). Throws `SwtParseError` (`TYPE_OVERRIDE_MISMATCH`,
 * `NO_PLAYERS`, `TOO_MANY_PLAYERS`).
 */
export function swtTeamToImportInput(
  file: SwtFile,
  extraction: SwtTeamExtraction,
  opts: SwtParseOptions = {},
): TeamImportInput {
  if (opts.typeOverride && !isTeamSystem(opts.typeOverride)) {
    throw new SwtParseError(
      "TYPE_OVERRIDE_MISMATCH",
      `The file is a team tournament; it cannot be imported as ${opts.typeOverride}.`,
    );
  }
  const playerCount = file.entries.filter((e) => !isByeDummy(e)).length;
  if (playerCount === 0) throw new SwtParseError("NO_PLAYERS", "The file has no players.");
  if (playerCount > MAX_PLAYERS) {
    throw new SwtParseError("TOO_MANY_PLAYERS", `Player count ${playerCount} exceeds the limit of ${MAX_PLAYERS}.`, undefined, {
      found: playerCount,
      expected: MAX_PLAYERS,
    });
  }
  const warnings: TrfWarning[] = [];
  // Pairing numbers follow the file's order without the players "spielfrei"
  // of a bye team (`teamRosters`); without them, entry number = pairing number.
  const real = file.entries.filter((e) => !isByeDummy(e));
  const pnOf = new Map(real.map((e, i) => [e.number, i + 1]));
  const pn = (entry: number) => pnOf.get(entry)!;
  const players = real.map((e, i) => toPlayer(e, i + 1));
  warnWithdrawn(players, warnings);

  // Team numbers become starting ranks without the dummy team.
  const rankOf = new Map<number, number>();
  const teams: TeamImportTeam[] = [];
  for (const t of file.teams) {
    if (isByeDummy(t)) continue;
    rankOf.set(t.number, teams.length + 1);
    teams.push({ name: t.name || `Team ${t.number}`, startingRank: teams.length + 1, members: extraction.rosters.get(t.number)!.map(pn) });
  }

  const boardCount = file.boardsPerTeam;
  const colours = extraction.colours ?? { colorForHome: "WHITE" as const, allBoardsSameColor: false };
  // The bye value is not read from the file: the default's bye result.
  const byeResult = getByeResult(tournamentDefaults.pointsForBye);
  const activeOf = (num: number) => players[pn(num) - 1].active !== false;

  const rounds: TeamImportRound[] = extraction.rounds.map((r: SwtTeamRound) => ({
    roundNumber: r.number,
    status: r.status,
    matches: r.matches.map((m): TeamImportMatch => {
      if (m.away === null) {
        const roster = extraction.rosters.get(m.home)!.map((num, i) => ({
          playerId: String(pn(num)),
          boardNumber: i + 1,
          active: activeOf(num),
        }));
        return {
          homeTeam: rankOf.get(m.home)!,
          awayTeam: null,
          boards: byeBoardSeats(roster, boardCount).map(
            (seat): TeamImportBoard => ({
              boardNumber: seat.boardNumber,
              whitePairingNumber: Number(seat.playerId),
              blackPairingNumber: null,
              result: byeResult,
              whiteIsHome: true,
            }),
          ),
        };
      }
      return {
        homeTeam: rankOf.get(m.home)!,
        awayTeam: rankOf.get(m.away)!,
        boards: m.boards.map((b) => ({
          boardNumber: b.board,
          whitePairingNumber: pn(b.white),
          blackPairingNumber: b.black === null ? null : pn(b.black),
          result: b.result,
          whiteIsHome: b.whiteIsHome,
        })),
      };
    }),
  }));

  // The status helper reads a round's status and results; a team round's
  // "games" are the boards both teams staff.
  const inferredStatus = inferTournamentStatus(
    rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      pairings: r.matches
        .flatMap((m) => m.boards)
        .filter((b) => b.blackPairingNumber !== null)
        .map((b) => ({
          boardNumber: b.boardNumber,
          whitePairingNumber: b.whitePairingNumber,
          blackPairingNumber: b.blackPairingNumber,
          result: b.result,
          isManual: false as const,
        })),
    })),
    file.rounds,
  );
  const detected = detectTeamScoring(file, extraction.rounds);
  const tournament = {
    ...importTournament(
      file,
      opts,
      warnings,
      inferredStatus,
      opts.typeOverride ?? (file.roundRobin ? TournamentType.RR_TEAM : TournamentType.SWISS_TEAM),
    ),
    boardCount,
    colorForHome: colours.colorForHome,
    pairingsAccordingTo: detected.scoring ?? DEFAULT_TEAM_SCORING,
  };

  if (extraction.maxBoard > 0 && extraction.maxBoard < boardCount) {
    warnings.push({
      code: "BOARD_COUNT_MISMATCH",
      message: `The file declares ${boardCount} boards per team, but no match uses more than ${extraction.maxBoard}.`,
      context: { boardCount, maxBoard: extraction.maxBoard },
    });
  }
  if (extraction.inferred.length > 0) {
    const rounds = inferredSummary(extraction.inferred);
    warnings.push({
      code: "INFERRED_TEAM_ENCODING",
      message:
        `${extraction.inferred.length} board(s) or match(es) were read by inference: their encoding is not ` +
        `pinned by the one known SwissChess team sample (${Object.entries(rounds)
          .map(([kind, list]) => `${kind} in round ${list.join(", ")}`)
          .join("; ")}). Check these rounds.`,
      context: { rounds, cases: extraction.inferred },
    });
  }
  // Warn about what was assumed: the scoring (unless the ranks prove it),
  // the bye value (only when the file has a team bye), the board colours
  // (unless the boards show them).
  const hasTeamBye = extraction.rounds.some((r) => r.matches.some((m) => m.away === null));
  const assumed: string[] = [];
  if (!detected.scoring) {
    assumed.push(`the scoring is assumed to be match points 2-1-0 (the file's ranking does not show it: ${detected.reason})`);
  }
  if (hasTeamBye) assumed.push(`a team bye counts ${tournament.matchPointsForBye} match point(s) (the default; the file does not store it)`);
  if (!extraction.colours) {
    assumed.push(`the board colours are not shown by the file (default: home ${colours.colorForHome} on board 1, alternating)`);
  }
  if (assumed.length > 0) {
    warnings.push({
      code: "TEAM_SCORING_DEFAULTS",
      message:
        `Not read from the file: ${assumed.join("; ")}.` +
        (detected.scoring ? ` The scoring (${detected.scoring}) is read from the file's team ranking.` : "") +
        (extraction.colours
          ? ` Board colours from the file: home ${colours.colorForHome} on board 1${colours.allBoardsSameColor ? ", all boards" : ", alternating"}.`
          : "") +
        " Change them in the tournament settings if the event used others.",
      context: {
        pairingsAccordingTo: tournament.pairingsAccordingTo,
        scoringFromFile: detected.scoring !== null,
        scoringDetection: detected.reason,
        matchPointsForBye: tournament.matchPointsForBye,
        colorForHome: colours.colorForHome,
        allBoardsSameColor: colours.allBoardsSameColor,
        coloursFromFile: extraction.colours !== null,
      },
    });
  }

  return {
    tournament,
    allBoardsSameColor: colours.allBoardsSameColor,
    players,
    teams,
    rounds,
    warnings,
    inferredStatus,
  };
}
