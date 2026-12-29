import "dotenv/config";
import * as fs from "node:fs";
import * as path from "node:path";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  const users = await prisma.user.findMany({
    where: {
      email: {
        in: [
          "seed-admin@test.com",
          "seed-arbiter@test.com",
          "seed-trainer@test.com",
        ],
      },
    },
    select: { email: true, role: true, passwordHash: true },
  });
  console.log(
    "users:",
    users.map((u) => ({
      ...u,
      passwordHash: u.passwordHash ? "[set]" : "[none]",
    })),
  );

  const tournaments = await prisma.tournament.findMany({
    where: { publicSlug: { not: undefined } },
    select: {
      id: true,
      publicSlug: true,
      name: true,
      type: true,
      status: true,
    },
    orderBy: { publicSlug: "asc" },
  });
  console.log("tournaments:");
  for (const t of tournaments) {
    console.log(
      `  ${t.publicSlug?.padEnd(30)} ${t.type.padEnd(14)} ${t.status.padEnd(12)} ${t.id}`,
    );
  }

  const events = await prisma.event.findMany({
    select: { publicSlug: true, name: true },
  });
  console.log("events:", events);

  const slugMap: Record<string, string> = {};
  for (const t of tournaments) {
    if (t.publicSlug) slugMap[t.publicSlug] = t.id;
  }
  const outDir = path.join(process.cwd(), "e2e", "fixtures");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "slug-id-map.json");
  fs.writeFileSync(outPath, JSON.stringify(slugMap, null, 2));
  console.log(`Wrote slug→id map for ${Object.keys(slugMap).length} tournaments to ${outPath}`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
