/**
 * Direct-DB PercentileSnapshot fixture: seed Jahrgang-percentile history so
 * tests can exercise the talent finder (whose 12-month delta columns are
 * computed from these snapshots during the ranking rebuild) without waiting a
 * year of real imports.
 */
import { Client } from "pg";
import { uniqueId } from "./unique-id";
import { readDatabaseUrl } from "./rating-list-fixture";

export interface PercentileSnapshotRow {
  type: "DWZ" | "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ";
  /** pkz for DWZ, fideId for FIDE_* — must match the seeded rating entries. */
  subjectKey: string;
  birthYear: number;
  percentile: number;
  cohortSize: number;
  observedAt: Date;
}

export async function insertPercentileSnapshots(
  rows: PercentileSnapshotRow[],
): Promise<void> {
  const url = readDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    for (const r of rows) {
      await client.query(
        `INSERT INTO "PercentileSnapshot" (id, type, "subjectKey", "birthYear", percentile, "cohortSize", "observedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          `ps_${uniqueId()}_${uniqueId()}`,
          r.type,
          r.subjectKey,
          r.birthYear,
          r.percentile,
          r.cohortSize,
          r.observedAt,
        ],
      );
    }
  } finally {
    await client.end();
  }
}

/** Best-effort cleanup by subjectKey. */
export async function deletePercentileSnapshots(
  subjectKeys: string[],
): Promise<void> {
  const url = readDatabaseUrl();
  if (!url) return;
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `DELETE FROM "PercentileSnapshot" WHERE "subjectKey" = ANY($1)`,
      [subjectKeys],
    );
  } finally {
    await client.end();
  }
}
