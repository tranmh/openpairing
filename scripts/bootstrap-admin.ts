/**
 * Apply admin.yml to the database without touching anything else.
 *
 * Use this whenever the User row for the system admin is missing or out of
 * sync with admin.yml — e.g. after wiping the DB while the dev server is
 * already running (the in-process bootstrap only fires at server start), or
 * after a manual `TRUNCATE`. The same logic runs automatically on dev-server
 * startup and at the start of `prisma db seed`; this script is the manual
 * escape hatch for everything in between.
 *
 * Usage:
 *   npm run bootstrap-admin
 */
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { bootstrapAdmin } from "../src/lib/bootstrap-admin";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  await bootstrapAdmin(prisma);
  console.log("[bootstrap-admin] Done.");
}

main()
  .catch((err) => {
    console.error("[bootstrap-admin] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
