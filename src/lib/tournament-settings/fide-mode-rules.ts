/**
 * FIDE mode rules of the tournament settings (docs/plans/fide-endorsement.md,
 * Workstream A): the transition rules (enable is gated, disable is
 * impossible, REVOKED is permanent) and the settings that FIDE mode freezes.
 *
 * Pure, and the stateful half of the FIDE rules: the Zod schema pins only the
 * type-level rule (ACTIVE requires SWISS), the rest is "route-side by design"
 * (see the `fideMode` field comment in src/lib/validations/tournament.ts) —
 * the same schema validates the settings form, and a cross-field rejection of
 * e.g. ACTIVE + BURSTEIN would block the break-glass resend. The routes call
 * these functions: the settings PUT (PUT /api/tournaments/[id]) and the
 * create POST (POST /api/tournaments, a transition from NONE without
 * rounds). The settings form's FIDE checkbox uses `fideModeCheckboxLock` (the same rule).
 *
 * Type-only imports: client components import this module.
 */
import type { FideModeStatus } from "@/generated/prisma/client";
import type { FideModeBlockedAction } from "@/lib/fide-mode";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { isSystem } from "@/lib/tournament-types";

/** i18n keys (namespace `tournamentApi`) of a refused FIDE-mode transition (400). */
export const FIDE_MODE_TRANSITION_KEYS = [
  "fideModeRevokedPermanent",
  "fideModeCannotDisable",
  "fideModeEnableRequirements",
  "fideModeNonSwissStage",
] as const;

export type FideModeTransitionKey = (typeof FIDE_MODE_TRANSITION_KEYS)[number];

/**
 * Whether the FIDE-mode switch can still change: only a tournament in NONE
 * without a round that is not a PENDING placeholder may enable it; ACTIVE never
 * returns to NONE and REVOKED is permanent.
 */
export function canToggleFideMode(args: { currentMode: FideModeStatus; hasRounds: boolean }): boolean {
  return args.currentMode === "NONE" && !args.hasRounds;
}

export interface FideModeTransitionInput {
  /** The stored mode (the create POST: NONE). */
  currentMode: FideModeStatus;
  /** The mode the request asks for (absent: the stored one). */
  requestedMode: FideModeStatus;
  type: TournamentFormValues["type"];
  /**
   * The pairing algorithm the tournament will have: the requested one, else
   * the stored one (settings PUT) or DUTCH (create POST).
   */
  algorithm: TournamentFormValues["pairingAlgorithm"];
  /** A round that is not a PENDING placeholder exists (round-facts.ts; the create POST: none). */
  hasRounds: boolean;
  clubProtection: TournamentFormValues["clubProtection"];
  accelerationType: TournamentFormValues["accelerationType"];
  /**
   * The tournament's stages in pipeline order (absent: none read, e.g. the
   * create POST, whose only stage is the implicit one of its type). FIDE
   * mode allows the Swiss system only: a stage of another system refuses the
   * enable (final review, finding 4(a)).
   */
  stages?: readonly FideModeStage[];
}

/** A stage as the FIDE rule sees it. */
export interface FideModeStage {
  name: string;
  pairingSystem: string;
}

/** The first stage (pipeline order) that pairs another system than Swiss, else null. */
export function firstNonSwissStage(stages: readonly FideModeStage[] | undefined): FideModeStage | null {
  return stages?.find((stage) => !isSystem(stage.pairingSystem, "SWISS")) ?? null;
}

export type FideModeTransition =
  | { ok: true; enable: boolean }
  | { ok: false; code: FideModeTransitionKey; params?: { stage: string } };

/**
 * A requested FIDE-mode change. `enable: true` = NONE → ACTIVE (the caller
 * writes FIDE_MODE_ENABLED with the settings); a refusal is the 400
 * `tournamentApi.<code>`.
 */
export function checkFideModeTransition(input: FideModeTransitionInput): FideModeTransition {
  const { currentMode, requestedMode } = input;
  if (requestedMode === currentMode) return { ok: true, enable: false };
  if (currentMode === "REVOKED" || requestedMode === "REVOKED") {
    // REVOKED never returns to ACTIVE/NONE, and REVOKED is only ever
    // set server-side by a break-glass — never via the settings form.
    return { ok: false, code: "fideModeRevokedPermanent" };
  }
  if (currentMode === "ACTIVE" && requestedMode === "NONE") {
    return { ok: false, code: "fideModeCannotDisable" };
  }
  // NONE → ACTIVE: individual Swiss, Dutch pairing, no rounds yet, and
  // no FIDE-incompatible settings in the same payload (Vereinsschutz,
  // Haley/STANDARD acceleration).
  if (
    !isSystem(input.type, "SWISS") ||
    input.algorithm !== "DUTCH" ||
    !canToggleFideMode({ currentMode, hasRounds: input.hasRounds }) ||
    input.clubProtection === true ||
    input.accelerationType === "STANDARD"
  ) {
    return { ok: false, code: "fideModeEnableRequirements" };
  }
  // A pipeline built while FIDE mode was NONE (SWISS → KNOCKOUT) or a lone
  // stage of another system: FIDE mode pairs the Swiss system only. Adding
  // such a stage under ACTIVE FIDE mode asks STAGE_FIDE_MODE instead
  // (src/lib/stages/fide-mode-stage.ts).
  const stage = firstNonSwissStage(input.stages);
  if (stage) return { ok: false, code: "fideModeNonSwissStage", params: { stage: stage.name } };
  return { ok: true, enable: true };
}

/** The settings a FIDE-mode tournament compares against (the stored row). */
export interface FideModeLockedSettings {
  pairingAlgorithm: string;
  pairingEngine: string;
}

/**
 * The FIDE-blocked action a settings change asks for while the mode is
 * ACTIVE, `null` when it changes nothing FIDE mode freezes. The first match
 * wins: Vereinsschutz (any of its three fields), STANDARD acceleration, a
 * changed pairing algorithm, a changed pairing engine.
 */
export function fideModeBlockedSettingsChange(
  current: FideModeLockedSettings,
  next: Pick<
    TournamentFormValues,
    | "clubProtection"
    | "clubProtectionUntilRound"
    | "clubProtectionMinScore"
    | "accelerationType"
    | "pairingAlgorithm"
    | "pairingEngine"
  >,
): FideModeBlockedAction | null {
  return next.clubProtection === true ||
    next.clubProtectionUntilRound != null ||
    next.clubProtectionMinScore != null
    ? "CLUB_PROTECTION"
    : next.accelerationType === "STANDARD"
      ? "ACCELERATION_STANDARD"
      : next.pairingAlgorithm !== undefined &&
          next.pairingAlgorithm !== current.pairingAlgorithm
        ? "PAIRING_ALGORITHM_CHANGE"
        : next.pairingEngine !== undefined &&
            next.pairingEngine !== current.pairingEngine
          ? "PAIRING_ENGINE_CHANGE"
          : null;
}

/** Why the settings form's FIDE-mode checkbox cannot change (decision 2026-12-13, open-issues A11). */
export type FideModeCheckboxReason =
  | "fideModeRevokedPermanent"
  | "fideModeCannotDisable"
  | "lockedAfterRound1"
  | "requiresSwissDutch"
  | "needsDutchAlgorithm"
  | "needsDutchAlgorithmJavafo"
  | "fideModeEnableRequirements"
  | "fideModeNonSwissStage";

/**
 * The settings form's FIDE-mode checkbox, from the server's own rule
 * (`checkFideModeTransition`) on the form's current values: `null` when the
 * box may change, else why not. A box ticked in this form (not saved yet)
 * may always be unticked. The reasons name the most specific cause: the
 * stored mode, a round, the type, the algorithm (with bbpPairings the
 * algorithm select; with JaVaFo that select is hidden, so the reason leads
 * through the engine switch), then club protection or the standard
 * acceleration (the server's requirement text).
 */
export function fideModeCheckboxLock(input: {
  stored: FideModeStatus;
  values: Pick<
    TournamentFormValues,
    "fideMode" | "pairingEngine" | "pairingAlgorithm" | "clubProtection" | "accelerationType"
  >;
  type: TournamentFormValues["type"];
  hasRounds: boolean;
  /** The tournament's stages (pipeline order); a non-Swiss one is named by the reason (`firstNonSwissStage`). */
  stages?: readonly FideModeStage[];
}): FideModeCheckboxReason | null {
  const { stored, values } = input;
  if (stored === "REVOKED") return "fideModeRevokedPermanent";
  if (stored === "ACTIVE") return "fideModeCannotDisable";
  if (values.fideMode === "ACTIVE") return null;
  const algorithm = values.pairingAlgorithm ?? "DUTCH";
  const transition = checkFideModeTransition({
    currentMode: stored,
    requestedMode: "ACTIVE",
    type: input.type,
    algorithm,
    hasRounds: input.hasRounds,
    clubProtection: values.clubProtection,
    accelerationType: values.accelerationType,
    stages: input.stages,
  });
  if (transition.ok) return null;
  if (transition.code === "fideModeNonSwissStage") return transition.code;
  if (input.hasRounds) return "lockedAfterRound1";
  if (!isSystem(input.type, "SWISS")) return "requiresSwissDutch";
  if (algorithm !== "DUTCH") {
    return values.pairingEngine === "JAVAFO" ? "needsDutchAlgorithmJavafo" : "needsDutchAlgorithm";
  }
  return "fideModeEnableRequirements";
}

/**
 * True while the form switches FIDE mode on (stored NONE, box ticked): the
 * settings the same save may not carry (club protection, the standard
 * acceleration, the Burstein algorithm) are disabled in the form. Once FIDE
 * mode is saved ACTIVE they stay offered: the save answers FIDE_MODE_LOCKED
 * with its break-glass.
 */
export function fideModeBeingEnabled(stored: FideModeStatus, values: Pick<TournamentFormValues, "fideMode">): boolean {
  return stored === "NONE" && values.fideMode === "ACTIVE";
}
