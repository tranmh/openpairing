/**
 * Direct-DB helpers for e2e setup. Used by the test fixture to bypass
 * registration-side security policies that would otherwise force the test
 * user into a role (PLAYER) that can't drive the API surface under test.
 *
 * Keep this file thin — it's a back-door for tests, not a public API.
 *
 * We talk to Postgres via `pg` (the underlying driver Prisma uses) instead
 * of the Prisma client, because the e2e harness runs under Playwright in
 * an ESM-strict context and the generated Prisma client is currently CJS,
 * which produces "exports is not defined in ES module scope" at import.
 */
import { Client } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";

function readDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  // Playwright doesn't auto-load .env — fall back to parsing the file
  // ourselves so e2e specs work regardless of the harness's env loading.
  try {
    const envText = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envText.split("\n")) {
      const m = line.match(/^DATABASE_URL=(.*)$/);
      if (m) return m[1].replace(/^"|"$/g, "");
    }
  } catch {
    // ignore — fallthrough to error in caller
  }
  return null;
}

/**
 * Wrapper that opens a connection, runs the callback, and always closes the
 * connection. Newer helpers prefer this; the older helpers below kept their
 * inline `Client` boilerplate to avoid churn during the player/admin merge —
 * either form is fine.
 */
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
 * Promote a freshly-registered self-service user to ARBITER. Self-
 * registration sets role=PLAYER for security (commit 3231d46), but most
 * e2e specs assert behaviour that requires the user to own and mutate
 * tournaments — which requires ARBITER.
 */
export async function promoteToArbiter(email: string): Promise<void> {
  await setUserRoleDirect(email, "ARBITER");
}

/**
 * Promote a freshly-registered self-service user to ADMIN. Used by the
 * admin-base fixture so admin specs can drive `/api/admin/*` and the
 * `/admin` dashboard.
 */
export async function promoteToAdmin(email: string): Promise<void> {
  await setUserRoleDirect(email, "ADMIN");
}

/**
 * Mark a user as `isSystemAdmin`. The bootstrap admin
 * (admin@openpairing2.local) has this flag in production. Several admin
 * endpoints treat it specially (no demote, no delete, no role change),
 * and we need to exercise those branches in tests.
 */
export async function markSystemAdmin(email: string): Promise<void> {
  await withClient((c) =>
    c.query(
      `UPDATE "User" SET role = 'ADMIN', "isSystemAdmin" = true WHERE email = $1`,
      [email],
    ),
  );
}

/**
 * Set a user's role directly in the DB. Used by PLAYER (read-only) /
 * ADMIN role-matrix specs that need to assert read-only or override
 * behaviour. The schema has five roles: ADMIN, ARBITER, PLAYER,
 * SUPER_ADMIN, VIEWER.
 */
export async function setUserRoleDirect(
  email: string,
  role: "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN" | "VIEWER",
): Promise<void> {
  const url = readDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not set; cannot set user role");
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `UPDATE "User" SET role = $2 WHERE email = $1`,
      [email, role],
    );
  } finally {
    await client.end();
  }
}

/**
 * Look up a User row by email. Used by collaboration specs to grab the
 * second arbiter's userId without exposing a privileged "user search" API.
 */
export async function getUserIdByEmail(email: string): Promise<string | null> {
  const url = readDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not set; cannot query test users");
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const res = await client.query<{ id: string }>(
      `SELECT id FROM "User" WHERE email = $1`,
      [email],
    );
    return res.rows[0]?.id ?? null;
  } finally {
    await client.end();
  }
}

/**
 * Read the audit trail for a tournament. Used by audit specs to assert
 * the right TournamentAuditEvent rows landed.
 */
export async function getAuditEvents(
  tournamentId: string,
  type?: string,
): Promise<
  Array<{
    id: string;
    type: string;
    actorKind: string;
    actorUserId: string | null;
    actorLabel: string | null;
    entityType: string | null;
    entityId: string | null;
    severity: string;
    createdAt: Date;
  }>
> {
  const url = readDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not set; cannot query audit events");
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const params: unknown[] = [tournamentId];
    let sql = `SELECT id, type::text AS type, "actorKind"::text AS "actorKind",
                      "actorUserId", "actorLabel",
                      "entityType", "entityId",
                      severity::text AS severity, "createdAt"
               FROM "TournamentAuditEvent"
               WHERE "tournamentId" = $1`;
    if (type) {
      params.push(type);
      sql += ` AND type::text = $2`;
    }
    sql += ` ORDER BY "createdAt" ASC`;
    const res = await client.query(sql, params);
    return res.rows as Array<{
      id: string;
      type: string;
      actorKind: string;
      actorUserId: string | null;
      actorLabel: string | null;
      entityType: string | null;
      entityId: string | null;
      severity: string;
      createdAt: Date;
    }>;
  } finally {
    await client.end();
  }
}

/**
 * Reset a user's role (e.g., to clean up after a test that promoted
 * the user to ADMIN).
 */
export async function setUserRole(
  email: string,
  role: "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN" | "VIEWER",
): Promise<void> {
  const url = readDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not set; cannot update test user");
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `UPDATE "User" SET role = $2 WHERE email = $1`,
      [email, role],
    );
  } finally {
    await client.end();
  }
}

/**
 * Hard-delete a user the test created (and any tournaments they own,
 * cascading to rounds/pairings/players via FK CASCADE in schema.prisma).
 * Tests should clean up after themselves so a long suite run doesn't leak
 * fixtures into the dev DB.
 */
export async function deleteUserCascade(email: string): Promise<void> {
  await withClient(async (c) => {
    const userRes = await c.query<{ id: string }>(
      `SELECT id FROM "User" WHERE email = $1`,
      [email],
    );
    const userId = userRes.rows[0]?.id;
    if (!userId) return;
    // TeamPairing → Team is ON DELETE RESTRICT, so a team tournament with
    // generated rounds can't be removed by the Tournament cascade alone;
    // drop its rounds (cascading to TeamPairing/BoardPairing) first.
    await c.query(
      `DELETE FROM "Round" WHERE "tournamentId" IN (SELECT id FROM "Tournament" WHERE "createdById" = $1)`,
      [userId],
    );
    // Delete tournaments first (cascades take care of children).
    await c.query(`DELETE FROM "Tournament" WHERE "createdById" = $1`, [userId]);
    await c.query(`DELETE FROM "User" WHERE id = $1`, [userId]);
  });
}

/**
 * Create an admin user directly in the DB (bcrypt-hashed password, role=ADMIN).
 * Used by the admin fixture to bypass `/api/auth/register` — the public route
 * is rate-limited per IP and a long admin spec run can blow through the
 * window, producing flaky 429s. Direct insertion is faster, deterministic,
 * and equivalent for our purposes (we still log in via NextAuth Credentials).
 */
export async function createAdminUserDirectly(opts: {
  email: string;
  name: string;
  password: string;
}): Promise<void> {
  await createUserDirectly({ ...opts, role: "ADMIN" });
}

/**
 * Create a user with an arbitrary role directly in the DB.
 *
 * Used by the role-coverage e2e suite to seed users for roles that the
 * public signup flow cannot grant (ADMIN, SUPER_ADMIN, VIEWER). Equivalent
 * to going through `/api/auth/register` + a follow-up role update, but
 * faster and not subject to the per-IP rate limit on /register.
 *
 * The password is bcrypt-hashed (cost 10) so NextAuth Credentials login
 * works exactly like a real registration.
 */
export async function createUserDirectly(opts: {
  email: string;
  name: string;
  password: string;
  role: "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN" | "VIEWER";
}): Promise<void> {
  const bcrypt = await import("bcryptjs");
  const passwordHash = await bcrypt.default.hash(opts.password, 10);
  await withClient((c) =>
    c.query(
      `INSERT INTO "User" (id, email, name, "passwordHash", role, "createdAt", "updatedAt")
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4::"UserRole", NOW(), NOW())`,
      [opts.email, opts.name, passwordHash, opts.role],
    ),
  );
}

/**
 * Count the password-reset tokens currently outstanding for a given
 * email. Used to assert that the public `/api/auth/forgot-password`
 * endpoint silently no-ops for ADMIN/SUPER_ADMIN/unknown emails while
 * still creating a token for PLAYER and ARBITER.
 */
export async function countPasswordResetTokensForEmail(
  email: string,
): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "PasswordResetToken" WHERE email = $1`,
      [email.toLowerCase().trim()],
    );
    return Number(res.rows[0]?.count ?? 0);
  });
}

/**
 * Look up a user's role by email. Used by signup tests to confirm the
 * `/api/auth/register` route persisted the role we asked for (vs. silently
 * downgrading to PLAYER).
 */
export async function getUserRoleByEmail(
  email: string,
): Promise<string | null> {
  return withClient(async (c) => {
    const r = await c.query<{ role: string }>(
      `SELECT role::text AS role FROM "User" WHERE email = $1`,
      [email.toLowerCase().trim()],
    );
    return r.rows[0]?.role ?? null;
  });
}

/**
 * Link a Player row to a User (acts-as relationship). Used by the
 * multi-profile spec to seed a PLAYER with two Player rows so we can
 * assert the `/me` dashboard surfaces both with "manage / split-off"
 * affordances.
 */
export async function linkPlayerToUser(
  playerId: string,
  userId: string,
): Promise<void> {
  await withClient((c) =>
    c.query(`UPDATE "Player" SET "userId" = $1 WHERE id = $2`, [userId, playerId]),
  );
}

/**
 * Insert a tournament directly into the DB owned by the given user.
 * Used by tests that need to set up cross-owner scenarios without going
 * through a second user's session (e.g. proving the "cannot delete user
 * with tournaments" FK guard fires). Skips business-logic validation —
 * caller is responsible for picking sane values.
 */
export async function insertTournamentForUser(opts: {
  ownerId: string;
  name?: string;
  slug?: string;
}): Promise<{ id: string }> {
  return withClient(async (c) => {
    const name = opts.name ?? `Test Tournament ${Date.now()}`;
    const slug = opts.slug ?? `test-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const res = await c.query<{ id: string }>(
      `INSERT INTO "Tournament"
          (id, name, "publicSlug", type, status, rounds, "createdById", "updatedAt")
       VALUES (gen_random_uuid()::text,
               $1, $2, 'SWISS', 'SETUP', 5, $3, NOW())
       RETURNING id`,
      [name, slug, opts.ownerId],
    );
    return { id: res.rows[0].id };
  });
}

/**
 * Rewrite only `Tournament.type`, leaving its stage alone — the "Saturday
 * state" (docs/plans/arbiter-flexibility.md, final review): what a type
 * conversion left behind before it learned to sync the implicit stage, and
 * what a restore of a backup taken in that state brings back.
 */
export async function setTournamentTypeDirect(tournamentId: string, type: string): Promise<void> {
  await withClient((c) =>
    c.query(`UPDATE "Tournament" SET type = $2::"TournamentType" WHERE id = $1`, [tournamentId, type]),
  );
}

/**
 * Store a team option the settings now refuse (altbach-day FINDING-17 / 18):
 * a KNOCKOUT_TEAM with double elimination, an RR_TEAM in the Scheveningen /
 * simultaneous mode — the state a tournament created before the refusal (or
 * restored from its backup) is in.
 */
export async function setTeamOptionDirect(
  tournamentId: string,
  option: { koBracketFormat: "DOUBLE_ELIMINATION" } | { rrMode: "scheveningen" | "simultaneous" },
): Promise<void> {
  await withClient((c) =>
    "koBracketFormat" in option
      ? c.query(`UPDATE "Tournament" SET "koBracketFormat" = $2::"KoBracketFormat" WHERE id = $1`, [tournamentId, option.koBracketFormat])
      : c.query(`UPDATE "Tournament" SET "rrMode" = $2 WHERE id = $1`, [tournamentId, option.rrMode]),
  );
}

/**
 * Read an AppSetting value directly (null when the key is unset). Used by the
 * DWZ-source-toggle spec to snapshot the instance-wide override before the
 * test mutates it, so it can be restored afterward.
 */
export async function getAppSettingDirect(key: string): Promise<string | null> {
  return withClient(async (c) => {
    const res = await c.query<{ value: string }>(
      `SELECT value FROM "AppSetting" WHERE key = $1`,
      [key],
    );
    return res.rows[0]?.value ?? null;
  });
}

/**
 * Restore an AppSetting to a prior snapshot: delete the row when `value` is
 * null (reverting to the env default), otherwise upsert it. Keeps the shared
 * dev DB clean after a spec flips an instance-wide toggle.
 */
export async function restoreAppSettingDirect(
  key: string,
  value: string | null,
): Promise<void> {
  await withClient(async (c) => {
    if (value === null) {
      await c.query(`DELETE FROM "AppSetting" WHERE key = $1`, [key]);
      return;
    }
    await c.query(
      `INSERT INTO "AppSetting" (key, value, "updatedAt")
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = NOW()`,
      [key, value],
    );
  });
}

/**
 * Latest AdminAuditEvent of a given type (or null). Used to assert that the
 * DWZ-source toggle wrote a SYSTEM_SETTING_CHANGED audit row.
 */
export async function getLatestAdminAuditEvent(
  type: string,
  /** Narrow to rows whose JSON payload has this `tokenId` (parallel workers write the same type). */
  opts: { tokenId?: string } = {},
): Promise<{
  actorEmail: string;
  payload: Record<string, unknown>;
} | null> {
  return withClient(async (c) => {
    const params: string[] = [type];
    let filter = "";
    if (opts.tokenId) {
      params.push(opts.tokenId);
      filter = ` AND payload->>'tokenId' = $2`;
    }
    const res = await c.query<{ actorEmail: string; payload: Record<string, unknown> }>(
      `SELECT "actorEmail", payload FROM "AdminAuditEvent"
       WHERE type::text = $1${filter} ORDER BY "createdAt" DESC LIMIT 1`,
      params,
    );
    return res.rows[0] ?? null;
  });
}

/**
 * Count users by role. Several admin guard rails depend on the count of
 * remaining ADMINs (e.g., "cannot demote last admin"); tests use this to
 * understand the test-DB's pre-existing ADMIN population before asserting.
 */
export async function countUsersByRole(role: string): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "User" WHERE role = $1`,
      [role],
    );
    return Number(res.rows[0]?.count ?? 0);
  });
}

/**
 * Force an API token to be expired (expiresAt one minute in the past).
 * Lets the api-tokens specs assert the 401 path without waiting a day.
 */
export async function expireApiTokenDirect(tokenId: string): Promise<void> {
  await withClient((c) =>
    c.query(
      `UPDATE "ApiToken" SET "expiresAt" = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [tokenId],
    ),
  );
}

/**
 * Set or clear User.mustChangePassword. A flagged user's API tokens must stop
 * working (verifyApiToken refuses them) just like their browser session is
 * redirected to /account/change-password.
 */
export async function setMustChangePasswordDirect(
  email: string,
  value: boolean,
): Promise<void> {
  await withClient((c) =>
    c.query(`UPDATE "User" SET "mustChangePassword" = $2 WHERE email = $1`, [email, value]),
  );
}

/**
 * Insert a JobRun with the given output and return its id.
 *
 * The real job triggers (DB backup, DWZ/FIDE sync) depend on external
 * services and produce a few lines at best in an e2e environment, so a run
 * whose output is long enough to scroll inside its `<pre>` — or a run in a
 * given state (RUNNING, a FAILED manual run) at a given time — cannot be
 * produced through the app. `startedAt` defaults to far in the future so
 * the run is the first row of /admin/jobs (ordered by startedAt desc). A
 * RUNNING run has no `finishedAt`; the others finish 5 s after the start.
 */
export async function insertJobRunDirect(opts: {
  kind: string;
  output: string;
  status?: "SUCCESS" | "FAILED" | "RUNNING";
  trigger?: "MANUAL" | "CRON";
  startedAt?: Date;
}): Promise<string> {
  const startedAt = opts.startedAt ?? new Date("2099-01-01T12:00:00Z");
  const status = opts.status ?? "SUCCESS";
  const finishedAt = status === "RUNNING" ? null : new Date(startedAt.getTime() + 5_000);
  return withClient(async (c) => {
    const res = await c.query<{ id: string }>(
      `INSERT INTO "JobRun" (id, kind, trigger, status, "startedAt", "finishedAt", output)
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [opts.kind, opts.trigger ?? "MANUAL", status, startedAt, finishedAt, opts.output],
    );
    return res.rows[0].id;
  });
}

/** Delete a JobRun inserted by {@link insertJobRunDirect}. */
export async function deleteJobRunDirect(id: string): Promise<void> {
  await withClient((c) => c.query(`DELETE FROM "JobRun" WHERE id = $1`, [id]));
}

/** Phase 3c: an offline installation's statistics row (or null). */
export async function getOfflineInstallationDirect(
  id: string,
): Promise<{ helloCount: number; syncCount: number; appVersion: string; os: string; locale: string | null; lastSyncUserId: string | null } | null> {
  return withClient(async (c) => {
    const res = await c.query(
      `SELECT "helloCount", "syncCount", "appVersion", "os", "locale", "lastSyncUserId" FROM "OfflineInstallation" WHERE id = $1`,
      [id],
    );
    return res.rows[0] ?? null;
  });
}

/** Phase 3c: the sum of one kind's daily counts for a version (all days, all systems). */
export async function offlineStatCountDirect(kind: string, appVersion: string, os?: string): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ n: string | null }>(
      `SELECT SUM(count)::text AS n FROM "OfflineStatDaily" WHERE kind = $1 AND "appVersion" = $2 AND ($3::text IS NULL OR os = $3)`,
      [kind, appVersion, os ?? null],
    );
    return Number(res.rows[0]?.n ?? 0);
  });
}

/** Phase 3c: the installations that said hello at or after `since` (the binary hello spec). */
export async function offlineHellosSinceDirect(since: Date): Promise<{ id: string; helloCount: number; lastSeenAt: Date; appVersion: string; os: string }[]> {
  return withClient(async (c) => {
    const res = await c.query(
      `SELECT id, "helloCount", "lastSeenAt", "appVersion", os FROM "OfflineInstallation" WHERE "lastHelloAt" >= ($1::timestamptz AT TIME ZONE 'UTC') ORDER BY "lastSeenAt"`,
      // The column is a UTC "timestamp without time zone" (Prisma's convention): compare in UTC,
      // not as node-postgres's local-time rendering of a Date (which the column type would truncate).
      [since.toISOString()],
    );
    return res.rows;
  });
}

/**
 * Team leagues, Phase 5: give the open invitation of `email` a known token
 * (its sha256 stored, as the server stores it). The invitation mail goes to
 * the console transport in e2e, so the spec cannot read the real link.
 */
export async function setLeagueInviteTokenDirect(email: string, token: string): Promise<void> {
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256").update(token).digest("hex");
  const res = await withClient((c) =>
    c.query(`UPDATE "LeagueInvite" SET "tokenHash" = $1 WHERE email = $2 AND "acceptedAt" IS NULL AND "revokedAt" IS NULL`, [hash, email.toLowerCase()]),
  );
  if (res.rowCount !== 1) throw new Error(`expected one open invitation for ${email}, found ${res.rowCount}`);
}

/**
 * Final review M2: a password reset token of `email` with a known raw value
 * (its sha256 stored, as the server stores it; the reset mail goes to the
 * console transport in e2e). The spec then resets through the real route,
 * which confirms the address (`User.addressConfirmedAt`).
 */
export async function insertPasswordResetTokenDirect(email: string, token: string): Promise<void> {
  const { createHash, randomUUID } = await import("node:crypto");
  const hash = createHash("sha256").update(token).digest("hex");
  await withClient((c) =>
    c.query(
      `INSERT INTO "PasswordResetToken" (id, email, "tokenHash", "expiresAt") VALUES ($1, $2, $3, NOW() AT TIME ZONE 'UTC' + INTERVAL '1 hour')`,
      [randomUUID(), email.toLowerCase(), hash],
    ),
  );
}

/** docs/plans/offline-arbiter-activity.md: one account's activity rows of the offline app, oldest first. */
export async function offlineActivityRowsDirect(userId: string): Promise<
  { kind: string; outcome: string; status: number; code: string | null; source: string; installationId: string | null; device: string | null; targetType: string | null; targetId: string | null; targetName: string | null }[]
> {
  return withClient(async (c) => {
    const res = await c.query(
      `SELECT kind, outcome, status, code, source, "installationId", device, "targetType", "targetId", "targetName" FROM "OfflineActivity" WHERE "userId" = $1 ORDER BY at, id`,
      [userId],
    );
    return res.rows;
  });
}

/** docs/plans/offline-arbiter-activity.md: one account's per-day count of `kind` (the status polls), summed over the days. */
export async function offlineUserStatCountDirect(userId: string, kind: string): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ n: string | null }>(`SELECT SUM(count)::text AS n FROM "OfflineUserStatDaily" WHERE "userId" = $1 AND kind = $2`, [userId, kind]);
    return Number(res.rows[0]?.n ?? 0);
  });
}

/**
 * League WTO port, phase 3: how many times a rate-limited mail of `key` was
 * sent in its window (the `RateLimitEntry` row; e2e mail goes to the console
 * transport, so the spec cannot read the mail itself). 0 = none.
 */
export async function rateLimitCountDirect(key: string): Promise<number> {
  const res = await withClient((c) => c.query<{ count: number }>(`SELECT count FROM "RateLimitEntry" WHERE key = $1`, [key]));
  return res.rows[0]?.count ?? 0;
}
