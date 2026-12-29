/**
 * The kiosk's match day of a league division (team leagues, Phase 6 item 8):
 * the round on show, each match as its public match card
 * (`loadPublicMatchCards`, src/lib/league/match-card-load.ts — the one
 * public read of a match: results per `reportVisibility`, names per the
 * lineup rule, facts with the club's public remark only).
 *
 * Which round is on show (`pickMatchDayRound`): the round a spectator wants
 * on match day is the one being played, not the last one paired — a league
 * round robin writes its whole schedule as PAIRED at once, so "the latest
 * round not completed" would be the season's last round. The rule, within
 * the stage on show:
 *
 *  1. the first round not COMPLETED that still has a match to be played — a
 *     match of two teams neither decided (`isMatchDecided`) nor postponed
 *     (`postponedFrom` set): a round left open only by a postponed match, or
 *     only waiting for the director to complete it, does not hold the screen;
 *  2. else the last round not COMPLETED (its matches are all decided or
 *     postponed: the latest results);
 *  3. else the last COMPLETED round.
 *
 * `?round=` (the polling route) shows a paired round of the stage instead.
 *
 * Not a division of a league season: `variant: "unsupported"`, without a
 * further query (the kiosk page drops the view for such a tournament).
 */
import { db } from "@/lib/db";
import { isMatchDecided, reportAwaitsApproval, type DecidableBoard } from "@/lib/league/match-decided";
import { isStruckMatch, loadStruckTeamsOf, NO_STRUCK } from "@/lib/league/struck-matches";
import { loadPublicMatchCards } from "@/lib/league/match-card-load";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import type { KioskMatchDaySnapshot } from "./types";
import { now } from "./shared";
import { loadKioskStages, stageLabelFor } from "./stage-pipeline";

const SHOWN_STATUSES = ["PAIRED", "IN_PROGRESS", "COMPLETED"] as const;

export interface MatchDayRound {
  id: string;
  roundNumber: number;
  status: string;
}

export interface MatchDayMatch {
  roundId: string;
  homeTeamId?: string;
  awayTeamId: string | null;
  reportStatus: string | null;
  postponedFrom: Date | string | null;
  boardPairings: readonly DecidableBoard[];
}

/**
 * Whether a match is still to be played on its round's match day (see the
 * module comment). `holdsResults` (final review): a division that does not
 * release captain results before approval shows a held match as open, so it
 * is still to be played for the (public) kiosk.
 */
function stillToPlay(m: MatchDayMatch, roundStatus: string, holdsResults: boolean, struck: ReadonlySet<string>): boolean {
  if (m.awayTeamId === null) return false; // a bye
  if (m.postponedFrom !== null) return false;
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match is never played.
  if (isStruckMatch(m, struck)) return false;
  if (holdsResults && roundStatus !== "COMPLETED" && reportAwaitsApproval(m.reportStatus)) return true;
  return !isMatchDecided(m, roundStatus);
}

/**
 * The round on show (the module comment's rule). `rounds`: the paired rounds
 * of the stage in round order; `matches`: the matches of its rounds not
 * COMPLETED. Null: no paired round.
 */
export function pickMatchDayRound<R extends MatchDayRound>(
  rounds: readonly R[],
  matches: readonly MatchDayMatch[],
  opts: { holdsResults?: boolean; struck?: ReadonlySet<string> } = {},
): R | null {
  const open = rounds.filter((r) => r.status !== "COMPLETED");
  const struck = opts.struck ?? NO_STRUCK;
  for (const r of open) {
    if (matches.some((m) => m.roundId === r.id && stillToPlay(m, r.status, opts.holdsResults === true, struck))) return r;
  }
  return open.at(-1) ?? rounds.at(-1) ?? null;
}

/** The paired rounds of the stage on show (`stageId`; null: every round), in round order. */
async function loadMatchDayRounds(tournamentId: string, stageId: string | null) {
  return db.round.findMany({
    where: { tournamentId, status: { in: [...SHOWN_STATUSES] }, ...(stageId ? { stageId } : {}) },
    orderBy: { roundNumber: "asc" },
    select: { id: true, roundNumber: true, status: true, koBracketType: true, koRoundIndex: true, koTiebreakStage: true },
  });
}

/** Whether the division holds captain results back from public views (`leagueReleaseResults` off). */
async function holdsResults(tournamentId: string): Promise<boolean> {
  const t = await db.tournament.findUnique({ where: { id: tournamentId }, select: { leagueReleaseResults: true } });
  return t?.leagueReleaseResults === false;
}

/** `pickMatchDayRound` over `rounds`, reading the matches of the rounds not completed. */
async function pickLoadedMatchDayRound<R extends MatchDayRound>(
  tournamentId: string,
  rounds: readonly R[],
  holdsResults: boolean,
): Promise<R | null> {
  const openIds = rounds.filter((r) => r.status !== "COMPLETED").map((r) => r.id);
  const matches =
    openIds.length > 0
      ? await db.teamPairing.findMany({
          where: { roundId: { in: openIds } },
          select: {
            roundId: true,
            homeTeamId: true,
            awayTeamId: true,
            reportStatus: true,
            postponedFrom: true,
            boardPairings: { select: { result: true, blackPlayerId: true } },
            homeTeam: { select: { active: true } },
            awayTeam: { select: { active: true } },
          },
        })
      : [];
  const struck = await loadStruckTeamsOf(db, tournamentId, matches);
  return pickMatchDayRound(rounds, matches, { holdsResults, struck });
}

/**
 * The round the kiosk header names for a league division (Phase 6 review
 * m2): the round the match-day view shows (`pickMatchDayRound`), not the
 * highest paired round — a league round robin writes its whole schedule as
 * PAIRED at once. Null: no paired round.
 */
export async function loadMatchDayRoundNumber(tournamentId: string): Promise<number | null> {
  const pipeline = await loadKioskStages(tournamentId);
  const rounds = await loadMatchDayRounds(tournamentId, pipeline.activeStage?.id ?? null);
  return (await pickLoadedMatchDayRound(tournamentId, rounds, await holdsResults(tournamentId)))?.roundNumber ?? null;
}

export async function getMatchDaySnapshot(tournamentId: string, selectedRound?: number): Promise<KioskMatchDaySnapshot> {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      id: true,
      name: true,
      type: true,
      eventId: true,
      sortingDisplay: true,
      leagueLineups: true,
      leagueReleaseLineups: true,
      remoteLeagueSeason: true,
      koTotalRounds: true,
    },
  });
  if (!t) throw new Error(`Tournament not found: ${tournamentId}`);
  const base = { tournamentName: t.name, tournamentType: t.type };
  if (!(await loadIsLeagueDivision(t))) return { variant: "unsupported", ...base, updatedAt: now() };

  const pipeline = await loadKioskStages(tournamentId);
  const rounds = await loadMatchDayRounds(tournamentId, pipeline.activeStage?.id ?? null);
  if (rounds.length === 0) return { variant: "empty", ...base, updatedAt: now(), ...pipeline.context };

  let round = selectedRound !== undefined ? rounds.find((r) => r.roundNumber === selectedRound) ?? null : null;
  if (!round) round = (await pickLoadedMatchDayRound(tournamentId, rounds, await holdsResults(tournamentId)))!;

  const cards = await loadPublicMatchCards(t, { roundNumber: round.roundNumber });
  const dates = cards.map((c) => c.facts.at).filter((d): d is string => typeof d === "string").sort();
  return {
    variant: "matchday",
    ...base,
    round: round.roundNumber,
    roundStatus: round.status,
    availableRounds: rounds.map((r) => ({ roundNumber: r.roundNumber, status: r.status })),
    date: dates[0] ?? null,
    matches: cards,
    updatedAt: now(),
    ...pipeline.context,
    stageRoundLabel: stageLabelFor(pipeline, round, t.koTotalRounds),
  };
}
