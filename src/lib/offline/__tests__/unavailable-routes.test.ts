import { existsSync } from "node:fs";
import path from "node:path";
import {
  OFFLINE_UNAVAILABLE_PATH,
  OFFLINE_UNAVAILABLE_ROUTES,
  offlineRefusalPath,
  offlineUnavailableFeature,
} from "../unavailable-routes";
import { OFFLINE_OFF_FEATURES } from "../features";

describe("offline unavailable routes", () => {
  it("names only route folders that exist, each (method, route) once", () => {
    const seen = new Set<string>();
    for (const r of OFFLINE_UNAVAILABLE_ROUTES) {
      const key = `${r.method} ${r.route}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(existsSync(path.join(process.cwd(), "src/app", r.route, "route.ts")), key).toBe(true);
      expect(OFFLINE_OFF_FEATURES).toContain(r.feature);
    }
    expect(existsSync(path.join(process.cwd(), "src/app", OFFLINE_UNAVAILABLE_PATH, "route.ts"))).toBe(true);
  });

  it.each([
    ["POST", "/api/rating-lists/dwz-sync", "federationSync"],
    ["POST", "/api/rating-lists/fide-sync", "federationSync"],
    ["POST", "/api/admin/jobs/dwz-sync", "federationSync"],
    ["POST", "/api/admin/jobs/fide-sync", "federationSync"],
    ["POST", "/api/admin/jobs/db-backup", "dbBackupJob"],
    ["POST", "/api/admin/rankings/refresh", "rankingRebuilds"],
    ["POST", "/api/admin/percentiles/backfill", "rankingRebuilds"],
    ["POST", "/api/admin/milestones/backfill", "rankingRebuilds"],
    ["POST", "/api/tournaments/import-url", "urlImport"],
    ["POST", "/api/admin/ingest-feeds/abc123/sync", "urlImport"],
    ["post", "/api/tournaments/import-url/", "urlImport"],
    ["POST", "/api/auth/forgot-password", "mail"],
    ["POST", "/api/auth/email-link/request", "mail"],
    ["POST", "/api/public/tournaments/club-open-2026/magic-link", "mail"],
    ["POST", "/api/tournaments/t1/notify-completed", "mail"],
    ["POST", "/api/tournaments/t1/team-matches/m1/postponements", "postponementRequests"],
    ["PATCH", "/api/tournaments/t1/postponements/q1", "postponementRequests"],
  ])("%s %s → %s", (method, pathname, feature) => {
    expect(offlineUnavailableFeature(method, pathname)).toBe(feature);
    expect(offlineRefusalPath(method, pathname)).toBe(`/api/offline/unavailable?feature=${feature}`);
  });

  it.each([
    ["GET", "/api/admin/jobs/db-backup"],
    ["GET", "/api/admin/jobs"],
    ["POST", "/api/admin/jobs/backup-purge"],
    ["POST", "/api/tournaments/import"],
    ["POST", "/api/tournaments/trf-import"],
    ["POST", "/api/admin/ingest-feeds"],
    ["POST", "/api/admin/ingest-feeds//sync"],
    ["POST", "/api/admin/ingest-feeds/a/b/sync"],
    ["POST", "/api/admin/clubs/refresh"],
    ["GET", "/tournaments"],
    // Mail as a side effect, or a fallback link instead: not refused.
    ["POST", "/api/public/tournaments/club-open-2026/register"],
    ["POST", "/api/admin/users/u1/reset-password"],
    ["POST", "/api/public/profile/claim"],
    ["GET", "/api/auth/email-link/verify"],
  ])("leaves %s %s alone", (method, pathname) => {
    expect(offlineUnavailableFeature(method, pathname)).toBeNull();
    expect(offlineRefusalPath(method, pathname)).toBeNull();
  });
});
