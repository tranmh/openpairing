// src/lib/tiebreak/team-unplayed-rounds.ts
//
// The team twin of `unplayed-rounds.ts`: FIDE C.07 art. 15 / 16 for team
// Buchholz and team Sonneborn-Berger ("points" means match points, the note
// to 16.4), and art. 13.3 (Extended Direct Encounter) for the team direct
// encounter.
//
// A team's round is unplayed (Swiss rounds) when it had a bye, was not
// paired, or the match did not take place: one of the two teams did not come
// (`teamMatchUnplayed`: no board of it played at the board, none won by
// forfeit against a seated player). For the team that came it is a forfeit
// win, for the one that did not a forfeit loss (a VUR); a match neither team
// came to is a forfeit loss for both. A match both teams came to is a match,
// whatever happened on single boards. In a round of a schedule (team round
// robin, art. 15.2) a match not come to counts as a match, and a bye adds
// nothing.
import { computeTeamScore, teamMatchOutcome } from "@/lib/pairing/converter";
import { teamScoringRule } from "@/lib/team/bye-points";
import { directEncounterValues, miniTableValues, type Encounter } from "./direct-encounter-rank";
import { teamMatchCredits, teamMatchUnplayed } from "./withdrawal";
import type { TeamContext } from "./team-types";

type TeamRoundEntry =
  | { kind: "match"; opponentId: string; matchPoints: number; result: number }
  | { kind: "none" }
  | {
      kind: "unplayed";
      matchPoints: number;
      /** 1 / ½ / 0: the result the points awarded stand for. */
      result: number;
      scheduledOpponentId: string | null;
      vur: boolean;
      requestedBye: boolean;
      countsAsDraw: boolean;
    };

interface TeamIndex {
  entries: Map<string, TeamRoundEntry[]>;
  adjusted: Map<string, number>;
  drawMatchPoints: number;
}

const cache = new WeakMap<TeamContext, TeamIndex>();

/** Match points of a drawn match on the tournament's scale (1/½/0 scale: half the boards). */
function drawMatchPointsOf(ctx: TeamContext): number {
  const half = Math.max(ctx.tournament.boardCount, 1) / 2;
  return computeTeamScore(half, half, teamScoringRule(ctx.tournament));
}

function resultOfMatchPoints(points: number, drawMatchPoints: number): number {
  if (points > drawMatchPoints) return 1;
  if (points === drawMatchPoints && points > 0) return 0.5;
  return 0;
}

function buildIndex(ctx: TeamContext): TeamIndex {
  const scale = teamScoringRule(ctx.tournament);
  const drawMatchPoints = drawMatchPointsOf(ctx);
  const entries = new Map<string, TeamRoundEntry[]>();

  for (const teamId of ctx.teams.keys()) {
    const list: TeamRoundEntry[] = [];
    const cutoff = ctx.creditCutoffs?.get(teamId);
    const struck = ctx.struckRounds?.get(teamId);
    for (const round of ctx.rounds) {
      const tp = round.teamPairings.find((p) => p.homeTeamId === teamId || p.awayTeamId === teamId);
      if (!tp && round.openTeamIds?.has(teamId)) {
        // Its match of this league round is still open (postponed): the round
        // is no round of its yet — no bye, no dummy opponent (review finding 4).
        list.push({ kind: "none" });
        continue;
      }
      if (!tp && struck?.has(round.roundNumber)) {
        // Its match was struck (a withdrawn team's, SVW WTO § 8 (2)): as if
        // the round never had that pairing — no bye, no dummy opponent.
        list.push({ kind: "none" });
        continue;
      }
      if (!tp) {
        list.push(
          round.scheduled
            ? { kind: "none" }
            : { kind: "unplayed", matchPoints: 0, result: 0, scheduledOpponentId: null, vur: true, requestedBye: true, countsAsDraw: false },
        );
        continue;
      }
      const credited = teamMatchCredits(tp, teamId, round.roundNumber, cutoff);
      if (tp.awayTeamId === null) {
        if (round.scheduled) {
          list.push({ kind: "none" });
          continue;
        }
        const mp = credited ? ctx.tournament.matchPointsForBye : 0;
        const requested = mp === 0;
        list.push({
          kind: "unplayed",
          matchPoints: mp,
          result: resultOfMatchPoints(mp, drawMatchPoints),
          scheduledOpponentId: null,
          vur: requested,
          requestedBye: requested,
          countsAsDraw: false,
        });
        continue;
      }
      const isHome = tp.homeTeamId === teamId;
      const opponentId = isHome ? tp.awayTeamId : tp.homeTeamId;
      const own = isHome ? tp.homeScore : tp.awayScore;
      const their = isHome ? tp.awayScore : tp.homeScore;
      const ownAbsent = teamMatchUnplayed(tp, teamId);
      const mp = credited ? computeTeamScore(own, their, scale, { forfeited: ownAbsent }) : 0;
      const result = credited ? teamMatchOutcome(own, their, scale) : 0;
      const theirAbsent = teamMatchUnplayed(tp, opponentId);
      if (round.scheduled || (!ownAbsent && !theirAbsent)) {
        list.push({ kind: "match", opponentId, matchPoints: mp, result });
        continue;
      }
      list.push({
        kind: "unplayed",
        matchPoints: mp,
        result,
        scheduledOpponentId: opponentId,
        vur: ownAbsent,
        requestedBye: false,
        countsAsDraw: false,
      });
    }

    let onlyVursAfter = true;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (entry.kind === "unplayed" && entry.requestedBye && onlyVursAfter) {
        list[i] = { ...entry, countsAsDraw: true };
      }
      if (!(entry.kind === "unplayed" && entry.vur)) onlyVursAfter = false;
    }
    entries.set(teamId, list);
  }

  const adjusted = new Map<string, number>();
  for (const [teamId, list] of entries) {
    let mp = ctx.teamMatchPoints.get(teamId) ?? 0;
    for (const entry of list) {
      if (entry.kind === "unplayed" && entry.countsAsDraw) mp += drawMatchPoints - entry.matchPoints;
    }
    adjusted.set(teamId, mp);
  }
  return { entries, adjusted, drawMatchPoints };
}

function indexOf(ctx: TeamContext): TeamIndex {
  let index = cache.get(ctx);
  if (!index) {
    index = buildIndex(ctx);
    cache.set(ctx, index);
  }
  return index;
}

/** The team's match points as the opponents' tiebreaks read them (16.3). */
export function teamAdjustedMatchPoints(ctx: TeamContext, teamId: string): number {
  return indexOf(ctx).adjusted.get(teamId) ?? ctx.teamMatchPoints.get(teamId) ?? 0;
}

function dummyMatchPoints(ctx: TeamContext, teamId: string, scheduledOpponentId: string | null): number {
  const own = ctx.teamMatchPoints.get(teamId) ?? 0;
  const cap =
    scheduledOpponentId !== null
      ? teamAdjustedMatchPoints(ctx, scheduledOpponentId)
      : indexOf(ctx).drawMatchPoints * ctx.rounds.length;
  return Math.min(own, cap);
}

/** Team Buchholz: opponents' (adjusted) match points; a dummy per unplayed Swiss round (16.4). */
export function teamBuchholz(ctx: TeamContext, teamId: string): number {
  let sum = 0;
  for (const entry of indexOf(ctx).entries.get(teamId) ?? []) {
    if (entry.kind === "match") sum += teamAdjustedMatchPoints(ctx, entry.opponentId);
    else if (entry.kind === "unplayed") sum += dummyMatchPoints(ctx, teamId, entry.scheduledOpponentId);
  }
  return sum;
}

/**
 * Team Sonneborn-Berger: opponents' (adjusted) match points × the match result
 * (1 / ½ / 0); an unplayed Swiss round is the dummy × the result the awarded
 * match points stand for (16.4).
 */
export function teamSonnebornBerger(ctx: TeamContext, teamId: string): number {
  let sum = 0;
  for (const entry of indexOf(ctx).entries.get(teamId) ?? []) {
    if (entry.kind === "match") sum += teamAdjustedMatchPoints(ctx, entry.opponentId) * entry.result;
    else if (entry.kind === "unplayed") sum += dummyMatchPoints(ctx, teamId, entry.scheduledOpponentId) * entry.result;
  }
  return sum;
}

const deCache = new WeakMap<TeamContext, WeakMap<readonly string[], Map<string, number>>>();
const miniCache = new WeakMap<TeamContext, WeakMap<readonly string[], Map<string, number>>>();

/** `TiebreakConfig.parameters` of TEAM_DIRECT_ENCOUNTER. */
export interface TeamDirectEncounterParams {
  /**
   * The SVW mini-table (WTO § 15 (2), finding P13): the tied group ranked
   * once by match points, then board points of the matches between them,
   * no restart for a subset (`miniTableValues`). Absent / false: FIDE C.07
   * art. 6 / 13.3.
   */
  miniTable?: boolean;
}

/** Whether TEAM_DIRECT_ENCOUNTER's parameters ask for the SVW mini-table. */
export function isMiniTableDirectEncounter(params: unknown): boolean {
  return (params as TeamDirectEncounterParams | null | undefined)?.miniTable === true;
}

/**
 * Team direct encounter (art. 13.3 / 6): match points first, board points
 * when match points break no tie; matches not come to only in rounds of a
 * schedule; the points the standings credit.
 */
export function teamDirectEncounter(
  ctx: TeamContext,
  teamId: string,
  groupTeamIds: readonly string[],
  options: { miniTable?: boolean } = {},
): number {
  if (groupTeamIds.length < 2 || !groupTeamIds.includes(teamId)) return 0;
  const store = options.miniTable ? miniCache : deCache;
  let byGroup = store.get(ctx);
  if (!byGroup) {
    byGroup = new WeakMap();
    store.set(ctx, byGroup);
  }
  let values = byGroup.get(groupTeamIds);
  if (!values) {
    values = teamGroupValues(ctx, groupTeamIds, options.miniTable === true);
    byGroup.set(groupTeamIds, values);
  }
  return values.get(teamId) ?? 0;
}

function teamGroupValues(ctx: TeamContext, groupTeamIds: readonly string[], miniTable: boolean): Map<string, number> {
  const group = new Set(groupTeamIds);
  const scale = teamScoringRule(ctx.tournament);
  const encounters: Encounter[] = [];
  for (const round of ctx.rounds) {
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId === null || !group.has(tp.homeTeamId) || !group.has(tp.awayTeamId)) continue;
      const unplayed = teamMatchUnplayed(tp, tp.homeTeamId) || teamMatchUnplayed(tp, tp.awayTeamId);
      if (unplayed && !round.scheduled) continue;
      const credits = (id: string) => teamMatchCredits(tp, id, round.roundNumber, ctx.creditCutoffs?.get(id));
      const home = credits(tp.homeTeamId);
      const away = credits(tp.awayTeamId);
      encounters.push({
        a: tp.homeTeamId,
        b: tp.awayTeamId,
        // A loss because the team did not come scores the division's
        // forfeit-loss value, as in the standings (Phase 2b review finding 13).
        scoresA: [
          home ? computeTeamScore(tp.homeScore, tp.awayScore, scale, { forfeited: teamMatchUnplayed(tp, tp.homeTeamId) }) : 0,
          home ? tp.homeScore : 0,
        ],
        scoresB: [
          away ? computeTeamScore(tp.awayScore, tp.homeScore, scale, { forfeited: teamMatchUnplayed(tp, tp.awayTeamId) }) : 0,
          away ? tp.awayScore : 0,
        ],
      });
    }
  }
  if (encounters.length === 0) return new Map();
  if (miniTable) return miniTableValues(groupTeamIds, encounters, 2);
  const boards = Math.max(ctx.tournament.boardCount, 1);
  return directEncounterValues(groupTeamIds, encounters, {
    winValues: [computeTeamScore(boards, 0, scale), boards],
    swiss: !ctx.rounds.every((r) => r.scheduled),
  });
}
