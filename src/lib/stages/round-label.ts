import type { StagePairingSystem } from "@/generated/prisma/client";
import { buildKoRoundLabel } from "@/lib/knockout/round-label";
import type { KoTranslator } from "@/lib/knockout/ranking";
import { isBracketSystem } from "@/lib/tournament-types";

/**
 * Round labels that know which stage a round belongs to
 * (docs/plans/multi-stage-pipeline.md §Public display / §Round labels).
 *
 * Round numbering is continuous and tournament-global across stages (plan
 * §Architecture decisions 3), so "Runde 5" alone is unreadable in a pipeline: the
 * reader cannot tell the second round of the knockout from the fifth round of the
 * qualifier. The label therefore names the stage — but only where that adds
 * information:
 *
 * - **Score stages** (Swiss / round-robin, individual + team) → `"Runde 5
 *   (Vorrunde)"`. The global number is kept, exactly as the plan spells it, because
 *   it is the number every other surface (URL `?round=`, exports, TRF, the round
 *   schedule) uses. A stage-local renumbering would make the label disagree with
 *   the link it sits on.
 * - **Bracket stages** (knockout, team knockout, placement) → the EXISTING knockout
 *   labels, untouched: "Viertelfinale", "Platzierungsrunde 2", "Halbfinale —
 *   Blitz". "Viertelfinale (Endrunde)" would be pure noise, and the bracket labels
 *   are already unambiguous. This is why the union delegates to `buildKoRoundLabel`
 *   instead of re-deriving the depth arithmetic — one implementation, one place to
 *   fix.
 * - **Playoff mini-stages** (`Stage.isPlayoff`) → "Stichkampf". This case is the
 *   reason the dispatch cannot be "by pairing system": a two-entrant Stichkampf IS
 *   a `KNOCKOUT` stage, so the bracket branch would label its single game
 *   "Finale". It also fixes the cosmetic defect Phase 6 recorded (a playoff round
 *   labelled against the real bracket's depth via a shared
 *   `Tournament.koTotalRounds`).
 * - **Single-stage tournaments** → `"Runde 5"`, i.e. what every classic surface
 *   renders today. Callers pass `multiStage: false` and get a label with no stage
 *   name, so a classic page's text is unchanged.
 *
 * The label is produced in two steps on purpose. {@link buildStageRoundLabelData}
 * is pure and JSON-serializable, so it can travel inside a kiosk snapshot (which
 * is built on the server, cached nowhere, and rendered by a client component that
 * owns the translator). {@link renderStageRoundLabel} turns it into a string with a
 * ROOT translator — keys are fully qualified (`stages.roundLabel.*`,
 * `knockout.roundLabel.*`), never hardcoded German.
 */

/** The bits of a `Round` row a label depends on. */
export interface StageRoundLabelRound {
  roundNumber: number;
  koBracketType?: string | null;
  koRoundIndex?: number | null;
  koTiebreakStage?: string | null;
}

/** The bits of a `Stage` row a label depends on. */
export interface StageRoundLabelStage {
  name: string;
  pairingSystem: StagePairingSystem;
  isPlayoff: boolean;
}

export interface StageRoundLabelInput {
  round: StageRoundLabelRound;
  /** `null` for a round no stage owns (a pre-backfill row; `Round.stageId` is nullable). */
  stage: StageRoundLabelStage | null;
  /** False for a classic tournament — suppresses the stage name entirely. */
  multiStage: boolean;
  /**
   * Bracket depth for the bracket branch, i.e. `Tournament.koTotalRounds` or the
   * placement bracket's derived length. Ignored by the other branches.
   */
  totalRounds?: number;
  /**
   * The stage's round numbers (ASC). Only used to tell a one-round Stichkampf
   * ("Stichkampf") from a multi-round one ("Stichkampf, Runde 2"), where the
   * number shown is the round's position INSIDE the playoff — a Stichkampf has no
   * meaningful global-number story.
   */
  stageRoundNumbers?: number[];
}

export type StageRoundLabelData =
  /** `"Runde 5"` — a classic tournament, or a round with no stage. */
  | { kind: "PLAIN"; messageKey: "stages.roundLabel.plain"; params: { n: number } }
  /** `"Runde 5 (Vorrunde)"`. */
  | {
      kind: "IN_STAGE";
      messageKey: "stages.roundLabel.inStage";
      params: { n: number; stage: string };
    }
  /** `"Stichkampf"` / `"Stichkampf, Runde 2"`. */
  | {
      kind: "PLAYOFF";
      messageKey: "stages.roundLabel.playoff" | "stages.roundLabel.playoffRound";
      params: { n: number };
    }
  /** Delegates to the knockout labels; carries only serializable inputs. */
  | {
      kind: "BRACKET";
      round: StageRoundLabelRound;
      totalRounds: number;
    };

/**
 * Structured, translation-free label data. Pure and JSON-serializable.
 */
export function buildStageRoundLabelData(
  input: StageRoundLabelInput,
): StageRoundLabelData {
  const { round, stage, multiStage } = input;
  const n = round.roundNumber;

  if (!stage || !multiStage) {
    // A classic tournament keeps "Runde N" — and so does a stage-less round,
    // which is the only honest answer when the pipeline cannot be resolved.
    return { kind: "PLAIN", messageKey: "stages.roundLabel.plain", params: { n } };
  }

  if (stage.isPlayoff) {
    const numbers = input.stageRoundNumbers ?? [];
    if (numbers.length > 1) {
      const localIndex = numbers.indexOf(n);
      return {
        kind: "PLAYOFF",
        messageKey: "stages.roundLabel.playoffRound",
        params: { n: localIndex >= 0 ? localIndex + 1 : 1 },
      };
    }
    return { kind: "PLAYOFF", messageKey: "stages.roundLabel.playoff", params: { n: 1 } };
  }

  // Bracket systems label their rounds by bracket position, not by number.
  if (isBracketSystem(stage.pairingSystem)) {
    return {
      kind: "BRACKET",
      round: {
        roundNumber: n,
        koBracketType: round.koBracketType ?? null,
        koRoundIndex: round.koRoundIndex ?? null,
        koTiebreakStage: round.koTiebreakStage ?? null,
      },
      totalRounds: Math.max(input.totalRounds ?? 1, 1),
    };
  }

  return {
    kind: "IN_STAGE",
    messageKey: "stages.roundLabel.inStage",
    params: { n, stage: stage.name },
  };
}

/**
 * Render label data with a ROOT translator (`useTranslations()` /
 * `await getTranslations()`), i.e. one that resolves fully-qualified keys.
 *
 * The bracket branch re-scopes the translator to `knockout` so
 * `buildKoRoundLabel` — which is shared with the single-stage knockout views and
 * must stay namespace-relative — keeps working unchanged.
 */
export function renderStageRoundLabel(
  data: StageRoundLabelData,
  t: KoTranslator,
): string {
  if (data.kind === "BRACKET") {
    return buildKoRoundLabel(
      {
        koBracketType: data.round.koBracketType ?? null,
        koRoundIndex: data.round.koRoundIndex ?? null,
        koTiebreakStage: data.round.koTiebreakStage ?? null,
      },
      data.totalRounds,
      (key, params) => t(`knockout.${key}`, params),
    );
  }
  return t(data.messageKey, data.params);
}

/** Convenience: build + render in one call. */
export function stageRoundLabel(
  input: StageRoundLabelInput,
  t: KoTranslator,
): string {
  return renderStageRoundLabel(buildStageRoundLabelData(input), t);
}

/**
 * `roundNumber → label` for a whole stage, which is exactly the prop the three
 * (client) pairing views take: they render round chips from a number and cannot
 * reach a stage row or a translator namespace themselves.
 */
export function stageRoundLabelMap(
  args: {
    rounds: StageRoundLabelRound[];
    stage: StageRoundLabelStage | null;
    multiStage: boolean;
    totalRounds?: number;
  },
  t: KoTranslator,
): Record<number, string> {
  const stageRoundNumbers = args.rounds.map((round) => round.roundNumber);
  const map: Record<number, string> = {};
  for (const round of args.rounds) {
    map[round.roundNumber] = stageRoundLabel(
      {
        round,
        stage: args.stage,
        multiStage: args.multiStage,
        totalRounds: args.totalRounds,
        stageRoundNumbers,
      },
      t,
    );
  }
  return map;
}
