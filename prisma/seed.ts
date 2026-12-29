import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { PLAYER_POOL } from "./seed/players";
import { printTestAccountBanner } from "./seed/journey-bundle";
import { seedDatabase } from "./seed/run";
import { seedSlug } from "./seed/names";
import { bootstrapAdmin } from "../src/lib/bootstrap-admin";

/**
 * `npm run seed` / `prisma migrate reset`: the command-line entry of the one
 * seed (`./seed/run.ts`, which the offline binary calls too —
 * docs/plans/offline-single-binary.md, Phase 2c). Builds its own client,
 * bootstraps the system admin, cleans up an earlier seed and writes the DEMO
 * data with the fixed-password seed accounts.
 */

// `max: 1` forces every query onto a single pg connection. The default pool
// fans queries across connections, and sequential awaits in the seed have
// repeatedly hit FK violations on a child row whose just-created parent
// landed on a different connection that the next query couldn't yet see.
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 1 });
const prisma = new PrismaClient({ adapter });

async function main() {
  // Bootstrap the system admin FIRST. admin.yml is the source of truth and
  // the install must not be left without a super-admin even if a later step
  // of this seed fails. Running it here guarantees that every
  // `prisma migrate reset` (which invokes this seed) restores the admin row.
  await bootstrapAdmin(prisma);

  const result = await seedDatabase(prisma, { accounts: "seed", cleanup: true });

  const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const samplePlayerEmails = PLAYER_POOL.slice(0, 8).map((p) =>
    (p.email ??
      p.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, ".")
        .replace(/[^a-z0-9.]/g, "") + "@example.com"),
  );
  console.log(
    `Chess960 demo: ${baseUrl}/public/tournaments/${seedSlug("chess960-swiss")} (ROUND mode; TOURNAMENT/GAME mode variants + 960 showcase entries also seeded)`,
  );
  printTestAccountBanner({
    baseUrl,
    showcaseSlug: result.showcaseSlug,
    arbiterSlug: result.arbiterSlug,
    claimedProfileKey: result.claimedProfileKey,
    unclaimedProfileKey: result.unclaimedProfileKey,
    trainerEmail: result.trainerEmail,
    samplePlayerEmails,
  });
}

main()
  .catch((e) => {
    console.error("Seeding failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
