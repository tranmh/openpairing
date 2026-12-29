import type { PrismaClient, Stage, Tournament } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import { resolveActiveStage, type StageResolution } from "./active-stage";
import {
  stageStatusForTournamentStatus,
  stageSystemForTournamentType,
} from "./mapping";
import { orderedFieldEntrantIds } from "./roster";
import { isStageError, StageError, type StageExecutor } from "./types";
import { isBracketSystem, isTeamSystem } from "@/lib/tournament-types";
import { lockTournamentRounds } from "@/lib/rounds/lock";
import { implicitStageTypeMismatch } from "./type-mismatch";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * Materialize the implicit stage of a stage-less tournament.
 *
 * The Phase-1 migration backfilled every tournament that existed when it ran,
 * but nothing in the app creates `Stage` rows yet (that arrives with the stage
 * CRUD API / wizard in Phase 3+). Tournaments created after the migration —
 * `POST /api/tournaments`, copy, split, backup restore, import — therefore start
 * out stage-less, and so does any restore from a pre-migration dump. Refusing to
 * pair those would break the app for every new tournament, so the invariant is
 * self-healing: the first code path that needs the stage creates it, byte-for-
 * byte the way the migration would have.
 *
 * Mirrors `prisma/migrations/*_add_stage_pipeline/migration.sql` (the BACKFILL
 * section): one stage at `index 0` named `Hauptrunde` (see `stageName` below), system/status via
 * `mapping.ts`, `rounds = tournament.rounds`, terminal (`transitionRule = null`),
 * one `StageSlot` per Player — per Team for the three team systems — in the same
 * seed order, and every stage-less Round of the tournament stamped with it.
 *
 * Lock order (src/lib/rounds/lock.ts): the tournament's rounds are locked
 * ascending (`lockTournamentRounds`) before the Stage row is created and the
 * rounds are stamped — `round.updateMany` would otherwise lock them in scan
 * order. Every caller passes the client, never a transaction: this opens its
 * own transaction, so nothing is held before the lock (round generation's
 * prelude, `POST /api/tournaments` after the create, the restore heal after
 * the restore committed). The no-op path (a stage exists) takes no lock.
 *
 * Idempotent: no-op when a stage already exists, and a lost race (two
 * concurrent generations) is swallowed via the `@@unique([tournamentId, index])`
 * violation rather than surfaced as a 500.
 *
 * `stageName`: a caller with an acting user (`POST /api/tournaments`) passes
 * `defaultStageName(t)` in that user's stage-name locale. Without it — the
 * self-heal in round generation, backup restore, i.e. no acting user to ask —
 * the name is in the APPLICATION DEFAULT locale (`defaultLocaleStageName`),
 * which for de is the migration's "Hauptrunde", byte for byte.
 */
export async function ensureImplicitStage(
  tournament: Pick<Tournament, "id" | "type" | "status" | "rounds">,
  client: PrismaClient = defaultDb,
  stageName?: string,
): Promise<Stage | null> {
  const teamSystem = isTeamSystem(tournament.type);
  const name = stageName ?? (await defaultLocaleStageName());

  try {
    return await client.$transaction(async (tx) => {
      // Re-check inside the transaction: the caller's check is advisory.
      if ((await tx.stage.count({ where: { tournamentId: tournament.id } })) > 0) {
        return null;
      }

      // Rounds first, ascending (global lock order): they are stamped below.
      await lockTournamentRounds(tx, tournament.id);

      const stage = await tx.stage.create({
        data: {
          tournamentId: tournament.id,
          index: 0,
          name,
          pairingSystem: stageSystemForTournamentType(tournament.type),
          status: stageStatusForTournamentStatus(tournament.status),
          rounds: tournament.rounds,
          config: {},
          // `transitionRule` is left unset = SQL NULL: the implicit stage is
          // terminal. (Prisma rejects a literal `null` for nullable Json.)
          isPlayoff: false,
        },
      });

      // Seed order, exactly as the migration's ROW_NUMBER() windows: assigned
      // startingRank (> 0) first and ascending, then the fallback (rating DESC /
      // name ASC), then id ASC as the deterministic tiebreak. The comparator
      // itself lives in `roster.ts` because Phase 5 reuses it to seed a grouped
      // stage's roster — two copies would drift.
      const entrantIds = await orderedFieldEntrantIds(tx, tournament.id, teamSystem);
      if (entrantIds.length > 0) {
        await tx.stageSlot.createMany({
          data: entrantIds.map((entrantId, idx) => ({
            stageId: stage.id,
            seed: idx + 1,
            ...(teamSystem ? { teamId: entrantId } : { playerId: entrantId }),
          })),
        });
      }

      // Rounds can already exist (restore of a pre-migration backup).
      await tx.round.updateMany({
        where: { tournamentId: tournament.id, stageId: null },
        data: { stageId: stage.id },
      });

      return stage;
    }, ROUND_WRITE_TX);
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
}

/**
 * `stages.defaultStageName.main` in the application default locale
 * (src/i18n/config.ts), read straight from that bundle: no request context
 * needed (background self-heal), and the message has no ICU arguments.
 *
 * The import path is static on purpose: a template path
 * (`messages/${defaultLocale}.json`) makes the bundler pack all 31 bundles
 * into this server chunk. ensure-stage.test.ts pins the path to
 * `defaultLocale`.
 */
async function defaultLocaleStageName(): Promise<string> {
  const bundle = (await import("../../../messages/de.json")).default;
  return bundle.stages.defaultStageName.main;
}

/**
 * Re-point a classic tournament's implicit stage at its (just changed) type.
 *
 * `POST /api/tournaments` creates the implicit stage eagerly, and round
 * generation dispatches on `stage.pairingSystem` — so a type conversion that
 * only rewrote `tournament.type` kept pairing with the old system. Callers run
 * this right after changing the type, inside the same transaction:
 *
 * - **no stage** → no-op; the lazy self-heal (`ensureImplicitStage`) creates
 *   it from the new type on first use.
 * - **exactly one non-playoff stage** → `pairingSystem` mapped from the type,
 *   `rounds = tournament.rounds`, `config = {}` (per-system options of the old
 *   system do not carry over), and its `StageGroup` rows deleted (slots fall
 *   back to ungrouped via `onDelete: SetNull`). The roster stays: conversions
 *   never cross the individual/team boundary.
 * - **anything else** → `StageError("CONVERSION_REQUIRES_SINGLE_STAGE")`. A
 *   real pipeline is the arbiter's authored format, not a mirror of the type.
 */
export async function syncImplicitStageToType(
  tx: StageExecutor,
  tournament: Pick<Tournament, "id" | "type" | "rounds">,
): Promise<Stage | null> {
  const stages = await tx.stage.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { index: "asc" },
  });
  if (stages.length === 0) return null;
  if (stages.length > 1 || stages[0].isPlayoff) {
    throw new StageError(
      "CONVERSION_REQUIRES_SINGLE_STAGE",
      `Tournament ${tournament.id} has a multi-stage pipeline (${stages.length} stages); its type cannot be converted`,
      { tournamentId: tournament.id },
    );
  }

  const stage = stages[0];
  await tx.stageGroup.deleteMany({ where: { stageId: stage.id } });
  return tx.stage.update({
    where: { id: stage.id },
    data: {
      pairingSystem: stageSystemForTournamentType(tournament.type),
      rounds: tournament.rounds,
      config: {},
    },
  });
}

/**
 * Keep a single-stage tournament's stage length equal to `Tournament.rounds`
 * after the settings form changed it (the stage mirrors the tournament, like
 * `syncImplicitStageToType` writes it on a conversion).
 *
 * No-op for a multi-stage pipeline (each stage owns its planned length), a
 * lone playoff stage, and a bracket system (KO / placement: the length is
 * derived from the bracket at round 1 by `markStageActive`). Call it inside
 * the settings transaction, after the Tournament write (Stage rows come after
 * the Tournament row in the global lock order).
 */
export async function syncSingleStageRounds(
  tx: StageExecutor,
  tournamentId: string,
  rounds: number,
): Promise<void> {
  const stages = await tx.stage.findMany({
    where: { tournamentId },
    select: { id: true, rounds: true, pairingSystem: true, isPlayoff: true },
  });
  if (stages.length !== 1) return;
  const [stage] = stages;
  if (stage.isPlayoff || isBracketSystem(stage.pairingSystem)) return;
  if (stage.rounds === rounds) return;
  await tx.stage.update({ where: { id: stage.id }, data: { rounds } });
}

/**
 * A single implicit stage whose system no longer matches `tournament.type`, on
 * a tournament that has not started: the footprint of a `convertType` that ran
 * before the conversion learned to sync the stage (`implicitStageTypeMismatch`,
 * type-mismatch.ts). Once a round has been played the stage is history and is
 * never rewritten here: generation explains the mismatch (STAGE_TYPE_MISMATCH)
 * and a type conversion planned from the stage's system repairs it.
 */
async function hasStaleImplicitStage(
  resolution: StageResolution,
  tournament: Pick<Tournament, "id" | "type">,
  client: PrismaClient,
): Promise<boolean> {
  if (!implicitStageTypeMismatch(resolution.stages, tournament.type)) return false;
  const startedRounds = await client.round.count({
    where: { tournamentId: tournament.id, status: { not: "PENDING" } },
  });
  return startedRounds === 0;
}

/**
 * What `resolveOrCreateActiveStage` would resolve, without writing: the
 * readiness panel (GET …/rounds/next/readiness) is a read and must not
 * materialize or heal a stage. A missing implicit stage and a stale one (a
 * not-yet-started tournament whose single stage still carries the
 * pre-conversion system) are answered with the stage the POST would create /
 * heal it into, in memory. Every other stage error propagates as from
 * `resolveActiveStage`.
 */
export async function previewActiveStage(
  tournament: Pick<Tournament, "id" | "type" | "status" | "rounds">,
  client: PrismaClient = defaultDb,
): Promise<StageResolution> {
  let resolution: StageResolution;
  try {
    resolution = await resolveActiveStage(tournament.id, client);
  } catch (err) {
    if (!isStageError(err) || err.code !== "NO_STAGES") throw err;
    const now = new Date(0);
    const stage: Stage = {
      id: "",
      tournamentId: tournament.id,
      index: 0,
      name: "",
      pairingSystem: stageSystemForTournamentType(tournament.type),
      status: stageStatusForTournamentStatus(tournament.status),
      rounds: tournament.rounds,
      config: {},
      transitionRule: null,
      isPlayoff: false,
      parentStageId: null,
      createdAt: now,
      updatedAt: now,
    } as Stage;
    return { stage, stages: [stage], activating: stage.status === "PENDING" };
  }
  if (await hasStaleImplicitStage(resolution, tournament, client)) {
    const stage: Stage = {
      ...resolution.stage,
      pairingSystem: stageSystemForTournamentType(tournament.type),
      rounds: tournament.rounds,
      config: {},
    };
    return { ...resolution, stage, stages: [stage] };
  }
  return resolution;
}

/**
 * `resolveActiveStage`, but materializing the implicit stage first if the
 * tournament has none. Every other stage error (ambiguous ACTIVE, all stages
 * completed) still propagates — those mean a broken pipeline, not a missing
 * backfill, and must not be papered over with a fresh stage.
 *
 * Also heals a not-yet-started tournament whose single stage still carries
 * the pre-conversion system (see `hasStaleImplicitStage`).
 */
export async function resolveOrCreateActiveStage(
  tournament: Pick<Tournament, "id" | "type" | "status" | "rounds">,
  client: PrismaClient = defaultDb,
): Promise<StageResolution> {
  let resolution: StageResolution;
  try {
    resolution = await resolveActiveStage(tournament.id, client);
  } catch (err) {
    if (!isStageError(err) || err.code !== "NO_STAGES") throw err;
    await ensureImplicitStage(tournament, client);
    // A second NO_STAGES here is a real failure (creation rolled back) and
    // propagates to the caller's guard rail.
    return resolveActiveStage(tournament.id, client);
  }

  if (await hasStaleImplicitStage(resolution, tournament, client)) {
    await client.$transaction((tx) => syncImplicitStageToType(tx, tournament), ROUND_WRITE_TX);
    return resolveActiveStage(tournament.id, client);
  }
  return resolution;
}
