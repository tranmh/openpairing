/**
 * Idempotent backfill: walk every Tournament with a non-empty chiefArbiter and
 * record an ArbiterAlias row for the normalised key. Existing rows just get
 * the raw form appended to rawNames (set semantics).
 *
 * Run with:
 *   npx tsx scripts/backfill-arbiter-aliases.ts
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";

async function main() {
  const tournaments = await db.tournament.findMany({
    where: { chiefArbiter: { not: null } },
    select: { id: true, chiefArbiter: true },
  });

  let processed = 0;
  let upserts = 0;
  let skipped = 0;

  for (const t of tournaments) {
    processed += 1;
    if (!t.chiefArbiter || !t.chiefArbiter.trim()) {
      skipped += 1;
      continue;
    }
    const result = await upsertArbiterAlias(t.chiefArbiter);
    if (result) upserts += 1;
    else skipped += 1;
  }

  console.log(
    `[backfill-arbiter-aliases] processed=${processed} upserts=${upserts} skipped=${skipped}`
  );
}

main()
  .catch((err) => {
    console.error("[backfill-arbiter-aliases] failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
