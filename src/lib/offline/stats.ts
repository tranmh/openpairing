/**
 * Statistics of the offline app on the hosted server (docs/plans/offline-
 * single-binary.md, Phase 3c): how many installations exist, how often they
 * talk to this server, which versions are out there, how often each version
 * is downloaded.
 *
 * Three sources, one store:
 * - the daily hello of an installation (`POST /api/offline/hello`, public):
 *   counted at most once per installation and UTC day;
 * - every sync call of a binary (its `x-openpairing-*` headers, sent since
 *   Phase 3b): `recordSync`, called by the sync routes' wrapper `tracked`
 *   (./activity.ts) after the operation succeeded — it never fails the
 *   operation; the same wrapper keeps the per-account activity log
 *   (docs/plans/offline-arbiter-activity.md);
 * - the `/download` page's buttons (`GET /download/file/<name>`).
 *
 * What is stored: the installation's random number, app version, operating
 * system, locale, first / last contact, counts, and (an authenticated sync
 * call only) the account that synced last. Per account, every sync contact
 * (operation, outcome, target, device, installation, version, system) is
 * kept by the activity log of ./activity.ts (24 months, deleted with the
 * account; read by ./activity-read.ts). No IP address, no user agent: the
 * per-IP limits below key on an HMAC of the address with a per-process random
 * secret and the day, never on the address.
 *
 * Gated by the runtime setting `offline.statsEnabled` (default on). Hosted
 * profile only: the routes answer 404 in the offline profile and `tracked`
 * records nothing there.
 */
import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { locales } from "@/i18n/config";
import { isInstallationId } from "./installation";
import { APP_VERSION_RE } from "./downloads/manifest";

/** The kinds of daily counts. */
export const STAT_KINDS = [
  "hello",
  "checkout",
  "push",
  "checkin",
  "release",
  "status",
  "payload",
  "upload",
  "ratingListDownload",
  "download",
] as const;
export type StatKind = (typeof STAT_KINDS)[number];
/** The sync operations (every kind but the hello and the download counter). */
export type SyncStatKind = Exclude<StatKind, "hello" | "download">;

export const HELLO_OS = ["win-x64", "linux-x64"] as const;
/** The operating systems a sync call may name (3a's `syncClientSchema`). */
const SYNC_OS = ["win-x64", "linux-x64", "other"] as const;

/** The largest hello body accepted (the real one is about 150 bytes). */
export const HELLO_MAX_BYTES = 1024;
/** Hellos per address and 10 minutes (a whole venue behind one NAT stays far below). */
export const HELLO_RATE_LIMIT = { max: 30, windowMs: 10 * 60_000 } as const;
/** New installations per address and UTC day; more are answered but not stored. */
export const NEW_INSTALLATIONS_PER_IP_PER_DAY = 20;
/** Installations not seen for this long are pruned by the nightly job. */
export const INSTALLATION_RETENTION_MONTHS = 24;

export const helloBodySchema = z
  .object({
    installationId: z.string().refine(isInstallationId),
    appVersion: z.string().regex(APP_VERSION_RE),
    os: z.enum(HELLO_OS),
    locale: z.enum(locales),
  })
  .strict();
export type HelloBody = z.infer<typeof helloBodySchema>;

type Client = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

/** The UTC day of `now` as `YYYY-MM-DD` (the `date` column's text form). */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** +1 on one daily count; atomic (one statement, `ON CONFLICT … DO UPDATE`), correct under concurrency. */
export async function incrementDaily(client: Client, row: { now: Date; kind: StatKind; appVersion: string; os: string }): Promise<void> {
  const day = utcDay(row.now);
  await client.$executeRaw`
    INSERT INTO "OfflineStatDaily" ("day", "kind", "appVersion", "os", "count")
    VALUES (${day}::date, ${row.kind}, ${row.appVersion}, ${row.os}, 1)
    ON CONFLICT ("day", "kind", "appVersion", "os") DO UPDATE SET "count" = "OfflineStatDaily"."count" + 1`;
}

/**
 * Store a hello: the installation is created or updated in one statement;
 * the hello counts (installation's `helloCount`, the day's "hello") only
 * when it is the installation's first of the UTC day. The statement decides
 * it on the row it locks, so two hellos at once count once.
 * `allowNew: false` (the address made too many new installations today):
 * an unknown installation is not stored.
 */
export async function recordHello(client: Client, body: HelloBody, now: Date, opts: { allowNew: boolean }): Promise<{ stored: boolean; inserted: boolean; counted: boolean }> {
  // Timestamps go in as UTC text cast to `timestamp` (the columns' type, UTC by
  // Prisma's convention), so the session's time zone never shifts them.
  const ts = now.toISOString();
  const dayStartTs = `${utcDay(now)}T00:00:00.000Z`;
  if (!opts.allowNew) {
    const rows = await client.$queryRaw<{ counted: boolean }[]>`
      UPDATE "OfflineInstallation" SET
        "lastSeenAt" = ${ts}::timestamp(3),
        "appVersion" = ${body.appVersion},
        "os" = ${body.os},
        "locale" = ${body.locale},
        "helloCount" = CASE WHEN "lastHelloAt" IS NULL OR "lastHelloAt" < ${dayStartTs}::timestamp(3) THEN "helloCount" + 1 ELSE "helloCount" END,
        "lastHelloAt" = CASE WHEN "lastHelloAt" IS NULL OR "lastHelloAt" < ${dayStartTs}::timestamp(3) THEN ${ts}::timestamp(3) ELSE "lastHelloAt" END
      WHERE "id" = ${body.installationId}
      RETURNING ("lastHelloAt" = ${ts}::timestamp(3)) AS counted`;
    if (rows.length === 0) return { stored: false, inserted: false, counted: false };
    if (rows[0].counted) await incrementDaily(client, { now, kind: "hello", appVersion: body.appVersion, os: body.os });
    return { stored: true, inserted: false, counted: rows[0].counted };
  }
  const rows = await client.$queryRaw<{ inserted: boolean; counted: boolean }[]>`
    INSERT INTO "OfflineInstallation" ("id", "firstSeenAt", "lastSeenAt", "lastHelloAt", "appVersion", "os", "locale", "helloCount", "syncCount")
    VALUES (${body.installationId}, ${ts}::timestamp(3), ${ts}::timestamp(3), ${ts}::timestamp(3), ${body.appVersion}, ${body.os}, ${body.locale}, 1, 0)
    ON CONFLICT ("id") DO UPDATE SET
      "lastSeenAt" = EXCLUDED."lastSeenAt",
      "appVersion" = EXCLUDED."appVersion",
      "os" = EXCLUDED."os",
      "locale" = EXCLUDED."locale",
      "helloCount" = CASE WHEN "OfflineInstallation"."lastHelloAt" IS NULL OR "OfflineInstallation"."lastHelloAt" < ${dayStartTs}::timestamp(3)
        THEN "OfflineInstallation"."helloCount" + 1 ELSE "OfflineInstallation"."helloCount" END,
      "lastHelloAt" = CASE WHEN "OfflineInstallation"."lastHelloAt" IS NULL OR "OfflineInstallation"."lastHelloAt" < ${dayStartTs}::timestamp(3)
        THEN EXCLUDED."lastHelloAt" ELSE "OfflineInstallation"."lastHelloAt" END
    RETURNING (xmax = 0) AS inserted, ("lastHelloAt" = ${ts}::timestamp(3)) AS counted`;
  const { inserted, counted } = rows[0];
  if (counted) await incrementDaily(client, { now, kind: "hello", appVersion: body.appVersion, os: body.os });
  return { stored: true, inserted, counted };
}

/** What a sync call says about the installation (its headers), or null when it says nothing usable. */
export function syncCallerOf(headers: Headers): { installationId: string; appVersion: string; os: string } | null {
  const installationId = headers.get("x-openpairing-installation")?.trim() ?? "";
  const appVersion = headers.get("x-openpairing-app-version")?.trim() ?? "";
  const os = headers.get("x-openpairing-os")?.trim() ?? "";
  if (!isInstallationId(installationId) || !APP_VERSION_RE.test(appVersion) || !(SYNC_OS as readonly string[]).includes(os)) return null;
  return { installationId, appVersion, os };
}

/** Store one sync operation of an installation (atomic, like `recordHello`). */
export async function recordSync(
  client: Client,
  caller: { installationId: string; appVersion: string; os: string },
  kind: SyncStatKind,
  userId: string | null,
  now: Date,
): Promise<void> {
  const ts = now.toISOString();
  await client.$executeRaw`
    INSERT INTO "OfflineInstallation" ("id", "firstSeenAt", "lastSeenAt", "appVersion", "os", "helloCount", "syncCount", "lastSyncAt", "lastSyncUserId")
    VALUES (${caller.installationId}, ${ts}::timestamp(3), ${ts}::timestamp(3), ${caller.appVersion}, ${caller.os}, 0, 1, ${ts}::timestamp(3), ${userId})
    ON CONFLICT ("id") DO UPDATE SET
      "lastSeenAt" = EXCLUDED."lastSeenAt",
      "appVersion" = EXCLUDED."appVersion",
      "os" = EXCLUDED."os",
      "syncCount" = "OfflineInstallation"."syncCount" + 1,
      "lastSyncAt" = EXCLUDED."lastSyncAt",
      "lastSyncUserId" = COALESCE(EXCLUDED."lastSyncUserId", "OfflineInstallation"."lastSyncUserId")`;
  await incrementDaily(client, { now, kind, appVersion: caller.appVersion, os: caller.os });
}

/** Are the statistics switched on (runtime setting, default on)? Read once per call; a failed read counts as on. */
async function statsEnabled(): Promise<boolean> {
  const { resolveSetting } = await import("@/lib/app-settings");
  return resolveSetting("offline.statsEnabled");
}

export { statsEnabled as offlineStatsEnabled };

// ── per-address bounds, without storing the address ──────────────────────

const ADDRESS_SECRET = randomBytes(32);

/** A key for the per-address bounds: HMAC(secret of this process, address + day). The address is not recoverable from it. */
export function addressKey(ip: string, now: Date): string {
  return createHmac("sha256", ADDRESS_SECRET).update(`${utcDay(now)}|${ip}`).digest("base64url").slice(0, 22);
}

const newPerAddress = new Map<string, number>();
let newPerAddressDay = "";

/** May this address create another installation row today? (In memory; one replica.) */
export function mayCreateInstallation(key: string, now: Date): boolean {
  const day = utcDay(now);
  if (day !== newPerAddressDay) {
    newPerAddress.clear();
    newPerAddressDay = day;
  }
  return (newPerAddress.get(key) ?? 0) < NEW_INSTALLATIONS_PER_IP_PER_DAY;
}

export function noteInstallationCreated(key: string): void {
  newPerAddress.set(key, (newPerAddress.get(key) ?? 0) + 1);
}

/** Test seam. */
export function resetInstallationBounds(): void {
  newPerAddress.clear();
  newPerAddressDay = "";
}

/** The rate-limit key prefix of the hello (pruned with the expired rate-limit rows). */
export const HELLO_RATE_LIMIT_PREFIX = "offline-hello:";

// ── the download counter ─────────────────────────────────────────────────

/**
 * Obvious robots by their user agent (the app has no bot filter of its own;
 * the traffic analytics, Umami, filters in the browser). Conservative: the
 * self-declared crawlers, link previewers, monitors and HTTP libraries — a
 * person's browser never matches. The user agent is only tested, not stored.
 */
const BOT_UA = /bot\b|bot\/|crawl|spider|slurp|preview|facebookexternalhit|embedly|monitor|uptime|pingdom|headless|lighthouse|curl\/|wget\/|python-requests|python-urllib|go-http-client|okhttp|java\/|libwww|httpclient|axios\/|node-fetch|undici/i;

export function isLikelyBot(userAgent: string | null): boolean {
  if (!userAgent || !userAgent.trim()) return true;
  return BOT_UA.test(userAgent);
}

/** Is this a started download (no Range, or a Range from byte 0)? A resume or a probe in the middle is not counted. */
export function isDownloadStart(range: string | null): boolean {
  if (range === null) return true;
  return /^bytes=0-/i.test(range.trim());
}

/** Count one started download of `version` for `target` (statistics on, never throws). */
export async function countDownload(version: string, target: string, now: Date = new Date()): Promise<void> {
  try {
    if (!(await statsEnabled())) return;
    const { db } = await import("@/lib/db");
    await incrementDaily(db, { now, kind: "download", appVersion: version, os: target });
  } catch (err) {
    console.warn("[offline-stats] download not counted:", (err as Error)?.message ?? err);
  }
}
