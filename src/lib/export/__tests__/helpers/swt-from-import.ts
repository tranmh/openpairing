/**
 * An import shape (`TrfImportInput` of the individual importers,
 * `TeamImportInput` of the team importers) → the `.SWT` exporter's input.
 * Pure. It closes the loop `parseSwt → export → parseSwt` (the round-trip
 * tests) and converts any imported file (TRF, `.SWT`) to `.SWT` without a
 * database. Player ids are the pairing numbers as strings, team ids the
 * team starting ranks.
 */
import type { TeamImportInput } from "@/lib/ingest/team-import";
import type { TrfImportInput, TrfImportPlayer } from "@/lib/trf/transform";
import { normalizeBirthDate } from "@/lib/validations/player";
import type {
  SwtPlayer,
  SwtRound,
  SwtTeam,
  SwtTeamRound,
  SwtTeamTournamentData,
  SwtTournamentData,
} from "../../swt-export";

type ImportTournament = TrfImportInput["tournament"];

function date(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function tournamentData(t: ImportTournament): SwtTournamentData {
  return {
    name: t.name,
    type: t.type,
    location: t.location ?? null,
    federation: t.federation ?? null,
    chiefArbiter: t.chiefArbiter ?? null,
    deputyArbiter: t.deputyChiefArbiter ?? null,
    dateFrom: date(t.dateFrom),
    dateTo: date(t.dateTo),
    timeControl: t.timeControl ?? null,
    rounds: t.rounds,
  };
}

function player(p: TrfImportPlayer): SwtPlayer {
  return {
    id: String(p.pairingNumber),
    name: p.name,
    startingRank: p.startingRank,
    club: p.club ?? null,
    ratingNational: p.ratingNational ?? 0,
    ratingInternational: p.ratingInternational ?? 0,
    fideId: p.fideId ?? null,
    nationalId: p.nationalId ?? null,
    pkz: p.pkz ?? null,
    birthDate: normalizeBirthDate(p.birthDate),
    federation: p.federation ?? null,
    sex: p.sex ?? null,
    title: p.title ?? null,
    active: p.active,
  };
}

/** `TrfImportInput` → the arguments of `buildSwtExport`. */
export function swtInputFromImport(input: TrfImportInput): {
  tournament: SwtTournamentData;
  players: SwtPlayer[];
  rounds: SwtRound[];
} {
  return {
    tournament: tournamentData(input.tournament),
    players: input.players.map(player),
    rounds: input.rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      pairings: r.pairings.map((g) => ({
        whitePlayerId: String(g.whitePairingNumber),
        blackPlayerId: g.blackPairingNumber === null ? null : String(g.blackPairingNumber),
        result: g.result,
        boardNumber: g.boardNumber,
      })),
    })),
  };
}

/** `TeamImportInput` → the arguments of `buildSwtTeamExport`. */
export function swtTeamInputFromImport(input: TeamImportInput): {
  tournament: SwtTeamTournamentData;
  players: SwtPlayer[];
  teams: SwtTeam[];
  rounds: SwtTeamRound[];
} {
  return {
    tournament: { ...tournamentData(input.tournament), boardCount: input.tournament.boardCount ?? 1 },
    players: input.players.map(player),
    teams: input.teams.map((t) => ({
      id: String(t.startingRank),
      name: t.name,
      startingRank: t.startingRank,
      members: t.members.map(String),
    })),
    rounds: input.rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      matches: r.matches.map((m) => ({
        homeTeamId: String(m.homeTeam),
        awayTeamId: m.awayTeam === null ? null : String(m.awayTeam),
        boards: m.boards.map((b) => ({
          boardNumber: b.boardNumber,
          whitePlayerId: String(b.whitePairingNumber),
          blackPlayerId: b.blackPairingNumber === null ? null : String(b.blackPairingNumber),
          result: b.result,
          whiteIsHome: b.whiteIsHome,
        })),
      })),
    })),
  };
}
