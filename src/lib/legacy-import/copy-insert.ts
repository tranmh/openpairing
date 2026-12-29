import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Client } from "pg";
import { from as copyFrom } from "pg-copy-streams";

/**
 * Generic COPY-based bulk loader for the Portal64 legacy import — the same
 * mechanism as `src/lib/rating-lists/bulk-insert.ts`, generalized over the
 * target table.
 *
 * Why not `createMany`: Prisma 7 + adapter-pg grows ~5.5 KB per row and OOMs a
 * 1 GB container at ~210k rows (see bulk-insert.ts). The legacy dump is an
 * order of magnitude larger than that, so every write here goes
 * COPY → per-transaction TEMPORARY TABLE → `INSERT … SELECT …
 * ON CONFLICT DO NOTHING`, which is what makes the ETL idempotent and
 * resumable: re-running the import re-COPIes rows whose legacy id already
 * exists and Postgres discards them.
 *
 * Ids: the `Legacy*` models declare `id String @id @default(cuid())`, which is
 * generated in the application layer — Postgres has no default for the column.
 * The INSERT statements therefore synthesise a cuid-shaped id server-side
 * (identical trick to bulk-insert.ts).
 */

export const NEW_ID_SQL = `'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24)`;

/** Sentinel decoded as SQL NULL by `COPY … WITH (FORMAT csv, NULL '\\N')`. */
const NULL_SENTINEL = "\\N";

export interface CopyColumn<T> {
  name: keyof T & string;
  /** Postgres type for the staging column. */
  type: string;
}

export interface CopySpec<T> {
  /** Staging table name, dropped on commit. Must be a literal, not user input. */
  tempTable: string;
  columns: ReadonlyArray<CopyColumn<T>>;
  /**
   * The `INSERT … SELECT … FROM <tempTable> … ON CONFLICT DO NOTHING`
   * statement. Receives the quoted staging table name and the quoted, comma
   * separated staging column list.
   */
  insertSelect: (tempTable: string, columnList: string) => string;
}

/**
 * COPY `rows` into the staging table and run the spec's INSERT…SELECT inside a
 * single transaction. Returns the number of rows actually inserted (i.e.
 * excluding the ON CONFLICT discards), so callers can report imported vs.
 * already-present.
 */
export async function copyInsertBatch<T extends object>(
  client: Client,
  spec: CopySpec<T>,
  rows: readonly T[],
): Promise<number> {
  if (rows.length === 0) return 0;

  const quotedTemp = `"${spec.tempTable}"`;
  const columnList = spec.columns.map((c) => `"${c.name}"`).join(", ");
  const columnDefs = spec.columns
    .map((c) => `"${c.name}" ${c.type}`)
    .join(", ");

  await client.query("BEGIN");
  try {
    await client.query(
      `CREATE TEMPORARY TABLE ${quotedTemp} (${columnDefs}) ON COMMIT DROP`,
    );

    const copyStream = client.query(
      copyFrom(
        `COPY ${quotedTemp} (${columnList}) FROM STDIN WITH (FORMAT csv, NULL '${NULL_SENTINEL}')`,
      ),
    );
    const source = Readable.from(csvLineIterator(rows, spec.columns), {
      objectMode: false,
    });
    await pipeline(source, copyStream);

    const result = await client.query(
      spec.insertSelect(quotedTemp, columnList),
    );
    await client.query("COMMIT");
    return result.rowCount ?? 0;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }
}

/**
 * Lazy generator so the encoded payload streams to Postgres with backpressure
 * instead of being buffered whole (same reasoning as bulk-insert.ts).
 */
function* csvLineIterator<T extends object>(
  rows: readonly T[],
  columns: ReadonlyArray<CopyColumn<T>>,
): Generator<string> {
  for (const row of rows) {
    const out: string[] = new Array(columns.length);
    for (let i = 0; i < columns.length; i++) {
      out[i] = encodeField(row[columns[i].name]);
    }
    yield out.join(",") + "\n";
  }
}

export function encodeField(value: unknown): string {
  if (value === null || value === undefined) return NULL_SENTINEL;
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : NULL_SENTINEL;
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return value.toISOString();
  const s = String(value);
  if (s === "") return '""';
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
