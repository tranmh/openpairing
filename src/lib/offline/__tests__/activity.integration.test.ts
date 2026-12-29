/**
 * The per-account activity log on real PostgreSQL (docs/plans/offline-
 * arbiter-activity.md, Phase 1):
 * - parallel status polls of one account and day all count (one atomic statement);
 * - `tracked` writes a row with the target's name read from the database;
 * - deleting the account deletes its rows and counts (ON DELETE CASCADE);
 * - the nightly prune deletes rows and counts older than 24 months, nothing else.
 *
 * Runs only under `npm run test:integration` (throwaway database, migrations applied).
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { incrementUserDaily, noteSyncActor, tracked, writeActivity, type ActivityRow } from "../activity";
import { pruneOfflineStats } from "@/lib/jobs/offline-stats-prune";

const userIds: string[] = [];
const installationIds: string[] = [];
const newUser = async () => {
  const user = await db.user.create({ data: { email: `activity-${randomUUID()}@example.test`, name: "Activity Arbiter", role: "ARBITER" } });
  userIds.push(user.id);
  return user;
};

afterAll(async () => {
  await db.offlineActivity.deleteMany({ where: { userId: { in: userIds } } });
  await db.offlineUserStatDaily.deleteMany({ where: { userId: { in: userIds } } });
  await db.offlineInstallation.deleteMany({ where: { id: { in: installationIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

const userDay = async (userId: string, day: string) =>
  (await db.offlineUserStatDaily.findUnique({ where: { userId_day_kind: { userId, day: new Date(`${day}T00:00:00Z`), kind: "status" } } }))?.count ?? 0;

const baseRow = (userId: string, at: Date): ActivityRow => ({
  at,
  userId,
  kind: "push",
  outcome: "ok",
  status: 200,
  code: null,
  source: "web",
  installationId: null,
  appVersion: null,
  os: null,
  device: null,
  targetType: null,
  targetId: null,
  targetName: null,
});

describe("offline activity on PostgreSQL", () => {
  test("parallel status polls of one account and day all count", async () => {
    const user = await newUser();
    const now = new Date("2026-12-18T10:00:00Z");
    await Promise.all(Array.from({ length: 40 }, () => incrementUserDaily(db, { userId: user.id, now, kind: "status" })));
    await incrementUserDaily(db, { userId: user.id, now: new Date("2026-12-19T00:00:01Z"), kind: "status" });
    expect(await userDay(user.id, "2026-12-18")).toBe(40);
    expect(await userDay(user.id, "2026-12-19")).toBe(1);
  });

  test("tracked writes the row with the tournament's name and counts the installation", async () => {
    const user = await newUser();
    const tag = randomUUID().slice(0, 8);
    const tournament = await db.tournament.create({ data: { name: `Activity Open ${tag}`, type: "SWISS", rounds: 5, publicSlug: `activity-it-${tag}`, createdById: user.id } });
    const installationId = randomUUID();
    installationIds.push(installationId);
    try {
      const request = new Request("http://localhost/api/x", {
        method: "POST",
        headers: { "x-openpairing-installation": installationId, "x-openpairing-app-version": "0.3.0-it", "x-openpairing-os": "linux-x64" },
      });
      const res = await tracked("checkout", async (r: Request) => {
        noteSyncActor(r, { userId: user.id, targetType: "tournament", targetId: tournament.id, device: "Laptop" });
        return Response.json({ ok: true }, { status: 200 });
      })(request);
      expect(res.status).toBe(200);
      const rows = await db.offlineActivity.findMany({ where: { userId: user.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "checkout", outcome: "ok", source: "app", installationId, targetName: tournament.name, device: "Laptop" });
      expect(await db.offlineInstallation.findUnique({ where: { id: installationId } })).toMatchObject({ syncCount: 1, lastSyncUserId: user.id });
    } finally {
      await db.tournament.delete({ where: { id: tournament.id } });
    }
  });

  test("deleting the account deletes its rows and daily counts", async () => {
    const user = await newUser();
    await writeActivity(db, baseRow(user.id, new Date()));
    await incrementUserDaily(db, { userId: user.id, now: new Date(), kind: "status" });
    await db.user.delete({ where: { id: user.id } });
    expect(await db.offlineActivity.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.offlineUserStatDaily.count({ where: { userId: user.id } })).toBe(0);
  });

  test("the nightly prune: rows and daily counts older than 24 months go, the rest stays", async () => {
    const user = await newUser();
    const now = new Date("2028-12-15T03:00:00Z");
    await writeActivity(db, { ...baseRow(user.id, new Date("2026-12-15T02:59:59Z")), kind: "connect" });
    await writeActivity(db, { ...baseRow(user.id, new Date("2026-12-15T03:00:01Z")), kind: "upload" });
    await incrementUserDaily(db, { userId: user.id, now: new Date("2026-12-14T23:00:00Z"), kind: "status" });
    await incrementUserDaily(db, { userId: user.id, now: new Date("2026-12-15T00:00:00Z"), kind: "status" });
    // Only the two activity tables: the installations of stats.integration.test.ts (run in parallel) stay theirs.
    // (That file's own prune may delete the old rows first: the row state is asserted, not the counts.)
    const none = { deleteMany: async () => ({ count: 0 }) };
    const client = { offlineInstallation: none, rateLimitEntry: none, offlineActivity: db.offlineActivity, offlineUserStatDaily: db.offlineUserStatDaily };
    await pruneOfflineStats(() => undefined, { client: client as unknown as NonNullable<NonNullable<Parameters<typeof pruneOfflineStats>[1]>["client"]>, now: () => now });
    expect((await db.offlineActivity.findMany({ where: { userId: user.id } })).map((r) => r.kind)).toEqual(["upload"]);
    expect(await userDay(user.id, "2026-12-14")).toBe(0);
    expect(await userDay(user.id, "2026-12-15")).toBe(1);
  });
});
