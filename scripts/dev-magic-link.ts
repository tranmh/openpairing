/**
 * Dev-only utility: mint a portal magic link for any seeded player and print
 * the click-ready URL. Bypasses the email flow entirely so you don't need an
 * SMTP server for local testing.
 *
 * Usage:
 *   npx tsx scripts/dev-magic-link.ts <email> [tournamentSlugOrId]
 *
 * Defaults `tournamentSlugOrId` to "demo-journey-showcase" (the seed showcase).
 *
 * Examples:
 *   npx tsx scripts/dev-magic-link.ts maximilian.fischer@example.com
 *   npx tsx scripts/dev-magic-link.ts anna@example.com cup-2026
 *
 * The script also accepts a special tournamentSlug "ALL" which lists every
 * tournament that has the given email registered, with one URL per tournament.
 */
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { createMagicLinkToken } from "../src/lib/magic-link";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const BASE_URL_DEFAULTS = ["http://localhost:3000"];

function pickBaseUrl(): string {
  const env = process.env.PORTAL_BASE_URL || process.env.NEXTAUTH_URL || "";
  // Prefer localhost when the configured URL is clearly a prod host.
  if (/openpairing\.org/.test(env) || env === "") {
    return BASE_URL_DEFAULTS[0];
  }
  return env;
}

async function resolveTournament(slugOrId: string) {
  return (
    (await prisma.tournament.findFirst({
      where: { publicSlug: slugOrId },
      select: { id: true, name: true, publicSlug: true, status: true },
    })) ??
    (await prisma.tournament.findUnique({
      where: { id: slugOrId },
      select: { id: true, name: true, publicSlug: true, status: true },
    }))
  );
}

async function main() {
  const [emailRaw, slugOrId = "demo-journey-showcase"] = process.argv.slice(2);
  if (!emailRaw) {
    console.error("Usage: npx tsx scripts/dev-magic-link.ts <email> [tournamentSlugOrId|ALL]");
    process.exit(1);
  }
  const email = emailRaw.toLowerCase().trim();
  const baseUrl = pickBaseUrl();

  if (slugOrId === "ALL") {
    const tournaments = await prisma.tournament.findMany({
      where: {
        players: { some: { email } },
        status: { not: "COMPLETED" },
      },
      select: { id: true, name: true, publicSlug: true },
      orderBy: { dateFrom: "desc" },
    });
    if (tournaments.length === 0) {
      console.error(`No active tournaments found with a player whose email matches ${email}.`);
      process.exit(1);
    }
    console.log(`\nMagic links for ${email}:\n`);
    for (const t of tournaments) {
      const result = await createMagicLinkToken(email, t.id);
      if ("error" in result) {
        console.error(`  ${t.name} → ${result.error}`);
        continue;
      }
      const slug = t.publicSlug || t.id;
      const url = `${baseUrl}/api/public/tournaments/${slug}/portal/verify?token=${result.token}`;
      console.log(`  ${t.name}\n    ${url}\n`);
    }
    return;
  }

  const tournament = await resolveTournament(slugOrId);
  if (!tournament) {
    console.error(`Tournament not found: ${slugOrId}`);
    process.exit(1);
  }
  if (tournament.status === "COMPLETED") {
    console.warn(`Warning: tournament "${tournament.name}" is COMPLETED. Magic-link tokens are rejected for completed tournaments.`);
  }

  // Verify a Player row exists for this email so we don't mint orphan tokens.
  const player = await prisma.player.findFirst({
    where: { email, tournamentId: tournament.id, active: true },
    select: { id: true, name: true },
  });
  if (!player) {
    console.warn(
      `Note: no active Player with email=${email} in tournament "${tournament.name}". The token will still be issued, but the portal won't have anything to show until a Player row is created.`,
    );
  }

  const result = await createMagicLinkToken(email, tournament.id);
  if ("error" in result) {
    console.error(`Could not mint token: ${result.error}`);
    process.exit(1);
  }

  const slug = tournament.publicSlug || tournament.id;
  const verifyUrl = `${baseUrl}/api/public/tournaments/${slug}/portal/verify?token=${result.token}`;
  const portalUrl = `${baseUrl}/public/tournaments/${slug}/portal`;

  console.log("");
  console.log(`Tournament : ${tournament.name}`);
  console.log(`Player     : ${player ? `${player.name} (${email})` : email}`);
  console.log(`Portal     : ${portalUrl}`);
  console.log("");
  console.log(`Click to log in (sets the portal cookie, then redirects):`);
  console.log(`  ${verifyUrl}`);
  console.log("");
}

main()
  .catch((err) => {
    console.error("Failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
