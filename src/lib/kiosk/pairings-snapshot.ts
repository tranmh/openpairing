import { parallelBracketRound } from "@/lib/knockout/parallel-rounds";
import { startsSplit } from "@/lib/knockout/split-start";
import type { TimeControlType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { encounterScoreOf } from "./shared";
import { isSystem, isTeamTournament, isTeamSystem } from "@/lib/tournament-types";
import { resolveChess960Sp } from "@/lib/chess960";
import { resolveMatchFacts } from "@/lib/league/match-facts-load";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import { loadPublicResultView } from "@/lib/league/report-display-load";
import { lineupNamesPublicFor } from "@/lib/league/public-lineup-players";
import { kioskTeamMatch } from "./report-marks";
import type { EffectiveMatchFacts } from "@/lib/league/match-facts";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { compareWamGroupNames } from "@/lib/wam/group-order";
import type {
  KioskChess960Info,
  KioskMatchFacts,
  KioskPairingRowIndividual,
  KioskPairingsSnapshot,
  KioskStageContext,
} from "./types";
import { fetchTournamentMeta, liveGameRefsForRound, now } from "./shared";
import { loadKioskStages, stageLabelFor } from "./stage-pipeline";
import { isStruckMatch, loadStruckTeamsOf } from "@/lib/league/struck-matches";

export async function getPairingsSnapshot(
  tournamentId: string,
  selectedRound?: number,
  /** `everyStage`: a selected round of another stage is shown too (the hall print of an earlier stage's round). */
  options: { everyStage?: boolean } = {},
): Promise<KioskPairingsSnapshot> {
  const t = await fetchTournamentMeta(tournamentId);
  const current = await loadKioskStages(tournamentId);
  const roundStage =
    options.everyStage && selectedRound !== undefined ? current.stages.find((s) => s.roundNumbers.includes(selectedRound)) : undefined;
  const pipeline = roundStage ? { ...current, activeStage: roundStage, roundNumbers: roundStage.roundNumbers } : current;
  // A kiosk shows the stage being played. Without the filter `availableRounds` would
  // be a flat cross-stage list (round numbering is continuous), so a spectator would
  // be offered rounds that belong to a finished qualifier as if they were live.
  const isTeam = pipeline.activeStage
    ? isTeamSystem(pipeline.activeStage.pairingSystem)
    : isTeamTournament(t.type);
  const isWam = pipeline.activeStage
    ? isSystem(pipeline.activeStage.pairingSystem, "WAM")
    : isSystem(t.type, "WAM");

  const rounds = await db.round.findMany({
    where: {
      tournamentId,
      ...(pipeline.activeStage ? { stageId: pipeline.activeStage.id } : {}),
    },
    orderBy: { roundNumber: "asc" },
    select: {
      id: true,
      roundNumber: true,
      status: true,
      chess960Sp: true,
      koBracketType: true,
      koRoundIndex: true,
      koTiebreakStage: true,
    },
  });

  const paired = rounds.filter(
    (r) => r.status === "PAIRED" || r.status === "IN_PROGRESS" || r.status === "COMPLETED",
  );

  if (paired.length === 0) {
    return {
      variant: "empty",
      tournamentName: t.name,
      tournamentType: t.type,
      updatedAt: now(),
      ...pipeline.context,
    };
  }

  // Prefer the currently-active round (PAIRED or IN_PROGRESS) so spectators
  // see what's happening *now*. Fall back to the latest completed round when
  // nothing is active, and finally to whatever paired round exists. A round
  // robin (and the WAM group phase) writes its whole schedule as PAIRED at
  // once: the round being played is the FIRST unfinished one, not the last.
  const active = paired.filter(
    (r) => r.status === "PAIRED" || r.status === "IN_PROGRESS",
  );
  const completed = paired.filter((r) => r.status === "COMPLETED");
  const defaultRound = active.length
    ? active[0].roundNumber
    : completed.length
      ? completed[completed.length - 1].roundNumber
      : paired[paired.length - 1].roundNumber;
  const round = selectedRound ?? defaultRound;
  // Only a paired round can be shown (`availableRounds`): a selected round
  // still PENDING (or of another stage) falls back like an unknown one.
  const roundRec = paired.find((r) => r.roundNumber === round) ?? paired[paired.length - 1];
  const availableRounds = paired.map((r) => ({ roundNumber: r.roundNumber, status: r.status }));
  const chess960: KioskChess960Info | null = t.chess960
    ? { mode: t.chess960Mode, sp: resolveChess960Sp({ tournament: t, round: roundRec }) }
    : null;
  const stageMeta: KioskStageContext = {
    ...pipeline.context,
    stageRoundLabel: stageLabelFor(pipeline, roundRec, t.koTotalRounds),
  };

  if (isTeam) {
    const teamPairings = await db.teamPairing.findMany({
      where: { roundId: roundRec.id },
      orderBy: TEAM_MATCH_ORDER,
      include: {
        homeTeam: { select: { id: true, name: true, leagueClubId: true, active: true } },
        awayTeam: { select: { id: true, name: true, active: true } },
        boardPairings: {
          orderBy: { boardNumber: "asc" },
          include: {
            whitePlayer: { select: { name: true } },
            blackPlayer: { select: { name: true } },
          },
        },
      },
    });
    const liveRefs = await liveGameRefsForRound(roundRec.id);
    const matchOf = matchesOf(teamPairings);
    const view = await loadPublicResultView(t.id, teamPairings);
    // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match is
    // shown struck (read only with a withdrawn team in the round).
    const struck = await loadStruckTeamsOf(db, t.id, teamPairings);
    // Team leagues, Phase 3: each match's date, venue and postponed marker — a
    // division of a league season only (review finding 12: any other team
    // tournament's kiosk is unchanged, no round date repeated per match).
    const facts = (await loadIsLeagueDivision({ type: t.type, eventId: t.eventId ?? null, remoteLeagueSeason: t.remoteLeagueSeason }))
      ? await resolveMatchFacts(
          t.id,
          teamPairings.map((tp) => ({ ...tp, roundNumber: roundRec.roundNumber, homeClubId: tp.homeTeam.leagueClubId ?? null })),
        )
      : new Map<string, EffectiveMatchFacts>();
    return {
      variant: "team",
      tournamentName: t.name,
      tournamentType: t.type,
      round: roundRec.roundNumber,
      roundStatus: roundRec.status,
      availableRounds,
      chess960,
      // Team leagues, Phase 5 review M1 / m19: a captain's result awaiting
      // approval marked or held back, an official score marked (the kiosk is public).
      teamPairings: teamPairings.map((raw) => {
        const { match: tp, marks } = kioskTeamMatch(raw, view);
        // Phase 6 review M1: a lineup division names the boards once its lineup rule allows.
        const named = lineupNamesPublicFor(t, tp, marks.report === "held");
        return {
          id: tp.id,
          ...matchOf(tp),
          ...formatOf(tp),
          homeTeam: { id: tp.homeTeam.id, name: tp.homeTeam.name },
          awayTeam: tp.awayTeam ? { id: tp.awayTeam.id, name: tp.awayTeam.name } : null,
          homeScore: tp.homeScore,
          awayScore: tp.awayScore,
          facts: kioskMatchFacts(facts.get(tp.id)),
          boards: tp.boardPairings.map((bp) => ({
            boardNumber: bp.boardNumber,
            whitePlayerName: named ? (bp.whitePlayer?.name ?? "") : "",
            blackPlayerName: named ? (bp.blackPlayer?.name ?? null) : bp.blackPlayerId ? "" : null,
            result: bp.result,
            ...(marks.official && bp.officialResult && bp.officialResult !== bp.result ? { officialResult: bp.officialResult } : {}),
            chess960Sp: bp.chess960Sp,
            liveGame: liveRefs.get(bp.id) ?? null,
          })),
          ...marks,
          ...(named ? {} : { lineupsHidden: true as const }),
          ...(isStruckMatch(raw, struck) ? { struck: true as const } : {}),
        };
      }),
      updatedAt: now(),
      ...stageMeta,
    };
  }

  // Double elimination: the rounds of both brackets played at the same time are one list, their boards are numbered together.
  const heads = paired.filter((r) => !r.koTiebreakStage);
  const double =
    t.koBracketFormat === "DOUBLE_ELIMINATION" && !roundRec.koTiebreakStage
      ? await db.tournament.findUnique({ where: { id: t.id }, select: { koBracketFormat: true, koAllStartUpper: true } })
      : null;
  const beside = double && parallelBracketRound(heads, heads.indexOf(roundRec), startsSplit(double));
  const roundIds = [roundRec.id, ...(beside ? [beside.id] : [])];

  const pairings = await db.pairing.findMany({
    where: beside ? { roundId: { in: roundIds } } : { roundId: roundRec.id },
    orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
    include: {
      whitePlayer: { select: { id: true, name: true, group: true } },
      blackPlayer: { select: { id: true, name: true, group: true } },
    },
  });
  const liveRefs = new Map((await Promise.all(roundIds.map(liveGameRefsForRound))).flatMap((refs) => [...refs]));

  const matchOf = matchesOf(pairings);
  const rows: KioskPairingRowIndividual[] = pairings.map((p) => ({
    ...encounterScoreOf(p),
    ...matchOf(p),
    ...formatOf(p),
    id: p.id,
    boardNumber: p.boardNumber,
    whitePlayer: { id: p.whitePlayer.id, name: p.whitePlayer.name },
    blackPlayer: p.blackPlayer ? { id: p.blackPlayer.id, name: p.blackPlayer.name } : null,
    result: p.result,
    group: p.whitePlayer.group ?? null,
    chess960Sp: p.chess960Sp,
    liveGame: liveRefs.get(p.id) ?? null,
  }));

  if (isWam) {
    const grouped = new Map<string, KioskPairingRowIndividual[]>();
    for (const row of rows) {
      const key = row.group ?? "?";
      const list = grouped.get(key) ?? [];
      list.push(row);
      grouped.set(key, list);
    }
    const groups = Array.from(grouped.entries())
      .sort(([a], [b]) => compareWamGroupNames(a, b))
      .map(([groupName, pairings]) => ({ groupName, pairings }));

    return {
      variant: "wam",
      tournamentName: t.name,
      tournamentType: t.type,
      round: roundRec.roundNumber,
      roundStatus: roundRec.status,
      availableRounds,
      chess960,
      groups,
      updatedAt: now(),
      ...stageMeta,
    };
  }

  return {
    variant: "individual",
    tournamentName: t.name,
    tournamentType: t.type,
    round: roundRec.roundNumber,
    roundStatus: roundRec.status,
    availableRounds,
    chess960,
    pairings: rows,
    updatedAt: now(),
    ...stageMeta,
  };
}

/** Names the match of a game where it has several in this round. */
function matchesOf(rows: readonly { roundId: string; koBracketSlot: number | null }[]) {
  const key = (r: (typeof rows)[number]) => (r.koBracketSlot == null ? null : `${r.roundId}-${r.koBracketSlot}`);
  const games = new Map<string | null, number>();
  for (const r of rows) games.set(key(r), (games.get(key(r)) ?? 0) + 1);
  return (r: (typeof rows)[number]) => {
    const match = key(r);
    return match !== null && games.get(match)! > 1 ? { match } : {};
  };
}

/** The game's own format and factor; nothing in a match of one format. */
const formatOf = (p: { gameFormat: TimeControlType | null; gameWeight: number | null }) =>
  p.gameFormat ? { format: p.gameFormat, ...(p.gameWeight !== null && p.gameWeight !== 1 ? { weight: p.gameWeight } : {}) } : {};

/** A match's facts as the kiosk shows them; null: none known (no date, no venue). */
function kioskMatchFacts(f: EffectiveMatchFacts | undefined): KioskMatchFacts | null {
  if (!f || (!f.at && !f.venue && !f.postponed)) return null;
  return {
    at: f.at?.toISOString() ?? null,
    venueName: f.venue?.name ?? null,
    venueAddress: f.venue?.address ?? null,
    postponed: f.postponed,
    postponedFrom: f.postponedFrom?.toISOString() ?? null,
  };
}
