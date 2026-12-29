import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { PLAYER_POOL, TEAM_NAMES } from "./players";
import {
  createPlayers,
  createSwissRounds,
  createRoundRobinRounds,
  createTeamRounds,
  createWamRounds,
  createKnockoutRounds,
  createTeamKnockoutRounds,
  createTiebreaks,
  createCategories,
  createPrizes,
  createTeams,
  createCheckIns,
  createResultSubmissions,
  createCollaborator,
  applyChess960Sps,
} from "./helpers";
import {
  setupSeedArbiterProfile,
  fillJourneyBundleTournament,
  markPlayersConsenting,
  seedHighlightsForTopPlayers,
  seedClaimedPlayerProfile,
  seedUnclaimedPlayerProfile,
  seedPlayerUser,
  linkPlayersToUser,
} from "./journey-bundle";
import { seedStagePipelines } from "../seed-stages";
import { seedExtras } from "../seed-extras";
import {
  coordsForLocation,
  seededCreatedAt,
} from "./landing-seed-helpers";
import { cleanUpEarlierSeed, SEED_ACCOUNT_EMAILS } from "./cleanup";
import { rootId, type SeedWriteContext } from "./context";
import { seedName, seedSlug } from "./names";

/**
 * The seed as a function (docs/plans/offline-single-binary.md, Phase 2c):
 * `prisma/seed.ts` (`npm run seed`, `prisma migrate reset`) builds its client
 * and calls it with the CLI options; the offline binary's "load demo
 * tournaments" calls it in the server process with the offline options. No
 * import side effect: no environment read, no client of its own, no exit.
 */

// bcryptjs hash of "admin123" — the CLI's seed accounts only.
const PASSWORD_HASH =
  "$2b$10$FqlSm/4ZdtaM4rERVlWVA.0AL4XkCk8SYk6YqmGoJVYJhJycMNfuO";

/** The seed's phases, in order (the offline progress names them). */
export const SEED_PHASES = [
  "accounts",
  "tournaments",
  "stages",
  "showcase",
  "journey",
  "event",
  "extras",
] as const;
export type SeedPhase = (typeof SEED_PHASES)[number];

/**
 * How many tournaments one run creates (the progress's 100 %). Pinned by the
 * seed's PGlite test, so a tournament added to the seed fails it until this
 * number follows.
 */
export const SEED_TOURNAMENT_COUNT = 73;

export interface SeedProgress {
  phase: SeedPhase;
  tournamentsCreated: number;
  tournamentsTotal: number;
}

export interface SeedOptions {
  /**
   * "seed" (CLI): the fixed-password accounts seed-admin / seed-arbiter
   * (`admin123`) own the tournaments. "none" (offline): no account with a
   * known password — `ownerId` (the local owner) owns every tournament, and
   * the rows the data needs another user for (a collaborator, the public
   * arbiter page, the claimed profile, the trainer) get users without a
   * password, who cannot sign in.
   */
  accounts: "seed" | "none";
  /** accounts "none": the user who owns every seeded tournament. */
  ownerId?: string;
  /** Delete what an earlier seed left (by its names and fixed keys): the CLI only, never offline. */
  cleanup: boolean;
  /** See `SeedWriteContext.newRootId` (offline). */
  newRootId?: SeedWriteContext["newRootId"];
  /** Where the seed reports what it does (default: the console). */
  log?: (line: string) => void;
  onProgress?: (progress: SeedProgress) => void;
}

export interface SeedResult {
  /** Every tournament the run created, in creation order. */
  tournamentIds: string[];
  showcaseSlug: string;
  arbiterSlug: string;
  claimedProfileKey: string;
  unclaimedProfileKey: string;
  trainerEmail: string;
}

export async function seedDatabase(
  prisma: PrismaClient,
  options: SeedOptions,
): Promise<SeedResult> {
  const log = options.log ?? ((line: string) => console.log(line));
  const write: SeedWriteContext = { log, newRootId: options.newRootId };
  if (options.accounts === "none" && !options.ownerId) {
    throw new Error('seedDatabase: accounts "none" needs the ownerId of the user who owns the tournaments');
  }
  if (options.cleanup && options.newRootId) {
    throw new Error("seedDatabase: the clean-up by name is the CLI's; a recorded (offline) seed never deletes");
  }

  let phase: SeedPhase = "accounts";
  const tournamentIds: string[] = [];
  const tournamentIdByName = new Map<string, string>();
  const report = () =>
    options.onProgress?.({
      phase,
      tournamentsCreated: tournamentIds.length,
      tournamentsTotal: SEED_TOURNAMENT_COUNT,
    });
  const enter = (next: SeedPhase) => {
    phase = next;
    report();
  };
  report();

  log("Seeding database...");

  if (options.cleanup) await cleanUpEarlierSeed(prisma, log);

  // ─── Create users ───────────────────────────────────────
  // CLI: the two fixed-password accounts. Offline: the local owner stands in
  // for seed-admin; seed-arbiter is a user without a password (it is the
  // collaborator, the public arbiter and the claimed profile's owner).
  const admin =
    options.accounts === "seed"
      ? await prisma.user.create({
          data: {
            email: SEED_ACCOUNT_EMAILS.admin,
            name: "Seed Admin",
            passwordHash: PASSWORD_HASH,
            role: "ADMIN",
          },
        })
      : { id: options.ownerId! };
  const arbiter = await prisma.user.create({
    data: {
      ...(await rootId(write, "user")),
      email: SEED_ACCOUNT_EMAILS.arbiter,
      name: "Seed Arbiter",
      passwordHash: options.accounts === "seed" ? PASSWORD_HASH : null,
      role: "ARBITER",
    },
  });
  /** Who a tournament "created by" one of the seed accounts belongs to. */
  const owner = (seedAccountId: string) => options.ownerId ?? seedAccountId;

  log("Created seed users");

  // ─── Promote seed-arbiter to a public-arbiter profile ───
  // Sets profileEnabled + slug + bio + branding + ArbiterAlias so that
  // /public/arbiters/seed-arbiter renders end-to-end.
  await setupSeedArbiterProfile(prisma, arbiter.id, write);
  log("Configured public arbiter profile: /public/arbiters/seed-arbiter");

  // Partition N players into groups of (mostly) `target` size — remainder
  // lands in the last group. Used by the WAM showcase entries to derive
  // group sizes from a single playerCount field.
  function splitIntoGroupsOf(n: number, target: number): number[] {
    if (n <= 0) return [];
    const full = Math.floor(n / target);
    const remainder = n - full * target;
    const sizes = Array.from({ length: full }, () => target);
    if (remainder > 0) sizes.push(remainder);
    return sizes;
  }

  // Helper to create a tournament (auto-generates publicSlug if not provided)
  let slugCounter = 0;
  // Captured once so `seededCreatedAt` distributes deterministically and the
  // landing sparkline buckets land in stable months for one seed run.
  const seedNow = new Date();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function t(input: Record<string, any> & { name: string }) {
    if (!input.publicSlug) {
      const base = input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      input.publicSlug = `${base}-${++slugCounter}`;
    }
    // Geocode core tournaments from their location string (map tab needs
    // lat/lon). Leave null for "Online"/unknown so "Location TBD" is exercised.
    if (
      (input.latitude === undefined || input.latitude === null) &&
      (input.longitude === undefined || input.longitude === null) &&
      input.location
    ) {
      const coords = coordsForLocation(input.location);
      if (coords) {
        input.latitude = coords.latitude;
        input.longitude = coords.longitude;
      }
    }
    // Backdate createdAt across ~12 months so the sparkline shows a spread
    // instead of everything piling into the current month.
    if (input.createdAt === undefined || input.createdAt === null) {
      input.createdAt = seededCreatedAt(slugCounter, seedNow);
    }
    if (typeof input.createdById === "string") input.createdById = owner(input.createdById);
    const tournament = await prisma.tournament.create({
      data: {
        ...(await rootId(write, "tournament")),
        ...input,
      } as Parameters<typeof prisma.tournament.create>[0]["data"],
    });
    tournamentIds.push(tournament.id);
    tournamentIdByName.set(tournament.name, tournament.id);
    log(`  Created: ${tournament.name}`);
    report();
    return tournament;
  }

  enter("tournaments");

  // ═══════════════════════════════════════════════════════════
  // SWISS INDIVIDUAL (10)
  // ═══════════════════════════════════════════════════════════

  // 1. Swiss Setup Empty
  await t({
    name: seedName("Swiss Setup Empty"),
    type: "SWISS",
    status: "SETUP",
    rounds: 7,
    createdById: admin.id,
    timeControlType: "STANDARD",
    timeControl: "90+30",
    location: "Berlin, Germany",
    organizer: "Test Chess Club",
  });

  // 2. Swiss Setup With Players
  {
    const tour = await t({
      name: seedName("Swiss Setup With Players"),
      type: "SWISS",
      status: "SETUP",
      rounds: 7,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Vienna, Austria",
      ratedNational: true,
      // SETUP-only: Burstein pairing + auto start-rank sort are form-visible
      // settings; no rounds exist yet that could contradict them.
      pairingAlgorithm: "BURSTEIN",
      sortStartRankAuto: true,
    });
    await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 12);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "SONNEBORN_BERGER",
    ]);
  }

  // 3. Swiss In Progress R3
  {
    const tour = await t({
      name: seedName("Swiss In Progress R3"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 7,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Zurich, Switzerland",

      publicSlug: seedSlug("swiss-in-progress"),
      ratedFide: true,
      ratedNational: true,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    await createSwissRounds(prisma, tour.id, playerIds, 7, 2, {
      currentRoundStatus: "PAIRED",
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "SONNEBORN_BERGER",
    ]);
  }

  // 4. Swiss In Progress R1
  {
    const tour = await t({
      name: seedName("Swiss In Progress R1"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 5,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "60+30",
      location: "Prague, Czech Republic",
      initialColor: "WHITE",
      manualPairingAlways: true,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 5, 10);
    await createSwissRounds(prisma, tour.id, playerIds, 5, 0, {
      currentRoundStatus: "IN_PROGRESS",
    });
  }

  // 5. Swiss Completed (with categories + prizes)
  {
    const tour = await t({
      name: seedName("Swiss Completed"),
      type: "SWISS",
      status: "COMPLETED",
      rounds: 7,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Munich, Germany",
      chiefArbiter: "Hans Richter",
      chiefArbiterFideId: "12900001",
      deputyChiefArbiter: "Petra Wagner",
      arbiters: "Jürgen Brandt, Anna Keller",
      director: "Klaus Fischer",
      federation: "GER",
      fideEventCode: "EVT-2026-GER-0042",
      fideRatingType: "FIDE_STANDARD",
      website: "https://example.com/munich-open",
      email: "turnier@example.com",
      cutoffDate: new Date("2026-01-01"),
      ageGroups: "U14,U18,S65",
      ratedFide: true,
      ratedNational: true,

      publicSlug: seedSlug("swiss-completed"),
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 20);
    await createSwissRounds(prisma, tour.id, playerIds, 7, 7);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "SONNEBORN_BERGER",
    ]);
    await createCategories(prisma, tour.id, [
      { type: "AGE", name: "U18", maxValue: 2008 },
      { type: "AGE", name: "U14", maxValue: 2012 },
      { type: "AGE_MIN", name: "Senior 65+", maxValue: 1961 },
    ]);
    await createPrizes(prisma, tour.id, [
      { place: 1, amount: 500 },
      { place: 2, amount: 300 },
      { place: 3, amount: 200 },
      { place: 4, amount: 100 },
      { place: 5, amount: 50 },
    ]);
  }

  // 6. Swiss Rapid Completed (JAVAFO)
  {
    const tour = await t({
      name: seedName("Swiss Rapid Completed"),
      type: "SWISS",
      status: "COMPLETED",
      rounds: 5,
      createdById: arbiter.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Amsterdam, Netherlands",
      pairingEngine: "JAVAFO",
      ratedFide: true,
      fideRatingType: "FIDE_RAPID",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 8, 12);
    await createSwissRounds(prisma, tour.id, playerIds, 5, 5);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "PROGRESSIVE_SCORE",
    ]);
  }

  // 7. Swiss Blitz In Progress
  {
    const tour = await t({
      name: seedName("Swiss Blitz In Progress"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 9,
      createdById: admin.id,
      timeControlType: "BLITZ",
      timeControl: "3+2",
      location: "Warsaw, Poland",
      accelerationType: "BAKU",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 24);
    await createSwissRounds(prisma, tour.id, playerIds, 9, 4, {
      currentRoundStatus: "IN_PROGRESS",
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "GREATER_NUMBER_OF_VICTORIES",
    ]);
  }

  // 8. Swiss With Registrations
  {
    const tour = await t({
      name: seedName("Swiss With Registrations"),
      type: "SWISS",
      status: "SETUP",
      rounds: 7,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Budapest, Hungary",
      registrationOpen: true,
      registrationDeadline: new Date("2026-05-01"),
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 1400,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 20, 6);
    // Two unrated players (rating 0 = unrated) so BLANKET_DEFAULT actually
    // has someone to apply to.
    await prisma.player.updateMany({
      where: { id: { in: playerIds.slice(4, 6) } },
      data: { ratingNational: 0, ratingInternational: 0 },
    });

    // Registrations: 3 pending, 2 approved, 1 rejected
    const regPlayers = PLAYER_POOL.slice(26, 32);
    const statuses: Array<"PENDING" | "APPROVED" | "REJECTED"> = [
      "PENDING", "PENDING", "PENDING", "APPROVED", "APPROVED", "REJECTED",
    ];
    for (let i = 0; i < regPlayers.length; i++) {
      const rp = regPlayers[i];
      await prisma.registration.create({
        data: {
          tournamentId: tour.id,
          email: `reg${i + 1}@test.com`,
          status: statuses[i],
          playerData: {
            name: rp.name,
            ratingNational: rp.ratingNational,
            ratingInternational: rp.ratingInternational,
            federation: rp.federation,
            club: rp.club,
          },
          rejectionNote:
            statuses[i] === "REJECTED" ? "Rating too low for this section" : null,
          // Link approved registrations to existing players
          playerId: statuses[i] === "APPROVED" ? playerIds[i % playerIds.length] : null,
        },
      });
    }
    // Collaborator: admin helps arbiter manage registrations. Offline the
    // local owner owns the tournament and stands in for seed-admin, so the
    // collaborator is the other account (seed-arbiter, no password).
    await createCollaborator(
      prisma,
      tour.id,
      options.accounts === "seed" ? admin.id : arbiter.id,
      "OPERATIONS",
    );
  }

  // 9. Swiss Forbidden Pairs
  {
    const tour = await t({
      name: seedName("Swiss Forbidden Pairs"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 5,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Lyon, France",
      clubProtection: true,
      clubProtectionUntilRound: 3,
      clubProtectionMinScore: 2,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 12, {
      inactiveIndices: [11], // Last player withdrawn
    });
    await createSwissRounds(prisma, tour.id, playerIds.slice(0, 11), 5, 2, {
      currentRoundStatus: "PAIRED",
    });

    // Forbidden pairs
    await prisma.forbiddenPair.create({
      data: { tournamentId: tour.id, player1Id: playerIds[0], player2Id: playerIds[1] },
    });
    await prisma.forbiddenPair.create({
      data: { tournamentId: tour.id, player1Id: playerIds[2], player2Id: playerIds[3] },
    });

    // Excluded round: player 5 skips round 3
    const round3 = await prisma.round.findFirst({
      where: { tournamentId: tour.id, roundNumber: 3 },
    });
    if (round3) {
      await prisma.excludedRound.create({
        data: { playerId: playerIds[4], roundId: round3.id },
      });
    }
  }

  // 10. Swiss Half Bye Completed
  {
    const tour = await t({
      name: seedName("Swiss Half Bye Completed"),
      type: "SWISS",
      status: "COMPLETED",
      rounds: 5,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Graz, Austria",
      pointsForBye: 0.5,
      pointsForRequestedBye: 0.5,
      sortingDisplay: "INT_THEN_NAT_RATING",
    });
    // 9 players = odd, so there will be byes
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 10, 9);
    await createSwissRounds(prisma, tour.id, playerIds, 5, 5, {
      halfPointBye: true,
    });
  }

  // ═══════════════════════════════════════════════════════════
  // ROUND ROBIN INDIVIDUAL (4)
  // ═══════════════════════════════════════════════════════════

  // 11. RR Setup
  {
    const tour = await t({
      name: seedName("RR Setup"),
      type: "ROUND_ROBIN",
      status: "SETUP",
      rounds: 5,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Salzburg, Austria",
      // SETUP-only: simultaneous/host mode + double round-robin are pairing
      // settings; safe here because no rounds exist yet.
      rrMode: "simultaneous",
      replays: 2,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 6);
    await prisma.tournament.update({
      where: { id: tour.id },
      data: { rrHostPlayerId: playerIds[0] },
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
    ]);
  }

  // 12. RR In Progress
  {
    const tour = await t({
      name: seedName("RR In Progress"),
      type: "ROUND_ROBIN",
      status: "IN_PROGRESS",
      rounds: 7,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Bern, Switzerland",
      rrSortOrder: "rating",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 8);
    await createRoundRobinRounds(prisma, tour.id, playerIds, 3, {
      currentRoundStatus: "PAIRED",
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
    ]);
    // Round schedules
    for (let r = 1; r <= 7; r++) {
      await prisma.roundSchedule.create({
        data: {
          tournamentId: tour.id,
          roundNumber: r,
          dateTime: new Date(`2026-04-${10 + r}T14:00:00Z`),
        },
      });
    }
  }

  // 13. RR Rapid Completed
  {
    const tour = await t({
      name: seedName("RR Rapid Completed"),
      type: "ROUND_ROBIN",
      status: "COMPLETED",
      rounds: 5,
      createdById: admin.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Paris, France",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 4, 6);
    await createRoundRobinRounds(prisma, tour.id, playerIds, 5);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
    ]);
  }

  // 14. RR Blitz Completed (with RATING categories)
  {
    const tour = await t({
      name: seedName("RR Blitz Completed"),
      type: "ROUND_ROBIN",
      status: "COMPLETED",
      rounds: 9,
      createdById: arbiter.id,
      timeControlType: "BLITZ",
      timeControl: "3+2",
      location: "Rome, Italy",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 10);
    await createRoundRobinRounds(prisma, tour.id, playerIds, 9);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
      "GREATER_NUMBER_OF_VICTORIES",
    ]);
    await createCategories(prisma, tour.id, [
      { type: "RATING", name: "U2000", maxValue: 2000 },
      { type: "RATING", name: "U1600", maxValue: 1600 },
    ]);
  }

  // ═══════════════════════════════════════════════════════════
  // SWISS TEAM (4)
  // ═══════════════════════════════════════════════════════════

  // 15. Team Swiss Setup
  {
    const tour = await t({
      name: seedName("Team Swiss Setup"),
      type: "SWISS_TEAM",
      status: "SETUP",
      rounds: 5,
      boardCount: 4,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Hamburg, Germany",
    });
    // 4 teams x 4 boards = 16 players
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    await createTeams(prisma, tour.id, teamDefs);
    await createTiebreaks(prisma, tour.id, [
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_BUCHHOLZ",
    ]);
  }

  // 16. Team Swiss In Progress
  {
    const tour = await t({
      name: seedName("Team Swiss In Progress"),
      type: "SWISS_TEAM",
      status: "IN_PROGRESS",
      rounds: 7,
      boardCount: 4,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Cologne, Germany",
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      colorForHome: "BLACK",
      checkBoardOrder: true,
    });
    // 8 teams x 4 boards = 32 players
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 32);
    const teamDefs = TEAM_NAMES.slice(0, 8).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamRounds(prisma, tour.id, teams, 7, 2, 4, {
      currentRoundStatus: "PAIRED",
    });
    await createTiebreaks(prisma, tour.id, [
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_BUCHHOLZ",
      "TEAM_SONNEBORN_BERGER",
    ]);
  }

  // 17. Team Swiss Completed
  {
    const tour = await t({
      name: seedName("Team Swiss Completed"),
      type: "SWISS_TEAM",
      status: "COMPLETED",
      rounds: 5,
      boardCount: 4,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Frankfurt, Germany",
      allBoardsSameColor: true,
      matchPointsForBye: 1,
    });
    // 6 teams x 4 boards = 24 players
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 24);
    const teamDefs = TEAM_NAMES.slice(0, 6).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamRounds(prisma, tour.id, teams, 5, 5, 4);
    await createTiebreaks(prisma, tour.id, [
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_BUCHHOLZ",
    ]);
  }

  // 18. Team Swiss Rapid
  {
    const tour = await t({
      name: seedName("Team Swiss Rapid"),
      type: "SWISS_TEAM",
      status: "IN_PROGRESS",
      rounds: 3,
      boardCount: 6,
      createdById: arbiter.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Stockholm, Sweden",
    });
    // 4 teams x 6 boards = 24 players
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 10, 24);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 6, (i + 1) * 6),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamRounds(prisma, tour.id, teams, 3, 1, 6, {
      currentRoundStatus: "IN_PROGRESS",
    });
  }

  // ═══════════════════════════════════════════════════════════
  // RR TEAM (3)
  // ═══════════════════════════════════════════════════════════

  // 19. Team RR Setup
  {
    const tour = await t({
      name: seedName("Team RR Setup"),
      type: "RR_TEAM",
      status: "SETUP",
      rounds: 3,
      boardCount: 4,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Copenhagen, Denmark",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    await createTeams(prisma, tour.id, teamDefs);
  }

  // 20. Team RR In Progress
  {
    const tour = await t({
      name: seedName("Team RR In Progress"),
      type: "RR_TEAM",
      status: "IN_PROGRESS",
      rounds: 5,
      boardCount: 4,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Oslo, Norway",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 24);
    const teamDefs = TEAM_NAMES.slice(0, 6).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamRounds(prisma, tour.id, teams, 5, 2, 4, {
      currentRoundStatus: "PAIRED",
    });
    await createTiebreaks(prisma, tour.id, [
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_SONNEBORN_BERGER",
    ]);
  }

  // 21. Team RR Completed
  {
    const tour = await t({
      name: seedName("Team RR Completed"),
      type: "RR_TEAM",
      status: "COMPLETED",
      rounds: 3,
      boardCount: 4,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Helsinki, Finland",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamRounds(prisma, tour.id, teams, 3, 3, 4);
    await createTiebreaks(prisma, tour.id, [
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_BUCHHOLZ",
      "TEAM_DIRECT_ENCOUNTER",
    ]);
  }

  // ═══════════════════════════════════════════════════════════
  // WAM MODE (3)
  // ═══════════════════════════════════════════════════════════

  // 22. WAM Setup
  {
    const tour = await t({
      name: seedName("WAM Setup"),
      type: "WAM",
      status: "SETUP",
      rounds: 3,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Linz, Austria",
      // SETUP-only: KO-phase config is form-visible; no phase rounds are
      // fabricated, the bracket only materializes when groups finish.
      wamKoEnabled: true,
      wamKoGamesPerMatch: 2,
      wamKoQualifyCount: 8,
      wamKoSeedingMethod: "BY_GROUP_RANK",
      wamKoBracketMode: "BYES_TOP_SEEDS",
    });
    // 12 players in 3 groups of 4
    const groups = ["A", "A", "A", "A", "B", "B", "B", "B", "C", "C", "C", "C"];
    const jokerPoints = [0, 50, 100, 0, 150, 0, 50, 0, 100, 0, 0, 50];
    await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 12, {
      groups,
      jokerPoints,
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
    ]);
  }

  // 23. WAM In Progress
  {
    const tour = await t({
      name: seedName("WAM In Progress"),
      type: "WAM",
      status: "IN_PROGRESS",
      rounds: 3,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Innsbruck, Austria",
    });
    // 16 players in 4 groups of 4 (3 rounds each)
    const groupLabels = [
      "A", "A", "A", "A",
      "B", "B", "B", "B",
      "C", "C", "C", "C",
      "D", "D", "D", "D",
    ];
    const jokerPoints = [0, 100, 50, 0, 150, 0, 0, 50, 0, 100, 0, 0, 50, 0, 100, 0];
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16, {
      groups: groupLabels,
      jokerPoints,
    });

    // Groups A and B: all 3 rounds completed. C and D: 2 of 3 completed.
    const wamGroups = [
      { name: "A", playerIds: playerIds.slice(0, 4) },
      { name: "B", playerIds: playerIds.slice(4, 8) },
      { name: "C", playerIds: playerIds.slice(8, 12) },
      { name: "D", playerIds: playerIds.slice(12, 16) },
    ];
    await createWamRounds(prisma, tour.id, wamGroups, 2, {
      currentRoundStatus: "PAIRED",
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
    ]);
  }

  // 24. WAM Completed
  {
    const tour = await t({
      name: seedName("WAM Completed"),
      type: "WAM",
      status: "COMPLETED",
      rounds: 5,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Klagenfurt, Austria",

      publicSlug: seedSlug("wam-completed"),
    });
    // 20 players: 2 groups of 6 (5 rounds) + 2 groups of 4 (3 rounds)
    const groupLabels = [
      "A", "A", "A", "A", "A", "A",
      "B", "B", "B", "B", "B", "B",
      "C", "C", "C", "C",
      "D", "D", "D", "D",
    ];
    const jokerPoints = [
      0, 50, 100, 0, 150, 0,
      0, 100, 0, 50, 0, 0,
      100, 0, 50, 0,
      0, 150, 0, 0,
    ];
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 20, {
      groups: groupLabels,
      jokerPoints,
    });

    const wamGroups = [
      { name: "A", playerIds: playerIds.slice(0, 6) },
      { name: "B", playerIds: playerIds.slice(6, 12) },
      { name: "C", playerIds: playerIds.slice(12, 16) },
      { name: "D", playerIds: playerIds.slice(16, 20) },
    ];
    // All rounds completed: groups A,B have 5 rounds, C,D have 3 rounds
    await createWamRounds(prisma, tour.id, wamGroups, 5);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "SONNEBORN_BERGER",
      "DIRECT_ENCOUNTER",
    ]);
  }

  // ═══════════════════════════════════════════════════════════
  // SPECIAL / LARGE (3)
  // ═══════════════════════════════════════════════════════════

  // 25. Swiss Large Completed
  {
    const tour = await t({
      name: seedName("Swiss Large Completed"),
      type: "SWISS",
      status: "COMPLETED",
      rounds: 9,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Berlin, Germany",

      publicSlug: seedSlug("swiss-large"),
      pairingsAccordingTo: "GAME_POINTS_3_1_0",
      ratedFide: true,
      ratedNational: true,
      federation: "GER",
      prizeCurrency: "CHF",
      prizeSplitMethod: "EQUAL_SPLIT",
      ratingMinForRtg0: 1400,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 40);
    await createSwissRounds(prisma, tour.id, playerIds, 9, 9);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "SONNEBORN_BERGER",
      "PROGRESSIVE_SCORE",
    ]);
    await createCategories(prisma, tour.id, [
      { type: "AGE", name: "U18", maxValue: 2008 },
      { type: "AGE", name: "U14", maxValue: 2012 },
      { type: "AGE_MIN", name: "Senior 65+", maxValue: 1961 },
      { type: "RATING", name: "U2000", maxValue: 2000 },
      { type: "RATING", name: "U1600", maxValue: 1600 },
    ]);
    await createPrizes(prisma, tour.id, [
      { place: 1, amount: 500 },
      { place: 2, amount: 300 },
      { place: 3, amount: 200 },
      { place: 4, amount: 100 },
      { place: 5, amount: 50 },
    ]);
  }

  // 26. Swiss Self Registration (with check-ins + result submissions)
  {
    const tour = await t({
      name: seedName("Swiss Self Registration"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 7,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Düsseldorf, Germany",
      registrationOpen: true,
      checkInEnabled: true,
      resultEntryMode: "BOTH_CONFIRM",
      enterResultsExcluded: true,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 5, 14);
    await createSwissRounds(prisma, tour.id, playerIds, 7, 1, {
      currentRoundStatus: "IN_PROGRESS",
    });
    // Check-ins: 10 of 14 players checked in
    await createCheckIns(prisma, tour.id, playerIds);
    // Result submissions for round 1 (completed)
    const r1 = await prisma.round.findFirst({
      where: { tournamentId: tour.id, roundNumber: 1 },
    });
    if (r1) {
      await createResultSubmissions(prisma, r1.id);
    }
  }

  // 27. Swiss Published
  {
    const tour = await t({
      name: seedName("Swiss Published"),
      type: "SWISS",
      status: "COMPLETED",
      rounds: 7,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Leipzig, Germany",

      publicSlug: seedSlug("swiss-published"),
      ratedFide: true,
      ratedNational: true,
      chiefArbiter: "Maria Schmidt",
      director: "Thomas Weber",
      descriptionDe:
        "Traditionsreiches Open in Leipzig — sieben Runden Schweizer System, FIDE- und DWZ-Auswertung.",
      descriptionEn:
        "Long-running open in Leipzig — seven rounds of Swiss pairings, FIDE and national rating.",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    await createSwissRounds(prisma, tour.id, playerIds, 7, 7);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
      "SONNEBORN_BERGER",
    ]);
  }

  // ═══════════════════════════════════════════════════════════
  // KNOCKOUT INDIVIDUAL (4)
  // ═══════════════════════════════════════════════════════════

  // 28. KO Setup
  {
    const tour = await t({
      name: seedName("KO Setup"),
      type: "KNOCKOUT",
      status: "SETUP",
      rounds: 3,
      createdById: admin.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Madrid, Spain",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 1,
    });
    await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 8);
  }

  // 29. KO In Progress (2 games per match, R1 done)
  {
    const tour = await t({
      name: seedName("KO In Progress"),
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      rounds: 3,
      createdById: arbiter.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Barcelona, Spain",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 2,
      // Policy config only — tiebreak sub-rounds materialize when a match
      // actually ties, so none are fabricated here.
      koTiebreakPolicy: "FIDE_FULL",
      koTiebreakRapidTime: "10+5",
      koTiebreakBlitzTime: "3+2",
      koTiebreakArmageddonWhiteTime: "5+0",
      koTiebreakArmageddonBlackTime: "4+0",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 8);
    await createKnockoutRounds(prisma, tour.id, playerIds, 1, {
      gamesPerMatch: 2,
      currentRoundStatus: "PAIRED",
    });
  }

  // 30. KO Completed (16 players, 3rd place match)
  {
    const tour = await t({
      name: seedName("KO Completed"),
      type: "KNOCKOUT",
      status: "COMPLETED",
      rounds: 4,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Lisbon, Portugal",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 1,
      koThirdPlaceMatch: true,

      publicSlug: seedSlug("ko-completed"),
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    await createKnockoutRounds(prisma, tour.id, playerIds, 4);
  }

  // 31. KO Double Elimination In Progress
  {
    const tour = await t({
      name: seedName("KO Double Elim"),
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      rounds: 5,
      createdById: admin.id,
      timeControlType: "BLITZ",
      timeControl: "3+2",
      location: "Athens, Greece",
      koBracketFormat: "DOUBLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 1,
      koGrandFinalMode: "BRACKET_RESET",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 8);
    await createKnockoutRounds(prisma, tour.id, playerIds, 1, {
      currentRoundStatus: "PAIRED",
    });
  }

  // ═══════════════════════════════════════════════════════════
  // KNOCKOUT TEAM (2)
  // ═══════════════════════════════════════════════════════════

  // 32. Team KO Setup
  {
    const tour = await t({
      name: seedName("Team KO Setup"),
      type: "KNOCKOUT_TEAM",
      status: "SETUP",
      rounds: 2,
      boardCount: 4,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Dublin, Ireland",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    await createTeams(prisma, tour.id, teamDefs);
  }

  // 33. Team KO In Progress (R1 done)
  {
    const tour = await t({
      name: seedName("Team KO In Progress"),
      type: "KNOCKOUT_TEAM",
      status: "IN_PROGRESS",
      rounds: 2,
      boardCount: 4,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Edinburgh, UK",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamKnockoutRounds(prisma, tour.id, teams, 1, 4, {
      currentRoundStatus: "PAIRED",
    });
  }

  // ═══════════════════════════════════════════════════════════
  // CHESS960 / FISCHER RANDOM (5)
  // All three Chess960Mode values; remaining tournament types get 960
  // coverage via the showcase entries below.
  // ═══════════════════════════════════════════════════════════

  // 34. Chess960 Swiss Round Mode — primary 960 demo (arbiter view,
  // public page, kiosk, print all show per-round positions)
  {
    const tour = await t({
      name: seedName("Chess960 Swiss Round Mode"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 7,
      createdById: admin.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Reykjavik, Iceland",
      publicSlug: seedSlug("chess960-swiss"),
      chess960: true,
      chess960Mode: "ROUND",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 14);
    await createSwissRounds(prisma, tour.id, playerIds, 7, 3, {
      currentRoundStatus: "PAIRED",
    });
    await applyChess960Sps(prisma, tour.id);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "SONNEBORN_BERGER",
    ]);
  }

  // 35. Chess960 Swiss Fixed SP — TOURNAMENT mode, single position
  // drawn at round 1 and shown everywhere
  {
    const tour = await t({
      name: seedName("Chess960 Swiss Fixed SP"),
      type: "SWISS",
      status: "COMPLETED",
      rounds: 5,
      createdById: arbiter.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Oslo, Norway",
      chess960: true,
      chess960Mode: "TOURNAMENT",
      chess960Sp: 393,
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 6, 10);
    await createSwissRounds(prisma, tour.id, playerIds, 5, 5);
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "SONNEBORN_BERGER",
    ]);
  }

  // 36. Chess960 Team Game Mode — per-board positions on BoardPairing
  {
    const tour = await t({
      name: seedName("Chess960 Team Game Mode"),
      type: "SWISS_TEAM",
      status: "IN_PROGRESS",
      rounds: 5,
      boardCount: 4,
      createdById: admin.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Tallinn, Estonia",
      chess960: true,
      chess960Mode: "GAME",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 16);
    const teamDefs = TEAM_NAMES.slice(0, 4).map((tn, i) => ({
      name: tn.name,
      shortName: tn.shortName,
      playerIds: playerIds.slice(i * 4, (i + 1) * 4),
    }));
    const teams = await createTeams(prisma, tour.id, teamDefs);
    await createTeamRounds(prisma, tour.id, teams, 5, 2, 4, {
      currentRoundStatus: "PAIRED",
    });
    await applyChess960Sps(prisma, tour.id);
    await createTiebreaks(prisma, tour.id, [
      "TEAM_MATCH_POINTS",
      "TEAM_GAME_POINTS",
      "TEAM_BUCHHOLZ",
    ]);
  }

  // 37. Chess960 KO Game Mode — each game of a 2-game match gets its
  // own position in the bracket views
  {
    const tour = await t({
      name: seedName("Chess960 KO Game Mode"),
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      rounds: 3,
      createdById: arbiter.id,
      timeControlType: "BLITZ",
      timeControl: "3+2",
      location: "Vilnius, Lithuania",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 2,
      chess960: true,
      chess960Mode: "GAME",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 8);
    await createKnockoutRounds(prisma, tour.id, playerIds, 1, {
      gamesPerMatch: 2,
      currentRoundStatus: "PAIRED",
    });
    await applyChess960Sps(prisma, tour.id);
  }

  // 38. Chess960 Setup — settings form shows 960 config; no rounds yet,
  // so no SP exists anywhere (matches the real pre-round-1 state)
  {
    await t({
      name: seedName("Chess960 Setup"),
      type: "SWISS",
      status: "SETUP",
      rounds: 7,
      createdById: admin.id,
      timeControlType: "RAPID",
      timeControl: "15+10",
      location: "Riga, Latvia",
      chess960: true,
      chess960Mode: "ROUND",
    });
  }

  // ═══════════════════════════════════════════════════════════
  // ARBITER COLLABORATION (1)
  // ═══════════════════════════════════════════════════════════

  // 39. Swiss Arbiter Collab (result submissions by players, arbiter approval workflow)
  {
    const tour = await t({
      name: seedName("Swiss Arbiter Collab"),
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 5,
      createdById: admin.id,
      timeControlType: "STANDARD",
      timeControl: "90+30",
      location: "Bratislava, Slovakia",
      resultEntryMode: "ARBITER_APPROVE",
    });
    const playerIds = await createPlayers(prisma, tour.id, PLAYER_POOL, 0, 12);
    await createSwissRounds(prisma, tour.id, playerIds, 5, 2, {
      currentRoundStatus: "IN_PROGRESS",
    });
    await createTiebreaks(prisma, tour.id, [
      "POINTS",
      "BUCHHOLZ",
      "BUCHHOLZ_CUT1",
    ]);
    // Both users collaborate on this tournament
    await createCollaborator(prisma, tour.id, arbiter.id, "FULL");
    // Result submissions for R2 (completed) — players submitted, awaiting arbiter approval
    const r2 = await prisma.round.findFirst({
      where: { tournamentId: tour.id, roundNumber: 2 },
    });
    if (r2) {
      await createResultSubmissions(prisma, r2.id);
    }
  }

  enter("stages");

  // ═══════════════════════════════════════════════════════════
  // MULTI-STAGE PIPELINES (4) — docs/plans/multi-stage-pipeline.md
  // Four `DEMO Mehrstufig …` tournaments covering the pipeline life cycle:
  // authored SETUP, at-the-cut, mid-bracket after a transition, and a
  // completed Swiss → placement bracket. See prisma/seed-stages.ts.
  // ═══════════════════════════════════════════════════════════
  await seedStagePipelines(prisma, {
    createTournament: t,
    adminId: admin.id,
    arbiterId: arbiter.id,
    log,
  });

  enter("showcase");

  // ═══════════════════════════════════════════════════════════
  // LANDING SHOWCASE — populates hero, stats, calendar, map
  // ═══════════════════════════════════════════════════════════

  // 26 European host cities with hand-picked OSM coordinates so the map
  // tab actually shows clusters across DE/AT/CH/FR/NL/etc.
  const CITIES: Array<{ city: string; lat: number; lon: number }> = [
    { city: "Berlin, Germany", lat: 52.52, lon: 13.405 },
    { city: "Munich, Germany", lat: 48.137, lon: 11.575 },
    { city: "Hamburg, Germany", lat: 53.551, lon: 9.993 },
    { city: "Frankfurt, Germany", lat: 50.11, lon: 8.682 },
    { city: "Cologne, Germany", lat: 50.937, lon: 6.96 },
    { city: "Stuttgart, Germany", lat: 48.775, lon: 9.182 },
    { city: "Düsseldorf, Germany", lat: 51.227, lon: 6.773 },
    { city: "Leipzig, Germany", lat: 51.339, lon: 12.379 },
    { city: "Dresden, Germany", lat: 51.05, lon: 13.737 },
    { city: "Hannover, Germany", lat: 52.375, lon: 9.732 },
    { city: "Vienna, Austria", lat: 48.208, lon: 16.373 },
    { city: "Salzburg, Austria", lat: 47.811, lon: 13.055 },
    { city: "Graz, Austria", lat: 47.071, lon: 15.439 },
    { city: "Zurich, Switzerland", lat: 47.377, lon: 8.541 },
    { city: "Basel, Switzerland", lat: 47.559, lon: 7.588 },
    { city: "Bern, Switzerland", lat: 46.948, lon: 7.447 },
    { city: "Geneva, Switzerland", lat: 46.204, lon: 6.143 },
    { city: "Paris, France", lat: 48.857, lon: 2.353 },
    { city: "Lyon, France", lat: 45.764, lon: 4.836 },
    { city: "Amsterdam, Netherlands", lat: 52.37, lon: 4.895 },
    { city: "Rotterdam, Netherlands", lat: 51.924, lon: 4.477 },
    { city: "Brussels, Belgium", lat: 50.85, lon: 4.348 },
    { city: "Prague, Czech Republic", lat: 50.075, lon: 14.437 },
    { city: "Warsaw, Poland", lat: 52.23, lon: 21.012 },
    { city: "Copenhagen, Denmark", lat: 55.676, lon: 12.568 },
    { city: "Stockholm, Sweden", lat: 59.329, lon: 18.068 },
  ];
  const pickCity = (i: number) => CITIES[i % CITIES.length]!;
  // ~20% of showcase events have null coords so the "Location TBD" fallback
  // gets exercised.
  const maybeCoords = (i: number) =>
    i % 5 === 0
      ? { location: "Online", latitude: null, longitude: null }
      : (() => {
          const c = pickCity(i);
          return { location: c.city, latitude: c.lat, longitude: c.lon };
        })();

  const dayMs = 24 * 60 * 60 * 1000;
  const dayOffset = (n: number) => new Date(Date.now() + n * dayMs);

  const showcase: Array<{
    name: string;
    type: "SWISS" | "ROUND_ROBIN" | "SWISS_TEAM" | "RR_TEAM" | "WAM" | "KNOCKOUT" | "KNOCKOUT_TEAM";
    status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
    rounds: number;
    playerCount: number;
    daysFromNow: number;
    durationDays?: number;
    cityIdx: number;
    organizer?: string;
    timeControlType?: "STANDARD" | "RAPID" | "BLITZ";
    registrationOpen?: boolean;
    heroImageUrl?: string;
    completedRounds?: number;
    /** Boards per team (team types). Forwarded to the Tournament row + team helpers. */
    boardCount?: number;
    /** WAM only: group sizes summing to playerCount. Default: split into groups of 4. */
    wamGroupSizes?: number[];
    /** Chess960: deterministic SPs are stamped after round creation. */
    chess960?: { mode: "TOURNAMENT" | "ROUND" | "GAME" };
  }> = [
    // Live now: round 3 of 7 — feeds the hero
    { name: seedName("Showcase Live R3of7"), type: "SWISS", status: "IN_PROGRESS", rounds: 7, playerCount: 32, daysFromNow: -2, durationDays: 5, cityIdx: 0, organizer: "Berlin Chess Club", timeControlType: "STANDARD", completedRounds: 3 },
    // Big events for the "biggest" stat tile
    { name: seedName("Showcase Open 124p"), type: "SWISS", status: "COMPLETED", rounds: 9, playerCount: 124, daysFromNow: -45, durationDays: 7, cityIdx: 1, organizer: "Bavarian Chess Federation", timeControlType: "STANDARD" },
    { name: seedName("Showcase Open 156p"), type: "SWISS", status: "IN_PROGRESS", rounds: 9, playerCount: 156, daysFromNow: -1, durationDays: 8, cityIdx: 17, organizer: "Paris Chess Open", timeControlType: "RAPID", completedRounds: 4 },
    // Upcoming SETUP with registration open — feeds Upcoming + activity
    { name: seedName("Showcase Spring Open"), type: "SWISS", status: "SETUP", rounds: 7, playerCount: 14, daysFromNow: 28, durationDays: 4, cityIdx: 2, organizer: "Hamburg Chess Society", registrationOpen: true },
    { name: seedName("Showcase Summer Cup"), type: "SWISS", status: "SETUP", rounds: 5, playerCount: 0, daysFromNow: 60, durationDays: 3, cityIdx: 3, organizer: "Frankfurt am Main e.V.", registrationOpen: true },
    { name: seedName("Showcase Junior Festival"), type: "SWISS", status: "SETUP", rounds: 7, playerCount: 22, daysFromNow: 12, durationDays: 2, cityIdx: 4, organizer: "Cologne Junior Chess", registrationOpen: true, timeControlType: "RAPID" },
    // Round-Robin
    { name: seedName("Showcase RR Tournament"), type: "ROUND_ROBIN", status: "COMPLETED", rounds: 9, playerCount: 10, daysFromNow: -20, durationDays: 5, cityIdx: 5 },
    { name: seedName("Showcase RR Live 960"), type: "ROUND_ROBIN", status: "IN_PROGRESS", rounds: 7, playerCount: 8, daysFromNow: 0, durationDays: 3, cityIdx: 6, completedRounds: 3, chess960: { mode: "ROUND" } },
    { name: seedName("Showcase RR Setup"), type: "ROUND_ROBIN", status: "SETUP", rounds: 9, playerCount: 0, daysFromNow: 45, cityIdx: 7, registrationOpen: true },
    // Team Swiss
    { name: seedName("Showcase Team Liga"), type: "SWISS_TEAM", status: "IN_PROGRESS", rounds: 9, playerCount: 32, boardCount: 4, daysFromNow: -10, durationDays: 60, cityIdx: 8, completedRounds: 5 },
    { name: seedName("Showcase Team Pokal"), type: "SWISS_TEAM", status: "COMPLETED", rounds: 7, playerCount: 24, boardCount: 4, daysFromNow: -90, durationDays: 1, cityIdx: 9 },
    { name: seedName("Showcase Team Open"), type: "SWISS_TEAM", status: "SETUP", rounds: 7, playerCount: 0, daysFromNow: 35, durationDays: 2, cityIdx: 10, registrationOpen: true },
    // RR Team
    { name: seedName("Showcase RR Team"), type: "RR_TEAM", status: "COMPLETED", rounds: 5, playerCount: 16, boardCount: 4, daysFromNow: -60, durationDays: 4, cityIdx: 11 },
    { name: seedName("Showcase RR Team Live 960"), type: "RR_TEAM", status: "IN_PROGRESS", rounds: 5, playerCount: 16, boardCount: 4, daysFromNow: -3, durationDays: 5, cityIdx: 12, completedRounds: 2, chess960: { mode: "ROUND" } },
    { name: seedName("Showcase RR Team Plan"), type: "RR_TEAM", status: "SETUP", rounds: 5, playerCount: 0, daysFromNow: 50, cityIdx: 13 },
    // WAM
    { name: seedName("Showcase WAM Phase 960"), type: "WAM", status: "IN_PROGRESS", rounds: 5, playerCount: 16, daysFromNow: -1, durationDays: 3, cityIdx: 14, completedRounds: 2, chess960: { mode: "ROUND" } },
    { name: seedName("Showcase WAM Done"), type: "WAM", status: "COMPLETED", rounds: 5, playerCount: 16, daysFromNow: -30, durationDays: 3, cityIdx: 15 },
    { name: seedName("Showcase WAM Setup"), type: "WAM", status: "SETUP", rounds: 5, playerCount: 0, daysFromNow: 21, cityIdx: 16, registrationOpen: true },
    // Knockout
    { name: seedName("Showcase KO Live"), type: "KNOCKOUT", status: "IN_PROGRESS", rounds: 4, playerCount: 8, daysFromNow: 0, durationDays: 2, cityIdx: 18, completedRounds: 2 },
    { name: seedName("Showcase KO Done"), type: "KNOCKOUT", status: "COMPLETED", rounds: 4, playerCount: 16, daysFromNow: -14, durationDays: 1, cityIdx: 19 },
    { name: seedName("Showcase KO Setup"), type: "KNOCKOUT", status: "SETUP", rounds: 4, playerCount: 0, daysFromNow: 70, cityIdx: 20, registrationOpen: true },
    // Knockout Team
    { name: seedName("Showcase KO Team Live 960"), type: "KNOCKOUT_TEAM", status: "IN_PROGRESS", rounds: 3, playerCount: 16, boardCount: 4, daysFromNow: -5, durationDays: 3, cityIdx: 21, completedRounds: 1, chess960: { mode: "GAME" } },
    { name: seedName("Showcase KO Team Done"), type: "KNOCKOUT_TEAM", status: "COMPLETED", rounds: 3, playerCount: 16, boardCount: 4, daysFromNow: -120, durationDays: 2, cityIdx: 22 },
    { name: seedName("Showcase KO Team Setup"), type: "KNOCKOUT_TEAM", status: "SETUP", rounds: 3, playerCount: 0, daysFromNow: 90, cityIdx: 23, registrationOpen: true },
    // Spread far-future + far-past for calendar coverage
    { name: seedName("Showcase Winter Classic"), type: "SWISS", status: "SETUP", rounds: 7, playerCount: 0, daysFromNow: 150, durationDays: 5, cityIdx: 24, registrationOpen: true },
    { name: seedName("Showcase Vintage Cup"), type: "SWISS", status: "COMPLETED", rounds: 9, playerCount: 64, daysFromNow: -175, durationDays: 5, cityIdx: 25 },
  ];

  const TEAM_TYPES = new Set(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);
  const KO_TYPES = new Set(["KNOCKOUT", "KNOCKOUT_TEAM"]);

  for (let i = 0; i < showcase.length; i++) {
    const s = showcase[i]!;
    const coords = maybeCoords(i);
    const dateFrom = dayOffset(s.daysFromNow);
    const dateTo = s.durationDays ? dayOffset(s.daysFromNow + s.durationDays) : undefined;
    const isTeam = TEAM_TYPES.has(s.type);
    const boardCount = isTeam ? (s.boardCount ?? 4) : 1;
    const tour = await t({
      name: s.name,
      type: s.type,
      status: s.status,
      rounds: s.rounds,
      boardCount,
      createdById: i % 3 === 0 ? arbiter.id : admin.id,
      timeControlType: s.timeControlType ?? "STANDARD",
      timeControl: s.timeControlType === "BLITZ" ? "5+0" : s.timeControlType === "RAPID" ? "15+10" : "90+30",
      location: coords.location,
      latitude: coords.latitude,
      longitude: coords.longitude,
      organizer: s.organizer,
      dateFrom,
      ...(dateTo ? { dateTo } : {}),
      registrationOpen: s.registrationOpen ?? false,
      heroImageUrl: s.heroImageUrl,
      ratedNational: i % 2 === 0,
      ...(KO_TYPES.has(s.type)
        ? { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" }
        : {}),
      ...(s.type === "SWISS_TEAM" || s.type === "RR_TEAM"
        ? { pairingsAccordingTo: "MATCH_POINTS_2_1_0" }
        : {}),
      ...(s.chess960 ? { chess960: true, chess960Mode: s.chess960.mode } : {}),
    });

    if (s.playerCount > 0) {
      const playerIds = await createPlayers(
        prisma,
        tour.id,
        PLAYER_POOL,
        i * 7,
        s.playerCount,
      );

      const completed = s.status === "COMPLETED"
        ? s.rounds
        : s.status === "IN_PROGRESS"
          ? (s.completedRounds ?? 0)
          : 0;
      const inProgressOrDone = s.status === "IN_PROGRESS" || s.status === "COMPLETED";

      if (s.type === "SWISS" && inProgressOrDone) {
        await createSwissRounds(prisma, tour.id, playerIds, s.rounds, completed, {
          currentRoundStatus: s.status === "IN_PROGRESS" ? "IN_PROGRESS" : "COMPLETED",
        });
      } else if (s.type === "ROUND_ROBIN" && inProgressOrDone) {
        await createRoundRobinRounds(prisma, tour.id, playerIds, completed);
      } else if ((s.type === "SWISS_TEAM" || s.type === "RR_TEAM") && inProgressOrDone) {
        const teamSize = boardCount;
        const teamCount = Math.floor(playerIds.length / teamSize);
        const teamDefs = TEAM_NAMES.slice(0, teamCount).map((tn, ti) => ({
          name: tn.name,
          shortName: tn.shortName,
          playerIds: playerIds.slice(ti * teamSize, (ti + 1) * teamSize),
        }));
        const teams = await createTeams(prisma, tour.id, teamDefs);
        await createTeamRounds(prisma, tour.id, teams, s.rounds, completed, boardCount);
      } else if (s.type === "WAM" && inProgressOrDone) {
        // Default to groups of 4. Caller can override via wamGroupSizes.
        const groupSizes = s.wamGroupSizes ?? splitIntoGroupsOf(playerIds.length, 4);
        const groupLabels = groupSizes.flatMap((size, gi) =>
          Array(size).fill(String.fromCharCode(65 + gi)),
        );
        // createPlayers was already called without groups; re-fetch via slice.
        const groups = [] as { name: string; playerIds: string[] }[];
        let cursor = 0;
        for (let gi = 0; gi < groupSizes.length; gi++) {
          const size = groupSizes[gi]!;
          groups.push({
            name: String.fromCharCode(65 + gi),
            playerIds: playerIds.slice(cursor, cursor + size),
          });
          cursor += size;
        }
        // Patch Player.group so WAM standings render per group.
        await prisma.$transaction(
          playerIds.map((pid, idx) =>
            prisma.player.update({
              where: { id: pid },
              data: { group: groupLabels[idx] },
            }),
          ),
        );
        await createWamRounds(prisma, tour.id, groups, completed);
      } else if (s.type === "KNOCKOUT" && inProgressOrDone) {
        await createKnockoutRounds(prisma, tour.id, playerIds, completed, {
          currentRoundStatus: s.status === "IN_PROGRESS" ? "PAIRED" : "COMPLETED",
        });
      } else if (s.type === "KNOCKOUT_TEAM" && inProgressOrDone) {
        const teamSize = boardCount;
        const teamCount = Math.floor(playerIds.length / teamSize);
        const teamDefs = TEAM_NAMES.slice(0, teamCount).map((tn, ti) => ({
          name: tn.name,
          shortName: tn.shortName,
          playerIds: playerIds.slice(ti * teamSize, (ti + 1) * teamSize),
        }));
        const teams = await createTeams(prisma, tour.id, teamDefs);
        await createTeamKnockoutRounds(prisma, tour.id, teams, completed, boardCount, {
          currentRoundStatus: s.status === "IN_PROGRESS" ? "PAIRED" : "COMPLETED",
        });
      }

      if (s.chess960) {
        await applyChess960Sps(prisma, tour.id);
      }
    }

    await createTiebreaks(prisma, tour.id, ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"]);
  }

  enter("journey");

  // ═══════════════════════════════════════════════════════════
  // JOURNEY BUNDLE SHOWCASE
  // A registration-open SWISS tournament with full journey-bundle config:
  // rules, schedule, prizes, fee, consents on every player, a few
  // highlights, plus a claimed + an unclaimed PlayerProfile to exercise
  // /public/players/[key].
  // ═══════════════════════════════════════════════════════════
  const SHOWCASE_SLUG = seedSlug("journey-showcase");
  const showcaseTour = await t({
    name: seedName("Journey Bundle Showcase"),
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: 7,
    createdById: arbiter.id, // Owned by seed-arbiter so /account/profile shows it
    publicSlug: SHOWCASE_SLUG,
    timeControlType: "STANDARD",
    timeControl: "90+30",
    location: "Berlin, Germany",
    organizer: "Seed Arbiter Open Series",
    chiefArbiter: "Seed Arbiter",
    federation: "GER",
    registrationOpen: true,
    checkInEnabled: true,
    resultEntryMode: "BOTH_CONFIRM",
    ratedNational: true,
    autoBackup: true,
    descriptionDe:
      "Offenes Turnier der Seed-Arbiter-Serie mit Online-Anmeldung, Check-in und Ergebnismeldung durch die Spieler.",
    descriptionEn:
      "Open tournament of the Seed Arbiter series with online registration, check-in and player result submission.",
  });

  await fillJourneyBundleTournament(prisma, showcaseTour.id, {
    entryFeeAmount: 25,
    rulesVersion: "v2026-04-01",
    rounds: 7,
  });
  log("  Filled journey-bundle fields (rules, schedule, prizes, fee).");

  const showcasePlayerIds = await createPlayers(
    prisma,
    showcaseTour.id,
    PLAYER_POOL,
    0,
    16,
  );
  await markPlayersConsenting(prisma, showcasePlayerIds, "v2026-04-01");
  await createSwissRounds(prisma, showcaseTour.id, showcasePlayerIds, 7, 3, {
    currentRoundStatus: "IN_PROGRESS",
  });
  await createTiebreaks(prisma, showcaseTour.id, [
    "POINTS",
    "BUCHHOLZ",
    "BUCHHOLZ_CUT1",
    "SONNEBORN_BERGER",
  ]);
  await createCheckIns(prisma, showcaseTour.id, showcasePlayerIds.slice(0, 12));
  await seedHighlightsForTopPlayers(prisma, showcasePlayerIds, 7);
  log("  Showcase: 16 players, 3 rounds completed, 12 checked in, 7 highlights (5+ types).");

  // Claimed PlayerProfile linked to the seed-arbiter User. The profile key
  // matches PLAYER_POOL[0].fideId so aggregation pulls real games.
  await seedClaimedPlayerProfile(
    prisma,
    arbiter.id,
    "fide-12345001",
    "Maximilian Fischer",
    write,
  );
  // Unclaimed stub for someone else — exercises /public/players/[key] CTA.
  await seedUnclaimedPlayerProfile(
    prisma,
    "fide-12345002",
    "Stefan Gruber",
    write,
  );
  log("  Seeded 1 claimed + 1 unclaimed PlayerProfile.");

  // ═══════════════════════════════════════════════════════════
  // PHASE B/C: trainer-of-many-kids scenario
  // Creates a passwordless PLAYER User and links 3 of the showcase players
  // under that User's email, so /me renders the multi-player layout and the
  // /account/profile Player tab can exercise the Split-off flow.
  // ═══════════════════════════════════════════════════════════
  const trainerEmail = SEED_ACCOUNT_EMAILS.trainer;
  const trainerUser = await seedPlayerUser(
    prisma,
    { email: trainerEmail, name: "Seed Trainer" },
    write,
  );
  // Pick three of the showcase players and reassign their email to the
  // trainer's address so they look like the trainer's "kids in care".
  const trainerPlayerIds = showcasePlayerIds.slice(8, 11);
  await prisma.player.updateMany({
    where: { id: { in: trainerPlayerIds } },
    data: { email: trainerEmail },
  });
  await linkPlayersToUser(prisma, trainerUser.id, trainerPlayerIds);
  log(`  Trainer PLAYER User created (${trainerEmail}) with 3 linked players.`);

  enter("event");

  // ─── DEMO Event (Veranstaltung) with three sub-tournaments ──
  // Demonstrates the 0..1:N grouping. Same location + dates, different
  // sections so the public hub at /public/events/<slug> shows three cards.
  const eventDateFrom = new Date();
  eventDateFrom.setDate(eventDateFrom.getDate() + 14);
  const eventDateTo = new Date(eventDateFrom);
  eventDateTo.setDate(eventDateTo.getDate() + 2);
  const demoEvent = await prisma.event.create({
    data: {
      ...(await rootId(write, "event")),
      name: seedName("Zürich Open 2026"),
      publicSlug: seedSlug("zuerich-open-2026"),
      description:
        "Three-section weekend event. Group A for top players (≥2000), Group B for the middle (1600–1999), Group C for beginners (<1600).",
      location: "Zürich, Switzerland",
      latitude: 47.3769,
      longitude: 8.5417,
      dateFrom: eventDateFrom,
      dateTo: eventDateTo,
      organizer: "Zürcher Schachgesellschaft",
      website: "https://example.com/zuerich-open",
      email: "info@example.com",
      createdById: owner(arbiter.id),
    },
  });
  log(`Created event: ${demoEvent.name}`);

  for (const section of [
    { letter: "A", desc: "Top section (≥2000)" },
    { letter: "B", desc: "Middle (1600–1999)" },
    { letter: "C", desc: "Beginners (<1600)" },
  ]) {
    await t({
      name: seedName(`Zürich Open – Group ${section.letter}`),
      type: "SWISS",
      status: "SETUP",
      rounds: 7,
      timeControlType: "STANDARD",
      ratedFide: section.letter === "A",
      ratedNational: true,
      registrationOpen: true,
      // Top section is invite-only with a fixed token so the invite-link
      // registration flow is testable straight from the seed.
      ...(section.letter === "A"
        ? { isInviteOnly: true, registrationToken: "test-invite-token-zuerich-a" }
        : {}),
      location: "Zürich, Switzerland",
      latitude: 47.3769,
      longitude: 8.5417,
      dateFrom: eventDateFrom,
      dateTo: eventDateTo,
      organizer: "Zürcher Schachgesellschaft",
      remarks: section.desc,
      createdById: arbiter.id,
      eventId: demoEvent.id,
    });
  }

  enter("extras");

  // ═══════════════════════════════════════════════════════════
  // COVERAGE-GAP EXTRAS — disputes, broadcast, rating lists, backups,
  // hero/gallery photos. Runs last: every tournament it looks up by name
  // (self-registration, showcase, journey-bundle) already exists above.
  // See prisma/seed-extras.ts for the per-gap rationale.
  // ═══════════════════════════════════════════════════════════
  await seedExtras(prisma, {
    adminId: admin.id,
    arbiterId: arbiter.id,
    tournamentId: (name) => tournamentIdByName.get(name),
    write,
  });

  // Invariant: every IN_PROGRESS or COMPLETED tournament of this run must
  // have at least one player. A "completed" or "in progress" tournament with
  // an empty roster is a seed bug — the public page renders an empty table
  // that looks broken (see /public/tournaments/test-showcase-team-pokal-39
  // prior to the team/WAM/KO showcase fix). If this fires, populate
  // playerCount on the offending showcase entry above. Only this run's
  // tournaments: the database may hold anybody else's.
  const emptyActiveTournaments = await prisma.tournament.findMany({
    where: {
      id: { in: tournamentIds },
      status: { in: ["IN_PROGRESS", "COMPLETED"] },
      players: { none: {} },
    },
    select: { id: true, name: true, status: true, type: true },
  });
  if (emptyActiveTournaments.length > 0) {
    const list = emptyActiveTournaments
      .map((t) => `  - [${t.status}] ${t.type}: ${t.name}`)
      .join("\n");
    throw new Error(
      `Seed invariant failed: ${emptyActiveTournaments.length} non-SETUP tournament(s) have no players:\n${list}`,
    );
  }

  log(`\nSeeding complete! Created ${tournamentIds.length} DEMO tournaments.`);
  return {
    tournamentIds,
    showcaseSlug: SHOWCASE_SLUG,
    arbiterSlug: "seed-arbiter",
    claimedProfileKey: "fide-12345001",
    unclaimedProfileKey: "fide-12345002",
    trainerEmail,
  };
}
