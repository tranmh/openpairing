/**
 * Integration test for the Phase-1 stage-pipeline backfill
 * (prisma/migrations/*_add_stage_pipeline/migration.sql).
 *
 * The migration has already been applied by the time this runs, so we cannot
 * observe its one-shot effect on pre-existing rows. Instead we seed fresh
 * stage-less tournaments, re-execute the *actual backfill SQL read out of the
 * migration file*, and assert the invariants it must establish. Running the
 * real statements is what makes this a regression test for the SQL itself
 * (CASE completeness, seed ordering, idempotency guards) rather than a
 * re-implementation of it.
 *
 * The backfill statements are intentionally global (every stage-less
 * tournament / every stageId-less round), exactly as in production. They are
 * idempotent, so re-running them against an already-migrated database is a
 * no-op for foreign rows.
 *
 * Hits a real Postgres — runs only under `npm run test:integration` and is
 * skipped when DATABASE_URL is absent. Ephemeral DB recipe:
 *   docker run -d --rm -e POSTGRES_PASSWORD=test -p 55444:5432 postgres:16
 *   DATABASE_URL=postgresql://postgres:test@localhost:55444/postgres \
 *     npx prisma migrate deploy
 *   RUN_INTEGRATION=1 DATABASE_URL=... npx vitest run src/lib/stages
 */
import "dotenv/config";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import {
  STAGE_STATUS_BY_TOURNAMENT_STATUS,
  STAGE_SYSTEM_BY_TOURNAMENT_TYPE,
} from "../mapping";

const haveDb = Boolean(process.env.DATABASE_URL);

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations");
const BACKFILL_MARKER = "-- >>> BACKFILL";

/** Read the backfill half of the stage-pipeline migration, split into statements. */
function readBackfillStatements(): string[] {
  const dir = readdirSync(MIGRATIONS_DIR).find((d) =>
    d.endsWith("_add_stage_pipeline"),
  );
  if (!dir) throw new Error("stage-pipeline migration directory not found");
  const sql = readFileSync(
    path.join(MIGRATIONS_DIR, dir, "migration.sql"),
    "utf8",
  );
  const at = sql.indexOf(BACKFILL_MARKER);
  if (at < 0) throw new Error(`marker ${BACKFILL_MARKER} not found in ${dir}`);
  return sql
    .slice(at)
    .split(";")
    .map((s) =>
      s
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((s) => s.length > 0);
}

const RUN = `zz-stage-backfill-${Date.now()}`;

const ids = {
  swiss: "",
  rr: "",
  team: "",
  wam: "",
};

describe.skipIf(!haveDb)("stage-pipeline backfill", () => {
  let statements: string[] = [];

  beforeAll(async () => {
    statements = readBackfillStatements();

    const user = await db.user.findFirst({ select: { id: true } });
    const ownerId =
      user?.id ??
      (
        await db.user.create({
          data: {
            email: `${RUN}@example.invalid`,
            name: "Stage backfill probe",
          },
          select: { id: true },
        })
      ).id;

    // 1) SETUP Swiss, explicit startingRank order (canonical seed source).
    const swiss = await db.tournament.create({
      data: {
        name: `${RUN} swiss`,
        type: "SWISS",
        status: "SETUP",
        rounds: 5,
        publicSlug: `${RUN}-swiss`,
        createdById: ownerId,
        players: {
          create: [
            { name: "S rank3", startingRank: 3, ratingNational: 1000 },
            { name: "S rank1", startingRank: 1, ratingNational: 1100 },
            { name: "S rank2", startingRank: 2, ratingNational: 1200 },
          ],
        },
      },
    });
    ids.swiss = swiss.id;

    // 2) COMPLETED round-robin, NO startingRank (all 0) -> rating fallback.
    const rr = await db.tournament.create({
      data: {
        name: `${RUN} rr`,
        type: "ROUND_ROBIN",
        status: "COMPLETED",
        rounds: 3,
        publicSlug: `${RUN}-rr`,
        createdById: ownerId,
        players: {
          create: [
            { name: "R low", startingRank: 0, ratingNational: 1400 },
            { name: "R high", startingRank: 0, ratingNational: 1900 },
            { name: "R mid", startingRank: 0, ratingNational: 1600 },
          ],
        },
        roundsList: {
          create: [
            { roundNumber: 1, status: "COMPLETED" },
            { roundNumber: 2, status: "COMPLETED" },
            { roundNumber: 3, status: "COMPLETED" },
          ],
        },
      },
    });
    ids.rr = rr.id;

    // 3) IN_PROGRESS team Swiss: slots must be one per TEAM, not per player.
    const team = await db.tournament.create({
      data: {
        name: `${RUN} team`,
        type: "SWISS_TEAM",
        status: "IN_PROGRESS",
        rounds: 7,
        publicSlug: `${RUN}-team`,
        createdById: ownerId,
        teams: {
          create: [
            { name: "T beta", startingRank: 2 },
            { name: "T alpha", startingRank: 1 },
          ],
        },
        players: {
          create: [
            { name: "T p1", startingRank: 1, ratingNational: 1500 },
            { name: "T p2", startingRank: 2, ratingNational: 1450 },
            { name: "T p3", startingRank: 3, ratingNational: 1400 },
            { name: "T p4", startingRank: 4, ratingNational: 1350 },
          ],
        },
        roundsList: { create: [{ roundNumber: 1, status: "IN_PROGRESS" }] },
      },
    });
    ids.team = team.id;

    // 4) WAM: excluded from the v1 builder but must still get a stage.
    const wam = await db.tournament.create({
      data: {
        name: `${RUN} wam`,
        type: "WAM",
        status: "IN_PROGRESS",
        rounds: 9,
        publicSlug: `${RUN}-wam`,
        createdById: ownerId,
        players: { create: [{ name: "W a", startingRank: 1 }] },
        roundsList: { create: [{ roundNumber: 1, status: "PENDING" }] },
      },
    });
    ids.wam = wam.id;

    // Seeded rows must start stage-less, otherwise the test proves nothing.
    expect(
      await db.stage.count({
        where: { tournamentId: { in: Object.values(ids) } },
      }),
    ).toBe(0);

    // Run the real backfill TWICE — second pass must be a no-op (idempotent).
    // The statements are global, as in production; here the integration
    // files share one database and run in parallel, and a global pass wrote
    // a stage and its slots into another file's tournament between its
    // create and its own stage (pairing-preview's stageSlots 0 → 4), or met
    // a stage deleted meanwhile (StageSlot_stageId_fkey, 23503). So the
    // unchanged statements run on one connection where temporary views
    // "Tournament" and "Round" (pg_temp is searched first) show only this
    // file's rows; "Stage", "StageSlot", "Player" and "Team" stay the real
    // tables. The views are simple, so the Round UPDATE writes through.
    const own = Object.values(ids)
      .map((id) => `'${id.replace(/'/g, "''")}'`)
      .join(", ");
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `CREATE TEMP VIEW "Tournament" AS SELECT * FROM public."Tournament" WHERE "id" IN (${own})`,
      );
      await tx.$executeRawUnsafe(
        `CREATE TEMP VIEW "Round" AS SELECT * FROM public."Round" WHERE "tournamentId" IN (${own})`,
      );
      for (let pass = 0; pass < 2; pass++) {
        for (const stmt of statements) await tx.$executeRawUnsafe(stmt);
      }
      await tx.$executeRawUnsafe(`DROP VIEW pg_temp."Tournament", pg_temp."Round"`);
    }, { timeout: 60_000 });
  }, 120_000);

  afterAll(async () => {
    const created = Object.values(ids).filter(Boolean);
    if (created.length)
      await db.tournament.deleteMany({ where: { id: { in: created } } });
    await db.user.deleteMany({ where: { email: `${RUN}@example.invalid` } });
  });

  it("reads at least the four backfill statements out of the migration", () => {
    expect(statements.length).toBeGreaterThanOrEqual(4);
  });

  // Scoped to this file's stage-less fixtures, the rows the backfill ran on:
  // the integration files share one database and run in parallel, so the
  // whole table holds other files' tournaments — a pipeline with two or more
  // stages, a tournament between its create and its implicit stage — and the
  // database-wide count failed or passed with what the others left behind.
  it("gives EVERY stage-less tournament exactly one stage", async () => {
    const own = Object.values(ids);
    const [{ offenders }] = await db.$queryRaw<{ offenders: bigint }[]>`
      SELECT COUNT(*)::bigint AS offenders
      FROM "Tournament" t
      WHERE t."id" = ANY(${own}::text[])
        AND (SELECT COUNT(*) FROM "Stage" s WHERE s."tournamentId" = t."id") <> 1
    `;
    expect(own.every(Boolean)).toBe(true);
    expect(Number(offenders)).toBe(0);
  });

  it("leaves no Round without a stageId", async () => {
    const own = Object.values(ids);
    const [{ orphans }] = await db.$queryRaw<{ orphans: bigint }[]>`
      SELECT COUNT(*)::bigint AS orphans FROM "Round"
      WHERE "stageId" IS NULL AND "tournamentId" = ANY(${own}::text[])
    `;
    expect(await db.round.count({ where: { tournamentId: { in: own } } })).toBeGreaterThan(0);
    expect(Number(orphans)).toBe(0);
  });

  it("is idempotent — no duplicate stages or slots after two passes", async () => {
    for (const id of Object.values(ids)) {
      expect(await db.stage.count({ where: { tournamentId: id } })).toBe(1);
    }
    const swissStage = await db.stage.findFirstOrThrow({
      where: { tournamentId: ids.swiss },
    });
    expect(await db.stageSlot.count({ where: { stageId: swissStage.id } })).toBe(
      3,
    );
  });

  it("maps type, status, rounds and defaults onto the synthetic stage", async () => {
    const cases = [
      { id: ids.swiss, type: "SWISS", status: "SETUP", rounds: 5 },
      { id: ids.rr, type: "ROUND_ROBIN", status: "COMPLETED", rounds: 3 },
      { id: ids.team, type: "SWISS_TEAM", status: "IN_PROGRESS", rounds: 7 },
      { id: ids.wam, type: "WAM", status: "IN_PROGRESS", rounds: 9 },
    ] as const;

    for (const c of cases) {
      const stage = await db.stage.findFirstOrThrow({
        where: { tournamentId: c.id },
      });
      expect(stage.index).toBe(0);
      // The migration SQL writes the German name literally.
      expect(stage.name).toBe("Hauptrunde");
      expect(stage.pairingSystem).toBe(STAGE_SYSTEM_BY_TOURNAMENT_TYPE[c.type]);
      expect(stage.status).toBe(STAGE_STATUS_BY_TOURNAMENT_STATUS[c.status]);
      expect(stage.rounds).toBe(c.rounds);
      expect(stage.config).toEqual({});
      expect(stage.transitionRule).toBeNull();
      expect(stage.isPlayoff).toBe(false);
      expect(stage.parentStageId).toBeNull();
    }
  });

  it("stamps every round of a tournament with that tournament's stage", async () => {
    for (const id of [ids.rr, ids.team, ids.wam]) {
      const stage = await db.stage.findFirstOrThrow({
        where: { tournamentId: id },
      });
      const rounds = await db.round.findMany({
        where: { tournamentId: id },
        select: { roundNumber: true, stageId: true },
      });
      expect(rounds.length).toBeGreaterThan(0);
      for (const r of rounds) expect(r.stageId).toBe(stage.id);
    }
  });

  it("seeds individual slots 1..n in startingRank order", async () => {
    const stage = await db.stage.findFirstOrThrow({
      where: { tournamentId: ids.swiss },
    });
    const slots = await db.stageSlot.findMany({
      where: { stageId: stage.id },
      orderBy: { seed: "asc" },
      include: { player: { select: { name: true } } },
    });
    expect(slots.map((s) => s.seed)).toEqual([1, 2, 3]);
    expect(slots.map((s) => s.player?.name)).toEqual([
      "S rank1",
      "S rank2",
      "S rank3",
    ]);
    for (const s of slots) {
      expect(s.teamId).toBeNull();
      expect(s.groupId).toBeNull();
      expect(s.entryRank).toBeNull();
    }
  });

  it("falls back to rating DESC when startingRank is unset", async () => {
    const stage = await db.stage.findFirstOrThrow({
      where: { tournamentId: ids.rr },
    });
    const slots = await db.stageSlot.findMany({
      where: { stageId: stage.id },
      orderBy: { seed: "asc" },
      include: { player: { select: { name: true } } },
    });
    expect(slots.map((s) => s.player?.name)).toEqual([
      "R high",
      "R mid",
      "R low",
    ]);
  });

  it("seeds ONE slot per team (not per player) for team tournaments", async () => {
    const stage = await db.stage.findFirstOrThrow({
      where: { tournamentId: ids.team },
    });
    const slots = await db.stageSlot.findMany({
      where: { stageId: stage.id },
      orderBy: { seed: "asc" },
      include: { team: { select: { name: true } } },
    });
    expect(slots).toHaveLength(2); // 2 teams, 4 players
    expect(slots.map((s) => s.seed)).toEqual([1, 2]);
    expect(slots.map((s) => s.team?.name)).toEqual(["T alpha", "T beta"]);
    for (const s of slots) expect(s.playerId).toBeNull();
  });

  it("rejects a duplicate seed inside one stage", async () => {
    const stage = await db.stage.findFirstOrThrow({
      where: { tournamentId: ids.swiss },
    });
    await expect(
      db.stageSlot.create({ data: { stageId: stage.id, seed: 1 } }),
    ).rejects.toThrow();
  });

  it("rejects a second stage at the same index of one tournament", async () => {
    await expect(
      db.stage.create({
        data: {
          tournamentId: ids.swiss,
          index: 0,
          name: "dup",
          pairingSystem: "SWISS",
        },
      }),
    ).rejects.toThrow();
  });
});
