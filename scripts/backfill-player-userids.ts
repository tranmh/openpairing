/**
 * Phase B backfill: link existing Player rows to existing User rows by
 * case-insensitive email match.
 *
 * Idempotent — safe to re-run. No-op when all matches are already linked.
 * Walk-in players (Player.email IS NULL) stay unlinked until claim.
 *
 * Usage:
 *   npx tsx scripts/backfill-player-userids.ts
 *   npx tsx scripts/backfill-player-userids.ts --dry-run
 */
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  console.log(`[backfill-player-userids] starting${dryRun ? " (DRY RUN)" : ""}`);

  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  console.log(`[backfill-player-userids] ${users.length} users to scan`);

  let totalLinked = 0;
  let totalSkipped = 0;

  for (const user of users) {
    // Find Player rows for this email that don't yet have a userId.
    // Email comparison is case-insensitive (use Prisma's mode: "insensitive").
    const candidates = await prisma.player.findMany({
      where: {
        email: { equals: user.email, mode: "insensitive" },
        userId: null,
      },
      select: { id: true },
    });
    if (candidates.length === 0) {
      totalSkipped++;
      continue;
    }
    if (dryRun) {
      console.log(`  [DRY] ${user.email}: would link ${candidates.length} Player row(s)`);
      totalLinked += candidates.length;
      continue;
    }
    const result = await prisma.player.updateMany({
      where: { id: { in: candidates.map((c) => c.id) } },
      data: { userId: user.id },
    });
    if (result.count > 0) {
      console.log(`  ${user.email}: linked ${result.count} Player row(s)`);
      totalLinked += result.count;
    }
  }

  console.log(
    `[backfill-player-userids] done — linked ${totalLinked}, ${totalSkipped} users had no unlinked Players`
  );
}

main()
  .catch((err) => {
    console.error("[backfill-player-userids] failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
