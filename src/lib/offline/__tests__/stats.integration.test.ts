/**
 * The offline app's statistics on real PostgreSQL (docs/plans/offline-single-
 * binary.md, Phase 3c):
 * - the daily counter is one atomic statement: parallel increments all count;
 * - a hello counts once per installation and UTC day, also when twenty
 *   arrive at once; an unknown installation is not stored when the address
 *   used up its new installations;
 * - sync operations count each, keep the last account (and keep it when a
 *   call has none);
 * - deleting the account clears `lastSyncUserId` (the foreign key's
 *   ON DELETE SET NULL), the installation stays;
 * - the nightly prune deletes installations unseen for 24 months and the
 *   hello's expired rate-limit counters, nothing else;
 * - the admin read and the CSV.
 *
 * Runs only under `npm run test:integration` (throwaway database, migrations applied).
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { incrementDaily, recordHello, recordSync, utcDay } from "../stats";
import { loadOfflineStats, offlineDailyCsvRows } from "../stats-read";
import { pruneOfflineStats } from "@/lib/jobs/offline-stats-prune";

const ids: string[] = [];
const newId = () => {
  const id = randomUUID();
  ids.push(id);
  return id;
};
/** A version unique to this run, so the daily rows of other runs never mix in. */
const V = `9.${Date.now() % 100000}.0-it`;

afterAll(async () => {
  await db.offlineInstallation.deleteMany({ where: { id: { in: ids } } });
  await db.offlineStatDaily.deleteMany({ where: { appVersion: { startsWith: V } } });
  await db.$disconnect();
});

const daily = async (kind: string, day: Date, appVersion = V, os = "linux-x64") =>
  (await db.offlineStatDaily.findUnique({ where: { day_kind_appVersion_os: { day: new Date(`${utcDay(day)}T00:00:00Z`), kind, appVersion, os } } }))?.count ?? 0;

describe("offline statistics on PostgreSQL", () => {
  test("parallel increments of one daily count all count (one atomic statement)", async () => {
    const now = new Date("2026-12-10T12:00:00Z");
    await Promise.all(Array.from({ length: 60 }, () => incrementDaily(db, { now, kind: "download", appVersion: V, os: "win-x64" })));
    expect(await daily("download", now, V, "win-x64")).toBe(60);
  });

  test("a hello counts once per installation and UTC day, twenty at once included", async () => {
    const id = newId();
    const body = { installationId: id, appVersion: V, os: "linux-x64" as const, locale: "de" as const };
    const day1 = new Date("2026-12-11T08:00:00Z");
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => recordHello(db, body, new Date(day1.getTime() + i), { allowNew: true })));
    expect(results.filter((r) => r.inserted)).toHaveLength(1);
    expect(results.filter((r) => r.counted)).toHaveLength(1);
    let row = await db.offlineInstallation.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ helloCount: 1, syncCount: 0, appVersion: V, os: "linux-x64", locale: "de" });
    expect(await daily("hello", day1)).toBe(1);

    // Later the same UTC day: seen, not counted.
    await recordHello(db, body, new Date("2026-12-11T23:59:59Z"), { allowNew: true });
    // The next day: counted again.
    const day2 = new Date("2026-12-12T00:00:01Z");
    const r2 = await recordHello(db, { ...body, appVersion: `${V}.1` }, day2, { allowNew: false });
    expect(r2).toEqual({ stored: true, inserted: false, counted: true });
    row = await db.offlineInstallation.findUniqueOrThrow({ where: { id } });
    expect(row.helloCount).toBe(2);
    expect(row.appVersion).toBe(`${V}.1`);
    expect(row.lastSeenAt.toISOString()).toBe(day2.toISOString());
    expect(await daily("hello", day1)).toBe(1);
    expect(await daily("hello", day2, `${V}.1`)).toBe(1);
  });

  test("an unknown installation is not stored when the address used up its new installations", async () => {
    const id = randomUUID();
    const r = await recordHello(db, { installationId: id, appVersion: V, os: "win-x64", locale: "en" }, new Date(), { allowNew: false });
    expect(r).toEqual({ stored: false, inserted: false, counted: false });
    expect(await db.offlineInstallation.findUnique({ where: { id } })).toBeNull();
  });

  test("sync operations count each (in parallel too), keep the last account; deleting the account clears it, the installation stays", async () => {
    const user = await db.user.create({ data: { email: `stats-${randomUUID()}@example.test`, name: "Stats Arbiter", role: "ARBITER" } });
    const id = newId();
    const caller = { installationId: id, appVersion: V, os: "win-x64" };
    const now = new Date("2026-12-13T09:00:00Z");
    await Promise.all(Array.from({ length: 25 }, () => recordSync(db, caller, "push", user.id, now)));
    await recordSync(db, caller, "status", null, now);
    let row = await db.offlineInstallation.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ syncCount: 26, helloCount: 0, lastSyncUserId: user.id });
    expect(await daily("push", now, V, "win-x64")).toBe(25);
    expect(await daily("status", now, V, "win-x64")).toBe(1);

    await db.user.delete({ where: { id: user.id } });
    row = await db.offlineInstallation.findUniqueOrThrow({ where: { id } });
    expect(row.lastSyncUserId).toBeNull();
    expect(row.syncCount).toBe(26);
  });

  test("the admin read and the CSV", async () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const stats = await loadOfflineStats(db, now);
    expect(stats.installations.total).toBeGreaterThanOrEqual(2);
    expect(stats.byVersion.some((v) => v.appVersion.startsWith(V))).toBe(true);
    const day = stats.daily.find((d) => d.day === "2026-12-13");
    expect(day?.push).toBeGreaterThanOrEqual(25);
    expect(stats.downloads.find((d) => d.appVersion === V && d.os === "win-x64")?.count).toBe(60);
    const csv = await offlineDailyCsvRows(db, now);
    expect(csv[0]).toEqual(["day", "kind", "appVersion", "os", "count"]);
    expect(csv).toContainEqual(["2026-12-13", "push", V, "win-x64", "25"]);
  });
  test("the nightly prune: installations unseen for 24 months and expired hello counters go, nothing else", async () => {
    const now = new Date("2028-12-15T03:00:00Z");
    const old = newId();
    const recent = newId();
    await db.offlineInstallation.createMany({
      data: [
        { id: old, firstSeenAt: new Date("2026-01-01Z"), lastSeenAt: new Date("2026-12-14T00:00:00Z"), appVersion: V, os: "linux-x64" },
        { id: recent, firstSeenAt: new Date("2026-01-01Z"), lastSeenAt: new Date("2026-12-16T00:00:00Z"), appVersion: V, os: "linux-x64" },
      ],
    });
    const expiredKey = `offline-hello:it-${randomUUID()}`;
    const freshKey = `offline-hello:it-${randomUUID()}`;
    const otherKey = `push-follow:ip:it-${randomUUID()}`;
    await db.rateLimitEntry.createMany({
      data: [
        { key: expiredKey, count: 1, windowStart: new Date(now.getTime() - 11 * 60_000) },
        { key: freshKey, count: 1, windowStart: new Date(now.getTime() - 60_000) },
        { key: otherKey, count: 1, windowStart: new Date(now.getTime() - 60 * 60_000) },
      ],
    });
    const result = await pruneOfflineStats(() => undefined, { now: () => now });
    expect(result.installations).toBeGreaterThanOrEqual(1);
    expect(await db.offlineInstallation.findUnique({ where: { id: old } })).toBeNull();
    expect(await db.offlineInstallation.findUnique({ where: { id: recent } })).not.toBeNull();
    expect(await db.rateLimitEntry.findUnique({ where: { key: expiredKey } })).toBeNull();
    expect(await db.rateLimitEntry.findUnique({ where: { key: freshKey } })).not.toBeNull();
    expect(await db.rateLimitEntry.findUnique({ where: { key: otherKey } })).not.toBeNull();
    await db.rateLimitEntry.deleteMany({ where: { key: { in: [freshKey, otherKey] } } });
    // The daily counts stay.
    expect(await daily("download", new Date("2026-12-10T12:00:00Z"), V, "win-x64")).toBe(60);
  });

});
