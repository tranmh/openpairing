import type { StageSlot } from "@/generated/prisma/client";
import {
  aggregateAcrossTiebreakChain,
  finalizePlacementBracket,
  generatePlacementNextRound,
  generatePlacementRound1,
  placementBracketSize,
  resolveTiedResults,
  type KoRankingEntry,
  type PlacementLabel,
  type PlacementNonPow2Policy,
  type PlacementRound,
  type PlacementSlotResult,
} from "@/lib/knockout";
import { StageError, type StageContext } from "./types";

/**
 * ─── Placement-bracket STAGE layer ─────────────────────────────────────────
 *
 * The bracket engine itself (src/lib/knockout/placement-bracket.ts) is pure and
 * already committed. This module is the thin layer between it and the database:
 * it turns a stage's `StageSlot` roster plus the `Round`/`Pairing` rows that
 * already exist back into the engine's round chain, so both the rounds route and
 * the stage engine can ask "which round is next / is it done / what is the final
 * order".
 *
 * **Nothing bracket-specific is persisted.** A placement round's structure is a
 * pure function of the roster (seed order + `nonPow2`) and the previous rounds'
 * winners — that is the compression property proven in the engine's module doc —
 * so reconstruction needs exactly what KO already stores:
 *
 *   - `Round.koBracketType = "PLACEMENT"` — mirrors how KO tags `"WINNER"` /
 *     `"LOSER"` / `"THIRD_PLACE"`, and keeps placement rounds out of every KO
 *     query (`koBracketType: "WINNER"`) for free;
 *   - `Round.koRoundIndex` — the 0-based round index inside the stage, exactly as
 *     KO uses it;
 *   - `Pairing.koBracketSlot` — the slot-pair index the engine keys results on;
 *   - `Pairing.koMatchNumber` — game within a multi-game match, as in KO.
 *
 * Round LABELS are derived, not stored, for the same reason KO labels are derived
 * from `koBracketType` + `koRoundIndex`: see {@link placementMatchLabels} and
 * `buildKoRoundLabel` (src/lib/knockout/round-label.ts).
 */

/** `Round.koBracketType` value for a placement round. */
export const PLACEMENT_BRACKET_TYPE = "PLACEMENT";

/** The `Round` shape the reconstruction needs (a subset of the real row). */
export interface PlacementRoundRow {
  id: string;
  roundNumber: number;
  status: string;
  koRoundIndex: number | null;
  koManualResolutions?: unknown;
  pairings: Array<{
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    gameWeight?: number | null;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
  }>;
}

/** A placement match whose aggregate is level and needs an arbiter's decision. */
export interface PlacementTiedMatch {
  roundNumber: number;
  slotNumber: number;
  whitePlayerId: string;
  blackPlayerId: string;
}

export interface PlacementStageState {
  playerCount: number;
  bracketSize: number;
  totalRounds: number;
  /**
   * Reconstructed plans in round order. Always holds every round that has a DB
   * row, plus the next one to generate when it is derivable.
   */
  rounds: PlacementRound[];
  /** Plan of the round to create now; null when nothing can be created. */
  nextRound: PlacementRound | null;
  /** `koRoundIndex` of a round that exists but is not COMPLETED, else null. */
  incompleteRoundIndex: number | null;
  /** Level matches blocking progress (empty unless a match ended all-square). */
  tiedMatches: PlacementTiedMatch[];
  complete: boolean;
  /** Final places 1..N — set only when `complete`. */
  ranking: KoRankingEntry[] | null;
}

/**
 * Roster of a placement stage: `playerId`s in `StageSlot.seed` order (element 0 is
 * the top seed, which is what `generatePlacementRound1` expects).
 *
 * @throws StageError TEAM_PLACEMENT_UNSUPPORTED for a team roster (v1 is
 *   individual-only), EMPTY_ROSTER when the feeding transition never ran.
 */
export function placementRosterFromSlots(
  slots: Pick<StageSlot, "seed" | "playerId" | "teamId">[],
  stageId: string,
): string[] {
  if (slots.some((slot) => slot.teamId !== null)) {
    throw new StageError(
      "TEAM_PLACEMENT_UNSUPPORTED",
      `Stage ${stageId} is a placement bracket with a TEAM roster — team placement brackets are v2 (docs/plans/multi-stage-pipeline.md §Architecture decisions 7)`,
      { stageId },
    );
  }
  const roster = [...slots]
    .sort((a, b) => a.seed - b.seed)
    .map((slot) => slot.playerId)
    .filter((id): id is string => id !== null);

  if (roster.length === 0) {
    throw new StageError(
      "EMPTY_ROSTER",
      `Placement stage ${stageId} has no StageSlot roster — its qualifiers were never materialized (or the close was reverted)`,
      { stageId },
    );
  }
  return roster;
}

/**
 * The stage's authored non-power-of-two policy. Defaults to `BYES` for a legacy
 * or empty `config` — padding is the safe default (`REJECT` would refuse to
 * generate anything at all, which is only ever right when the arbiter asked for
 * it explicitly).
 */
export function placementNonPow2FromConfig(config: unknown): PlacementNonPow2Policy {
  if (config && typeof config === "object" && !Array.isArray(config)) {
    const value = (config as Record<string, unknown>).nonPow2;
    if (value === "REJECT") return "REJECT";
  }
  return "BYES";
}

/**
 * Winners of one placement round, keyed by `koBracketSlot`.
 *
 * Score aggregation reuses the KO chain aggregator, so a multi-game placement
 * match (`tournament.koGamesPerMatch > 1`) and colour alternation behave exactly
 * as in a knockout, and a stored `koManualResolutions` (written by the existing
 * `/resolve-tied-match` endpoint) turns a level match decisive. Byes need no
 * result — the engine resolves phantom pairs itself.
 */
export function resolvePlacementRoundResults(row: PlacementRoundRow): {
  winners: PlacementSlotResult[];
  tied: PlacementTiedMatch[];
} {
  const aggregated = resolveTiedResults(
    aggregateAcrossTiebreakChain([
      {
        roundNumber: row.roundNumber,
        koTiebreakStage: null,
        pairings: row.pairings.map((p) => ({
          whitePlayerId: p.whitePlayerId,
          blackPlayerId: p.blackPlayerId,
          result: p.result,
          koBracketSlot: p.koBracketSlot,
          koMatchNumber: p.koMatchNumber,
          gameWeight: p.gameWeight,
        })),
      },
    ]),
    row.koManualResolutions ?? null,
  );

  const winners: PlacementSlotResult[] = [];
  const tied: PlacementTiedMatch[] = [];
  for (const match of aggregated) {
    if (match.playerAScore > match.playerBScore) {
      winners.push({ slotNumber: match.slotNumber, winnerId: match.playerAId });
    } else if (match.playerBScore > match.playerAScore) {
      winners.push({ slotNumber: match.slotNumber, winnerId: match.playerBId });
    } else {
      tied.push({
        roundNumber: row.roundNumber,
        slotNumber: match.slotNumber,
        whitePlayerId: match.playerAId,
        blackPlayerId: match.playerBId,
      });
    }
  }
  return { winners, tied };
}

export interface BuildPlacementStageStateInput {
  /** Seed order, element 0 = top seed. */
  roster: string[];
  nonPow2: PlacementNonPow2Policy;
  /** Placement rounds of this stage, any order (`koRoundIndex` is the key). */
  rows: PlacementRoundRow[];
}

/**
 * Reconstruct a placement stage's whole state. Pure — the caller supplies the
 * rows (see {@link loadPlacementStageState}).
 *
 * @throws PlacementBracketError for a roster the configuration refuses
 *   (`nonPow2: "REJECT"` on a non-power-of-two field, fewer than 2 entrants).
 */
export function buildPlacementStageState(
  input: BuildPlacementStageStateInput,
): PlacementStageState {
  const { roster, nonPow2, rows } = input;
  const { playerCount, bracketSize, totalRounds } = placementBracketSize(
    roster.length,
    { nonPow2 },
  );
  const sizing = { playerCount, bracketSize, totalRounds };

  const rowByIndex = new Map<number, PlacementRoundRow>();
  for (const row of rows) {
    if (row.koRoundIndex !== null) rowByIndex.set(row.koRoundIndex, row);
  }

  const plans: PlacementRound[] = [];
  let plan = generatePlacementRound1(roster, { nonPow2 });

  for (;;) {
    plans.push(plan);
    const row = rowByIndex.get(plan.roundIndex);

    if (!row) {
      // This round has no DB row yet — it is the one to generate.
      return {
        ...sizing,
        rounds: plans,
        nextRound: plan,
        incompleteRoundIndex: null,
        tiedMatches: [],
        complete: false,
        ranking: null,
      };
    }

    if (row.status !== "COMPLETED") {
      return {
        ...sizing,
        rounds: plans,
        nextRound: null,
        incompleteRoundIndex: plan.roundIndex,
        tiedMatches: [],
        complete: false,
        ranking: null,
      };
    }

    const { winners, tied } = resolvePlacementRoundResults(row);
    if (tied.length > 0) {
      // A level match cannot be advanced past: which half of the place range each
      // player drops into is undecided, so guessing would corrupt every later place.
      return {
        ...sizing,
        rounds: plans,
        nextRound: null,
        incompleteRoundIndex: null,
        tiedMatches: tied,
        complete: false,
        ranking: null,
      };
    }

    if (plan.roundIndex === sizing.totalRounds - 1) {
      return {
        ...sizing,
        rounds: plans,
        nextRound: null,
        incompleteRoundIndex: null,
        tiedMatches: [],
        complete: true,
        ranking: finalizePlacementBracket(plan, winners),
      };
    }

    plan = generatePlacementNextRound(plan, winners);
  }
}

/** Load and reconstruct a placement stage's state from the database. */
export async function loadPlacementStageState(
  ctx: StageContext,
): Promise<PlacementStageState> {
  const roster = placementRosterFromSlots(ctx.slots, ctx.stage.id);
  const rows = (await ctx.db.round.findMany({
    where: {
      tournamentId: ctx.tournament.id,
      stageId: ctx.stage.id,
      koBracketType: PLACEMENT_BRACKET_TYPE,
    },
    orderBy: { koRoundIndex: "asc" },
    select: {
      id: true,
      roundNumber: true,
      status: true,
      koRoundIndex: true,
      koManualResolutions: true,
      pairings: {
        select: {
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
        },
        orderBy: { koMatchNumber: "asc" },
      },
    },
  })) as unknown as PlacementRoundRow[];

  return buildPlacementStageState({
    roster,
    nonPow2: placementNonPow2FromConfig(ctx.stage.config),
    rows,
  });
}

/**
 * Per-match place-range labels of one placement round, keyed by `koBracketSlot`
 * — translation-free structured data ({@link PlacementLabel}), rendered by
 * `buildPlacementLabel` (src/lib/knockout/placement-label.ts).
 *
 * "Round 3" alone is not a useful label in a placement bracket: the same round
 * holds the final, the 3rd-place match and the 7th/8th-place match at once, so the
 * label belongs to the MATCH (its sub-bracket's clamped place range), while the
 * round itself is just "Platzierungsrunde n". Fully phantom pairs are omitted —
 * they produce no pairing either.
 */
export function placementMatchLabels(
  round: PlacementRound,
): Array<{ slotNumber: number; label: PlacementLabel | null }> {
  return round.matches
    .filter((match) => match.kind !== "EMPTY")
    .map((match) => ({ slotNumber: match.slotNumber, label: match.label }));
}

/**
 * Standing DURING a placement bracket: every entrant shares the rank its
 * sub-bracket's place range starts at, because that is genuinely all that is
 * decided ("still playing for places 5–8" → rank 5). Mirrors the knockout engine,
 * which likewise reports a shared rank per elimination depth until the bracket is
 * decided.
 */
export function placementPartialRanking(round: PlacementRound): KoRankingEntry[] {
  const entries: KoRankingEntry[] = [];
  for (const sub of round.subBrackets) {
    for (const slot of sub.slots) {
      if (slot.playerId === null) continue;
      entries.push({ playerId: slot.playerId, rank: sub.placeFrom });
    }
  }
  return entries.sort((a, b) => a.rank - b.rank);
}
