// src/lib/db-errors.ts

/**
 * Detect a Prisma unique-constraint violation (error code `P2002`).
 *
 * Shared by every "read-then-create, re-read on race loss" flow: two
 * concurrent callers can both pass a `findUnique` gate and race into
 * `create()`; only one wins, and the loser must re-read instead of
 * propagating the error. Used by `profile/user-resolver.ts`,
 * `stages/ensure-stage.ts`, and `notify/dedup.ts`.
 */
export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

/**
 * Detect a Prisma "record to update/delete not found" error (code `P2025`),
 * e.g. an `update`/`delete` whose row vanished between the route's existence
 * check and the write. Routes map it to their 404. Unlike
 * `isUniqueViolation`, only `Error` instances count, as in the route-local
 * checks this replaces.
 */
export function isRecordNotFound(err: unknown): boolean {
  return (
    err instanceof Error &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2025"
  );
}

/**
 * The model and the columns of a unique-constraint violation (`P2002`), as
 * Prisma reports them: `meta.modelName` and `meta.target` (a column list or
 * the index name), or — through the driver adapter — the constraint's
 * `fields` / `index`. Empty columns when the error names none; null when the
 * error is no unique violation. Lets a route that writes several unique
 * columns at once tell which one was taken.
 */
export function uniqueViolationTarget(err: unknown): { model: string | null; fields: string[] } | null {
  if (!isUniqueViolation(err)) return null;
  const meta = ((err as { meta?: Record<string, unknown> }).meta ?? {}) as Record<string, unknown>;
  const fields: string[] = [];
  const push = (v: unknown) => {
    if (typeof v === "string") fields.push(v);
    else if (Array.isArray(v)) for (const x of v) if (typeof x === "string") fields.push(x);
  };
  push(meta.target);
  const adapter = meta.driverAdapterError as { cause?: { constraint?: { fields?: unknown; index?: unknown } } } | undefined;
  push(adapter?.cause?.constraint?.fields);
  push(adapter?.cause?.constraint?.index);
  return { model: typeof meta.modelName === "string" ? meta.modelName : null, fields };
}

/**
 * A foreign-key violation (`P2003`) on a constraint or column whose name
 * contains `column` (Prisma reports `meta.field_name` / `meta.constraint`, or
 * through the driver adapter the constraint's `index`).
 */
export function foreignKeyViolationOn(err: unknown, column: string): boolean {
  if (typeof err !== "object" || err === null || (err as { code?: unknown }).code !== "P2003") return false;
  const meta = ((err as { meta?: Record<string, unknown> }).meta ?? {}) as Record<string, unknown>;
  const adapter = meta.driverAdapterError as { cause?: { constraint?: { index?: unknown; fields?: unknown } } } | undefined;
  const names = [meta.field_name, meta.constraint, adapter?.cause?.constraint?.index, adapter?.cause?.constraint?.fields]
    .flat()
    .filter((n): n is string => typeof n === "string");
  return names.some((n) => n.includes(column));
}
