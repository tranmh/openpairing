/**
 * What a team official sees (docs/plans/team-leagues.md, Phase 5): the team
 * overview ("my team": its matches with their report state) and one match
 * (its facts, the own lineup with the squad, the opponent's lineup as the
 * release flag allows, the boards, the report with what the official may do,
 * the trail, the postponement requests).
 *
 * Privacy (the Phase 4 rule): the opponent appears by names only — its team
 * name, its lineup's board / name pairs when released
 * (`opponentLineupVisible`), the names on the built boards. Never its squad
 * list, e-mail, birth date or identity keys; the own squad goes through the
 * existing projection (`lineupSquadEntryJson`, inside `matchLineupsJson`),
 * which carries none of them either (`Team.squadSnapshot` stays in the global
 * omit).
 */
import { db } from "@/lib/db";
import { fixtureJson, teamFixtures } from "./fixtures";
import { loadTournamentFixtures } from "./fixtures-load";
import { matchFactsJson } from "./match-facts";
import { loadMatchFacts } from "./match-facts-load";
import { matchLineupsJson } from "./lineup-route";
import { LINEUP_DIVISION_SELECT, loadMatchLineupContext } from "./lineup-load";
import {
  allowedReportActions,
  boardsHaveResults,
  captainMayChangeLineup,
  opponentLineupVisible,
  reportAwaitsApproval,
  type ReportActor,
  type ReportEntrySide,
  type ReportMode,
  type ReportSide,
  type TeamOfficialRoleName,
} from "./match-report";
import { loadReportTrail, readReportMatch, reportJson, reportStateOf, reportUserNames, sideOfTeam } from "./match-report-apply";
import { officialFindingsJson } from "./lineup-findings";
import { POSTPONEMENT_SELECT, postponementJson } from "./postponement-apply";
import { officialPostponementJson } from "./postponement-route";
import { isLineupDivision } from "./lineup-mode";

/** The role a team official acts in: captain before deputy before mail recipient. */
export function actingRole(roles: readonly TeamOfficialRoleName[]): TeamOfficialRoleName {
  if (roles.includes("CAPTAIN")) return "CAPTAIN";
  if (roles.includes("DEPUTY")) return "DEPUTY";
  return "MAIL_RECIPIENT";
}

const DIVISION_VIEW_SELECT = {
  ...LINEUP_DIVISION_SELECT,
  name: true,
  publicSlug: true,
  leagueReportEntrySide: true,
  leagueReportMode: true,
  leagueEntryWindowHours: true,
  leagueReleaseLineups: true,
  leagueReleaseResults: true,
} as const;

function divisionSettingsJson(d: { leagueReportEntrySide: string; leagueReportMode: string; leagueEntryWindowHours: number | null; leagueReleaseLineups: boolean; leagueReleaseResults: boolean }) {
  return {
    entrySide: d.leagueReportEntrySide as ReportEntrySide,
    reportMode: d.leagueReportMode as ReportMode,
    entryWindowHours: d.leagueEntryWindowHours,
    releaseLineups: d.leagueReleaseLineups,
    releaseResults: d.leagueReleaseResults,
  };
}

/** The team overview of a team official. Null: no such team. */
export async function loadCaptainTeamView(teamId: string, roles: readonly TeamOfficialRoleName[]) {
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      name: true,
      active: true,
      tournamentId: true,
      participationConfirmedAt: true,
      leagueClub: { select: { id: true, name: true } },
      tournament: { select: { event: { select: { kind: true, participationDeadline: true } } } },
    },
  });
  if (!team) return null;
  const division = await db.tournament.findUniqueOrThrow({ where: { id: team.tournamentId }, select: DIVISION_VIEW_SELECT });
  const fixtures = teamFixtures(await loadTournamentFixtures(team.tournamentId), team.id);
  const reports = await db.teamPairing.findMany({
    where: { id: { in: fixtures.map((f) => f.teamPairingId) } },
    select: { id: true, reportStatus: true, reportedSide: true, reportLate: true, confirmedById: true },
  });
  const reportOf = new Map(reports.map((r) => [r.id, r]));
  const openRequests = await db.postponementRequest.groupBy({
    by: ["teamPairingId"],
    where: { teamPairingId: { in: fixtures.map((f) => f.teamPairingId) }, status: { in: ["REQUESTED", "CONSENTED", "DECLINED"] } },
    _count: { _all: true },
  });
  const openOf = new Map(openRequests.map((r) => [r.teamPairingId, r._count._all]));
  return {
    team: { id: team.id, name: team.name, active: team.active, club: team.leagueClub },
    // League WTO port, phase 3: the season's participation confirmation, confirmable by a captain / deputy.
    participation:
      team.tournament.event?.kind === "LEAGUE_SEASON"
        ? {
            confirmedAt: team.participationConfirmedAt?.toISOString() ?? null,
            deadline: team.tournament.event.participationDeadline?.toISOString() ?? null,
            canConfirm: roles.some((r) => r === "CAPTAIN" || r === "DEPUTY"),
          }
        : null,
    division: { id: division.id, name: division.name, publicSlug: division.publicSlug, leagueMode: isLineupDivision(division), ...divisionSettingsJson(division) },
    roles: [...roles],
    matches: fixtures.map((f) => {
      const r = reportOf.get(f.teamPairingId);
      const side: ReportSide = f.home.id === team.id ? "HOME" : "AWAY";
      return {
        ...fixtureJson(f, { remarks: "public" }),
        side,
        report: r
          ? {
              status: r.reportStatus,
              reportedSide: r.reportedSide,
              late: r.reportLate,
              // CONFIRM: the other side confirms or disputes; DIRECT: an entry standing by
              // rule may still be disputed; DIRECTOR: the director answers (a dispute stays possible).
              awaitsYourAnswer:
                r.reportedSide !== side &&
                ((r.reportStatus === "ENTERED" && division.leagueReportMode === "CONFIRM") ||
                  (r.reportStatus === "CONFIRMED" && r.confirmedById === null && division.leagueReportMode === "DIRECT")),
              awaitsApproval: reportAwaitsApproval(r.reportStatus),
            }
          : null,
        openPostponements: openOf.get(f.teamPairingId) ?? 0,
      };
    }),
  };
}

export type CaptainTeamView = NonNullable<Awaited<ReturnType<typeof loadCaptainTeamView>>>;

/**
 * One match as a team official of `teamId` sees it. Null: not a match of the
 * team (the same 404 as a match that does not exist).
 */
export async function loadCaptainMatchView(input: {
  teamId: string;
  matchId: string;
  roles: readonly TeamOfficialRoleName[];
  userId: string;
  /** The grant has ended (a withdrawn team, a completed division, a past season): read only (review m9). */
  grantEnded?: string | null;
}) {
  const team = await db.team.findUnique({ where: { id: input.teamId }, select: { tournamentId: true } });
  if (!team) return null;
  const division = await db.tournament.findUniqueOrThrow({ where: { id: team.tournamentId }, select: DIVISION_VIEW_SELECT });
  const match = await readReportMatch(db, division.id, input.matchId);
  if (!match) return null;
  const side = sideOfTeam(match, input.teamId);
  if (!side) return null;
  const sideKey = side === "HOME" ? "home" : "away";
  const otherKey = side === "HOME" ? "away" : "home";
  const leagueMode = isLineupDivision(division);

  const facts = (await loadMatchFacts(division.id, { teamPairingIds: [match.id] })).get(match.id) ?? null;
  const lineups = leagueMode
    ? await db.$transaction(async (tx) => {
        const ctx = await loadMatchLineupContext(tx, division, match.id);
        return ctx ? matchLineupsJson(tx, ctx) : null;
      })
    : null;
  const boardsBuilt = match.boardPairings.length > 0;
  const own = lineups?.[sideKey] ?? null;
  const other = lineups?.[otherKey] ?? null;
  const ownSubmitted = own?.lineup != null;
  const opponentSubmitted = other?.lineup != null;
  const showOther = opponentLineupVisible({ releaseLineups: division.leagueReleaseLineups, boardsBuilt, ownSubmitted, opponentSubmitted });

  const role = actingRole(input.roles);
  const actor: ReportActor = { kind: "teamOfficial", side, role, userId: input.userId };
  const state = reportStateOf(match);
  // A completed round takes no captain step (the director reopens it) but the
  // dispute of a DIRECT entry standing by rule; an ended grant reads only.
  const allowed =
    leagueMode && match.awayTeamId !== null && !input.grantEnded
      ? allowedReportActions(
          state,
          {
            entrySide: division.leagueReportEntrySide as ReportEntrySide,
            mode: division.leagueReportMode as ReportMode,
            isBye: false,
            hasBoards: boardsBuilt,
            resultsEntered: boardsHaveResults(match.boardPairings),
            tiebreakRound: match.round.koTiebreakStage !== null,
          },
          actor,
          { roundCompleted: match.round.status === "COMPLETED" },
        )
      : [];
  const [names, trail, disputes, postponements] = await Promise.all([
    reportUserNames(db, match),
    loadReportTrail(db, division.id, match.id),
    db.resultDispute.findMany({
      where: { boardPairing: { teamPairingId: match.id }, raisedByUserId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, boardPairingId: true, claimedResult: true, reason: true, status: true, raisedBySide: true, resolution: true, createdAt: true },
    }),
    db.postponementRequest.findMany({ where: { teamPairingId: match.id }, orderBy: { createdAt: "desc" }, select: POSTPONEMENT_SELECT }),
  ]);
  const windowEndsAt =
    division.leagueEntryWindowHours !== null && (facts?.at ?? match.scheduledAt)
      ? new Date((facts?.at ?? match.scheduledAt)!.getTime() + division.leagueEntryWindowHours * 3600_000).toISOString()
      : null;

  return {
    division: { id: division.id, name: division.name, leagueMode, ...divisionSettingsJson(division) },
    match: {
      id: match.id,
      roundNumber: match.round.roundNumber,
      roundStatus: match.round.status,
      side,
      home: { id: match.homeTeam.id, name: match.homeTeam.name },
      away: match.awayTeam ? { id: match.awayTeam.id, name: match.awayTeam.name } : null,
      homeScore: match.homeScore,
      awayScore: match.awayScore,
      facts: facts ? matchFactsJson(facts, { remarks: "public" }) : null,
    },
    lineup: own
      ? {
          // Final review: no user id of who submitted (possibly the director's).
          own: {
            team: own.team,
            squadSource: own.squadSource,
            squad: own.squad,
            players: own.players,
            // League WTO port, phase 4: the own lineup's findings, without who accepted them.
            lineup: own.lineup ? { ...own.lineup, submittedById: null, findings: officialFindingsJson(own.lineup.findings) } : null,
            violations: own.violations,
          },
          opponent: other
            ? {
                team: { id: other.team.id, name: other.team.name },
                submitted: other.lineup !== null,
                visible: showOther,
                entries: showOther && other.lineup ? other.lineup.entries.map((e) => ({ board: e.board, name: e.name })) : null,
                // The opponent's findings name its players: shown only with its lineup's names.
                findings: showOther && other.lineup ? officialFindingsJson(other.lineup.findings) : null,
              }
            : null,
          boardCount: lineups!.boardCount,
          boardsBuilt: lineups!.boardsBuilt,
          lockedBoard: lineups!.lockedBoard,
          // Review M4: both lineups are in — only the director changes this one now.
          lockedForCaptain: Boolean(input.grantEnded) || !captainMayChangeLineup({ ownSubmitted, opponentSubmitted }),
          rules: lineups!.rules,
          settings: lineups!.settings,
          bye: lineups!.bye,
          tiebreakRound: lineups!.tiebreakRound,
        }
      : null,
    boards: match.boardPairings.map((b) => ({
      id: b.id,
      boardNumber: b.boardNumber,
      whiteIsHome: b.whiteIsHome,
      white: b.whitePlayer?.name ?? null,
      black: b.blackPlayer?.name ?? null,
      seated: b.blackPlayerId !== null && b.whitePlayerId !== null,
      result: b.result,
      officialResult: b.officialResult,
    })),
    report: { ...reportJson(match, names), allowed, role, windowEndsAt },
    disputes: disputes.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    trail,
    // No user ids in a team official's answer (review m11).
    postponements: postponements.map((r) => officialPostponementJson(postponementJson(r))),
    grantEnded: input.grantEnded ?? null,
  };
}

export type CaptainMatchView = NonNullable<Awaited<ReturnType<typeof loadCaptainMatchView>>>;
