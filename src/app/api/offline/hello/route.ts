import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { clientIp } from "@/lib/legacy-archive/rate-limit";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * The daily hello of an offline installation (docs/plans/offline-single-
 * binary.md, Phase 3c): `{ installationId, appVersion, os, locale }` — no
 * account, nothing else. Public and unauthenticated (the binary calls it
 * server to server; no CORS). Answers `{ latestVersion, downloadUrl }` (the
 * current release of the download manifest; null when none), the same for
 * every valid request whether the installation is known or not.
 *
 * Bounds: body ≤ 1 KiB, strict validation, 30 hellos per address and 10
 * minutes, at most 20 new installations per address and day (more are
 * answered, not stored). The address is never stored (`addressKey`).
 * 404 in the offline profile; 204 with nothing stored while the runtime
 * setting `offline.statsEnabled` is off.
 */
export const POST = route("POST /api/offline/hello", { ns: "common" }, async (request) => {
  if (isOfflineProfile()) return new NextResponse(null, { status: 404 });
  const stats = await import("@/lib/offline/stats");
  const { readSyncBody, SyncBodyTooLargeError } = await import("@/lib/offline/sync-requests");
  let raw: unknown;
  try {
    raw = await readSyncBody(request, stats.HELLO_MAX_BYTES);
  } catch (err) {
    if (err instanceof SyncBodyTooLargeError) return NextResponse.json({ error: "too large" }, { status: 413 });
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const body = stats.helloBodySchema.safeParse(raw);
  if (!body.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const now = new Date();
  const key = stats.addressKey(clientIp(request), now);
  const { consumeRateLimit } = await import("@/lib/rate-limit");
  const limit = await consumeRateLimit(`${stats.HELLO_RATE_LIMIT_PREFIX}${key}`, stats.HELLO_RATE_LIMIT.max, stats.HELLO_RATE_LIMIT.windowMs);
  if (!limit.allowed) {
    return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "retry-after": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  if (!(await stats.offlineStatsEnabled())) return new NextResponse(null, { status: 204 });

  const { db } = await import("@/lib/db");
  try {
    const result = await stats.recordHello(db, body.data, now, { allowNew: stats.mayCreateInstallation(key, now) });
    if (result.inserted) stats.noteInstallationCreated(key);
  } catch (err) {
    // Statistics never fail the answer.
    console.warn("[offline-stats] hello not stored:", (err as Error)?.message ?? err);
  }
  const { readDownloadManifest } = await import("@/lib/offline/downloads/read");
  const manifest = await readDownloadManifest();
  const latestVersion = manifest.state === "available" ? manifest.manifest.version : null;
  return NextResponse.json(
    { latestVersion, downloadUrl: latestVersion ? "/download" : null },
    { headers: { "cache-control": "no-store" } },
  );
});
