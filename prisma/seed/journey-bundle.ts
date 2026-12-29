import type { PrismaClient, Prisma } from "../../src/generated/prisma/client.js";
import { rootId, type SeedWriteContext } from "./context";

/** No context: `npm run seed`'s behaviour (Prisma's ids, upserts). */
const CLI: Pick<SeedWriteContext, "newRootId"> = {};

/**
 * Sample German tournament rules (Ausschreibung) text for journey-bundle
 * showcase tournaments. Realistic but generic.
 */
export const SAMPLE_RULES_TEXT = `Turnierausschreibung — Stadtmeisterschaft 2026

§1 Teilnahmeberechtigung
Teilnahmeberechtigt sind alle Spielerinnen und Spieler, die einem dem Schachbund
angeschlossenen Verein angehören.

§2 Bedenkzeit
Pro Spieler 90 Minuten + 30 Sekunden Inkrement ab dem ersten Zug.

§3 Auslosung
Schweizer System mit FIDE-Dutch-Algorithmus, 7 Runden.

§4 Wertung
DWZ-Auswertung. Tiebreaks: Punkte, Buchholz, Buchholz Cut-1, Sonneborn-Berger.

§5 Brettregel
Brettnummern müssen in der vom Schiedsrichter ausgegebenen Reihenfolge besetzt
werden. Falsche Brettreihenfolge führt zu Forfeit.

§6 Bye-Anträge
Bis 24 Stunden vor Rundenbeginn kann ein halbierter Punkt-Bye beantragt werden.
Spätere Anträge werden vom Schiedsrichter im Einzelfall entschieden.

§7 Startgeld
Erwachsene 25 EUR, Jugendliche bis 18 Jahre 10 EUR. Zahlung am Anmeldetisch.

§8 Datenschutz
Mit der Anmeldung wird der Veröffentlichung von Name, Verein, Wertungszahl und
Spielergebnissen im Rahmen der Turnierberichterstattung zugestimmt.
`;

/**
 * Configure a User as a public arbiter with full profile branding so that
 * /public/arbiters/[slug] renders end-to-end. Idempotent: re-running the
 * seed updates fields in place. With a recording context (offline) the alias
 * is created, never taken over.
 */
export async function setupSeedArbiterProfile(
  prisma: PrismaClient,
  userId: string,
  ctx: Pick<SeedWriteContext, "newRootId"> = CLI,
): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: {
      publicSlug: "seed-arbiter",
      profileEnabled: true,
      arbiterTitle: "International Arbiter (FIDE)",
      arbiterFederation: "GER",
      bio: "International Arbiter and tournament organiser. Active since 2010, organising weekend Swiss events at SK Berlin and online qualifiers for the Bundesliga ladder.",
      avatarUrl: "https://api.dicebear.com/7.x/initials/svg?seed=Seed+Arbiter",
      bannerUrl: null,
      accentColor: "#4338ca",
      socialLinks: {
        website: "https://example.com/seed-arbiter",
        lichess: "https://lichess.org/@/seedarbiter",
      },
    },
  });

  // Create an ArbiterAlias the seeded arbiter has claimed, mirroring how
  // the alias system works for TRF-imported tournaments.
  if (ctx.newRootId) {
    await prisma.arbiterAlias.create({
      data: {
        ...(await rootId(ctx, "arbiterAlias")),
        normalizedName: "seed-arbiter",
        rawNames: ["Seed Arbiter", "IA Seed Arbiter"],
        userId,
        claimedAt: new Date(),
      },
    });
    return;
  }
  await prisma.arbiterAlias.upsert({
    where: { normalizedName: "seed-arbiter" },
    create: {
      normalizedName: "seed-arbiter",
      rawNames: ["Seed Arbiter", "IA Seed Arbiter"],
      userId,
      claimedAt: new Date(),
    },
    update: {
      userId,
      claimedAt: new Date(),
      rawNames: { set: ["Seed Arbiter", "IA Seed Arbiter"] },
    },
  });
}

/**
 * Populate a tournament with the journey-bundle field set: rules, fee,
 * privacy version, default profile visibility, schedule, prizes.
 *
 * Pass-through `tournamentId` after the Tournament has been created.
 */
export async function fillJourneyBundleTournament(
  prisma: PrismaClient,
  tournamentId: string,
  options: {
    entryFeeAmount?: number;
    rulesVersion?: string;
    rulesText?: string;
    addSchedule?: boolean;
    addPrizes?: boolean;
    rounds?: number;
  } = {},
): Promise<void> {
  await prisma.tournament.update({
    where: { id: tournamentId },
    data: {
      rulesText: options.rulesText ?? SAMPLE_RULES_TEXT,
      rulesVersion: options.rulesVersion ?? "v2026-04-01",
      privacyVersion: "1.0",
      profileVisibilityDefault: true,
      byeRequestCutoffHours: 24,
      disputeWindowMinutes: 60,
      entryFeeAmount: options.entryFeeAmount ?? 25,
      defaultFeeStatus: "UNPAID",
    },
  });

  if (options.addSchedule !== false) {
    const totalRounds = options.rounds ?? 7;
    // Spread rounds across two days starting tomorrow
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(10, 0, 0, 0);
    for (let r = 1; r <= totalRounds; r++) {
      const dayOffset = Math.floor((r - 1) / 4); // 4 rounds/day
      const slotInDay = (r - 1) % 4;
      const dt = new Date(start);
      dt.setDate(dt.getDate() + dayOffset);
      dt.setHours(10 + slotInDay * 3, 0, 0, 0);
      await prisma.roundSchedule.upsert({
        where: { tournamentId_roundNumber: { tournamentId, roundNumber: r } },
        create: { tournamentId, roundNumber: r, dateTime: dt },
        update: { dateTime: dt },
      });
    }
  }

  if (options.addPrizes !== false) {
    const prizes = [
      { place: 1, amount: 500 },
      { place: 2, amount: 300 },
      { place: 3, amount: 200 },
      { place: 4, amount: 100 },
      { place: 5, amount: 50 },
    ];
    for (const p of prizes) {
      await prisma.prizeConfig.upsert({
        where: { tournamentId_place: { tournamentId, place: p.place } },
        create: { tournamentId, place: p.place, amount: p.amount },
        update: { amount: p.amount },
      });
    }
  }
}

/**
 * Mark the listed players (by id) with full journey-bundle consents +
 * fee-paid + accepted-rules so their portals render without the
 * re-acceptance prompts.
 */
export async function markPlayersConsenting(
  prisma: PrismaClient,
  playerIds: string[],
  rulesVersion: string,
  options: { profileConsent?: "OPT_IN" | "NONE"; feeStatus?: "PAID" | "UNPAID" } = {},
): Promise<void> {
  await prisma.player.updateMany({
    where: { id: { in: playerIds } },
    data: {
      acceptedRulesVersion: rulesVersion,
      acceptedPrivacyVersion: "1.0",
      photoConsent: true,
      profileConsent: options.profileConsent ?? "OPT_IN",
      entryFeeStatus: options.feeStatus ?? "PAID",
      preferredLocale: "de",
    },
  });
}

/**
 * Seed a few highlights for the top players in a tournament so the portal
 * has something to display. Best-effort; uses the player's pairings to
 * fabricate plausible highlight payloads.
 */
export async function seedHighlightsForTopPlayers(
  prisma: PrismaClient,
  playerIds: string[],
  count: number = 7,
): Promise<void> {
  if (playerIds.length === 0) return;

  // ≥5 distinct types with DISPLAY-COMPLETE payloads so the landing
  // highlights reel renders every description fully. The reel reads:
  //  - slayers     → playerRating / opponentRating (numbers)
  //  - STREAK_3/5  → length (number)
  //  - PERFECT_HALF→ round (number)
  // Deterministic, index-based, no Math.random. dismissedAt/revokedAt stay
  // null (default) so the loader picks them up.
  const specs: Array<{
    type:
      | "GIANT_SLAYER"
      | "UPSET_GIANT_SLAYER"
      | "STREAK_3"
      | "STREAK_5"
      | "PERFECT_HALF"
      | "BOARD_HERO"
      | "CLUB_DERBY";
    payload: (ratingNational: number) => Prisma.InputJsonValue;
  }> = [
    {
      type: "GIANT_SLAYER",
      payload: (r) => ({
        ratingDelta: 180,
        opponentRating: r + 180,
        playerRating: r,
      }),
    },
    {
      type: "UPSET_GIANT_SLAYER",
      payload: (r) => ({
        ratingDelta: 320,
        opponentRating: r + 320,
        playerRating: r,
      }),
    },
    { type: "STREAK_3", payload: () => ({ length: 3 }) },
    { type: "STREAK_5", payload: () => ({ length: 5 }) },
    { type: "PERFECT_HALF", payload: () => ({ round: 4 }) },
    { type: "BOARD_HERO", payload: () => ({ roundNumber: 3 }) },
    { type: "CLUB_DERBY", payload: () => ({ sameClub: true }) },
  ];

  // Clamp the requested count into the 6–8 band the reel wants, but never
  // exceed the number of distinct specs.
  const n = Math.min(Math.max(count, 6), 8, specs.length);

  for (let i = 0; i < n; i++) {
    const playerId = playerIds[i % playerIds.length];
    const player = await prisma.player.findUnique({
      where: { id: playerId },
      select: { ratingNational: true },
    });
    if (!player) continue;
    const spec = specs[i];
    await prisma.highlight.create({
      data: {
        playerId,
        type: spec.type,
        payload: spec.payload(player.ratingNational),
      },
    });
  }
}

/**
 * Create a claimed PlayerProfile linked to the given User, with a couple of
 * achievement badges. Useful so /account/profile renders the Player tab
 * with content out-of-the-box.
 */
export async function seedClaimedPlayerProfile(
  prisma: PrismaClient,
  userId: string,
  profileKey: string,
  displayName: string,
  ctx: Pick<SeedWriteContext, "newRootId"> = CLI,
): Promise<string> {
  const create = {
    profileKey,
    claimedByUserId: userId,
    claimedAt: new Date(),
    consent: "OPT_IN" as const,
    displayName,
    bio: "Claimed via the seed script.",
    publicSlug: profileKey.replace(/[^a-z0-9]+/gi, "-").toLowerCase(),
  };
  // Offline: created with its recorded id, never an existing profile taken over.
  const profile = ctx.newRootId
    ? await prisma.playerProfile.create({
        data: { ...(await rootId(ctx, "playerProfile")), ...create },
      })
    : await prisma.playerProfile.upsert({
        where: { profileKey },
        create,
        update: {
          claimedByUserId: userId,
          claimedAt: new Date(),
          consent: "OPT_IN",
          displayName,
        },
      });

  // Wire a couple of badges so the profile wall isn't empty
  await prisma.achievementBadge.upsert({
    where: {
      profileId_type_payload: {
        profileId: profile.id,
        type: "IRON_PLAYER_10",
        payload: {},
      },
    },
    create: {
      profileId: profile.id,
      type: "IRON_PLAYER_10",
      payload: {},
    },
    update: {},
  });
  await prisma.achievementBadge.upsert({
    where: {
      profileId_type_payload: {
        profileId: profile.id,
        type: "PERFECT_SCORE",
        payload: { tournamentId: "seeded" },
      },
    },
    create: {
      profileId: profile.id,
      type: "PERFECT_SCORE",
      payload: { tournamentId: "seeded" },
    },
    update: {},
  });

  return profile.id;
}

/**
 * Seed an unclaimed PlayerProfile stub so /public/players/[key] renders
 * the claim CTA banner.
 */
export async function seedUnclaimedPlayerProfile(
  prisma: PrismaClient,
  profileKey: string,
  displayName: string,
  ctx: Pick<SeedWriteContext, "newRootId"> = CLI,
): Promise<void> {
  if (ctx.newRootId) {
    await prisma.playerProfile.create({
      data: {
        ...(await rootId(ctx, "playerProfile")),
        profileKey,
        consent: "OPT_IN",
        displayName,
        publicSlug: null,
      },
    });
    return;
  }
  await prisma.playerProfile.upsert({
    where: { profileKey },
    create: {
      profileKey,
      consent: "OPT_IN", // OPT_IN so it's visible; just unclaimed
      displayName,
      publicSlug: null,
    },
    update: {
      consent: "OPT_IN",
      displayName,
    },
  });
}

/**
 * Phase B/C: seed a passwordless PLAYER User to exercise the trainer-of-many-
 * kids pattern + the email-link login + /me dashboard. Returns the User row.
 *
 * Idempotent — re-running upserts.
 */
export async function seedPlayerUser(
  prisma: PrismaClient,
  opts: { email: string; name: string },
  ctx: Pick<SeedWriteContext, "newRootId"> = CLI,
): Promise<{ id: string; email: string }> {
  // First clean up any existing user with this email so role/passwordHash
  // changes propagate cleanly across re-seeds. Offline nothing is deleted:
  // the user is created with its recorded id (a clash fails the seed).
  if (!ctx.newRootId) await prisma.user.deleteMany({ where: { email: opts.email } });
  const user = await prisma.user.create({
    data: {
      ...(await rootId(ctx, "user")),
      email: opts.email,
      name: opts.name,
      role: "PLAYER",
      passwordHash: null, // Phase C: PLAYER Users authenticate via email-link only
    },
    select: { id: true, email: true },
  });
  return user;
}

/**
 * Phase B: link existing Player rows to a PLAYER User (the registrant). Used
 * by the seed to populate /me with realistic per-tournament cards. Walk-in
 * Players (no email) are skipped — they stay unlinked until they claim.
 */
export async function linkPlayersToUser(
  prisma: PrismaClient,
  userId: string,
  playerIds: string[]
): Promise<number> {
  const result = await prisma.player.updateMany({
    where: { id: { in: playerIds } },
    data: { userId },
  });
  return result.count;
}

/**
 * Print a final banner summarising test accounts + URLs the user should hit
 * to exercise the journey-bundle features.
 */
export function printTestAccountBanner(opts: {
  baseUrl: string;
  showcaseSlug: string;
  arbiterSlug: string;
  claimedProfileKey: string;
  unclaimedProfileKey: string;
  samplePlayerEmails: string[];
  trainerEmail?: string;
}): void {
  const line = "═".repeat(72);
  const out: string[] = [
    "",
    line,
    "                          TEST ACCOUNTS & URLS",
    line,
    "",
    "─── Sign in ────────────────────────────────────────────────────────────",
    "  ADMIN    (password admin123) :  seed-admin@test.com",
    "  ARBITER  (password admin123) :  seed-arbiter@test.com",
    opts.trainerEmail
      ? `  PLAYER   (passwordless)      :  ${opts.trainerEmail}`
      : "  PLAYER   (passwordless)      :  any registered player email",
    "",
    "  PLAYER login is passwordless — Phase C of the journey bundle.",
    "  /login → 'Magic link' tab → enter email → click console URL → /me",
    "",
    "─── Phase B/C dashboard for registered players ─────────────────────────",
    `  ${opts.baseUrl}/me`,
    "    Lists every tournament the User has Player rows in. Multi-player",
    "    layout when the email represents multiple kids/students.",
    "",
    "─── Arbiter public profile (claimed) ───────────────────────────────────",
    `  ${opts.baseUrl}/public/arbiters/${opts.arbiterSlug}`,
    "",
    "─── Player public profiles (claimed + unclaimed stub) ──────────────────",
    `  CLAIMED  : ${opts.baseUrl}/public/players/${opts.claimedProfileKey}`,
    `  UNCLAIMED: ${opts.baseUrl}/public/players/${opts.unclaimedProfileKey}`,
    "",
    "─── Player magic-link portal (use these emails — no password needed) ───",
    "  Tournament showcase:",
    `    ${opts.baseUrl}/public/tournaments/${opts.showcaseSlug}/portal`,
    "  Sample player emails:",
    ...opts.samplePlayerEmails.slice(0, 5).map((e) => `    - ${e}`),
    `    (… and ${Math.max(0, opts.samplePlayerEmails.length - 5)} more — see PLAYER_POOL)`,
    "",
    "─── Skip the SMTP round-trip ───────────────────────────────────────────",
    "  Tournament-portal magic link (per-event):",
    "    npm run dev:magic-link -- maximilian.fischer@example.com",
    `    npm run dev:magic-link -- anna@example.com ${opts.showcaseSlug}`,
    "  Cross-tournament USER_AUTH login (passwordless PLAYER, Phase C):",
    "    Submit /login Magic-link tab; the URL appears in the dev-server log",
    "    when SMTP is unset, or use `npx tsx scripts/dev-magic-link.ts` style.",
    "",
    "─── Account settings (profile claim management + split) ────────────────",
    `  ${opts.baseUrl}/account/profile`,
    "    → after logging in as seed-arbiter, the Player tab shows the claimed",
    "      profile (export + erasure + Split-off available).",
    "    → split-off button: graduate one of your linked players into their",
    "      own User account. Player rows + claim transfer; new User receives",
    "      a passwordless USER_AUTH sign-in link.",
    "",
    "─── Profile claim flow ─────────────────────────────────────────────────",
    `  ${opts.baseUrl}/public/profile/claim`,
    "    Email mode  : try profileKey + matching FIDE-ID + birth year",
    "    Code mode   : 6-digit code printed on a walk-in slip",
    "",
    "─── Walk-in slips for emailless players (admin endpoint) ───────────────",
    `  POST ${opts.baseUrl}/api/tournaments/<id>/walkin-slips`,
    "",
    "─── Email preferences (one-click unsubscribe) ──────────────────────────",
    `  ${opts.baseUrl}/public/email-preferences?token=<signed>`,
    "    → tokens are emitted in the footer of every transactional email",
    "      sent by the journey-bundle notify modules.",
    "",
    line,
    "",
  ];
  console.log(out.join("\n"));
}
