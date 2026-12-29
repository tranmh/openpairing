import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { LEGACY_SEED_NAME_PREFIX, SEED_NAME_PREFIX } from "./names";

/** The fixed e-mail addresses of the users the seed creates. */
export const SEED_ACCOUNT_EMAILS = {
  admin: "seed-admin@test.com",
  arbiter: "seed-arbiter@test.com",
  trainer: "seed-trainer@test.com",
} as const;

/**
 * `npm run seed`'s clean-up before it writes (never offline: the offline
 * binary removes exactly the rows it recorded, `src/lib/offline/demo-data/`).
 *
 * What it deletes, by name and fixed key, as the seed always did:
 * - tournaments of an earlier seed, with the rows that do not cascade and the
 *   stored image files (which never cascade);
 * - events of an earlier seed;
 * - the seed's player profiles, its arbiter alias and its three users.
 *
 * "An earlier seed" by name: the legacy prefix `TEST ` exactly as before the
 * rename (any creator — the old seed's own semantics, so a developer's
 * database loses the old generation), and the current prefix `DEMO ` only
 * where a seed account created the row. A tournament or event somebody named
 * "DEMO …" by hand is not the seed's and stays.
 */
export async function cleanUpEarlierSeed(
  prisma: PrismaClient,
  log: (line: string) => void,
): Promise<void> {
  const seedAccounts = { email: { in: Object.values(SEED_ACCOUNT_EMAILS) } };
  const earlierSeedName = {
    OR: [
      { name: { startsWith: LEGACY_SEED_NAME_PREFIX } },
      { name: { startsWith: SEED_NAME_PREFIX }, createdBy: seedAccounts },
    ],
  };

  // Must delete in correct order due to FK constraints not all having CASCADE
  const existingTests = await prisma.tournament.findMany({
    where: earlierSeedName,
    select: { id: true },
  });
  if (existingTests.length > 0) {
    const testIds = existingTests.map((t) => t.id);
    log(`Cleaning up ${testIds.length} tournaments of an earlier seed...`);

    // Stored image objects don't cascade with the DB rows — delete them first
    // (seed-extras writes real files through the storage provider; without
    // this, every reseed would orphan the previous run's webp files).
    const staleImages = await prisma.tournamentImage.findMany({
      where: { tournamentId: { in: testIds } },
      select: { storageKey: true, thumbKey: true },
    });
    if (staleImages.length > 0) {
      const { getStorage } = await import("../../src/lib/storage");
      const storage = getStorage();
      for (const img of staleImages) {
        if (img.storageKey) await storage.delete(img.storageKey).catch(() => {});
        if (img.thumbKey) await storage.delete(img.thumbKey).catch(() => {});
      }
    }

    // Delete in dependency order: pairings → rounds → players → teams → tournament
    // Get all rounds for these tournaments
    const rounds = await prisma.round.findMany({
      where: { tournamentId: { in: testIds } },
      select: { id: true },
    });
    const roundIds = rounds.map((r) => r.id);

    if (roundIds.length > 0) {
      // Delete board pairings via team pairings
      const teamPairings = await prisma.teamPairing.findMany({
        where: { roundId: { in: roundIds } },
        select: { id: true },
      });
      if (teamPairings.length > 0) {
        await prisma.boardPairing.deleteMany({
          where: { teamPairingId: { in: teamPairings.map((tp) => tp.id) } },
        });
        await prisma.teamPairing.deleteMany({
          where: { roundId: { in: roundIds } },
        });
      }

      // Delete result submissions, then pairings
      const pairings = await prisma.pairing.findMany({
        where: { roundId: { in: roundIds } },
        select: { id: true },
      });
      if (pairings.length > 0) {
        await prisma.resultSubmission.deleteMany({
          where: { pairingId: { in: pairings.map((p) => p.id) } },
        });
      }
      await prisma.pairing.deleteMany({
        where: { roundId: { in: roundIds } },
      });
    }

    // Delete check-ins and collaborators
    await prisma.checkIn.deleteMany({
      where: { tournamentId: { in: testIds } },
    });
    await prisma.tournamentCollaborator.deleteMany({
      where: { tournamentId: { in: testIds } },
    });

    // Now cascade-safe deletes
    await prisma.tournament.deleteMany({
      where: { id: { in: testIds } },
    });
  }

  // Clean up the events of an earlier seed (FK Tournament.eventId is SetNull
  // so safe to wipe last).
  await prisma.event.deleteMany({ where: earlierSeedName });

  // Clean up journey-bundle data tied to seed users (keys we know are
  // re-created below). PlayerProfile cascades AchievementBadge +
  // ProfileErasureRequest by FK CASCADE.
  await prisma.playerProfile.deleteMany({
    where: {
      profileKey: {
        in: [
          "fide-12345001",
          "fide-12345002",
          "seed-claimed-arbiter",
        ],
      },
    },
  });
  // ArbiterAlias for seed-arbiter (User CASCADE on delete sets userId=null
  // but leaves the row, so wipe it ourselves)
  await prisma.arbiterAlias.deleteMany({
    where: { normalizedName: "seed-arbiter" },
  });

  // Clean up seed users (ADMIN/ARBITER + the trainer PLAYER from Phase B)
  await prisma.user.deleteMany({ where: seedAccounts });

  // The seed's rating lists (not tournament-scoped: nothing above reaches
  // them), by the same two prefixes.
  await prisma.ratingList.deleteMany({
    where: {
      OR: [
        { validityPeriod: { startsWith: LEGACY_SEED_NAME_PREFIX } },
        { validityPeriod: { startsWith: SEED_NAME_PREFIX } },
      ],
    },
  });
}
