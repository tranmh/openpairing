import { ENCOUNTER_SELECT, encounterConfigOf, isEncounterRound } from "@/lib/encounter/config";
import { phaseIndexOf, roundPhasesOf, roundWeight } from "@/lib/round-phases/phases";
import { db } from "@/lib/db";
import { LIVE_ROUND_STATUS, liveRounds } from "@/lib/standings/live-rounds";
import { calculateWamGroupStandings } from "./standings";
import { getRoundCount } from "./pairing";
import type { StandingsResult } from "@/lib/tiebreak/types";
import { SCHEDULED_ROUND_INCLUDE, toCreditRound } from "@/lib/tiebreak/withdrawal-cutoffs";
import { unplayedCreditCutoffs } from "@/lib/tiebreak/withdrawal";
import { isBracketSystem, isSystem } from "@/lib/tournament-types";
import { groupWamPlayers } from "@/lib/wam/group-order";
import { isGroupKnockout } from "./game-form";
import { groupKnockoutStandings } from "./group-knockout-standings";

export interface WamGroupStandingsEntry {
  groupName: string;
  playerCount: number;
  totalRounds: number;
  completedRounds: number;
  standings: StandingsResult;
}

export interface WamStandingsResult {
  groups: WamGroupStandingsEntry[];
  /**
   * The players without a group (in no table), in starting-rank order — the
   * WAM stage ranking lists them after the groups (review finding 4).
   * Optional for callers that build a result by hand.
   */
  ungrouped?: { playerId: string; active: boolean }[];
}

/**
 * The completed rounds a group played: rounds with a game between two of its
 * players or a bye of one of them. A cross-group game (an accepted
 * WAM_CROSS_GROUP_GAME) counts in no group table, so it does not lengthen
 * either group (altbach-day FINDING-32), as `calculateWamGroupStandings`
 * leaves it out of the points.
 */
export function countGroupRounds(
  rounds: readonly { pairings: readonly { whitePlayerId: string; blackPlayerId: string | null }[] }[],
  groupPlayerIds: ReadonlySet<string>,
): number {
  return rounds.filter((r) =>
    r.pairings.some(
      (p) =>
        groupPlayerIds.has(p.whitePlayerId) &&
        (p.blackPlayerId === null || groupPlayerIds.has(p.blackPlayerId)),
    ),
  ).length;
}

/**
 * A round of the WAM group phase: every round but a bracket round. A bracket
 * round is one whose own system (`Round.pairingSystem`), else its stage's, is
 * a knockout or placement system — the rounds of a knockout / placement stage
 * appended to a WAM tournament (the tournament keeps `type: "WAM"`): a final
 * between two players of group A must not change group A's table — or a
 * legacy knockout-phase round (`wamPhase` other than "GROUP"). Any other
 * system counts (review finding 9): a WAM whose single implicit stage pairs
 * another system (STAGE_TYPE_MISMATCH) still plays its group games there.
 */
export function isWamGroupRound(round: {
  pairingSystem?: string | null;
  wamPhase?: string | null;
  stage?: { pairingSystem: string } | null;
}, groupKnockout = false): boolean {
  if (round.wamPhase && round.wamPhase !== "GROUP") return false;
  // The groups play a knockout each (`wam/game-form.ts`): bracket rounds of the WAM stage itself.
  if (groupKnockout && round.stage && isSystem(round.stage.pairingSystem, "WAM")) return true;
  const system = round.pairingSystem ?? round.stage?.pairingSystem ?? null;
  return !isBracketSystem(system);
}

export interface WamStandingsOptions {
  /** Fold the group rounds up to this round number only (stage standings "after round n"). */
  upToRound?: number;
  /** With the results of rounds not completed yet (`standings/live-rounds.ts`). */
  live?: boolean;
  /** The tables of one section of rounds alone, unweighted (`round-phases/phases.ts`). */
  phase?: number;
}

export async function calculateWamStandings(
  tournamentId: string,
  options: WamStandingsOptions = {},
): Promise<WamStandingsResult> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      pointsForBye: true,
      type: true,
      wamGameForm: true,
      roundPhases: true,
      ...ENCOUNTER_SELECT,
    },
  });
  if (!tournament) throw new Error("Tournament not found");

  // Load all players (including withdrawn) for correct tiebreak calculations
  const dbPlayers = await db.player.findMany({
    where: { tournamentId },
    select: {
      id: true,
      name: true,
      active: true,
      ratingNational: true,
      startingRank: true,
      group: true,
      pointsAdd: true,
    },
  });

  // Load tiebreak config
  const tiebreakConfigs = await db.tiebreakConfig.findMany({
    where: { tournamentId },
    orderBy: { priority: "asc" },
  });
  const tiebreakTypes = tiebreakConfigs.map((c) => c.tiebreakType);

  // Load completed rounds with pairings
  const readRounds = await db.round.findMany({
    where: { tournamentId, status: options.live ? LIVE_ROUND_STATUS : "COMPLETED" },
    orderBy: { roundNumber: "asc" },
    include: {
      ...SCHEDULED_ROUND_INCLUDE,
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
        },
      },
    },
  });

  const dbRounds = options.live ? liveRounds(readRounds) : readRounds;

  if (isGroupKnockout(tournament)) {
    const bracket = dbRounds.filter((r) => isWamGroupRound(r, true) && (options.upToRound === undefined || r.roundNumber <= options.upToRound));
    return groupKnockoutStandings(dbPlayers, bracket);
  }

  const encounter = encounterConfigOf(tournament);
  const phases = options.phase === undefined ? null : roundPhasesOf(tournament);
  const groupRounds = dbRounds.filter((r) => isWamGroupRound(r)).map((r) => ({
    roundNumber: r.roundNumber,
    ...(encounter && isEncounterRound(r, tournament.type, encounter) ? { encounter: true } : {}),
    ...(phases ? {} : roundWeight(tournament, r)),
    // A group-phase round is scheduled: a withdrawn player keeps rows after the
    // withdrawal, whose byes / forfeits credit nothing (tiebreak/withdrawal.ts).
    // WAM pairs no round-robin mode (rrMode is hidden for it): a group round
    // made by hand is the only one read as paired one at a time.
    scheduled: toCreditRound(r, { type: "WAM", rrMode: null }).scheduled,
    pairings: r.pairings.map((p) => ({
      whitePlayerId: p.whitePlayerId,
      blackPlayerId: p.blackPlayerId,
      result: p.result,
      ...(encounter ? { encounterResults: p.encounterResults } : {}),
    })),
  }));
  // "After round N" folds rounds 1..N, but a withdrawn player's credit cut-off
  // is read from every completed group round (review finding 8): playing
  // round N+1 is what makes the bye of round N count, and the table after
  // round N must not change when later rounds are played.
  const rounds = groupRounds.filter(
    (r) =>
      (options.upToRound === undefined || r.roundNumber <= options.upToRound) &&
      (!phases || phaseIndexOf(phases, r.roundNumber) === options.phase),
  );
  const creditCutoffs = unplayedCreditCutoffs(
    dbPlayers.filter((p) => !p.active).map((p) => p.id),
    groupRounds,
  );

  // One group per `Player.group` label, in the WAM group order (numbers as
  // numbers, locale-independent).
  const groups: WamGroupStandingsEntry[] = groupWamPlayers(dbPlayers).map(({ label: groupName, members: players }) => {
    const playerIdSet = new Set(players.map((p) => p.id));

    const completedRounds = countGroupRounds(rounds, playerIdSet);
    // An extra round made by hand after the group schedule (docs/plans/
    // arbiter-flexibility.md, Phase 2) lengthens the group: never show more
    // completed rounds than the group has.
    const totalRounds = Math.max(getRoundCount(players.length), completedRounds);

    const standings = calculateWamGroupStandings({
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        rating: p.ratingNational,
        startingRank: p.startingRank,
        pointsAdd: phases ? null : p.pointsAdd,
        ...(!p.active ? { withdrawn: true } : {}),
      })),
      rounds,
      tiebreakTypes,
      pointsForBye: tournament.pointsForBye,
      creditCutoffs,
      encounter,
    });

    return {
      groupName,
      playerCount: players.length,
      totalRounds,
      completedRounds,
      standings,
    };
  });

  const ungrouped = dbPlayers
    .filter((p) => !p.group)
    .sort((a, b) => a.startingRank - b.startingRank)
    .map((p) => ({ playerId: p.id, active: p.active }));
  return { groups, ungrouped };
}
