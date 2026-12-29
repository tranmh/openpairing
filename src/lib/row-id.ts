import { randomBytes } from "node:crypto";

/**
 * A primary key for a row written with `createMany`, in the shape of the
 * ids Prisma's `@default(cuid())` produces ("c" + 24 lowercase base-36
 * characters). A batch writer needs the ids before the insert so that child
 * rows (a team match's boards, a round's games) can point at their parent in
 * the same `createMany`. Ids made in one process increase with time and a
 * counter, like cuid v1, so `ORDER BY id` keeps the order they were made in.
 */
let counter = 0;

export function newRowId(): string {
  const time = Date.now().toString(36).padStart(8, "0").slice(-8);
  counter = (counter + 1) % 36 ** 4;
  const count = counter.toString(36).padStart(4, "0");
  const random = BigInt(`0x${randomBytes(8).toString("hex")}`)
    .toString(36)
    .padStart(12, "0")
    .slice(-12);
  return `c${time}${count}${random}`;
}

/**
 * `createMany` in slices of at most `size` rows: one INSERT per slice keeps
 * the statement below PostgreSQL's bind-parameter limit (65 535) for wide
 * rows (a Player has ~45 columns). Rows are written in order.
 */
export async function createManyInChunks<T>(
  createMany: (args: { data: T[] }) => Promise<unknown>,
  rows: readonly T[],
  size = 500,
): Promise<void> {
  // A slice size below 1 (or NaN) never advances the loop: the transaction
  // would hang until its timeout instead of failing at once.
  if (!Number.isInteger(size) || size < 1) throw new RangeError(`createManyInChunks: size must be a positive integer, got ${size}`);
  for (let i = 0; i < rows.length; i += size) {
    await createMany({ data: rows.slice(i, i + size) });
  }
}
