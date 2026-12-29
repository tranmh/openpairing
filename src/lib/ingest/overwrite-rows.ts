/**
 * The rows an SWT overwrite (`overwrite.ts`) writes for the file's rounds
 * and team rosters, built from the file and the id maps of the write (file
 * pairing number → player id, file team starting rank → team id). Pure: no
 * DB. Every player and team the file references must resolve; one that does
 * not is an internal inconsistency between the plan and the write, and the
 * build throws `SwtOverwriteMappingError` so the transaction writes nothing
 * (all or nothing: a game is never dropped, a black player never becomes a
 * bye). The route answers it as a 500 through `route()`.
 */
import type { Prisma, RoundStatus } from "@/generated/prisma/client";
import type { PlannedTeamMatch } from "@/lib/pairing/round-generation/plan";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import type { TrfImportRound } from "@/lib/trf/transform";
import type { TeamImportRound, TeamImportTeam } from "./team-import";
import { importedTeamRoundStatus } from "./persist-team";

/** Where in the file a reference failed to resolve. */
export interface MappingWhere {
  round?: number;
  /** Team rounds: the match's place in the round (1-based). */
  match?: number;
  board?: number;
  pairingNumber?: number;
  teamRank?: number;
}

/** A player or team of the file has no row in the write: nothing may be written. */
export class SwtOverwriteMappingError extends Error {
  constructor(
    readonly where: MappingWhere,
    detail: string,
  ) {
    const at = [
      where.round !== undefined ? `round ${where.round}` : null,
      where.match !== undefined ? `match ${where.match}` : null,
      where.board !== undefined ? `board ${where.board}` : null,
      where.round === undefined && where.teamRank !== undefined ? `roster of team ${where.teamRank}` : null,
    ].filter(Boolean);
    super(`SWT overwrite: ${at.join(", ")}: ${detail}`);
    this.name = "SwtOverwriteMappingError";
  }
}

function player(map: ReadonlyMap<number, string>, pn: number, where: MappingWhere, role: string): string {
  const id = map.get(pn);
  if (id === undefined) {
    throw new SwtOverwriteMappingError({ ...where, pairingNumber: pn }, `pairing number ${pn} (${role}) has no player here`);
  }
  return id;
}

function team(map: ReadonlyMap<number, string>, rank: number, where: MappingWhere, role: string): string {
  const id = map.get(rank);
  if (id === undefined) {
    throw new SwtOverwriteMappingError({ ...where, teamRank: rank }, `team ${rank} (${role}) has no team here`);
  }
  return id;
}

export interface IndividualRoundRows {
  roundNumber: number;
  status: RoundStatus;
  pairings: Omit<Prisma.PairingCreateManyInput, "roundId">[];
}

/** The pairings of every round of an individual file. A bye (`blackPairingNumber === null`) is a row without black. */
export function individualRoundRows(rounds: readonly TrfImportRound[], playerId: ReadonlyMap<number, string>): IndividualRoundRows[] {
  return rounds.map((r) => ({
    roundNumber: r.roundNumber,
    status: r.status,
    pairings: r.pairings.map((p) => {
      const where = { round: r.roundNumber, board: p.boardNumber };
      return {
        boardNumber: p.boardNumber,
        whitePlayerId: player(playerId, p.whitePairingNumber, where, "white"),
        blackPlayerId: p.blackPairingNumber === null ? null : player(playerId, p.blackPairingNumber, where, "black"),
        result: p.result,
        isManual: p.isManual,
      };
    }),
  }));
}

export interface TeamRoster {
  teamRank: number;
  teamId: string;
  /** In board (roster) order. */
  playerIds: string[];
}

/** Every team's roster of a team file, in the file's team order. */
export function teamRosterRows(
  teams: readonly TeamImportTeam[],
  playerId: ReadonlyMap<number, string>,
  teamId: ReadonlyMap<number, string>,
): TeamRoster[] {
  return teams.map((t) => ({
    teamRank: t.startingRank,
    teamId: team(teamId, t.startingRank, { teamRank: t.startingRank }, "roster"),
    playerIds: t.members.map((pn) => player(playerId, pn, { teamRank: t.startingRank }, "member")),
  }));
}

export interface TeamRoundRows {
  roundNumber: number;
  status: RoundStatus;
  matches: PlannedTeamMatch[];
}

/**
 * The matches and boards of every round of a team file, with the match
 * scores (`calculateTeamMatchScore`; a team bye scores the bye points on
 * every board). `memberIds`: team starting rank → its members' ids.
 */
export function teamRoundRows(
  rounds: readonly TeamImportRound[],
  playerId: ReadonlyMap<number, string>,
  teamId: ReadonlyMap<number, string>,
  memberIds: ReadonlyMap<number, ReadonlySet<string>>,
  settings: { boardCount: number; pointsForBye: number },
): TeamRoundRows[] {
  return rounds.map((r) => ({
    roundNumber: r.roundNumber,
    status: importedTeamRoundStatus(r),
    matches: r.matches.map((m, i) => {
      const at = { round: r.roundNumber, match: i + 1 };
      const homeTeamId = team(teamId, m.homeTeam, at, "home");
      const awayTeamId = m.awayTeam === null ? null : team(teamId, m.awayTeam, at, "away");
      const boards = m.boards.map((b) => {
        const where = { ...at, board: b.boardNumber };
        return {
          boardNumber: b.boardNumber,
          whitePlayerId: player(playerId, b.whitePairingNumber, where, "white"),
          blackPlayerId: b.blackPairingNumber === null ? null : player(playerId, b.blackPairingNumber, where, "black"),
          result: b.result,
          whiteIsHome: b.whiteIsHome,
        };
      });
      const members = (rank: number, role: string) => {
        const ids = memberIds.get(rank);
        if (!ids) throw new SwtOverwriteMappingError({ ...at, teamRank: rank }, `team ${rank} (${role}) has no roster here`);
        return ids;
      };
      const score =
        m.awayTeam === null
          ? { homeScore: settings.boardCount * settings.pointsForBye, awayScore: 0 }
          : calculateTeamMatchScore(boards, members(m.homeTeam, "home"), members(m.awayTeam, "away"));
      return { homeTeamId, awayTeamId, ...score, boards };
    }),
  }));
}
