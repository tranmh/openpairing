/** The per-account activity recorder: `tracked` + `noteSyncActor` (docs/plans/offline-arbiter-activity.md, Phase 1). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const executeRaw = vi.fn();
const createActivity = vi.fn();
const tournamentFind = vi.fn();
const eventFind = vi.fn();
const ratingListFind = vi.fn();
const resolveSetting = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
    offlineActivity: { create: (a: unknown) => createActivity(a) },
    tournament: { findUnique: (a: unknown) => tournamentFind(a) },
    event: { findUnique: (a: unknown) => eventFind(a) },
    ratingList: { findUnique: (a: unknown) => ratingListFind(a) },
  },
}));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));

import {
  ACTIVITY_LIMITS,
  ACTIVITY_RETENTION_MONTHS,
  COLLAPSE_WINDOW_MS,
  noteSyncActor,
  outcomeOf,
  recordActivity,
  refusalCodeOf,
  resetActivityCollapse,
  tracked,
  type SyncActor,
  type TrackedKind,
} from "../activity";
import { OFFLINE_ACTIVITY_RETENTION_MONTHS, offlineActivityCutoff, offlineUserStatDayCutoff } from "@/lib/jobs/offline-stats-prune";

const ID = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d";
const appHeaders = { "x-openpairing-installation": ID, "x-openpairing-app-version": "0.3.0-abc1234", "x-openpairing-os": "win-x64" };
const req = (h: Record<string, string> = appHeaders) => new Request("http://localhost/api/x", { method: "POST", headers: h });
const json = (body: unknown, status: number) => Response.json(body, { status });

/** A handler that notes `actor` (unless null) and answers `res`. */
const run = (kind: TrackedKind, res: Response, actor: Partial<SyncActor> | null = { userId: "u1" }, request = req()) =>
  tracked(kind, async (r: Request) => {
    if (actor) noteSyncActor(r, actor);
    return res;
  })(request);

const row = () => (createActivity.mock.calls[0][0] as { data: Record<string, unknown> }).data;
/** The SQL text of the n-th `$executeRaw` call (a tagged template: strings first). */
const sqlOf = (n: number) => (executeRaw.mock.calls[n][0] as TemplateStringsArray).join("?");

beforeEach(() => {
  executeRaw.mockResolvedValue(1);
  createActivity.mockResolvedValue({});
  tournamentFind.mockResolvedValue({ name: "Stadtmeisterschaft" });
  eventFind.mockResolvedValue({ name: "Schulschach" });
  ratingListFind.mockResolvedValue({ type: "DWZ", validityPeriod: "2026-12" });
  resolveSetting.mockResolvedValue(true);
  resetActivityCollapse();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("retention shared with the prune job (it does not import the offline code)", () => {
  it("is equal, the cutoffs 24 UTC months back", () => {
    expect(OFFLINE_ACTIVITY_RETENTION_MONTHS).toBe(ACTIVITY_RETENTION_MONTHS);
    expect(offlineActivityCutoff(new Date("2028-12-15T03:00:00Z")).toISOString()).toBe("2026-12-15T03:00:00.000Z");
    expect(offlineUserStatDayCutoff(new Date("2028-12-15T03:00:00Z")).toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });
});

describe("outcomeOf / refusalCodeOf", () => {
  it("maps the status", () => {
    expect([200, 204, 304, 400, 403, 409, 429, 500, 503].map(outcomeOf)).toEqual(["ok", "ok", "ok", "refused", "refused", "refused", "refused", "error", "error"]);
  });
  it("reads the code of a JSON refusal only", async () => {
    expect(await refusalCodeOf(json({ error: "x", code: "ALREADY_CHECKED_OUT" }, 409))).toBe("ALREADY_CHECKED_OUT");
    expect(await refusalCodeOf(json({ error: "x" }, 400))).toBeNull();
    expect(await refusalCodeOf(json({ code: 5 }, 400))).toBeNull();
    expect(await refusalCodeOf(new Response("not json", { status: 409, headers: { "content-type": "application/json" } }))).toBeNull();
    expect(await refusalCodeOf(new Response("{\"code\":\"X\"}", { status: 409, headers: { "content-type": "text/plain" } }))).toBeNull();
    expect(await refusalCodeOf(json({ code: "OK_BODY" }, 200))).toBeNull();
    expect(await refusalCodeOf(json({ code: "C".repeat(500) }, 409))).toHaveLength(ACTIVITY_LIMITS.code);
  });
});

describe("tracked: what is stored", () => {
  it("an app's success: one ok row with target, installation, version; the anonymous totals as countSync counted them", async () => {
    const res = json({ payload: {} }, 200);
    expect(await run("checkout", res, { userId: "u1", targetType: "tournament", targetId: "t1", device: "Laptop Saal 2" })).toBe(res);
    expect(createActivity).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({
      userId: "u1",
      kind: "checkout",
      outcome: "ok",
      status: 200,
      code: null,
      source: "app",
      installationId: ID,
      appVersion: "0.3.0-abc1234",
      os: "win-x64",
      device: "Laptop Saal 2",
      targetType: "tournament",
      targetId: "t1",
      targetName: "Stadtmeisterschaft",
    });
    expect(row().at).toBeInstanceOf(Date);
    expect(tournamentFind).toHaveBeenCalledWith({ where: { id: "t1" }, select: { name: true } });
    // recordSync: installation upsert + daily count.
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(sqlOf(0)).toContain(`"OfflineInstallation"`);
    expect(sqlOf(1)).toContain(`"OfflineStatDaily"`);
    expect(executeRaw.mock.calls[0]).toContain("u1");
  });

  it("a refusal: a refused row with the code, no anonymous count", async () => {
    await run("checkout", json({ error: "taken", code: "ALREADY_CHECKED_OUT" }, 409), { userId: "u1", targetType: "tournament", targetId: "t1" });
    expect(row()).toMatchObject({ outcome: "refused", status: 409, code: "ALREADY_CHECKED_OUT" });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("a 5xx: an error row, no anonymous count", async () => {
    await run("push", json({ error: "Interner Fehler" }, 500));
    expect(row()).toMatchObject({ kind: "push", outcome: "error", status: 500, code: null });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("a web caller (no app headers): a web row, no anonymous count", async () => {
    await run("payload", json({}, 200), { userId: "u1", targetType: "event", targetId: "e1" }, req({}));
    expect(row()).toMatchObject({ source: "web", installationId: null, appVersion: null, os: null, targetName: "Schulschach" });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("a name given by the route is taken as is; a rating list is named by type and period", async () => {
    await run("upload", json({}, 201), { userId: "u1", targetType: "tournament", targetId: "t9", targetName: "Open 2026" });
    expect(row()).toMatchObject({ targetName: "Open 2026" });
    expect(tournamentFind).not.toHaveBeenCalled();
    vi.clearAllMocks();
    createActivity.mockResolvedValue({});
    ratingListFind.mockResolvedValue({ type: "DWZ", validityPeriod: "2026-12" });
    await run("ratingListDownload", new Response("x", { status: 200 }), { userId: "u1", targetType: "ratingList", targetId: "r1" });
    expect(row()).toMatchObject({ targetType: "ratingList", targetName: "DWZ 2026-12" });
  });

  it("connect and the rating-list list are rows only (no anonymous kind)", async () => {
    await run("connect", json({}, 200));
    await run("ratingListList", json({}, 200));
    expect(createActivity).toHaveBeenCalledTimes(2);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("long strings are bounded", async () => {
    tournamentFind.mockResolvedValue({ name: "N".repeat(1000) });
    await run("checkout", json({}, 200), { userId: "u1", targetType: "tournament", targetId: "t".repeat(300), device: "D".repeat(300) });
    expect((row().device as string).length).toBe(ACTIVITY_LIMITS.device);
    expect((row().targetId as string).length).toBe(ACTIVITY_LIMITS.targetId);
    expect((row().targetName as string).length).toBe(ACTIVITY_LIMITS.targetName);
  });

  it("noteSyncActor merges a later note (the device after the body was read)", async () => {
    await tracked("checkout", async (r: Request) => {
      noteSyncActor(r, { userId: "u1", targetType: "tournament", targetId: "t1" });
      noteSyncActor(r, { device: "Brett-PC" });
      return json({}, 200);
    })(req());
    expect(row()).toMatchObject({ userId: "u1", targetId: "t1", device: "Brett-PC" });
  });
});

describe("tracked: the anonymous totals of the sync kinds stay as before this log", () => {
  it.each(["checkout", "push", "checkin", "release", "payload", "upload", "ratingListDownload"] as const)("%s: a 2xx with app headers counts the installation and the day under its kind", async (kind) => {
    await run(kind, json({}, kind === "upload" ? 201 : 200));
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(sqlOf(0)).toContain(`"OfflineInstallation"`);
    expect(sqlOf(1)).toContain(`"OfflineStatDaily"`);
    expect(executeRaw.mock.calls[1]).toContain(kind);
  });
  it("a 3xx / 4xx / 5xx counts nothing anonymously", async () => {
    for (const status of [304, 400, 403, 409, 413, 429, 500]) await run("push", new Response(null, { status }));
    expect(executeRaw).not.toHaveBeenCalled();
  });
});

describe("tracked: connect and the rating-list list are collapsed (the binary asks often)", () => {
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 19, 10) + ms);
  const note = (h: Record<string, string> = appHeaders, userId = "u1") => {
    const r = req(h);
    noteSyncActor(r, { userId });
    return r;
  };
  it("one ok row per account, installation and kind per hour; a refusal is always stored", async () => {
    await recordActivity(note(), "connect", json({}, 200), at(0));
    await recordActivity(note(), "connect", json({}, 200), at(60_000));
    await recordActivity(note(), "connect", json({ code: "X" }, 403), at(120_000));
    await recordActivity(note(), "ratingListList", json({}, 200), at(130_000));
    await recordActivity(note(), "ratingListList", json({}, 200), at(140_000));
    await recordActivity(note(appHeaders, "u2"), "connect", json({}, 200), at(150_000));
    await recordActivity(note({ ...appHeaders, "x-openpairing-installation": "1b2c3d4e-5f60-4a70-9c8d-0e1f2a3b4c5d" }), "connect", json({}, 200), at(160_000));
    await recordActivity(note({}), "connect", json({}, 200), at(170_000));
    await recordActivity(note(), "connect", json({}, 200), at(COLLAPSE_WINDOW_MS));
    const rows = createActivity.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
    expect(rows.map((r) => [r.kind, r.userId, r.outcome, r.installationId])).toEqual([
      ["connect", "u1", "ok", ID],
      ["connect", "u1", "refused", ID],
      ["ratingListList", "u1", "ok", ID],
      ["connect", "u2", "ok", ID],
      ["connect", "u1", "ok", "1b2c3d4e-5f60-4a70-9c8d-0e1f2a3b4c5d"],
      ["connect", "u1", "ok", null],
      ["connect", "u1", "ok", ID],
    ]);
  });
  it("other kinds are never collapsed", async () => {
    await recordActivity(note(), "push", json({}, 200), at(0));
    await recordActivity(note(), "push", json({}, 200), at(1000));
    expect(createActivity).toHaveBeenCalledTimes(2);
  });
});

describe("tracked: status polls are a per-account daily counter, not a row", () => {
  it("an app's 2xx poll: the account's day +1 and the anonymous status total (without an account, as before)", async () => {
    await run("status", json({ checkedOut: false }, 200));
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).toHaveBeenCalledTimes(3);
    const sqls = [0, 1, 2].map(sqlOf);
    const user = executeRaw.mock.calls[sqls.findIndex((s) => s.includes(`"OfflineUserStatDaily"`))];
    expect(user).toBeDefined();
    expect(user).toContain("u1");
    expect(user).toContain("status");
    const installation = executeRaw.mock.calls[sqls.findIndex((s) => s.includes(`"OfflineInstallation"`))];
    expect(installation).not.toContain("u1");
  });
  it("the dashboard's poll (web) and a refused poll count nothing", async () => {
    await run("status", json({}, 200), { userId: "u1" }, req({}));
    await run("status", json({ code: "X" }, 403));
    expect(executeRaw).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
  });
});

describe("tracked: when nothing is stored", () => {
  it("no actor noted (401 / 404 before the guard)", async () => {
    await run("checkout", json({ error: "x" }, 401), null);
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });
  it("skip (a resumed download), not even the anonymous count", async () => {
    await run("ratingListDownload", new Response("x", { status: 200 }), { userId: "u1", targetType: "ratingList", targetId: "r1", skip: true });
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });
  it("statistics off", async () => {
    resolveSetting.mockResolvedValue(false);
    await run("checkout", json({}, 200));
    expect(resolveSetting).toHaveBeenCalledWith("offline.statsEnabled");
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });
  it("the offline profile (not even the setting is read)", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    await run("checkout", json({}, 200));
    expect(resolveSetting).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });
});

describe("tracked never surfaces a failure and never changes the answer", () => {
  it("a throwing database, a throwing name read, a throwing setting", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    createActivity.mockRejectedValue(new Error("db down"));
    executeRaw.mockRejectedValue(new Error("db down"));
    tournamentFind.mockRejectedValue(new Error("db down"));
    const res = json({}, 200);
    expect(await run("checkout", res, { userId: "u1", targetType: "tournament", targetId: "t1" })).toBe(res);
    expect(await run("status", json({}, 200))).toBeInstanceOf(Response);
    resolveSetting.mockRejectedValue(new Error("settings down"));
    const res2 = json({ code: "X" }, 409);
    expect(await run("push", res2)).toBe(res2);
    expect(warn).toHaveBeenCalled();
  });
  it("a streamed 200 body is not consumed", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new TextEncoder().encode("line\n"));
        if (pulled >= 3) controller.close();
      },
    });
    const res = new Response(stream, { status: 200, headers: { "content-type": "text/csv" } });
    const pulledBefore = pulled;
    const out = await run("ratingListDownload", res, { userId: "u1", targetType: "ratingList", targetId: "r1" });
    expect(out).toBe(res);
    expect(out.bodyUsed).toBe(false);
    expect(pulled).toBeLessThanOrEqual(pulledBefore + 1);
    expect(await out.text()).toBe("line\nline\nline\n");
  });
  it("a refusal's body is still readable by the client after the code was read", async () => {
    const res = json({ error: "taken", code: "ALREADY_CHECKED_OUT" }, 409);
    const out = await run("checkout", res);
    expect(await out.json()).toEqual({ error: "taken", code: "ALREADY_CHECKED_OUT" });
    expect(row()).toMatchObject({ code: "ALREADY_CHECKED_OUT" });
  });
  it("passes the route context through", async () => {
    const ctx = { params: Promise.resolve({ id: "t1" }) };
    const handler = vi.fn(async () => json({}, 200));
    await tracked("push", handler)(req(), ctx);
    expect(handler).toHaveBeenCalledWith(expect.any(Request), ctx);
  });
});
