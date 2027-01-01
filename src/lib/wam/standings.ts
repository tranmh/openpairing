import type { EncounterConfig } from "@/lib/encounter/config";
import { buildContext } from "@/lib/tiebreak/context";
import { tiebreakRegistry } from "@/lib/tiebreak/registry";
import type {
  PlayerData,
  RoundData,
  PairingData,
  StandingsResult,
  StandingsRow,
} from "@/lib/tiebreak/types";
import { TIEBREAK_ABBREVIATIONS } from "@/lib/tiebreak/types";
import type { GameResult, TiebreakType } from "@/generated/prisma/client";
import {
  compareStandingsBy,
  groupByCurrentValuesBy,
  tiedOnCurrentValuesBy,
} from "@/lib/tiebreak/standings-compare";

export interface WamStandingsPlayer {
  id: string;
  name: string;
  rating: number;
  startingRank: number;
  pointsAdd?: number | null;
  withdrawn?: boolean;
}

export interface WamStandingsInput {
  players: WamStandingsPlayer[];
  rounds: {
    roundNumber: number;
    /** Group-phase schedule round (`isScheduledRound`). Absent = scheduled: WAM groups play a schedule. */
    scheduled?: boolean;
    pairings: {
      whitePlayerId: string;
      blackPlayerId: string | null;
      result: GameResult;
      encounterResults?: unknown;
    }[];
    /** Several games per pairing; the weight of the round's section (`RoundData`). */
    encounter?: boolean;
    weight?: number;
  }[];
  /** The rules of its encounters; null = one game per round. */
  encounter?: EncounterConfig | null;
  tiebreakTypes: string[];
  pointsForBye: number;
  /**
   * A withdrawn player's last round whose byes / forfeits still count, read
   * from every completed group round (`unplayedCreditCutoffs`). Absent:
   * derived from `rounds` — right only when they are all completed rounds.
   */
  creditCutoffs?: ReadonlyMap<string, number>;
}

/**
 * Calculate standings for a single WAM group.
 * Pure function — takes pre-loaded, group-scoped data.
 * Reuses the existing tiebreak system by building a scoped context.
 */
export function calculateWamGroupStandings(
  input: WamStandingsInput
): StandingsResult {
  const { players, rounds, pointsForBye, encounter } = input;
  // "Outcome, then game difference": the difference comes first, as in the other tables.
  const tiebreakTypes =
    encounter?.scoring === "MATCH_THEN_GAME_DIFFERENCE" && rounds.some((r) => r.encounter)
      ? ["ENCOUNTER_GAME_DIFFERENCE", ...input.tiebreakTypes.filter((type) => type !== "ENCOUNTER_GAME_DIFFERENCE")]
      : input.tiebreakTypes;
  const playerIdSet = new Set(players.map((p) => p.id));

  // Convert to tiebreak system types.
  // `withdrawn` mirrors `!Player.active` (set by wam-calculator.ts). Forward it
  // as `active` so buildContext credits a withdrawn player's byes / forfeits
  // only through their last round in the field (src/lib/tiebreak/withdrawal.ts).
  const playerData: PlayerData[] = players.map((p) => ({
    id: p.id,
    name: p.name,
    ratingNational: p.rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: p.startingRank,
    rankCorrection: null,
    pointsAdd: p.pointsAdd ?? null,
    dwzIndex: null,
    birthDate: null,
    active: !p.withdrawn,
  }));

  // Filter pairings to only those involving group members, and keep only the
  // rounds the group played (at least one game or bye of its own; the rounds
  // `countGroupRounds` counts). A round of the merged schedule in which only
  // other groups played — rounds 4-5 of a group of 4 beside a group of 6 —
  // is no round of this group: kept, every tiebreak that reads unpaired
  // rounds (Buchholz / Sonneborn-Berger's virtual opponent, Koya's 50 %
  // threshold over the round count) would count rounds the group never had.
  const roundData: RoundData[] = rounds
    .map((r) => ({
      roundNumber: r.roundNumber,
      scheduled: r.scheduled ?? true,
      ...(r.encounter ? { encounter: true } : {}),
      ...(r.weight === undefined ? {} : { weight: r.weight }),
      pairings: r.pairings.filter(
        (p) =>
          playerIdSet.has(p.whitePlayerId) &&
          (p.blackPlayerId === null || playerIdSet.has(p.blackPlayerId))
      ) as PairingData[],
    }))
    .filter((r) => r.pairings.length > 0);

  const ctx = buildContext(
    playerData,
    roundData,
    {
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye,
      ...(encounter ? { encounter } : {}),
    },
    input.creditCutoffs,
  );

  // Build initial standings
  const standings: StandingsRow[] = players.map((p) => ({
    rank: 0,
    playerId: p.id,
    name: p.name,
    rating: p.rating,
    // WAM standings only carry a single rating value through the calculator;
    // mirror it here so the UI delta-row check is a no-op.
    currentRating: p.rating,
    startingRank: p.startingRank,
    score: ctx.playerScores.get(p.id) ?? 0,
    tiebreaks: [],
    ...(p.withdrawn ? { withdrawn: true } : {}),
  }));

  standings.sort(compareStandings);

  // Apply tiebreaks
  const tiebreakColumns: { type: TiebreakType; abbreviation: string }[] = [];

  for (const tbType of tiebreakTypes) {
    const fn = tiebreakRegistry[tbType as TiebreakType];
    if (!fn) continue;

    tiebreakColumns.push({
      type: tbType as TiebreakType,
      abbreviation: TIEBREAK_ABBREVIATIONS[tbType] ?? tbType,
    });

    if (tbType === "DIRECT_ENCOUNTER") {
      const groups = groupByCurrentValues(standings);
      for (const group of groups) {
        const groupIds = group.map((s) => s.playerId);
        for (const row of group) {
          const value = fn(ctx, row.playerId, { groupPlayerIds: groupIds });
          row.tiebreaks.push({ type: tbType as TiebreakType, value });
        }
      }
    } else {
      for (const row of standings) {
        const value = fn(ctx, row.playerId);
        row.tiebreaks.push({ type: tbType as TiebreakType, value });
      }
    }

    standings.sort(compareStandings);
  }

  // Assign ranks (tied players share same rank)
  for (let i = 0; i < standings.length; i++) {
    if (i === 0) {
      standings[i].rank = 1;
    } else if (tiedOnCurrentValues(standings[i - 1], standings[i])) {
      standings[i].rank = standings[i - 1].rank;
    } else {
      standings[i].rank = i + 1;
    }
  }

  return { rows: standings, tiebreakColumns, ratingPreviewOrder: "DWZ_FIRST" };
}

/**
 * Check if all pairings in a group are resolved (no NOT_PLAYED results).
 */
export function isGroupComplete(
  pairings: { result: GameResult }[]
): boolean {
  return pairings.every((p) => p.result !== "NOT_PLAYED");
}

// Standings comparison (score + tiebreaks + startingRank fallback). The
// generic implementation lives in `standings-compare.ts` — shared with
// `tiebreak/calculator.ts` (also `score`) and `tiebreak/team-calculator.ts`
// (matchPoints); keep these three consumers in sync only via that shared
// module, never by hand.
const compareStandings = compareStandingsBy<StandingsRow>((r) => r.score);

/**
 * True tie test: score + already-computed tiebreak values ONLY.
 * Unlike compareStandings, this has no startingRank fallback — starting ranks
 * are unique, so including them would make every player "distinct" and break
 * tie-group formation (DIRECT_ENCOUNTER) and shared-rank assignment.
 */
const tiedOnCurrentValues = tiedOnCurrentValuesBy<StandingsRow>((r) => r.score);

const groupByCurrentValues = groupByCurrentValuesBy<StandingsRow>((r) => r.score);
