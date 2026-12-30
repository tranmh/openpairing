import { NextResponse } from "next/server";
import type { GameResult, PairingEngineType, Tournament } from "@/generated/prisma/client";
import { playersToPairingInput, roundsToPastGames } from "@/lib/pairing/converter";
import { encounterEngineInput } from "@/lib/encounter/pairing-input";
import { getPairingEngine } from "@/lib/pairing/engine";
import { buildPairingControls } from "@/lib/pairing/pairing-controls";
import { playerScoresFromRounds } from "@/lib/pairing/player-scores-from-rounds";
import {
  formatPreflightError,
  validatePairingInput,
  type PreflightError,
} from "@/lib/pairing/preflight-validation";
import {
  applySubgroupPreference,
  computeAccelerationVirtualPoints,
} from "@/lib/pairing/subgroup-preference";
import type { PairingOutput } from "@/lib/pairing/types";
import type { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import type { RoundTranslators } from "./context";
import { isSystem } from "@/lib/tournament-types";

/** Player row the Swiss engine run needs (select these columns). */
export type SwissEnginePlayer = {
  id: string;
  name: string;
  active: boolean;
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
  clubNumber: number | null;
  subgroupId: string | null;
};

/** Prisma `select` matching {@link SwissEnginePlayer}. */
export const SWISS_ENGINE_PLAYER_SELECT = {
  id: true,
  name: true,
  active: true,
  ratingNational: true,
  ratingInternational: true,
  ratingNationalAtStart: true,
  ratingInternationalAtStart: true,
  clubNumber: true,
  subgroupId: true,
} as const;

export type SwissEngineRound = {
  roundNumber: number;
  /** The round's own system; absent = the tournament type decides (encounters only). */
  pairingSystem?: string | null;
  pairings: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: GameResult;
    /** The single games of an encounter (`Pairing.encounterResults`). */
    encounterResults?: unknown;
  }[];
};

export type SwissEngineRunResult =
  | { ok: true; output: PairingOutput }
  | { ok: false; response: NextResponse };

/**
 * One Swiss engine run (bbpPairings / JaVaFo) for individual Swiss — shared by
 * round generation (`generateSwissRound`) and "pair the rest automatically"
 * (`regenerate { keepPaired: true }`) so both build the engine input the same
 * way: pairing controls (forbidden pairs, club protection + score-threshold
 * releases, acceleration, initial colour, total rounds), the frozen-rating +
 * unrated-policy conversion, the preflight rating check, and the soft
 * subgroup-preference pass.
 *
 * `allPlayers` is EVERY tournament player in starting-rank order (the engine
 * uses the array index as TRF pairing number, which drives seeding).
 * `pairablePlayerIds` are the ones to pair this round; everybody else reaches
 * the TRF as inactive ("Z" for the round) so their history still counts.
 *
 * Board ordering is left to the caller.
 */
export async function runSwissEngine(args: {
  tournament: Tournament;
  stageSwissOverrides: ReturnType<typeof stageSwissOverridesFromConfig>;
  allPlayers: readonly SwissEnginePlayer[];
  pairablePlayerIds: ReadonlySet<string>;
  /** COMPLETED rounds before the target round (game history). */
  completedRounds: readonly SwissEngineRound[];
  forbiddenPairs: { player1Id: string; player2Id: string }[];
  roundNumber: number;
  t: Pick<RoundTranslators, "tp" | "tsd">;
  /**
   * The answer to an engine failure. Round generation answers the explained
   * ENGINE_FAILED block (src/lib/blocks/engine.ts); without it the raw engine
   * message comes back as 400 `{ error }` (regenerate keepPaired).
   */
  onEngineFailure?: (failure: { message: string; engine: PairingEngineType }) => NextResponse;
  /**
   * The answer to a failed round-1 rating preflight. Round generation answers
   * the explained NO_RATING_FOR_DISPLAY / BLANKET_DEFAULT_NOT_CONFIGURED
   * block (`unratedPreflightAnswer`, block-answer.ts); without it the plain
   * 400 `{ error, details, code, count, affectedNames }` (regenerate keepPaired).
   */
  onPreflightFailure?: (error: PreflightError) => NextResponse;
  /**
   * Stop after the preflight, before the engine runs: the readiness check
   * (`checkRoundGeneration`, dispatch.ts) wants every refusal up to the engine,
   * not the pairing. Answers an empty output.
   */
  checkOnly?: boolean;
}): Promise<SwissEngineRunResult> {
  const {
    tournament,
    stageSwissOverrides,
    allPlayers,
    pairablePlayerIds,
    completedRounds,
    roundNumber,
  } = args;
  const { tp, tsd } = args.t;

  const players = allPlayers.filter((p) => pairablePlayerIds.has(p.id));

  // Pre-compute cumulative scores so club-protection thresholds can
  // release high scorers for this round.
  // Encounters are paired by the table, and a pair that met never again.
  const encounter = encounterEngineInput(tournament, completedRounds);
  const forbiddenPairs = encounter ? [...args.forbiddenPairs, ...encounter.metPairs] : args.forbiddenPairs;
  const playerScoresForControls = encounter?.scores ?? playerScoresFromRounds(completedRounds);

  const controls = buildPairingControls(
    {
      // The virtual points of an acceleration are counted in games: none with encounters.
      accelerationType: encounter
        ? "NONE"
        : (stageSwissOverrides.accelerationType ?? tournament.accelerationType),
      initialColor:
        stageSwissOverrides.initialColor ?? tournament.initialColor,
      clubProtection: tournament.clubProtection,
      clubProtectionUntilRound: tournament.clubProtectionUntilRound,
      clubProtectionMinScore: tournament.clubProtectionMinScore,
      rounds: tournament.rounds,
      pairingAlgorithm:
        stageSwissOverrides.pairingAlgorithm ?? tournament.pairingAlgorithm,
    },
    players,
    forbiddenPairs,
    roundNumber,
    playerScoresForControls
  );

  // Include withdrawn AND not-pairable players for correct game history;
  // mark them inactive so TRF emits "Z".
  const effectivePairingEngine =
    stageSwissOverrides.pairingEngine ?? tournament.pairingEngine;
  const engine = getPairingEngine(effectivePairingEngine);
  const playersForTrf = allPlayers.map((p) => ({
    ...p,
    active: pairablePlayerIds.has(p.id),
  }));
  const unratedPolicy = {
    unratedHandling: tournament.unratedHandling,
    unratedDefaultRating: tournament.unratedDefaultRating,
  };
  // Baku (C.04.7 Art. 1.2) fixes GA from the participants of round 1; while
  // round 1 is paired, a player with a requested bye is one of them although
  // the TRF marks him absent.
  if (controls?.accelerationType === "BAKU" && completedRounds.length === 0) {
    controls.roundOneParticipantIds = new Set(
      allPlayers.filter((p) => p.active).map((p) => p.id),
    );
  }
  const pairingInput = {
    players: playersToPairingInput(playersForTrf, tournament.sortingDisplay, unratedPolicy),
    gameHistory: roundsToPastGames(completedRounds as SwissEngineRound[]),
    controls,
    ...(encounter ? { scoreHistory: encounter.scoreHistory } : {}),
  };

  // The rating preflight refuses round 1 only, where the arbiter can still
  // fix the starting list or draw it by lot (unrated-lottery dialog). From
  // round 2 on the order is fixed; a late entrant without a rating is paired
  // as unrated (rating 0 — a valid TRF rating, the SORT_TO_END behaviour)
  // instead of blocking every further round.
  const preflightError =
    roundNumber === 1
      ? validatePairingInput(
          pairingInput.players.filter((p) => !p.withdrawn),
          tournament.sortingDisplay,
          players,
          unratedPolicy
        )
      : null;
  if (preflightError) {
    return {
      ok: false,
      response: args.onPreflightFailure
        ? args.onPreflightFailure(preflightError)
        : NextResponse.json(
            formatPreflightError(preflightError, tp, tsd, tournament.fideRatingType),
            { status: 400 }
          ),
    };
  }
  if (args.checkOnly) return { ok: true, output: { pairings: [], byes: [] } };

  let output: PairingOutput;
  try {
    output = await engine.generatePairings(pairingInput);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : tp("generationFailed");
    if (args.onEngineFailure) {
      return { ok: false, response: args.onEngineFailure({ message, engine: effectivePairingEngine }) };
    }
    return { ok: false, response: NextResponse.json({ error: message }, { status: 400 }) };
  }

  // Swiss subgroup preference — soft post-engine pass, individual Swiss +
  // bbpPairings only (docs/plans/swiss-subgroup-pairing-preference.md).
  // Re-matches opponents within fully point-tied pairings so tied players
  // prefer opponents from their own subgroup; floats, byes and everything
  // the engine decided across score groups stay untouched. Scores must be
  // the ENGINE's view: game points over completed rounds plus acceleration
  // virtual points, so swap classes coincide with the engine's brackets.
  // FIDE mode: the pass modifies engine output outside C.04, so it is
  // skipped entirely while the hard lock is ACTIVE — enforcement lives here
  // at generation time, which also covers subgroups configured before the
  // mode was enabled.
  if (
    isSystem(tournament.type, "SWISS") &&
    effectivePairingEngine === "BBP_PAIRINGS" &&
    tournament.fideMode !== "ACTIVE"
  ) {
    const subgroupByPlayer = new Map<string, string | null>(
      allPlayers.map((p) => [p.id, p.subgroupId]),
    );
    const virtualPoints = computeAccelerationVirtualPoints(
      controls?.accelerationType,
      controls?.totalRounds ?? tournament.rounds,
      roundNumber,
      pairingInput.players,
      pairingInput.gameHistory,
      controls?.roundOneParticipantIds,
    );
    const scoreByPlayer = new Map<string, number>();
    for (const p of allPlayers) {
      scoreByPlayer.set(
        p.id,
        (playerScoresForControls.get(p.id) ?? 0) + (virtualPoints.get(p.id) ?? 0),
      );
    }
    // Defense in depth (mirrors trf-writer): drop released players from the
    // club groups again in case the controls were built without thresholds.
    const released = controls?.releasedPlayerIds;
    const clubGroups = released
      ? controls?.clubGroups?.map((g) => g.filter((pid) => !released.has(pid)))
      : controls?.clubGroups;
    output.pairings = applySubgroupPreference({
      pairings: output.pairings,
      subgroupByPlayer,
      scoreByPlayer,
      priorRounds: completedRounds.map((r) => ({
        roundNumber: r.roundNumber,
        pairings: r.pairings,
      })),
      forbiddenPairs: controls?.forbiddenPairs,
      clubGroups,
    }).pairings;
  }

  return { ok: true, output };
}
