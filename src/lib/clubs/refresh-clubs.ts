import { db } from "@/lib/db";
import { withCoalescedSerialLock } from "@/lib/serial-lock";
import { createClubAggregator, type ClubAggInput } from "./aggregate";
import { slugifyClub } from "./club-key";
import { geocodeClubsSafe } from "./geocode-clubs";

/**
 * Rebuilds the materialized `Club` table from `RatingListEntry`.
 *
 * Streams the entries in id-ordered batches (bounded memory), feeds them to the
 * pure aggregator, then upserts one `Club` per group. The imported geo fields
 * (zps / postalCode / city / state / lat / long) are **never overwritten** here
 * — only the coordinates importer touches them. Clubs that no longer appear in
 * any rating list are zeroed out (memberCount = 0, aggregates null) rather than
 * deleted, so their imported coordinates survive a list churn.
 *
 * Returns counts for a `JobRun` record. Callers that run this alongside a
 * rating-list sync must hold the rating-list sync lock themselves.
 */

const BATCH_SIZE = 5000;

export interface RefreshClubsResult {
  clubCount: number;
  /** Clubs zeroed out because they vanished from every rating list. */
  emptiedCount: number;
  totalMembers: number;
  /** Clubs that gained coordinates this run via offline name→town geocoding. */
  geocodedCount: number;
}

export async function refreshClubs(): Promise<RefreshClubsResult> {
  // Concurrent rebuilds race the create/update pass into Club.slug unique
  // violations (each run computes `usedSlugs` independently) — queue them.
  return withCoalescedSerialLock("club-refresh", "Club Refresh", console.log, () =>
    rebuildClubs(),
  );
}

async function rebuildClubs(): Promise<RefreshClubsResult> {
  const agg = createClubAggregator();

  let cursor: string | undefined;
  for (;;) {
    const rows = await db.ratingListEntry.findMany({
      where: {
        club: { not: null },
        // Skip in-progress / partially-imported lists (playerCount=0 sentinel).
        ratingList: { playerCount: { gt: 0 } },
      },
      select: {
        id: true,
        rating: true,
        fideId: true,
        nationalId: true,
        pkz: true,
        federation: true,
        club: true,
        membershipActive: true,
        ratingList: { select: { type: true } },
      },
      orderBy: { id: "asc" },
      take: BATCH_SIZE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });

    if (rows.length === 0) break;

    for (const row of rows) {
      const input: ClubAggInput = {
        id: row.id,
        rating: row.rating,
        fideId: row.fideId,
        nationalId: row.nationalId,
        pkz: row.pkz,
        federation: row.federation,
        club: row.club,
        membershipActive: row.membershipActive,
        listType: row.ratingList.type,
      };
      agg.add(input);
    }

    cursor = rows[rows.length - 1]!.id;
    if (rows.length < BATCH_SIZE) break;
  }

  // Build a FIDE-ID → best FIDE Standard rating map across the whole list, so
  // a member's Elo attaches even when their FIDE row carries no (or a
  // non-matching) club name — the common case for German players. Mirrors the
  // by-FIDE-ID join the club roster uses.
  const eloByFideId = await buildEloByFideId();

  const aggregated = agg.finish(eloByFideId);

  // Pre-load existing clubs so we can keep slugs + geo stable across refreshes
  // and detect which clubs to zero out.
  const existing = await db.club.findMany({
    select: { id: true, clubKey: true, slug: true },
  });
  const byKey = new Map(existing.map((c) => [c.clubKey, c]));
  const usedSlugs = new Set(existing.map((c) => c.slug));
  const seenKeys = new Set<string>();

  let totalMembers = 0;
  for (const club of aggregated) {
    seenKeys.add(club.clubKey);
    totalMembers += club.memberCount;

    const prior = byKey.get(club.clubKey);
    const data = {
      name: club.name,
      federation: club.federation,
      zps: club.zps,
      memberCount: club.memberCount,
      avgDwz: club.avgDwz,
      topDwz: club.topDwz,
      avgElo: club.avgElo,
      topElo: club.topElo,
      computedAt: new Date(),
    };

    if (prior) {
      // Keep the existing slug (stable public URL) and existing geo.
      await db.club.update({ where: { id: prior.id }, data });
    } else {
      const slug = uniqueSlug(slugifyClub(club.name), usedSlugs);
      usedSlugs.add(slug);
      await db.club.create({
        data: { clubKey: club.clubKey, slug, ...data },
      });
    }
  }

  // Stamp the DSB organization codes from ClubOrg (replaced on every DWZ
  // import; keyed by ZPS = the vkz inside clubKey). Unlike the geo fields
  // these ARE importer-derived, so overwriting here is correct — including
  // clearing codes for clubs that vanished from vereine.csv.
  await db.$executeRaw`
    UPDATE "Club" c
       SET "lvCode" = o."lvCode", "bezirkCode" = o."bezirkCode"
      FROM "ClubOrg" o
     WHERE c."zps" = o."zps"
       AND (c."lvCode" IS DISTINCT FROM o."lvCode" OR c."bezirkCode" IS DISTINCT FROM o."bezirkCode")
  `;

  // Zero out clubs that disappeared from every rating list. Preserve geo.
  const stale = existing.filter((c) => !seenKeys.has(c.clubKey));
  for (const c of stale) {
    await db.club.update({
      where: { id: c.id },
      data: {
        memberCount: 0,
        avgDwz: null,
        topDwz: null,
        avgElo: null,
        topElo: null,
        computedAt: new Date(),
      },
    });
  }

  // Geocode last, after the upserts, so newly-created clubs (which start with
  // null coordinates) are picked up in the same refresh. `geocodeClubsSafe`
  // never throws, so it cannot break a refresh.
  const geo = await geocodeClubsSafe();

  return {
    clubCount: aggregated.length,
    emptiedCount: stale.length,
    totalMembers,
    geocodedCount: geo.geocoded,
  };
}

/** Fire-and-forget wrapper for the import path: refreshes the directory but
 *  never throws, so a refresh failure can't fail the rating-list import that
 *  triggered it. Logs and swallows errors. */
export async function refreshClubsSafe(): Promise<void> {
  try {
    await refreshClubs();
  } catch (error) {
    console.error("[Club Refresh] post-import refresh failed:", error);
  }
}

/**
 * Post-sync club refresh used by the rating-list sync path (DWZ + FIDE Standard).
 * Rebuilds the materialized club directory and writes a one-line summary into
 * the caller's job log, so the rebuild shows up live when an admin watches a
 * manual "DWZ-Synchronisation starten" run and in the persisted JobRun output.
 *
 * Like refreshClubsSafe it never throws — a club-refresh failure must not fail
 * the rating-list import that triggered it — but it routes its summary/warning
 * to the supplied `log` instead of only console.
 *
 * MUST be called while holding the rating-list sync lock; every current caller
 * (syncDwzRatingList / syncFideRatingList) already runs inside it.
 */
export async function refreshClubsForSync(
  log: (line: string) => void = (line) => console.log(line),
): Promise<void> {
  try {
    log("[Club Refresh] Rebuilding club directory from rating lists...");
    const r = await refreshClubs();
    log(
      `[Club Refresh] Done: clubs=${r.clubCount} members=${r.totalMembers} ` +
        `emptied=${r.emptiedCount} geocoded=${r.geocodedCount}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`[Club Refresh] WARNING: refresh failed (import unaffected): ${message}`);
    console.error("[Club Refresh] post-sync refresh failed:", error);
  }
}

/** Streams every FIDE Standard entry and returns a FIDE-ID → best-rating map.
 *  Memory-bounded by id-cursor batching; the map holds one entry per FIDE-ID. */
async function buildEloByFideId(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  let cursor: string | undefined;
  for (;;) {
    const rows = await db.ratingListEntry.findMany({
      where: {
        rating: { gt: 0 },
        fideId: { not: null },
        ratingList: { type: "FIDE_STANDARD", playerCount: { gt: 0 } },
      },
      select: { id: true, fideId: true, rating: true },
      orderBy: { id: "asc" },
      take: BATCH_SIZE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (rows.length === 0) break;
    for (const r of rows) {
      if (!r.fideId) continue;
      const prev = map.get(r.fideId);
      if (prev === undefined || r.rating > prev) map.set(r.fideId, r.rating);
    }
    cursor = rows[rows.length - 1]!.id;
    if (rows.length < BATCH_SIZE) break;
  }
  return map;
}

/** Returns `base`, or `base-2`, `base-3`, … until one is free in `used`. */
function uniqueSlug(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
