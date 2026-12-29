/**
 * The grouped reads of the activity log on real PostgreSQL (docs/plans/
 * offline-arbiter-activity.md, Phase 3): the summary's count / page query
 * (both tables, search with escaped wildcards, newest first, pagination),
 * one account's timeline with filters and existing targets, the CSV window.
 *
 * Runs only under `npm run test:integration` (throwaway database, migrations applied).
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { incrementUserDaily, writeActivity, type ActivityRow } from "../activity";
import { activityCsvRows, loadArbiterActivity, loadArbiterSummary } from "../activity-read";

const tag = `it${randomUUID().slice(0, 8)}`;
const NOW = new Date("2026-12-19T12:00:00Z");
const userIds: string[] = [];
let tournamentId = "";

const row = (userId: string, at: string, over: Partial<ActivityRow> = {}): ActivityRow => ({
  at: new Date(at),
  userId,
  kind: "push",
  outcome: "ok",
  status: 200,
  code: null,
  source: "app",
  installationId: null,
  appVersion: null,
  os: null,
  device: null,
  targetType: null,
  targetId: null,
  targetName: null,
  ...over,
});

let anna = "";
let bert = "";
let cleo = "";

beforeAll(async () => {
  const mk = async (name: string, role: "ARBITER" | "PLAYER") => {
    const u = await db.user.create({ data: { email: `${name.toLowerCase().replace(/\W/g, "")}-${tag}@example.test`, name: `${name} ${tag}`, role } });
    userIds.push(u.id);
    return u.id;
  };
  anna = await mk("Anna", "ARBITER");
  bert = await mk("Bert_50%", "ARBITER");
  cleo = await mk("Cleo", "PLAYER");
  await mk("Dora", "ARBITER"); // no activity: never listed
  const t = await db.tournament.create({ data: { name: `Live ${tag}`, type: "SWISS", rounds: 5, publicSlug: `activity-read-${tag}`, createdById: anna } });
  tournamentId = t.id;

  // Anna: two installations, an old row (outside 90 days), a refused and an error, a live and a deleted target.
  await writeActivity(db, row(anna, "2026-01-10T10:00:00Z", { kind: "checkout", installationId: "inst-a1", appVersion: "0.3.0", os: "win-x64" }));
  await writeActivity(db, row(anna, "2026-12-10T10:00:00Z", { kind: "checkout", installationId: "inst-a2", appVersion: "0.4.0", os: "linux-x64", targetType: "tournament", targetId: tournamentId, targetName: `Live ${tag}`, device: "=Laptop" }));
  await writeActivity(db, row(anna, "2026-12-11T10:00:00Z", { kind: "push", outcome: "refused", status: 409, code: "STALE", installationId: "inst-a2", appVersion: "0.4.0", os: "linux-x64", targetType: "tournament", targetId: "gone", targetName: "Deleted Open" }));
  await writeActivity(db, row(anna, "2026-12-12T10:00:00Z", { kind: "push", outcome: "error", status: 500, installationId: "inst-a2", appVersion: "0.4.0", os: "linux-x64" }));
  // Bert: one web row, latest of all.
  await writeActivity(db, row(bert, "2026-12-18T10:00:00Z", { kind: "upload", source: "web" }));
  // Cleo: status polls only (a day count), between the others.
  await incrementUserDaily(db, { userId: cleo, now: new Date("2026-12-15T09:00:00Z"), kind: "status" });
  await incrementUserDaily(db, { userId: cleo, now: new Date("2026-12-15T10:00:00Z"), kind: "status" });
  await incrementUserDaily(db, { userId: anna, now: new Date("2026-12-12T10:00:00Z"), kind: "status" });
});

afterAll(async () => {
  await db.tournament.deleteMany({ where: { id: tournamentId } });
  await db.offlineActivity.deleteMany({ where: { userId: { in: userIds } } });
  await db.offlineUserStatDaily.deleteMany({ where: { userId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("loadArbiterSummary on PostgreSQL", () => {
  test("accounts with rows or poll counts, newest first, with their counts", async () => {
    const page = await loadArbiterSummary(db, { q: tag, now: NOW });
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => r.id)).toEqual([bert, cleo, anna]);
    const a = page.rows.find((r) => r.id === anna)!;
    expect(a).toMatchObject({ role: "ARBITER", opsTotal: 4, ops90: 3, refused90: 1, errors90: 1, installations: 2, polls90: 1 });
    expect(a.firstAt).toEqual(new Date("2026-01-10T10:00:00Z"));
    expect(a.lastAt).toEqual(new Date("2026-12-12T10:00:00Z"));
    expect(a.byKind90).toMatchObject({ checkout: 1, push: 2 });
    const c = page.rows.find((r) => r.id === cleo)!;
    expect(c).toMatchObject({ role: "PLAYER", opsTotal: 0, ops90: 0, polls90: 2, installations: 0 });
    expect(c.lastAt).toEqual(new Date("2026-12-15T00:00:00Z"));
  });

  test("search: case-insensitive on name and email, wildcards literal", async () => {
    expect((await loadArbiterSummary(db, { q: `ANNA ${tag}`.toLowerCase(), now: NOW })).rows.map((r) => r.id)).toEqual([anna]);
    expect((await loadArbiterSummary(db, { q: `cleo-${tag}@`, now: NOW })).rows.map((r) => r.id)).toEqual([cleo]);
    expect((await loadArbiterSummary(db, { q: "_50%", now: NOW })).rows.map((r) => r.id)).toEqual([bert]);
    expect((await loadArbiterSummary(db, { q: `Dora ${tag}`, now: NOW })).total).toBe(0);
  });

  test("pagination in the database", async () => {
    const p2 = await loadArbiterSummary(db, { q: tag, page: 2, pageSize: 2, now: NOW });
    expect(p2).toMatchObject({ total: 3, page: 2, totalPages: 2 });
    expect(p2.rows.map((r) => r.id)).toEqual([anna]);
  });
});

describe("loadArbiterActivity on PostgreSQL", () => {
  test("installations per version, polls, timeline newest first, existing targets, filters", async () => {
    const a = await loadArbiterActivity(db, anna, { now: NOW });
    expect(a.counts).toMatchObject({ opsTotal: 4, installations: 2, polls90: 1 });
    expect(a.installations.map((i) => [i.installationId, i.appVersion, i.rows])).toEqual([
      ["inst-a2", "0.4.0", 3],
      ["inst-a1", "0.3.0", 1],
    ]);
    expect(a.polls).toEqual([{ day: "2026-12-12", count: 1 }]);
    expect(a.timeline.rows.map((r) => [r.kind, r.outcome, r.targetExists])).toEqual([
      ["push", "error", false],
      ["push", "refused", false],
      ["checkout", "ok", true],
      ["checkout", "ok", false],
    ]);
    const refused = await loadArbiterActivity(db, anna, { outcome: "refused", now: NOW });
    expect(refused.timeline.rows.map((r) => r.code)).toEqual(["STALE"]);
    const checkouts = await loadArbiterActivity(db, anna, { kind: "checkout", page: 2, pageSize: 1, now: NOW });
    expect(checkouts.timeline).toMatchObject({ total: 2, page: 2, totalPages: 2 });
    expect(checkouts.timeline.rows[0].installationId).toBe("inst-a1");
    expect((await loadArbiterActivity(db, "no-such-user", { now: NOW })).account).toBeNull();
  });
});

describe("activityCsvRows on PostgreSQL", () => {
  test("the window's rows of one account, oldest first, neutralised", async () => {
    const rows = await activityCsvRows(db, { userId: anna, from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-12T00:00:00Z") });
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual(expect.arrayContaining(["2026-12-10T10:00:00.000Z", anna, `anna-${tag}@example.test`, "checkout", "'=Laptop", `Live ${tag}`]));
    expect(rows[2][3]).toBe("push");
  });
});
