/**
 * The Prisma driver adapter of the offline profile (docs/plans/offline-single-binary.md):
 * PGlite in-process, its database in `<data dir>/db` (`paths.ts`).
 *
 * Loaded only through the dynamic import in `client.ts`'s adapter factory, on
 * Prisma's first connect — the hosted profile never loads this module or
 * PGlite.
 *
 * On first connect it opens the database and applies the pending migrations
 * (`migrate.ts`) — the one place they run. The test aids (PostgreSQL-wire
 * socket, slow-query tracer) live in `test-aids.ts`, loaded only when one of
 * their variables is set.
 */
import type { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { applyMigrations, readMigrationsDir } from "./migrate";
import { offlineDataLayout, offlineMigrationsDir } from "./paths";
import { openPGlite, pgliteMigrationExecutor } from "./pglite";
import { writeSchemaHead } from "./schema-head";
import { offlineAppVersion } from "./installation";
import { testAidsRequested } from "./test-aids-config";

const globalForOffline = globalThis as unknown as {
  offlinePGlite: Promise<PGlite> | undefined;
};

async function startPGlite(): Promise<PGlite> {
  const t0 = Date.now();
  const dir = offlineDataLayout().db;
  const pg = await openPGlite(dir);
  const result = await applyMigrations(pgliteMigrationExecutor(pg), await readMigrationsDir(offlineMigrationsDir()));
  console.info(
    `[offline] PGlite ready in ${Date.now() - t0} ms (${dir}; ` +
      `${result.applied.length} migrations applied, ${result.skipped.length} already there)`,
  );
  if (result.checksumMismatches.length > 0) {
    console.warn(`[offline] migrations changed since they were applied: ${result.checksumMismatches.join(", ")}`);
  }
  // Phase 5 D: what the database now holds, for the launcher's check before an older version touches it.
  await writeSchemaHead(offlineDataLayout().root, [...result.applied, ...result.skipped], offlineAppVersion()).catch((err: unknown) =>
    console.warn(`[offline] could not write the schema head: ${err instanceof Error ? err.message : String(err)}`),
  );
  if (testAidsRequested()) await (await import("./test-aids")).startTestAids(pg);
  return pg;
}

/** The process's one PGlite instance (PGlite is a single session). */
export function getOfflinePGlite(): Promise<PGlite> {
  globalForOffline.offlinePGlite ??= startPGlite();
  return globalForOffline.offlinePGlite;
}

/**
 * Closes the process's PGlite instance if one was opened (the clean stop,
 * `shutdown.ts`): PGlite waits for a running query or transaction, then shuts
 * PostgreSQL down with a checkpoint. A later `getOfflinePGlite()` opens it again.
 */
export async function closeOfflinePGlite(): Promise<boolean> {
  const opening = globalForOffline.offlinePGlite;
  if (!opening) return false;
  globalForOffline.offlinePGlite = undefined;
  const pg = await opening.catch(() => null);
  if (!pg || pg.closed) return false;
  await pg.close();
  return true;
}

/** What the adapter factory hands to Prisma on connect. */
export async function connectOfflineAdapter() {
  const adapter = await new PrismaPGlite(await getOfflinePGlite()).connect();
  if (testAidsRequested()) (await import("./test-aids")).traceSlowTopLevelQueries(adapter);
  return adapter;
}
