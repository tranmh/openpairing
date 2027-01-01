import type {
  Prisma,
  PrismaClient,
  Stage,
  StageGroup,
  StagePairingSystem,
  StageSlot,
  TiebreakType,
  Tournament,
} from "@/generated/prisma/client";

/**
 * Stage-orchestration types (docs/plans/multi-stage-pipeline.md §Stage
 * orchestration).
 *
 * Phase 2 scope: the abstraction + the parts of it that are cheap to wire over
 * the EXISTING code paths (`isComplete`, `rankStage`). Round generation still
 * lives in `src/app/api/tournaments/[id]/rounds/route.ts` — extracting ~1400
 * lines of request-coupled generation (preflight validation, engine spawning,
 * notifications, audit) would risk exactly the behavior drift this phase must
 * not cause, so `generateNextRound` deliberately throws NOT_IMPLEMENTED until
 * a later phase moves the branches out one at a time.
 */

/** Prisma client or transaction client — mirrors `src/lib/tournament-status.ts`. */
export type StageExecutor = PrismaClient | Prisma.TransactionClient;

/**
 * Everything a stage engine needs. The route already loads the tournament row,
 * so it is passed in rather than re-queried.
 *
 * `slots` is the frozen roster/seed order of THIS stage (`StageSlot`, seed ASC).
 * It may be empty for engines that don't need it — see `loadStageContext`.
 */
export interface StageContext {
  tournament: Tournament;
  stage: Stage;
  /** Stage roster in seed order. Empty when the caller did not need it. */
  slots: StageSlot[];
  /**
   * The stage's `StageGroup` rows, `index` ASC — empty/absent for every
   * ungrouped stage (Swiss, KO, plain RR). Optional so the many call sites that
   * build a context by hand (tests, round-count-only checks) stay valid;
   * `loadStageContext` always populates it.
   */
  groups?: StageGroup[];
  /** Prisma client or an open transaction client. */
  db: StageExecutor;
  /**
   * A public surface reads the ranking (team leagues, Phase 6 item 7): a team
   * knockout stage gives a match whose captain report the division holds
   * back (`leagueReleaseResults` off, a report awaiting approval) no winner
   * yet. Absent: the dashboard / engine view (transitions, the director's
   * standings) — every entered result.
   */
  publicView?: boolean;
  /**
   * The table as it stands at this moment: the results already entered in
   * rounds not completed count too (`standings/live-rounds.ts`). For the
   * preview of the next stage only; a transition never reads it.
   */
  live?: boolean;
}

/**
 * One ranked entrant of a stage. Exactly one of `playerId` / `teamId` is set
 * (individual vs team stage systems).
 *
 * `score` is the stage's primary sorting quantity: points for individual
 * systems, MATCH points for team systems (game points live in `tiebreaks` via
 * the configured team tiebreak chain, exactly as the standings UI shows them).
 * KO stages have no meaningful score and report 0.
 */
export interface StageRankingEntry {
  playerId?: string;
  teamId?: string;
  /** 1-based; ties share a rank exactly as the underlying calculator reports. */
  rank: number;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  /** `StageGroup.id` for grouped stages (grouped RR), else null. */
  group?: string | null;
  /**
   * `StageGroup.index` / `StageGroup.label` of {@link StageRankingEntry.group}.
   *
   * The id alone is not enough for the two consumers that matter: the per-group
   * cut (`TOP_K_PER_GROUP`) and the cross-group seeding need a deterministic
   * group ORDER, and cuid ids sort arbitrarily — sorting by them would make the
   * bracket depend on row-insertion luck. The label is carried alongside so the
   * transition dialog and standings can print "Gruppe B" without a second query.
   */
  groupIndex?: number | null;
  groupLabel?: string | null;
  /**
   * Rank INSIDE the group for grouped stages (1-based), identical to `rank`
   * because a grouped stage is ranked per group. Kept as its own field so a
   * consumer never has to guess which of the two a `rank` is.
   */
  groupRank?: number | null;
  /**
   * True when the entrant has withdrawn (`Player.active === false`, surfaced as
   * `StandingsRow.withdrawn`). Withdrawn entrants keep their place in the stage
   * table but never qualify — the transition fills the cut from the active
   * entrants only (`computeQualifiers`). Absent for team stages: a `Team` row has
   * no active flag, so there is nothing to withdraw.
   */
  withdrawn?: boolean;
  /**
   * WAM stage only (src/lib/stages/engines/wam-stage.ts): the entrant is in no
   * group of the cut — no group, or a group without an active player. Listed
   * (so the final ranking places them), never cut: `computeQualifiers` leaves
   * them out of every block, so they are eliminated.
   */
  outsideGroups?: boolean;
}

export type StageRanking = StageRankingEntry[];

/** Rounds a `generateNextRound` implementation created. */
export interface StageRoundGenerationResult {
  rounds: Array<{ id: string; roundNumber: number; status: string }>;
}

export interface StageEngine {
  readonly system: StagePairingSystem;
  /**
   * NOT IMPLEMENTED in Phase 2 — the rounds POST route still owns generation
   * for every system. Throws `StageError("NOT_IMPLEMENTED")`.
   */
  generateNextRound(ctx: StageContext): Promise<StageRoundGenerationResult>;
  /** True when the stage has played everything it is going to play. */
  isComplete(ctx: StageContext): Promise<boolean>;
  /** Ordered ranking of the stage's entrants (feeds the Phase-4 transition). */
  rankStage(ctx: StageContext): Promise<StageRanking>;
}

export type StageErrorCode =
  /** Tournament has no Stage row at all — the backfill invariant is broken. */
  | "NO_STAGES"
  /** More than one ACTIVE stage — a transition left the pipeline inconsistent. */
  | "AMBIGUOUS_ACTIVE_STAGE"
  /** Multi-stage pipeline whose every stage is COMPLETED. */
  | "ALL_STAGES_COMPLETED"
  /** Engine capability not wired yet (see the phase note on `StageEngine`). */
  | "NOT_IMPLEMENTED"
  // ── Transition (Phase 4) ────────────────────────────────────────────────
  /** The addressed stage is not the one currently being played. */
  | "NOT_ACTIVE_STAGE"
  /** The stage still has rounds to play — nothing to transition from yet. */
  | "STAGE_NOT_COMPLETE"
  /** Terminal stage (or a pipeline authored without one): no qualifiers exist. */
  | "NO_TRANSITION_RULE"
  /** A non-terminal stage with a rule but nothing behind it — broken pipeline. */
  | "NO_NEXT_STAGE"
  /** `k` exceeds the stage's ACTIVE roster — there aren't that many qualifiers. */
  | "K_EXCEEDS_ROSTER"
  /**
   * A stage past index 0 has no `StageSlot` roster: the transition feeding it
   * never ran, or its close was reverted. Ranking the whole tournament field
   * instead would silently include every eliminated entrant.
   */
  | "EMPTY_ROSTER"
  /**
   * The stage moved between the read the caller based its decision on and the
   * write transaction (a result was entered, a round appeared, another arbiter
   * closed it). The caller must re-read and confirm again.
   */
  | "STATE_CHANGED"
  /**
   * Entrants at the cut are equal on score AND every configured tiebreak.
   * The plan forbids a silent coin-flip: an arbiter must pick (or configure a
   * PLAYOFF, once Phase 6 lands).
   */
  | "ARBITER_MUST_RESOLVE"
  /** The confirmed preview no longer matches the current standings. */
  | "STALE_PREVIEW"
  /** Manual qualifier/seed overrides don't describe a valid next-stage roster. */
  | "INVALID_OVERRIDES"
  /** Undo refused: the next stage has already been played into. */
  | "REOPEN_BLOCKED"
  // ── Groups + seeding mappings (Phase 5) ─────────────────────────────────
  /**
   * A round-robin group holds fewer than 2 entrants (or a grouped stage has no
   * groups at all): there is no schedule to generate.
   */
  | "GROUP_TOO_SMALL"
  /**
   * `TOP_K_PER_GROUP` applied to a ranking whose entrants carry no group. The
   * cut is per group, so an ungrouped ranking cannot be split — pairing it as
   * one big TOP_K would advance a completely different field.
   */
  | "GROUPS_REQUIRED"
  /**
   * The mirror image: a whole-stage `TOP_K` cut applied to a GROUPED ranking.
   * A grouped stage is ranked per group, so "rank 1" occurs once per group and a
   * single top-k slice would silently take the strongest group's whole table
   * (ranks 1..k of group A) as the qualifier set.
   */
  | "PER_GROUP_CUT_REQUIRED"
  /**
   * `seeding: "SEEDING_MAP"` whose `seedingMap` does not describe exactly the
   * qualifier set (missing/extra source rank, duplicated or out-of-range target
   * seed). A partial map would leave qualifiers unseeded.
   */
  | "SEEDING_MAP_INVALID"
  // ── Cut-tie policies + placement wiring (Phase 6) ───────────────────────
  /**
   * `tieAtCut: "PLAYOFF"` over a `TOP_K_PER_GROUP` cut where MORE THAN ONE group
   * is tied at its own boundary. Each group would need its own Stichkampf (their
   * entrants compete for different seats), and a pipeline with several concurrent
   * playoff stages is not modelled — the arbiter resolves the cuts manually.
   */
  | "MULTIPLE_PLAYOFFS_REQUIRED"
  /**
   * `tieAtCut: "PLAYOFF"` over a TEAM stage with three or more tied teams. A
   * two-team playoff is a KNOCKOUT_TEAM match (wired); three or more would need a
   * roster-scoped RR_TEAM generator, which is not. Reported at preview time so the
   * arbiter resolves the cut manually instead of hitting a dead end later.
   */
  | "TEAM_PLAYOFF_UNSUPPORTED"
  /**
   * A reopen would have to delete a playoff mini-stage that has already been
   * played into. The way back is to delete its rounds first, exactly as for a
   * played next stage.
   */
  | "PLAYOFF_HAS_ROUNDS"
  /**
   * A `PLACEMENT_BRACKET` stage whose roster is teams. Team placement brackets
   * are v2 (plan §Architecture decisions 7): the bracket structure carries over
   * but team match scoring does not, so v1 ships individual placement only.
   * `validatePipeline` rejects the configuration at authoring time; this is the
   * runtime backstop for a pipeline that got there another way (restore, import).
   */
  | "TEAM_PLACEMENT_UNSUPPORTED"
  // ── Type conversion ─────────────────────────────────────────────────────
  /**
   * `convertType` on a tournament with an authored multi-stage pipeline. Only
   * the single implicit stage mirrors `tournament.type`; rewriting one stage of
   * a real pipeline would silently change a format the arbiter configured.
   */
  | "CONVERSION_REQUIRES_SINGLE_STAGE";

/**
 * Typed error for every stage-orchestration failure. Callers switch on `code`
 * (API routes map it to a status + message) instead of matching strings.
 *
 * `details` carries the machine-readable extras a route needs to render an
 * actionable response — most importantly the tied entrants of an
 * ARBITER_MUST_RESOLVE, which the transition dialog has to show before the
 * arbiter can override them.
 */
export class StageError extends Error {
  readonly code: StageErrorCode;
  readonly tournamentId?: string;
  readonly stageId?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    code: StageErrorCode,
    message: string,
    context?: {
      tournamentId?: string;
      stageId?: string;
      details?: Record<string, unknown>;
    },
  ) {
    super(message);
    this.name = "StageError";
    this.code = code;
    this.tournamentId = context?.tournamentId;
    this.stageId = context?.stageId;
    this.details = context?.details;
  }
}

export function isStageError(err: unknown): err is StageError {
  return err instanceof StageError;
}
