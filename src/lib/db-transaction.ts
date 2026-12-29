import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

const MAX_ATTEMPTS = 3;

function isSerializationConflict(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: string }).code === "P2034"
  );
}

/**
 * Run a callback in a Serializable transaction, retrying on write conflicts
 * (Prisma P2034). Use for check-then-act invariants — e.g. the last-admin
 * safeguard, where a plain count + update lets two concurrent demotions
 * both pass the count and remove the final admin.
 */
export async function serializableWithRetry<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { maxWait?: number; timeout?: number } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(fn, { ...options, isolationLevel: "Serializable" });
    } catch (err) {
      if (isSerializationConflict(err) && attempt < MAX_ATTEMPTS) continue;
      throw err;
    }
  }
}
