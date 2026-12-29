/** The read side of the per-account activity log (docs/plans/offline-arbiter-activity.md, Phase 3): pure parts and the shaping over a stubbed client. */
import { describe, expect, it, vi } from "vitest";
import {
  ACTIVITY_CSV_HEADER,
  activityCsvQuerySchema,
  activityCsvRows,
  csvSafeCell,
  csvWindow,
  kindFilter,
  likePattern,
  loadArbiterActivity,
  loadArbiterSummary,
  loadRecentArbiters,
  outcomeFilter,
  pageParam,
  queryParam,
} from "../activity-read";

const NOW = new Date("2026-12-19T12:00:00Z");
const SINCE = new Date("2026-09-21T00:00:00Z");

describe("query helpers", () => {
  it("pageParam: a positive whole number, else 1", () => {
    expect(pageParam("3")).toBe(3);
    expect(pageParam(["2", "5"])).toBe(2);
    for (const bad of [undefined, "", "0", "-1", "1.5", "x", "Infinity"]) expect(pageParam(bad)).toBe(1);
  });
  it("queryParam / kindFilter / outcomeFilter: the first value, known values only", () => {
    expect(queryParam(["  a ", "b"])).toBe("a");
    expect(queryParam(undefined)).toBe("");
    expect(kindFilter("checkout")).toBe("checkout");
    expect(kindFilter("status")).toBeNull();
    expect(kindFilter("DROP")).toBeNull();
    expect(outcomeFilter(["refused"])).toBe("refused");
    expect(outcomeFilter("ok ")).toBe("ok");
    expect(outcomeFilter("maybe")).toBeNull();
  });
  it("likePattern escapes the LIKE wildcards and the escape character", () => {
    expect(likePattern("a%b_c\\d")).toBe("%a\\%b\\_c\\\\d%");
  });
});

describe("csvWindow", () => {
  it("default: the 90 UTC days up to today", () => {
    expect(csvWindow({}, NOW)).toEqual({ from: SINCE, to: new Date("2026-12-20T00:00:00Z"), fromDay: "2026-09-21", toDay: "2026-12-19" });
  });
  it("only `to`: the 90 days before it; only `from`: up to today", () => {
    expect(csvWindow({ to: "2026-06-30" }, NOW)).toMatchObject({ fromDay: "2026-04-02", toDay: "2026-06-30" });
    expect(csvWindow({ from: "2026-12-01" }, NOW)).toMatchObject({ fromDay: "2026-12-01", toDay: "2026-12-19" });
  });
  it("366 days are allowed, 367 refused; a reversed window refused", () => {
    expect(csvWindow({ from: "2025-12-19", to: "2026-12-19" }, NOW)).toMatchObject({ fromDay: "2025-12-19" });
    expect(csvWindow({ from: "2025-12-18", to: "2026-12-19" }, NOW)).toEqual({ refused: "tooLong" });
    expect(csvWindow({ from: "2026-12-02", to: "2026-12-01" }, NOW)).toEqual({ refused: "order" });
    expect(csvWindow({ from: "2026-12-01", to: "2026-12-01" }, NOW)).toMatchObject({ fromDay: "2026-12-01", toDay: "2026-12-01" });
  });
  it("the query schema: real days only, no unknown parameter", () => {
    expect(activityCsvQuerySchema.safeParse({ from: "2026-02-28", userId: "u1" }).success).toBe(true);
    expect(activityCsvQuerySchema.safeParse({ from: "2026-02-30" }).success).toBe(false);
    expect(activityCsvQuerySchema.safeParse({ to: "2026-1-1" }).success).toBe(false);
    expect(activityCsvQuerySchema.safeParse({ page: "1" }).success).toBe(false);
  });
});

describe("csvSafeCell", () => {
  it("prefixes what a spreadsheet would run as a formula", () => {
    for (const v of ["=1+1", "+49", "-2", "@SUM(A1)", "\tx", "\rx"]) expect(csvSafeCell(v)).toBe(`'${v}`);
    for (const v of ["Open 2026", "0.3.0", "a=b", ""]) expect(csvSafeCell(v)).toBe(v);
    expect(csvSafeCell(null)).toBe("");
  });
});

describe("activityCsvRows", () => {
  it("header + rows oldest first, filtered by account and window, cells neutralised", async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        at: new Date("2026-12-18T09:00:00Z"), userId: "u1", user: { email: "a@example.test" }, kind: "upload", outcome: "ok", status: 200,
        code: null, source: "web", installationId: null, appVersion: null, os: null, device: "@laptop", targetType: "tournament", targetId: "t1", targetName: "=cmd",
      },
    ]);
    const rows = await activityCsvRows({ offlineActivity: { findMany } } as never, { userId: "u1", from: SINCE, to: NOW });
    expect(findMany.mock.calls[0][0]).toMatchObject({ where: { userId: "u1", at: { gte: SINCE, lt: NOW } }, orderBy: [{ at: "asc" }, { id: "asc" }] });
    expect(rows[0]).toEqual([...ACTIVITY_CSV_HEADER]);
    expect(rows[1]).toEqual(["2026-12-18T09:00:00.000Z", "u1", "a@example.test", "upload", "ok", "200", "", "web", "", "", "", "'@laptop", "tournament", "t1", "'=cmd"]);
  });
});

function stubClient() {
  return {
    $queryRaw: vi.fn(),
    user: { findUnique: vi.fn() },
    tournament: { findMany: vi.fn().mockResolvedValue([]) },
    event: { findMany: vi.fn().mockResolvedValue([]) },
    offlineActivity: { groupBy: vi.fn(), aggregate: vi.fn(), count: vi.fn(), findMany: vi.fn() },
    offlineUserStatDaily: { groupBy: vi.fn(), aggregate: vi.fn(), findMany: vi.fn() },
  };
}
type Stub = ReturnType<typeof stubClient>;
const asClient = (s: Stub) => s as never;

describe("loadArbiterSummary", () => {
  it("nothing recorded: one count query, an empty page", async () => {
    const c = stubClient();
    c.$queryRaw.mockResolvedValueOnce([{ total: 0 }]);
    expect(await loadArbiterSummary(asClient(c), { now: NOW })).toEqual({ rows: [], total: 0, page: 1, pageSize: 25, totalPages: 0 });
    expect(c.$queryRaw).toHaveBeenCalledTimes(1);
    expect(c.offlineActivity.groupBy).not.toHaveBeenCalled();
  });

  it("a page: the accounts of the page query with their window counts, installations and polls", async () => {
    const c = stubClient();
    c.$queryRaw.mockResolvedValueOnce([{ total: 30 }]).mockResolvedValueOnce([
      { id: "a", name: "Anna", email: "anna@x.test", role: "ARBITER", first: new Date("2026-01-01T00:00:00Z"), last: new Date("2026-12-18T00:00:00Z"), ops: 12 },
      { id: "b", name: "Bert", email: "bert@x.test", role: "PLAYER", first: new Date("2026-12-01T00:00:00Z"), last: new Date("2026-12-01T00:00:00Z"), ops: 0 },
    ]);
    c.offlineActivity.groupBy
      .mockResolvedValueOnce([
        { userId: "a", kind: "checkout", outcome: "ok", _count: { _all: 2 } },
        { userId: "a", kind: "checkout", outcome: "refused", _count: { _all: 1 } },
        { userId: "a", kind: "push", outcome: "error", _count: { _all: 1 } },
        { userId: "a", kind: "legacy", outcome: "ok", _count: { _all: 1 } },
      ])
      .mockResolvedValueOnce([
        { userId: "a", installationId: "i1" },
        { userId: "a", installationId: "i2" },
      ]);
    c.offlineUserStatDaily.groupBy.mockResolvedValueOnce([{ userId: "b", _sum: { count: 7 } }]);
    const page = await loadArbiterSummary(asClient(c), { page: 2, pageSize: 10, q: "  an  ", now: NOW });
    expect(page).toMatchObject({ total: 30, page: 2, pageSize: 10, totalPages: 3 });
    expect(page.rows[0]).toMatchObject({ id: "a", opsTotal: 12, ops90: 5, refused90: 1, errors90: 1, installations: 2, polls90: 0 });
    expect(page.rows[0].byKind90).toMatchObject({ checkout: 3, push: 1, connect: 0 });
    expect(page.rows[1]).toMatchObject({ id: "b", opsTotal: 0, ops90: 0, polls90: 7, installations: 0 });
    expect(c.$queryRaw).toHaveBeenCalledTimes(2);
    expect(c.offlineActivity.groupBy.mock.calls[0][0].where).toEqual({ userId: { in: ["a", "b"] }, at: { gte: SINCE } });
    expect(c.offlineUserStatDaily.groupBy.mock.calls[0][0].where).toEqual({ userId: { in: ["a", "b"] }, kind: "status", day: { gte: SINCE } });
  });

  it("a page past the end is clamped to the last page", async () => {
    const c = stubClient();
    c.$queryRaw.mockResolvedValueOnce([{ total: 3 }]).mockResolvedValueOnce([]);
    expect(await loadArbiterSummary(asClient(c), { page: 9, pageSize: 2, now: NOW })).toMatchObject({ page: 2, totalPages: 2, rows: [] });
  });

  it("loadRecentArbiters: the first page of the given size", async () => {
    const c = stubClient();
    c.$queryRaw.mockResolvedValueOnce([{ total: 0 }]);
    expect(await loadRecentArbiters(asClient(c), 10, NOW)).toEqual([]);
  });
});

describe("loadArbiterActivity", () => {
  it("an unknown account: one query, account null", async () => {
    const c = stubClient();
    c.user.findUnique.mockResolvedValue(null);
    const a = await loadArbiterActivity(asClient(c), "nope", { now: NOW });
    expect(a.account).toBeNull();
    expect(a.timeline.rows).toEqual([]);
    expect(c.offlineActivity.aggregate).not.toHaveBeenCalled();
  });

  it("summary, installations, polls, the filtered timeline and which targets still exist", async () => {
    const c = stubClient();
    c.user.findUnique.mockResolvedValue({ id: "a", name: "Anna", email: "anna@x.test", role: "ARBITER" });
    c.offlineActivity.aggregate.mockResolvedValue({ _count: { _all: 4 }, _min: { at: new Date("2026-03-01T10:00:00Z") }, _max: { at: new Date("2026-12-17T10:00:00Z") } });
    c.offlineUserStatDaily.aggregate.mockResolvedValue({ _min: { day: new Date("2026-02-01T00:00:00Z") }, _max: { day: new Date("2026-12-18T00:00:00Z") } });
    c.offlineActivity.groupBy
      .mockResolvedValueOnce([{ kind: "checkout", outcome: "refused", _count: { _all: 1 } }, { kind: "push", outcome: "ok", _count: { _all: 2 } }])
      .mockResolvedValueOnce([
        { installationId: "i1", appVersion: "0.3.0", os: "win-x64", _count: { _all: 1 }, _min: { at: new Date("2026-03-01T10:00:00Z") }, _max: { at: new Date("2026-03-01T10:00:00Z") } },
        { installationId: "i1", appVersion: "0.4.0", os: "win-x64", _count: { _all: 3 }, _min: { at: new Date("2026-12-01T10:00:00Z") }, _max: { at: new Date("2026-12-17T10:00:00Z") } },
      ]);
    c.offlineUserStatDaily.findMany.mockResolvedValue([{ day: new Date("2026-12-18T00:00:00Z"), count: 5 }]);
    c.offlineActivity.count.mockResolvedValue(3);
    const row = (id: string, targetType: string | null, targetId: string | null) => ({
      id, at: new Date("2026-12-17T10:00:00Z"), kind: "checkout", outcome: "ok", status: 200, code: null, source: "app",
      installationId: "i1", appVersion: "0.4.0", os: "win-x64", device: null, targetType, targetId, targetName: `name-${id}`,
    });
    c.offlineActivity.findMany.mockResolvedValue([row("r1", "tournament", "t-live"), row("r2", "tournament", "t-gone"), row("r3", "event", "e1"), row("r4", "ratingList", "rl")]);
    c.tournament.findMany.mockResolvedValue([{ id: "t-live" }]);
    c.event.findMany.mockResolvedValue([{ id: "e1" }]);

    const a = await loadArbiterActivity(asClient(c), "a", { page: 1, pageSize: 50, kind: "checkout", outcome: "ok", now: NOW });
    expect(a.account).toEqual({ id: "a", name: "Anna", email: "anna@x.test", role: "ARBITER" });
    expect(a.counts).toMatchObject({
      opsTotal: 4, ops90: 3, refused90: 1, errors90: 0, polls90: 5, installations: 1,
      firstAt: new Date("2026-02-01T00:00:00Z"), lastAt: new Date("2026-12-18T00:00:00Z"),
    });
    expect(a.installations.map((i) => i.appVersion)).toEqual(["0.4.0", "0.3.0"]);
    expect(a.polls).toEqual([{ day: "2026-12-18", count: 5 }]);
    expect(c.offlineActivity.count.mock.calls[0][0].where).toEqual({ userId: "a", kind: "checkout", outcome: "ok" });
    expect(c.offlineActivity.findMany.mock.calls[0][0]).toMatchObject({ orderBy: [{ at: "desc" }, { id: "desc" }], skip: 0, take: 50 });
    expect(a.timeline.rows.map((r) => [r.id, r.targetExists])).toEqual([["r1", true], ["r2", false], ["r3", true], ["r4", false]]);
    expect(c.tournament.findMany.mock.calls[0][0].where).toEqual({ id: { in: ["t-live", "t-gone"] } });
    expect(a.filters).toEqual({ kind: "checkout", outcome: "ok" });
  });

  it("an account without activity: zero counts, no timeline read", async () => {
    const c = stubClient();
    c.user.findUnique.mockResolvedValue({ id: "a", name: "Anna", email: "anna@x.test", role: "PLAYER" });
    c.offlineActivity.aggregate.mockResolvedValue({ _count: { _all: 0 }, _min: { at: null }, _max: { at: null } });
    c.offlineUserStatDaily.aggregate.mockResolvedValue({ _min: { day: null }, _max: { day: null } });
    c.offlineActivity.groupBy.mockResolvedValue([]);
    c.offlineUserStatDaily.findMany.mockResolvedValue([]);
    c.offlineActivity.count.mockResolvedValue(0);
    const a = await loadArbiterActivity(asClient(c), "a", { now: NOW });
    expect(a.counts).toMatchObject({ opsTotal: 0, firstAt: null, lastAt: null, installations: 0 });
    expect(c.offlineActivity.findMany).not.toHaveBeenCalled();
    expect(c.tournament.findMany).not.toHaveBeenCalled();
  });
});
