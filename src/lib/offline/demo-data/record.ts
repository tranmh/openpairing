/**
 * The record of the demo data in the offline binary
 * (docs/plans/offline-single-binary.md, Phase 2c "Marked and removable"): one
 * `AppSetting` row, key `offline.demoData`, value JSON — no schema change.
 *
 * It holds the id of every *root* row the seed created
 * (`prisma/seed/context.ts`: tournaments, the event, the users, the player
 * profiles, the arbiter alias, the rating lists; every other seeded row hangs
 * on one of them by a cascading foreign key). An id is written here *before*
 * its row (`newRootId`), so a seed killed half-way leaves a record of
 * everything it may have created, and the removal deletes exactly those rows
 * — never anything found by name.
 *
 * Not an entry of `APP_SETTINGS` (`src/lib/app-settings.ts`): that registry
 * is for switches a SUPER_ADMIN flips (Admin → System, environment fallback,
 * 30 s cache); this row is state the offline profile owns and reads fresh.
 * `AppSetting.value` is `text` (no length limit in PostgreSQL); the record of
 * one run is ≈ 4 KB.
 *
 * Pure: parse / serialize / small transitions; the reads and writes are in
 * `store.ts`.
 */
import { z } from "zod";
import { SEED_ROOT_MODELS, type SeedRootModel } from "../../../../prisma/seed/context";

export const DEMO_DATA_SETTING_KEY = "offline.demoData";

/**
 * - `loading`: the seed runs, or ran and was killed (no job in this process:
 *   "incomplete", removable).
 * - `failed`: the seed stopped with an error; what it made is removable.
 * - `loaded`: complete; `digests` fingerprint every tournament as loaded.
 * - `removing`: a removal runs, or was killed (run it again: it is
 *   idempotent).
 */
export const DEMO_DATA_STATES = ["loading", "failed", "loaded", "removing"] as const;
export type DemoDataState = (typeof DEMO_DATA_STATES)[number];

const rowsSchema = z.object(
  Object.fromEntries(SEED_ROOT_MODELS.map((m) => [m, z.array(z.string().min(1)).default([])])) as Record<
    SeedRootModel,
    z.ZodDefault<z.ZodArray<z.ZodString>>
  >,
);

export const demoDataRecordSchema = z.object({
  version: z.literal(1),
  state: z.enum(DEMO_DATA_STATES),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  /** The seed's error, when `failed`. */
  error: z.string().optional(),
  rows: rowsSchema,
  /** `loaded`: tournament id → fingerprint of its backup as loaded (an edit since changes it). */
  digests: z.record(z.string(), z.string()).optional(),
});

export type DemoDataRecord = z.infer<typeof demoDataRecordSchema>;
export type DemoDataRows = DemoDataRecord["rows"];

export function emptyRows(): DemoDataRows {
  return Object.fromEntries(SEED_ROOT_MODELS.map((m) => [m, []])) as unknown as DemoDataRows;
}

/** A new record at the start of a load. */
export function newLoadingRecord(now: Date): DemoDataRecord {
  return { version: 1, state: "loading", startedAt: now.toISOString(), rows: emptyRows() };
}

/**
 * The stored value read back; null when there is none. A value that does not
 * parse is an error, never "no demo data": the removal must not lose the ids.
 */
export function parseDemoDataRecord(raw: string | null | undefined): DemoDataRecord | null {
  if (raw === null || raw === undefined) return null;
  return demoDataRecordSchema.parse(JSON.parse(raw));
}

export function serializeDemoDataRecord(record: DemoDataRecord): string {
  return JSON.stringify(record);
}

/** The record with one more root id (idempotent). */
export function withRoot(record: DemoDataRecord, model: SeedRootModel, id: string): DemoDataRecord {
  if (record.rows[model].includes(id)) return record;
  return { ...record, rows: { ...record.rows, [model]: [...record.rows[model], id] } };
}

/** How many root rows the record names. */
export function recordedRowCount(record: DemoDataRecord): number {
  return SEED_ROOT_MODELS.reduce((n, m) => n + record.rows[m].length, 0);
}

/**
 * The recorded tournaments whose fingerprint differs from the one taken when
 * the load finished — the ones the user changed since. A tournament already
 * gone counts as unchanged (nothing to confirm); without fingerprints (an
 * incomplete load) nothing counts as changed.
 */
export function changedTournamentIds(
  record: DemoDataRecord,
  currentDigests: ReadonlyMap<string, string>,
): string[] {
  const loaded = record.digests;
  if (!loaded) return [];
  return record.rows.tournament.filter((id) => {
    const now = currentDigests.get(id);
    return now !== undefined && loaded[id] !== undefined && loaded[id] !== now;
  });
}
