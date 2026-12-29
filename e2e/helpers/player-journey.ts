/**
 * Helpers for the full player-journey suite.
 *
 * Builds on `e2e/fixtures/base.ts` driver + portalDriver. The helpers here
 * compose existing primitives — they don't introduce a parallel harness.
 */
import { Client } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";
import type { TournamentDriver } from "../drivers/tournament-driver";
import type { PortalDriver } from "../drivers/portal-driver";
import { TournamentBuilder } from "../data/tournament-builder";
import { uniqueSlug, uniqueEmail, uniqueId } from "./unique-id";

function readDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const envText = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envText.split("\n")) {
      const m = line.match(/^DATABASE_URL=(.*)$/);
      if (m) return m[1].replace(/^"|"$/g, "");
    }
  } catch {
    // ignore
  }
  return null;
}

async function withClient<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const url = readDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Drop the User and any Player rows linked to this email so a test can
 * register cleanly in isolation. This matters because Users are global
 * across tournaments.
 */
export async function deleteUserByEmail(email: string): Promise<void> {
  await withClient(async (c) => {
    await c.query(`DELETE FROM "User" WHERE email = $1`, [email.toLowerCase().trim()]);
  });
}

/** Set a player's `claimCode` directly (simulates an arbiter generating a walkin slip). */
export async function setPlayerClaimCode(
  playerId: string,
  claimCode: string,
): Promise<void> {
  await withClient(async (c) => {
    await c.query(
      `UPDATE "Player" SET "claimCode" = $1 WHERE id = $2`,
      [claimCode, playerId],
    );
  });
}

/**
 * Read a player back from the DB (raw — bypasses any consent filtering).
 * Used to assert split-player side effects.
 */
export async function readPlayerRaw(playerId: string): Promise<{
  id: string;
  email: string | null;
  userId: string | null;
  fideId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  nationalId: string | null;
  claimCode: string | null;
} | null> {
  return withClient(async (c) => {
    const r = await c.query(
      `SELECT id, email, "userId", "fideId", pkz, "dwzIndex", "nationalId", "claimCode"
       FROM "Player" WHERE id = $1`,
      [playerId],
    );
    return (r.rows[0] ?? null) as {
      id: string;
      email: string | null;
      userId: string | null;
      fideId: string | null;
      pkz: string | null;
      dwzIndex: number | null;
      nationalId: string | null;
      claimCode: string | null;
    } | null;
  });
}

/**
 * Clear all rate-limit entries for a scope prefix. The by-code claim path
 * limits 10/hour per IP, but every e2e test uses the loopback IP — the
 * bucket fills within a handful of tests. Truncating between tests keeps
 * each test independent.
 */
export async function resetRateLimitsByPrefix(prefix: string): Promise<void> {
  await withClient(async (c) => {
    await c.query(`DELETE FROM "RateLimitEntry" WHERE key LIKE $1`, [`${prefix}%`]);
  });
}

/** Read PlayerProfile by profileKey (raw). */
export async function readProfileRaw(profileKey: string): Promise<{
  id: string;
  profileKey: string;
  claimedByUserId: string | null;
  consent: string;
} | null> {
  return withClient(async (c) => {
    const r = await c.query(
      `SELECT id, "profileKey", "claimedByUserId", consent
       FROM "PlayerProfile" WHERE "profileKey" = $1`,
      [profileKey],
    );
    return (r.rows[0] ?? null) as {
      id: string;
      profileKey: string;
      claimedByUserId: string | null;
      consent: string;
    } | null;
  });
}

/** Count Users with this email (asserts the new-User-on-409 leak fix). */
/**
 * The achievement badges of a profile, read raw (docs/plans/player-journey-bundle.md,
 * D2). The badge writer runs fire-and-forget after a tournament completes or
 * a profile is claimed, so callers poll this.
 */
export async function readBadgesRaw(
  profileKey: string,
): Promise<Array<{ id: string; type: string; payload: Record<string, unknown> }>> {
  return withClient(async (c) => {
    const r = await c.query(
      `SELECT b.id, b.type, b.payload
       FROM "AchievementBadge" b JOIN "PlayerProfile" p ON p.id = b."profileId"
       WHERE p."profileKey" = $1 ORDER BY b.type`,
      [profileKey],
    );
    return r.rows as Array<{ id: string; type: string; payload: Record<string, unknown> }>;
  });
}

export async function countUsersWithEmail(email: string): Promise<number> {
  return withClient(async (c) => {
    const r = await c.query(
      `SELECT COUNT(*)::int AS n FROM "User" WHERE email = $1`,
      [email.toLowerCase().trim()],
    );
    return (r.rows[0] as { n: number }).n;
  });
}

/** Set a user's role (test-only — bypasses the registration security policy). */
export async function setUserRole(
  email: string,
  role: "PLAYER" | "ARBITER" | "ADMIN",
): Promise<void> {
  await withClient(async (c) => {
    await c.query(
      `UPDATE "User" SET role = $1 WHERE email = $2`,
      [role, email.toLowerCase().trim()],
    );
  });
}

/**
 * Create a tournament + register a player + approve them in one step.
 * Returns { tournament, player, slug, email } so a test can immediately
 * exercise downstream steps (check-in, claim, split).
 */
export async function createApprovedPlayer(
  driver: TournamentDriver,
  portal: PortalDriver,
  opts: {
    type?: "SWISS" | "ROUND_ROBIN" | "WAM" | "KNOCKOUT" | "SWISS_TEAM" | "RR_TEAM";
    name?: string;
    email?: string;
    fideId?: string;
    pkz?: string;
    dwzIndex?: number;
    relationship?: "SELF" | "PARENT" | "COACH" | "OTHER";
    registrantName?: string;
    /** Set checkInEnabled=true on the tournament so the portal can check in. */
    withCheckIn?: boolean;
  } = {},
): Promise<{
  tournament: { id: string; publicSlug?: string };
  slug: string;
  email: string;
  registrationId: string;
  playerId: string;
}> {
  const slug = uniqueSlug("pj");
  const email = opts.email ?? uniqueEmail("pj");
  const builder = new TournamentBuilder().withPublicSlug(slug).withRegistration(true);
  if (opts.withCheckIn) builder.withCheckIn();
  switch (opts.type ?? "SWISS") {
    case "SWISS": builder.swiss().withRounds(3); break;
    case "ROUND_ROBIN": builder.roundRobin().withRounds(5); break;
    case "WAM": builder.swiss().withRounds(3); /* WAM uses SWISS engine; flag below */ break;
    case "KNOCKOUT": builder.knockout(); break;
    case "SWISS_TEAM": builder.swissTeam(4).withRounds(3); break;
    case "RR_TEAM": builder.rrTeam(4).withRounds(3); break;
  }
  const config = builder.build();
  if (opts.type === "WAM") config.type = "WAM";
  const tournament = await driver.createTournament(config);

  await portal.authenticateAsPlayer(slug, email, tournament.id);

  const reg = await portal.submitRegistration(slug, {
    name: opts.name ?? `PJ Player ${uniqueId().slice(0, 6)}`,
    ratingNational: 1500,
    ratingInternational: 1500,
    fideId: opts.fideId,
    pkz: opts.pkz,
    dwzIndex: opts.dwzIndex,
    registrantRelationship: opts.relationship,
    registrantName: opts.registrantName,
  });

  const approval = await driver.approveRegistration(tournament.id, reg.id);
  return {
    tournament: { id: tournament.id, publicSlug: tournament.publicSlug as string | undefined },
    slug,
    email,
    registrationId: reg.id,
    playerId: approval.playerId,
  };
}
