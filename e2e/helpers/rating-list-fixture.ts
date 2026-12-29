/**
 * Direct-DB rating-list fixture: insert a minimal RatingList + entries so
 * tests can exercise the `update-ratings` endpoint without needing the full
 * FIDE/DWZ import pipeline.
 *
 * Real-world fixtures for the parser layer live under
 * `src/lib/rating-lists/__tests__/fixtures/{real,crafted}`. Those exercise
 * the parser; here we exercise the UPDATE path against tournament players.
 */
import { Client } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";
import { uniqueId } from "./unique-id";

export function readDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const envText = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envText.split("\n")) {
      const m = line.match(/^DATABASE_URL=(.*)$/);
      if (m) return m[1].replace(/^"|"$/g, "");
    }
  } catch {
    // ignore
  }
  return null;
}

export interface RatingEntry {
  name: string;
  rating: number;
  fideId?: string;
  nationalId?: string;
  pkz?: string;
  dwzIndex?: number;
  title?: string;
  federation?: string;
  club?: string;
  membershipActive?: boolean;
  /** Birth year string (DWZ lists carry the year only), e.g. "2012". */
  birthDate?: string;
}

/**
 * Insert a RatingList row with the given entries. Returns the new
 * RatingList id. Caller is responsible for cleanup; default test fixtures
 * use unique data so collisions across test runs are not possible.
 */
export async function insertRatingList(opts: {
  type: "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ" | "DWZ" | "NATIONAL";
  entries: RatingEntry[];
  /**
   * `RatingList.importedAt` (default: now). A date ahead of every other list
   * makes this the list the public DWZ search serves (the newest complete one,
   * src/lib/rating-lists/dwz-search.ts) while it exists.
   */
  importedAt?: Date;
}): Promise<string> {
  const url = readDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const listId = `rl_${uniqueId()}_${uniqueId()}`;
    await client.query(
      `INSERT INTO "RatingList" (id, type, "validityPeriod", "playerCount", "importedAt") VALUES ($1, $2, $3, $4, COALESCE($5, now()))`,
      [listId, opts.type, "2026-Q2", opts.entries.length, opts.importedAt ?? null],
    );
    for (const e of opts.entries) {
      const entryId = `re_${uniqueId()}_${uniqueId()}`;
      await client.query(
        `INSERT INTO "RatingListEntry" (id, name, rating, "fideId", "nationalId", pkz, "dwzIndex", title, federation, club, "membershipActive", "birthDate", "ratingListId")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          entryId,
          e.name,
          e.rating,
          e.fideId ?? null,
          e.nationalId ?? null,
          e.pkz ?? null,
          e.dwzIndex ?? null,
          e.title ?? null,
          e.federation ?? null,
          e.club ?? null,
          e.membershipActive ?? null,
          e.birthDate ?? null,
          listId,
        ],
      );
    }
    return listId;
  } finally {
    await client.end();
  }
}

/** Deletes a RatingList (entries cascade) by id. Best-effort test cleanup. */
export async function deleteRatingList(listId: string): Promise<void> {
  const url = readDatabaseUrl();
  if (!url) return;
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`DELETE FROM "RatingList" WHERE id = $1`, [listId]);
  } finally {
    await client.end();
  }
}
