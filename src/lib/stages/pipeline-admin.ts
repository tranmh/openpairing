/**
 * Shared helpers for the stage CRUD routes under
 * src/app/api/tournaments/[id]/stages/ and for the tournament copy route
 * (Phase 3 — docs/plans/multi-stage-pipeline.md §API surface). They only read
 * `db.stage` / `db.round` / `db.tournament` and adapt validated stage configs;
 * no request or response handling lives here.
 */
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { PipelineFacts, PipelineStageInput, StageConfig, TransitionRule } from "@/lib/validations/stage";
import { loadWamCutGroups } from "@/lib/wam/cut-groups";
import { isSystem } from "@/lib/tournament-types";

/**
 * Adapt a nullable Zod-validated value for a Prisma nullable `Json` column.
 * Prisma's update/create input types require the literal `Prisma.JsonNull`
 * sentinel to write SQL NULL into a Json column — a plain `null` is rejected
 * by the generated types (see e.g. src/app/api/me/profile/route.ts for the
 * same pattern with `socialLinks`).
 */
export function toNullableJsonInput(
  value: TransitionRule | null,
): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  return value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);
}

/**
 * Authored group count of a validated stage config — 0 for every system that
 * cannot be grouped. Mirror of `groupCountFromConfig` for the *typed* Zod value
 * (that one reads raw, possibly legacy, JSON).
 */
export function groupCountOfConfig(config: StageConfig): number {
  switch (config.pairingSystem) {
    case "SWISS":
    case "ROUND_ROBIN":
    case "RR_TEAM":
      return config.groupCount ?? 0;
    default:
      return 0;
  }
}

/**
 * Authored `nonPow2` of a validated stage config — `undefined` for every system
 * other than PLACEMENT_BRACKET. Typed counterpart of `extractNonPow2` (which
 * reads raw, possibly legacy, JSON). The `case` label narrows the StageConfig
 * union so `nonPow2` is readable.
 */
export function nonPow2OfConfig(
  config: StageConfig,
): Extract<StageConfig, { pairingSystem: "PLACEMENT_BRACKET" }>["nonPow2"] | undefined {
  switch (config.pairingSystem) {
    case "PLACEMENT_BRACKET":
      return config.nonPow2;
    default:
      return undefined;
  }
}

/** Safely read `config.nonPow2` off a raw (possibly legacy `{}`) Stage.config JSON value. */
export function extractNonPow2(config: unknown): "BYES" | "REJECT" | undefined {
  if (config && typeof config === "object" && !Array.isArray(config)) {
    const v = (config as Record<string, unknown>).nonPow2;
    if (v === "BYES" || v === "REJECT") return v;
  }
  return undefined;
}

/** validatePipeline's input, plus the real Stage id it came from. */
export type ExistingStage = PipelineStageInput & { id: string };

export interface ExistingPipeline {
  stages: ExistingStage[];
  /** -1 when the tournament has no stages yet. */
  maxIndex: number;
}

/**
 * Load every Stage of a tournament, reduced to what `validatePipeline` needs
 * (a pure function — no DB access of its own) plus each row's real id so
 * callers can map a validated candidate pipeline back onto Stage rows.
 */
export async function loadExistingPipeline(tournamentId: string): Promise<ExistingPipeline> {
  const dbStages = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    include: { _count: { select: { groups: true } } },
  });

  const stages: ExistingStage[] = dbStages.map((s) => ({
    id: s.id,
    index: s.index,
    pairingSystem: s.pairingSystem,
    transitionRule: s.transitionRule as TransitionRule | null,
    groupCount: s._count.groups,
    nonPow2: isSystem(s.pairingSystem, "PLACEMENT_BRACKET") ? extractNonPow2(s.config) : undefined,
  }));

  return {
    stages,
    maxIndex: dbStages.length ? Math.max(...dbStages.map((s) => s.index)) : -1,
  };
}

/**
 * Stage pipeline mutations are SETUP-only and blocked the moment any round
 * exists (docs/plans/multi-stage-pipeline.md §API surface: "CRUD, SETUP
 * only (reject once rounds exist)"). A missing tournament is treated as
 * locked too — requireTournamentAccess/requireTournamentReadAccess already
 * 404 before this is ever called, so that branch is defensive only.
 *
 * "A round exists" deliberately does NOT mean `round.count() > 0`: a player bye
 * request creates a PLACEHOLDER round (status PENDING, zero `pairings`, zero
 * `teamPairings` — see the ExcludedRound handling in POST /rounds) before
 * anything has been paired. Such a row must not freeze the pipeline builder
 * while the tournament is still in SETUP. Everything that represents real,
 * played structure locks: any non-PENDING round, and any PENDING round that
 * already carries pairings.
 */
export async function stagePipelineIsLocked(tournamentId: string): Promise<boolean> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { status: true },
  });
  if (!tournament || tournament.status !== "SETUP") return true;
  const blocking = await db.round.findFirst({
    where: {
      tournamentId,
      OR: [
        { status: { not: "PENDING" } },
        { pairings: { some: {} } },
        { teamPairings: { some: {} } },
      ],
    },
    select: { id: true },
  });
  return blocking !== null;
}

/**
 * The narrow exception to {@link stagePipelineIsLocked} (review finding 2(c)
 * of the WAM knockout on stages): a stage's transition rule stays editable
 * while the stage that FOLLOWS it (the next index) is PENDING, has no round
 * and holds no roster cut from the rule — nothing has been cut from the rule
 * yet. It is the way out the close's refusals name (K_EXCEEDS_ROSTER,
 * PER_GROUP_CUT_REQUIRED: the facts a rule was authored for changed — a
 * withdrawal, a WAM's groups drawn), which write nothing. Once a close
 * materialized the cut (the next stage's slots carry `entryRank`, or a
 * Stichkampf holds the tied entrants), the rule is history until the stage is
 * reopened: an edit then would leave a stored rule that no longer describes
 * the roster the next stage plays with. For every stage system. The PATCH
 * route re-checks it under the Tournament row (`ruleEditStillOpen`) before it
 * writes.
 */
export async function transitionRuleEditableWhileLocked(
  tournamentId: string,
  stage: { index: number },
  client: Pick<Prisma.TransactionClient, "stage" | "round" | "stageSlot"> = db,
): Promise<boolean> {
  const next = await client.stage.findFirst({
    where: { tournamentId, index: stage.index + 1 },
    select: { id: true, status: true },
  });
  if (!next || next.status !== "PENDING") return false;
  const rounds = await client.round.count({ where: { tournamentId, stageId: next.id } });
  if (rounds > 0) return false;
  const cutSeeded = await client.stageSlot.count({ where: { stageId: next.id, entryRank: { not: null } } });
  return cutSeeded === 0;
}

/**
 * Whether a PATCH body stays inside that exception: only the transition
 * rule, and of it only what decides the cut's size and shape — K, per group
 * or whole field (`TOP_K` / `TOP_K_PER_GROUP`) and the seeding that goes
 * with it. The tie policy and an explicit seeding map stay as authored.
 */
export function isRuleOnlyEdit(
  current: TransitionRule | null,
  body: { name?: unknown; rounds?: unknown; config?: unknown; transitionRule?: TransitionRule | null },
): body is { transitionRule: TransitionRule } {
  if (body.name !== undefined || body.rounds !== undefined || body.config !== undefined) return false;
  const next = body.transitionRule;
  if (!next || !current) return false;
  const cut = (rule: TransitionRule) => rule.kind === "TOP_K" || rule.kind === "TOP_K_PER_GROUP";
  return (
    cut(current) &&
    cut(next) &&
    next.tieAtCut === current.tieAtCut &&
    JSON.stringify(next.seedingMap ?? null) === JSON.stringify(current.seedingMap ?? null)
  );
}

/**
 * The facts `validatePipeline` checks a rule against at authoring (review
 * finding 2(a)): a WAM's drawn groups, read when the pipeline has a WAM
 * stage.
 */
export async function loadPipelineFacts(
  tournamentId: string,
  stages: readonly { pairingSystem: string }[],
): Promise<PipelineFacts> {
  if (!stages.some((stage) => isSystem(stage.pairingSystem, "WAM"))) return {};
  return { wamCutGroups: await loadWamCutGroups(db, tournamentId) };
}
