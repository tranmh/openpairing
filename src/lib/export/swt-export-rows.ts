/**
 * Loaded DB rows → the `.SWT` exporter (`./swt-export.ts`), DB-free: the
 * route queries the rows (shapes below, plain Prisma selects) and hands
 * them here. One file per tournament; a WAM gives one round-robin file per
 * group (`Player.group`), from its group rounds (`Round.wamPhase` "GROUP").
 * Knockout types are refused (`SwtExportNotSupportedError`, reason TYPE).
 */
import { teamScoringRule, type TeamScoringSettings } from "@/lib/team/bye-points";
import type { GameResult } from "@/generated/prisma/client";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import { reportAwaitsApproval } from "@/lib/league/match-decided";
import { isRoundRobinSystem, isSwissSystem, isSystem, isTeamSystem } from "@/lib/tournament-types";
import {
  buildSwtExport,
  buildSwtTeamExport,
  SwtExportNotSupportedError,
  type SwtExportNote,
  type SwtPlayer,
  type SwtRound,
  type SwtTeamRound,
  type SwtTournamentData,
} from "./swt-export";
import { compareWamGroupNames } from "@/lib/wam/group-order";

// ===================================================================== rows

/** `Tournament` columns. */
export interface SwtTournamentRow {
  name: string;
  type: string;
  location: string | null;
  federation: string | null;
  chiefArbiter: string | null;
  deputyChiefArbiter: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  timeControl: string | null;
  rounds: number;
  /** Team types: boards per team. */
  boardCount: number | null;
  /**
   * A league division's scoring and regulation options (Phase 2b; absent =
   * none): what the file cannot hold is named in the notes
   * (`leagueSwtNotes`, review finding 13).
   */
  league?: SwtLeagueSettings;
}

/** The league settings `leagueSwtNotes` reads. */
export interface SwtLeagueSettings extends TeamScoringSettings {
  leagueForfeitDeduction?: boolean | null;
  /** Names of the teams with a point deduction (`TeamPenalty`). */
  penaltyTeams?: readonly string[];
}

/**
 * The division's league rules a SwissChess team file cannot hold (Phase 2b
 * review finding 13): the file always scores 2 / 1 / 0 by the board points
 * against the opponent's, has no point deductions and no § 15 (6)
 * deduction. SwissChess computes its own table from the results; each
 * difference is a NOT_REPRESENTABLE note.
 */
export function leagueSwtNotes(league: SwtLeagueSettings | undefined): SwtExportNote[] {
  if (!league) return [];
  const notes: SwtExportNote[] = [];
  const rule = teamScoringRule(league);
  const v = rule.values;
  if (v && (v.win !== 2 || v.draw !== 1 || v.loss !== 0 || v.forfeitLoss !== 0)) {
    notes.push({
      code: "NOT_REPRESENTABLE",
      message: `The division scores a match ${v.win} / ${v.draw} / ${v.loss} (a loss by not coming ${v.forfeitLoss}); the file holds the results, SwissChess scores them 2 / 1 / 0.`,
      context: { matchPoints: v },
    });
  }
  if (rule.halfBoards !== null) {
    notes.push({
      code: "NOT_REPRESENTABLE",
      message: `The division decides a match by the team's own board points against half the boards (${rule.halfBoards}); SwissChess compares them with the opponent's.`,
      context: { halfBoards: rule.halfBoards },
    });
  }
  if (league.penaltyTeams && league.penaltyTeams.length > 0) {
    notes.push({
      code: "NOT_REPRESENTABLE",
      message: `Point deductions of ${league.penaltyTeams.join(", ")} are not in the file (SwissChess has no deductions); its table shows the points before them.`,
      context: { penaltyTeams: [...league.penaltyTeams] },
    });
  }
  if (league.leagueForfeitDeduction) {
    notes.push({
      code: "NOT_REPRESENTABLE",
      message: "The division deducts board points from matches won by forfeit in the final table (SVW WTO § 15 (6)); SwissChess has no such rule.",
    });
  }
  return notes;
}

/** `Player` columns (every player of the tournament, withdrawn ones included). */
export interface SwtPlayerRow {
  id: string;
  name: string;
  startingRank: number;
  club: string | null;
  ratingNational: number;
  ratingInternational: number;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  birthDate: Date | null;
  federation: string | null;
  sex: string | null;
  title: string | null;
  /** `false` = withdrawn: written with SwissChess's withdrawn mark. */
  active: boolean;
  /** WAM group name (`Player.group`). */
  group: string | null;
}

/** `Pairing` columns. */
export interface SwtPairingRow {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult | string;
}

/** `BoardPairing` columns. */
export interface SwtBoardPairingRow {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult | string;
  /** `null` on rows older than the column: the side is taken from the rosters. */
  whiteIsHome: boolean | null;
  /**
   * Team leagues (Phase 5): the director's official score of the board
   * (`officialResult`). The file holds it instead of the played result
   * (review m20, `swtBoardResult`); absent / null: the played result.
   */
  officialResult?: GameResult | string | null;
}

/** `TeamPairing` columns with its boards. */
export interface SwtTeamPairingRow {
  matchNumber: number;
  homeTeamId: string;
  awayTeamId: string | null;
  boardPairings: SwtBoardPairingRow[];
  /** Team leagues (Phase 5): the match report's status — a result awaiting approval is named in the notes. */
  reportStatus?: string | null;
  /** League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): scored lost by forfeit by a team's withdrawal — named in the notes. */
  withdrawalForfeit?: boolean;
}

/**
 * The result a SwissChess team file holds for a board (Phase 5 review m20):
 * the official score where the director set one, else the played result.
 * SwissChess computes the match score and its table from the board results
 * — written as played, its table would differ from OpenPairing's, which
 * scores the official result (`boardScoringResult`). The cost: SwissChess's
 * per-player statistics count the official result too; a note names every
 * such board (`officialScoreSwtNotes`). The DWZ export, which is the rating
 * report, keeps the played result.
 */
export function swtBoardResult(b: Pick<SwtBoardPairingRow, "result" | "officialResult">): GameResult | string {
  return b.officialResult ?? b.result;
}

/**
 * The notes of a team file's match reports (Phase 5 review m20 / M1): every
 * board written with its official score instead of the played result, and
 * the matches whose captain result awaits the director's approval (the file
 * is the director's export: it holds them as entered).
 */
export function reportSwtNotes(
  rounds: readonly Pick<SwtRoundRow, "roundNumber" | "teamPairings">[],
  teamName: (id: string | null) => string,
): SwtExportNote[] {
  const notes: SwtExportNote[] = [];
  const unconfirmed: string[] = [];
  for (const r of rounds) {
    for (const m of r.teamPairings) {
      const match = `${teamName(m.homeTeamId)} – ${teamName(m.awayTeamId)}`;
      for (const b of m.boardPairings) {
        if (b.officialResult && b.officialResult !== b.result) {
          notes.push({
            code: "NOT_REPRESENTABLE",
            message: `Round ${r.roundNumber}, ${match}, board ${b.boardNumber}: the file holds the official score ${b.officialResult} (played: ${b.result}), so SwissChess's match score and table agree with OpenPairing's; SwissChess has no separate official score, its player statistics count the official score.`,
            context: { roundNumber: r.roundNumber, boardNumber: b.boardNumber, officialResult: b.officialResult, result: b.result },
          });
        }
      }
      if (m.awayTeamId !== null && reportAwaitsApproval(m.reportStatus)) unconfirmed.push(`round ${r.roundNumber}: ${match}`);
    }
  }
  if (unconfirmed.length > 0) {
    notes.push({
      code: "NOT_REPRESENTABLE",
      message: `Captain results not approved by the director yet are in the file as entered (${unconfirmed.join("; ")}).`,
      context: { unconfirmed },
    });
  }
  return notes;
}

/** `Round` columns with its pairings (individual) or team pairings (team types). */
export interface SwtRoundRow {
  roundNumber: number;
  status: string;
  wamPhase: string | null;
  /** `Round.pairingSystem` (stage pipelines); a knockout round is refused. */
  pairingSystem?: string | null;
  pairings: SwtPairingRow[];
  teamPairings: SwtTeamPairingRow[];
}

/** `Team` columns with its members (`TeamMember.boardNumber` = roster place). */
export interface SwtTeamRow {
  id: string;
  name: string;
  startingRank: number;
  members: { playerId: string; boardNumber: number }[];
}

export interface SwtExportFile {
  /** A file name ("<tournament>.swt", for a WAM "<tournament>-<group>.swt"), ASCII-safe. */
  fileName: string;
  bytes: Uint8Array;
  notes: SwtExportNote[];
  /** WAM: the group of this file. */
  group?: string;
}

// ================================================================== stages

/**
 * Stage systems a `.SWT` file can carry (the stage-level mirror of the five
 * exportable types; `isTrfExportableStageSystem` in `./trf-export.ts` for
 * TRF). A pipeline is exported one stage at a time, written as its own event;
 * a WAM stage (stage 0 of a WAM → knockout pipeline, A9) as a zip of one
 * round-robin file per group, like a single-stage WAM; knockout and placement
 * brackets have no SwissChess layout.
 */
export function isSwtExportableStageSystem(system: string): boolean {
  return isSwissSystem(system) || isRoundRobinSystem(system) || isSystem(system, "WAM");
}

/**
 * The stages of a pipeline a per-stage `.SWT` export is offered for: none for a
 * single-stage tournament (its one classic export), never a Stichkampf
 * (`isPlayoff`), only exportable systems — as `trfExportableStages`.
 */
export function swtExportableStages<T extends { pairingSystem: string; isPlayoff: boolean }>(
  stages: readonly T[],
): T[] {
  if (stages.length <= 1) return [];
  return stages.filter((stage) => !stage.isPlayoff && isSwtExportableStageSystem(stage.pairingSystem));
}

/**
 * A stage's rounds renumbered `1..n` in play order (round numbers are global
 * across a pipeline), so a stage file starts at round 1 — `renumberStageRounds`
 * of the TRF export, for the `.SWT` row shape.
 */
export function renumberSwtStageRounds<R extends { roundNumber: number }>(rounds: readonly R[]): R[] {
  return [...rounds]
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .map((round, index) => ({ ...round, roundNumber: index + 1 }));
}

// ================================================================= helpers

/** An ASCII file stem: umlauts spelled out, anything else outside [A-Za-z0-9._-] → "_". */
export function swtFileStem(text: string): string {
  const stem = text
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return stem.slice(0, 80) || "tournament";
}

function tournamentData(t: SwtTournamentRow, type: string): SwtTournamentData {
  return {
    name: t.name,
    type,
    location: t.location,
    federation: t.federation,
    chiefArbiter: t.chiefArbiter,
    deputyArbiter: t.deputyChiefArbiter,
    dateFrom: t.dateFrom,
    dateTo: t.dateTo,
    timeControl: t.timeControl,
    rounds: t.rounds,
  };
}

function player(p: SwtPlayerRow): SwtPlayer {
  return {
    id: p.id,
    name: p.name,
    startingRank: p.startingRank,
    club: p.club,
    ratingNational: p.ratingNational,
    ratingInternational: p.ratingInternational,
    fideId: p.fideId,
    nationalId: p.nationalId,
    pkz: p.pkz,
    birthDate: p.birthDate,
    federation: p.federation,
    sex: p.sex,
    title: p.title,
    active: p.active,
  };
}

/** A round of a stage of another system (a knockout stage) cannot be written. */
function checkRoundSystems(rounds: readonly SwtRoundRow[], allowed: readonly string[]): void {
  for (const r of rounds) {
    if (r.pairingSystem && !allowed.includes(r.pairingSystem)) {
      throw new SwtExportNotSupportedError(
        "TYPE",
        `Round ${r.roundNumber} is paired as ${r.pairingSystem}; a SwissChess file holds one Swiss or round-robin system.`,
      );
    }
  }
}

function individualRounds(rounds: readonly SwtRoundRow[], keep: (p: SwtPairingRow) => boolean): SwtRound[] {
  return rounds
    .map((r) => ({ roundNumber: r.roundNumber, status: r.status, pairings: r.pairings.filter(keep) }))
    .filter((r) => r.pairings.length > 0)
    .map(({ roundNumber, status, pairings }) => ({
      roundNumber,
      status,
      pairings: pairings.map((p) => ({
        whitePlayerId: p.whitePlayerId,
        blackPlayerId: p.blackPlayerId,
        result: p.result,
        boardNumber: p.boardNumber,
      })),
    }));
}

// ==================================================================== build

/**
 * The `.SWT` file(s) of a tournament. SWISS / ROUND_ROBIN: one file;
 * WAM: one round-robin file per group (players without a group are left out,
 * noted); SWISS_TEAM / RR_TEAM: one team file. Only rounds with pairings
 * are written. Throws `SwtExportNotSupportedError` for knockout types and
 * anything else the layout cannot hold.
 */
export function buildSwtExportFiles(
  tournament: SwtTournamentRow,
  players: readonly SwtPlayerRow[],
  rounds: readonly SwtRoundRow[],
  teams: readonly SwtTeamRow[] = [],
  /**
   * Withdrawn teams whose matches OpenPairing's table strikes (the league
   * regulation option, `loadStruckTeamIds`). SwissChess has no such rule: the
   * file holds the results as played, and a note says so.
   */
  struckTeamIds: ReadonlySet<string> = new Set(),
): SwtExportFile[] {
  const stem = swtFileStem(tournament.name);
  const type = tournament.type;

  if (isSystem(type, "SWISS", "ROUND_ROBIN")) {
    checkRoundSystems(rounds, [type]);
    const { bytes, notes } = buildSwtExport(
      tournamentData(tournament, type),
      players.map(player),
      individualRounds(rounds, () => true),
    );
    return [{ fileName: `${stem}.swt`, bytes, notes }];
  }

  if (isSystem(type, "WAM")) return wamFiles(tournament, players, rounds, stem);

  if (isTeamSystem(type) && isSystem(type, "SWISS_TEAM", "RR_TEAM")) {
    checkRoundSystems(rounds, [isSystem(type, "SWISS_TEAM") ? "SWISS" : "ROUND_ROBIN", type]);
    const boards = tournament.boardCount ?? 0;
    const roster = new Map(teams.map((t) => [t.id, new Set(t.members.map((m) => m.playerId))]));
    const teamRounds: SwtTeamRound[] = rounds
      .filter((r) => r.teamPairings.length > 0)
      .map((r) => ({
        roundNumber: r.roundNumber,
        status: r.status,
        matches: [...r.teamPairings]
          .sort((a, b) => a.matchNumber - b.matchNumber)
          .map((m) => {
            const home = roster.get(m.homeTeamId) ?? new Set<string>();
            const away = m.awayTeamId ? (roster.get(m.awayTeamId) ?? new Set<string>()) : new Set<string>();
            return {
              homeTeamId: m.homeTeamId,
              awayTeamId: m.awayTeamId,
              boards: m.boardPairings.map((b) => ({
                boardNumber: b.boardNumber,
                whitePlayerId: b.whitePlayerId,
                blackPlayerId: b.blackPlayerId,
                result: swtBoardResult(b),
                whiteIsHome: boardWhiteIsHome(b, home, away, m.awayTeamId === null),
              })),
            };
          }),
      }));
    const { bytes, notes } = buildSwtTeamExport(
      { ...tournamentData(tournament, type), boardCount: boards },
      players.map(player),
      teams.map((t) => ({
        id: t.id,
        name: t.name,
        startingRank: t.startingRank,
        members: [...t.members].sort((a, b) => a.boardNumber - b.boardNumber).map((m) => m.playerId),
      })),
      teamRounds,
    );
    notes.push(...leagueSwtNotes(tournament.league));
    const names = new Map(teams.map((t) => [t.id, t.name]));
    notes.push(...reportSwtNotes(rounds, (id) => (id ? (names.get(id) ?? id) : "bye")));
    const struck = teams.filter((t) => struckTeamIds.has(t.id)).map((t) => t.name);
    if (struck.length > 0) {
      notes.push({
        code: "NOT_REPRESENTABLE",
        message: `The matches of ${struck.join(", ")} are struck in OpenPairing's table (league regulation: a team withdrawn with too few matches played); SwissChess has no such rule, so the file holds the results as played and SwissChess counts them.`,
        context: { struckTeams: struck },
      });
    }
    // League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): the matches a withdrawn
    // team lost by forfeit by rule; a match scored without boards (a lineup
    // division without lineups) has no board SwissChess could hold.
    const forfeited = rounds.flatMap((r) =>
      r.teamPairings
        .filter((m) => m.withdrawalForfeit)
        .map((m) => ({ round: r.roundNumber, home: names.get(m.homeTeamId) ?? m.homeTeamId, away: m.awayTeamId ? (names.get(m.awayTeamId) ?? m.awayTeamId) : "bye", boardless: m.boardPairings.length === 0 })),
    );
    if (forfeited.length > 0) {
      const boardless = forfeited.filter((m) => m.boardless);
      notes.push({
        code: "NOT_REPRESENTABLE",
        message:
          `${forfeited.length} match(es) are scored lost by forfeit because a team withdrew (SVW WTO § 8 (2)); the file holds them as forfeits` +
          (boardless.length > 0
            ? `, except ${boardless.map((m) => `round ${m.round} ${m.home} – ${m.away}`).join(", ")}: scored without boards, absent from the file.`
            : "."),
        context: { withdrawalForfeits: forfeited.map(({ round, home, away }) => ({ round, home, away })) },
      });
    }
    return [{ fileName: `${stem}.swt`, bytes, notes }];
  }

  throw new SwtExportNotSupportedError(
    "TYPE",
    `A ${type} tournament has no SwissChess file layout (Swiss, round robin, WAM groups and team Swiss / round robin can be exported).`,
  );
}

/** A WAM: one round robin per group, from the group rounds (the finals are knockout and not written). */
function wamFiles(
  tournament: SwtTournamentRow,
  players: readonly SwtPlayerRow[],
  rounds: readonly SwtRoundRow[],
  stem: string,
): SwtExportFile[] {
  const groupRounds = rounds.filter((r) => r.wamPhase === null || r.wamPhase === "GROUP");
  checkRoundSystems(groupRounds, ["WAM", "ROUND_ROBIN"]);
  const groups = [...new Set(players.map((p) => p.group?.trim() ?? "").filter((g) => g !== ""))].sort(
    compareWamGroupNames,
  );
  if (groups.length === 0) {
    throw new SwtExportNotSupportedError("TYPE", "The WAM has no groups yet; a SwissChess file holds one group.");
  }
  const ungrouped = players.filter((p) => !p.group?.trim()).length;
  return groups.map((group) => {
    const members = players.filter((p) => p.group?.trim() === group);
    const ids = new Set(members.map((p) => p.id));
    const groupRoundsOf = individualRounds(groupRounds, (p) => ids.has(p.whitePlayerId));
    const { bytes, notes } = buildSwtExport(
      { ...tournamentData(tournament, "ROUND_ROBIN"), name: `${tournament.name} - ${group}`, rounds: Math.max(groupRoundsOf.length, members.length - 1 + (members.length % 2), 1) },
      members.map(player),
      groupRoundsOf,
    );
    if (ungrouped > 0) {
      notes.unshift({
        code: "NOT_REPRESENTABLE",
        message: `${ungrouped} player(s) of the WAM have no group and are in none of the group files.`,
        context: { count: ungrouped },
      });
    }
    return { fileName: `${stem}-${swtFileStem(group)}.swt`, bytes, notes, group };
  });
}
