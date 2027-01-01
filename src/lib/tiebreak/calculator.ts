import { isQuickGame } from "@/lib/match-format/sections";
import { phaseIndexOf, phaseOfRound, roundPhasesOf, roundWeight } from "@/lib/round-phases/phases";
import { db } from "@/lib/db";
import { effectiveRating, resolveStartRating } from "@/lib/pairing/rating-snapshot";
import { getPlayerRating } from "@/lib/pairing/converter";
import { ENCOUNTER_SELECT, encounterConfigOf, isEncounterRound } from "@/lib/encounter/config";
import { LIVE_ROUND_STATUS, liveRounds } from "@/lib/standings/live-rounds";
import { buildContext } from "./context";
import { resolveCreditCutoffs, SCHEDULED_ROUND_INCLUDE, toCreditRound } from "./withdrawal-cutoffs";
import { tiebreakRegistry } from "./registry";
import type {
  PlayerData,
  RoundData,
  StandingsResult,
  StandingsRow,
  StandingsScope,
} from "./types";
import { RATING_BASED_TIEBREAKS, TIEBREAK_ABBREVIATIONS } from "./types";
import {
  compareStandingsBy,
  groupByCurrentValuesBy,
  tiedOnCurrentValuesBy,
} from "./standings-compare";
import type { SortingDisplay, TiebreakType } from "@/generated/prisma/client";
import { computeDwzSnapshot } from "@/lib/dwz/calculator";
import type { OpponentGame } from "@/lib/dwz/types";
import { computeEloChange, type EloGame } from "@/lib/fide/elo-change";

/**
 * Standings (score + configured tiebreak chain) for a tournament.
 *
 * `scope` narrows the calculation to one stage of a multi-stage pipeline — see
 * {@link StandingsScope}. Omit it (every caller before the stage pipeline) and
 * the whole tournament is folded, exactly as before.
 *
 * Tiebreak behavior under scoping: every tiebreak in the registry derives from
 * `ctx.rounds` / `ctx.playerOpponents`, both of which the scope filters, so
 * round-count-relative tiebreaks stay meaningful *within the stage*
 * (PROGRESSIVE_SCORE accumulates over the stage's rounds in order, KOYA's 50%
 * threshold uses the stage's round count, BUCHHOLZ_CUT trims the stage's
 * opponent list). The one deliberately un-scoped quantity is `Player.pointsAdd`
 * (a tournament-level manual adjustment): it is added once by `buildContext`
 * and therefore counts in every stage's table — scoping it would need a
 * per-stage column, which the plan explicitly defers ("points carry-over
 * between stages" is out of scope for v1). The DWZ/Elo previews on each row are
 * likewise computed from the scoped games only; consumers that need the
 * tournament-wide rating delta must call without a scope.
 */
/**
 * The rounds of a stage scope that its roster played: a round in which no
 * entrant of `scope.entrantIds` has a row (game or bye) is dropped. A grouped
 * round-robin stage's round n is the union of every group's Berger round n
 * (stages/grouped-rr.ts), so with uneven groups the tail rounds belong to the
 * larger groups only; kept in a smaller group's table, every tiebreak that
 * reads unpaired rounds (Buchholz / Sonneborn-Berger's virtual opponent,
 * Koya's 50 % threshold over the round count) would count rounds the group
 * never had — the rule of the WAM group tables (wam/standings.ts). Without a
 * stage and a roster nothing is dropped. Shared with the team calculator.
 */
export function roundsOfRoster<R>(
  rounds: readonly R[],
  scope: StandingsScope | undefined,
  entrantsOf: (round: R) => readonly (string | null)[],
): R[] {
  if (!scope?.stageId || !scope.entrantIds || scope.entrantIds.length === 0) return [...rounds];
  const roster = new Set(scope.entrantIds);
  return rounds.filter((round) => entrantsOf(round).some((id) => id !== null && roster.has(id)));
}

export async function calculateStandings(
  tournamentId: string,
  upToRound?: number,
  scope?: StandingsScope,
  /** `live`: with the results of rounds not completed yet (`standings/live-rounds.ts`). */
  options: { live?: boolean; /** The table of one section of rounds alone, unweighted (`round-phases/phases.ts`). */ phase?: number } = {},
): Promise<StandingsResult> {
  // 1. Load tournament settings
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      type: true,
      rrMode: true,
      pairingsAccordingTo: true,
      sortingDisplay: true,
      pointsForBye: true,
      dateFrom: true,
      unratedHandling: true,
      unratedDefaultRating: true,
      ...ENCOUNTER_SELECT,
      roundPhases: true,
    },
  });
  if (!tournament) throw new Error("Tournament not found");

  // 2. Load all players (including withdrawn) for correct tiebreak calculations.
  //    A stage scope restricts the field to that stage's frozen roster.
  const rosterIds =
    scope?.entrantIds && scope.entrantIds.length > 0 ? scope.entrantIds : undefined;
  const dbPlayers = await db.player.findMany({
    where: {
      tournamentId,
      ...(rosterIds ? { id: { in: rosterIds } } : {}),
    },
    select: {
      id: true,
      name: true,
      active: true,
      ratingNational: true,
      ratingInternational: true,
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
      startingRank: true,
      rankCorrection: true,
      pointsAdd: true,
      dwzIndex: true,
      kFactor: true,
      birthDate: true,
    },
  });

  // 3. Load completed rounds up to selected round
  const whereClause: Record<string, unknown> = {
    tournamentId,
    status: options.live ? LIVE_ROUND_STATUS : "COMPLETED",
  };
  if (upToRound !== undefined) {
    whereClause.roundNumber = { lte: upToRound };
  }
  if (scope?.stageId) {
    whereClause.stageId = scope.stageId;
  }
  const readRounds = await db.round.findMany({
    where: whereClause,
    orderBy: { roundNumber: "asc" },
    include: {
      ...SCHEDULED_ROUND_INCLUDE,
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
        },
      },
    },
  });

  const phases = options.phase === undefined ? null : roundPhasesOf(tournament);
  const allRounds = options.live ? liveRounds(readRounds) : readRounds;
  const dbRounds = phases ? allRounds.filter((r) => phaseOfRound(tournament, r) && phaseIndexOf(phases, r.roundNumber) === options.phase) : allRounds;

  // 4. Load tiebreak config
  const tiebreakConfigs = await db.tiebreakConfig.findMany({
    where: { tournamentId },
    orderBy: { priority: "asc" },
  });

  // Several games per pairing (docs/plans/swiss-encounters.md); null = one.
  const encounter = encounterConfigOf(tournament);

  // 5. Build context
  const players: PlayerData[] = dbPlayers.map((p) => ({
    id: p.id,
    name: p.name,
    ratingNational: p.ratingNational,
    ratingInternational: p.ratingInternational,
    ratingNationalAtStart: p.ratingNationalAtStart,
    ratingInternationalAtStart: p.ratingInternationalAtStart,
    startingRank: p.startingRank,
    rankCorrection: p.rankCorrection,
    // A correction of the points belongs to the overall table.
    pointsAdd: phases ? null : p.pointsAdd,
    dwzIndex: p.dwzIndex,
    kFactor: p.kFactor,
    birthDate: p.birthDate,
    // Forward the withdrawal flag: buildContext credits a withdrawn player's
    // byes / forfeits only through their cutoff round (tiebreak/withdrawal.ts).
    active: p.active,
  }));

  const rounds: RoundData[] = roundsOfRoster(dbRounds, scope, (r) =>
    r.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]),
  ).map((r) => ({
    roundNumber: r.roundNumber,
    // A round of a schedule (round robin, WAM group phase): pre-determined
    // pairings for the unplayed-round rules (FIDE C.07 art. 15.2, unplayed-rounds.ts).
    scheduled: toCreditRound(r, tournament).scheduled,
    ...(encounter && isEncounterRound(r, tournament.type, encounter) ? { encounter: true } : {}),
    ...(phases ? {} : roundWeight(tournament, r)),
    pairings: r.pairings.map((p) => ({
      whitePlayerId: p.whitePlayerId,
      blackPlayerId: p.blackPlayerId,
      result: p.result,
      ...(encounter ? { encounterResults: p.encounterResults } : {}),
    })),
  }));

  // What a withdrawn player keeps of their byes / forfeits, decided over every
  // completed round (not only the folded ones) so "after round N" and a
  // stage's table credit what the full table credits for those rounds.
  const creditCutoffs = await resolveCreditCutoffs({
    tournamentId,
    tournament,
    withdrawnIds: new Set(dbPlayers.filter((p) => p.active === false).map((p) => p.id)),
    folded: dbRounds.map((r) => toCreditRound(r, tournament)),
    foldedIsAll: upToRound === undefined && !scope?.stageId && !phases,
  });

  const ctx = buildContext(
    players,
    rounds,
    {
      pairingsAccordingTo: tournament.pairingsAccordingTo,
      sortingDisplay: tournament.sortingDisplay,
      pointsForBye: tournament.pointsForBye,
      unratedHandling: tournament.unratedHandling,
      unratedDefaultRating: tournament.unratedDefaultRating,
      ...(encounter ? { encounter } : {}),
    },
    creditCutoffs,
  );

  // 6. Build initial standings (including withdrawn players)
  const playerActiveMap = new Map(dbPlayers.map((p) => [p.id, p.active]));
  const standings: StandingsRow[] = players.map((p) => ({
    rank: 0,
    playerId: p.id,
    name: p.name,
    rating: effectiveRating(p, tournament.sortingDisplay),
    // Live rating: bypass the atStart preference so the UI can show a delta
    // when the arbiter has updated DWZ/Elo mid-tournament.
    currentRating: getPlayerRating(
      p.ratingNational,
      p.ratingInternational,
      tournament.sortingDisplay,
    ),
    startingRank: p.startingRank,
    score: ctx.playerScores.get(p.id) ?? 0,
    tiebreaks: [],
    ...(playerActiveMap.get(p.id) === false ? { withdrawn: true } : {}),
  }));

  standings.sort(compareStandings);

  // 7. Apply tiebreaks in priority order
  //    Drop rating-based tiebreaks per FIDE C.07 Art. 10 when the field
  //    contains an unrated player and the policy is not BLANKET_DEFAULT.
  const hasUnratedPlayer = standings.some((row) => row.rating <= 0);
  const dropRatingBased =
    hasUnratedPlayer && tournament.unratedHandling !== "BLANKET_DEFAULT";
  const droppedTiebreaks: TiebreakType[] = [];

  const tiebreakColumns: { type: TiebreakType; abbreviation: string }[] = [];

  // "Outcome, then game difference": the difference decides before the
  // configured chain (a `POINTS` entry of the chain is the score itself).
  const chain: Pick<(typeof tiebreakConfigs)[number], "tiebreakType" | "parameters">[] =
    encounter?.scoring === "MATCH_THEN_GAME_DIFFERENCE" && rounds.some((r) => r.encounter)
      ? [
          { tiebreakType: "ENCOUNTER_GAME_DIFFERENCE", parameters: null },
          ...tiebreakConfigs.filter((c) => c.tiebreakType !== "ENCOUNTER_GAME_DIFFERENCE"),
        ]
      : tiebreakConfigs;

  for (const config of chain) {
    const fn = tiebreakRegistry[config.tiebreakType];
    if (!fn) continue;

    if (dropRatingBased && RATING_BASED_TIEBREAKS.includes(config.tiebreakType)) {
      droppedTiebreaks.push(config.tiebreakType);
      continue;
    }

    tiebreakColumns.push({
      type: config.tiebreakType,
      abbreviation:
        TIEBREAK_ABBREVIATIONS[config.tiebreakType] ?? config.tiebreakType,
    });

    const params = (config.parameters as Record<string, unknown>) ?? {};

    if (config.tiebreakType === "DIRECT_ENCOUNTER") {
      // Group players with identical score + preceding tiebreak values
      const groups = groupByCurrentValues(standings);
      for (const group of groups) {
        const groupIds = group.map((s) => s.playerId);
        for (const row of group) {
          const value = fn(ctx, row.playerId, {
            ...params,
            groupPlayerIds: groupIds,
          });
          row.tiebreaks.push({ type: config.tiebreakType, value });
        }
      }
    } else {
      for (const row of standings) {
        const value = fn(ctx, row.playerId, params);
        row.tiebreaks.push({ type: config.tiebreakType, value });
      }
    }

    // Re-sort after each tiebreak
    standings.sort(compareStandings);
  }

  // 8. Assign ranks (tied players share same rank)
  for (let i = 0; i < standings.length; i++) {
    if (i === 0) {
      standings[i].rank = 1;
    } else if (tiedOnCurrentValues(standings[i - 1], standings[i])) {
      standings[i].rank = standings[i - 1].rank;
    } else {
      standings[i].rank = i + 1;
    }
  }

  // 9. Compute the unofficial DWZ + FIDE Elo previews for each player.
  //    Knockout tiebreak games (rapid / blitz / Armageddon sub-rounds) are
  //    not rated: left out as by the player-page preview and the DWZ export
  //    (Wertungsordnung 4.2.2 / 4.2.4.4; open issues A20). They still count
  //    in the score and the tiebreaks above.
  const refDate = tournament.dateFrom ?? new Date();
  const koTiebreakRounds = new Set(
    dbRounds.filter((r) => Boolean(r.koTiebreakStage)).map((r) => r.roundNumber),
  );
  // Nor are the rapid and blitz rounds of a tournament in several formats.
  const quickRounds = new Set(dbRounds.filter((r) => isQuickGame({ gameFormat: phaseOfRound(tournament, r)?.format })).map((r) => r.roundNumber));
  for (const row of standings) {
    const player = ctx.players.get(row.playerId);
    if (!player) continue;
    const opponents = (ctx.playerOpponents.get(row.playerId) ?? []).filter(
      (o) => !koTiebreakRounds.has(o.roundNumber) && !quickRounds.has(o.roundNumber),
    );
    // An encounter counts with each of its games.
    const ratedGames = opponents.flatMap((o) => (o.games ? o.games.map((g) => ({ ...o, ...g })) : [o]));
    const games: OpponentGame[] = ratedGames.map((o) => {
      const opp = ctx.players.get(o.opponentId);
      return {
        // Use opponent's tournament-start DWZ when available so the preview
        // does not drift if the live rating is updated mid-tournament. A
        // frozen-at-0 snapshot means "no rating" and falls back to live.
        opponentRating: resolveStartRating(
          opp?.ratingNationalAtStart ?? null,
          opp?.ratingNational ?? 0,
        ),
        // Normalized 1/0.5/0 result — NOT the tournament-scaled score.
        score: o.gameScore,
        isForfeit: o.isForfeit,
        isBye: false,
        roundNumber: o.roundNumber,
      };
    });
    row.dwz = computeDwzSnapshot({
      ratingOld: resolveStartRating(
        player.ratingNationalAtStart,
        player.ratingNational,
      ),
      indexOld: player.dwzIndex ?? 0,
      age: ageFromBirthDate(player.birthDate, refDate),
      games,
    });

    // FIDE Elo-change preview — same games, but international ratings.
    const eloGames: EloGame[] = ratedGames.map((o) => {
      const opp = ctx.players.get(o.opponentId);
      return {
        opponentRating: resolveStartRating(
          opp?.ratingInternationalAtStart ?? null,
          opp?.ratingInternational ?? 0,
        ),
        score: o.gameScore,
        isForfeit: o.isForfeit,
        isBye: false,
      };
    });
    row.elo = computeEloChange({
      ratingOld: resolveStartRating(
        player.ratingInternationalAtStart,
        player.ratingInternational,
      ),
      kFactor: player.kFactor ?? null,
      games: eloGames,
    });
  }

  return {
    rows: standings,
    tiebreakColumns,
    ratingPreviewOrder: eloLeadingDisplay(tournament.sortingDisplay)
      ? "ELO_FIRST"
      : "DWZ_FIRST",
    ...(droppedTiebreaks.length > 0 ? { droppedTiebreaks } : {}),
  };
}

/**
 * Whether the tournament's display prioritizes the international (FIDE) rating,
 * which decides the rating-preview column order (Elo change first vs DWZ first).
 */
function eloLeadingDisplay(sortingDisplay: SortingDisplay): boolean {
  return (
    sortingDisplay === "INTERNATIONAL_RATING" ||
    sortingDisplay === "INTERNATIONAL_RATING_ONLY" ||
    sortingDisplay === "INT_THEN_NAT_RATING"
  );
}

function ageFromBirthDate(
  birthDate: Date | null,
  reference: Date,
): number | null {
  if (!birthDate) return null;
  const ms = reference.getTime() - birthDate.getTime();
  if (ms < 0) return null;
  return Math.floor(ms / (365.2425 * 24 * 60 * 60 * 1000));
}

// Standings comparison (score + tiebreaks + startingRank fallback). The
// generic implementation lives in `standings-compare.ts` — shared with
// `team-calculator.ts` (matchPoints) and `wam/standings.ts` (score); keep
// these three consumers in sync only via that shared module, never by hand.
const compareStandings = compareStandingsBy<StandingsRow>((r) => r.score);

/**
 * True tie test: score + already-computed tiebreak values ONLY.
 * Unlike compareStandings, this has no startingRank fallback — starting ranks
 * are unique, so including them would make every player "distinct" and break
 * tie-group formation (DIRECT_ENCOUNTER) and shared-rank assignment.
 */
const tiedOnCurrentValues = tiedOnCurrentValuesBy<StandingsRow>((r) => r.score);

const groupByCurrentValues = groupByCurrentValuesBy<StandingsRow>((r) => r.score);
