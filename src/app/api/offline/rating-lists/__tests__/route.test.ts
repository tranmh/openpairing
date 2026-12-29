/**
 * The rating-list routes of the offline app need an arbiter account
 * (docs/plans/offline-arbiter-activity.md): a PLAYER gets 403
 * ARBITER_ACCOUNT_REQUIRED, recorded for that account; an ARBITER gets the
 * list and the stream, recorded as ok; a resumed download (`?after=`) is the
 * same download and is not recorded; 401 and the 404 of a server that does
 * not sync record nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireAuth = vi.fn();
const isSyncServerOn = vi.fn();
const consumeRateLimit = vi.fn();
const resolveSetting = vi.fn();
const executeRaw = vi.fn();
const createActivity = vi.fn();
const LIST = { id: "rl1", type: "DWZ", validityPeriod: "2026-12", importedAt: "2026-12-01T00:00:00.000Z", entryCount: 3, contentHash: "h", approxBytes: 100 };

vi.mock("@/lib/auth-helpers", async (orig) => ({ ...(await orig<typeof import("@/lib/auth-helpers")>()), requireAuth: () => requireAuth() }));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: async () => ({ kind: "anonymous" }) }));
vi.mock("@/lib/offline/sync-server", () => ({ isSyncServerOn: () => isSyncServerOn() }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a) }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));
vi.mock("@/lib/offline/rating-list-serve", () => ({
  listOfflineRatingLists: async () => [LIST],
  claimDownloadSlot: () => ({ release: () => undefined }),
  ratingListEtag: () => '"e"',
  ratingListStream: () => new ReadableStream({ start: (c) => c.close() }),
}));
vi.mock("@/lib/db", () => ({
  db: {
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
    offlineActivity: { create: (a: unknown) => createActivity(a) },
    tournament: { findUnique: async () => null },
    event: { findUnique: async () => null },
    ratingList: { findUnique: async () => ({ type: "DWZ", validityPeriod: "2026-12" }) },
  },
}));

import { GET as list } from "../route";
import { GET as download } from "../[id]/download/route";
import { resetActivityCollapse } from "@/lib/offline/activity";

const INSTALLATION = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d";
const app = { "x-openpairing-installation": INSTALLATION, "x-openpairing-app-version": "0.3.0-abc1234", "x-openpairing-os": "linux-x64" };
const get = (path: string) => new Request(`http://localhost/api/offline/rating-lists${path}`, { headers: app }) as never;
const ctx = { params: Promise.resolve({ id: "rl1" }) };
const signedIn = (role: string, id = "u1") => ({ session: { user: { id, role } }, user: { id, role, email: "a@b.c", name: "A" }, authKind: "token" });
const rows = () => createActivity.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);

beforeEach(() => {
  resetActivityCollapse();
  isSyncServerOn.mockResolvedValue(true);
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  resolveSetting.mockResolvedValue(true);
  executeRaw.mockResolvedValue(1);
  createActivity.mockResolvedValue({});
  requireAuth.mockResolvedValue(signedIn("ARBITER"));
});
afterEach(() => {
  vi.clearAllMocks();
});

describe.each(["PLAYER", "VIEWER"])("a signed-in %s", (role) => {
  beforeEach(() => requireAuth.mockResolvedValue(signedIn(role, "p1")));

  it("the list: 403 ARBITER_ACCOUNT_REQUIRED, a refused row for the account", async () => {
    const res = await list(get(""), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "offlineSync.errors.ARBITER_ACCOUNT_REQUIRED", code: "ARBITER_ACCOUNT_REQUIRED" });
    expect(rows()).toEqual([expect.objectContaining({ userId: "p1", kind: "ratingListList", outcome: "refused", status: 403, code: "ARBITER_ACCOUNT_REQUIRED" })]);
  });

  it("the download: 403 ARBITER_ACCOUNT_REQUIRED, a refused row naming the list; no stream", async () => {
    const res = await download(get("/rl1/download"), ctx);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("ARBITER_ACCOUNT_REQUIRED");
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(rows()).toEqual([expect.objectContaining({ userId: "p1", kind: "ratingListDownload", outcome: "refused", targetType: "ratingList", targetId: "rl1" })]);
    expect(executeRaw).not.toHaveBeenCalled();
  });
});

describe.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("a signed-in %s", (role) => {
  beforeEach(() => requireAuth.mockResolvedValue(signedIn(role)));

  it("the list: 200 and an ok row", async () => {
    const res = await list(get(""), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    expect((await res.json()).lists).toEqual([LIST]);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u1", kind: "ratingListList", outcome: "ok", installationId: INSTALLATION })]);
  });

  it("the download: the stream, an ok row with the list's name, the anonymous count", async () => {
    const res = await download(get("/rl1/download"), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    expect(rows()).toEqual([expect.objectContaining({ kind: "ratingListDownload", outcome: "ok", targetId: "rl1", targetName: "DWZ 2026-12" })]);
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });
});

describe("what is not recorded", () => {
  it("a resumed download (?after=): neither a row nor the anonymous count", async () => {
    const res = await download(get("/rl1/download?after=e123"), ctx);
    expect(res.status).toBe(200);
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("no account (401) and a server that does not sync (404)", async () => {
    requireAuth.mockResolvedValue({ error: NextResponse.json({ error: "x" }, { status: 401 }) });
    expect((await list(get(""), { params: Promise.resolve({}) })).status).toBe(401);
    expect((await download(get("/rl1/download"), ctx)).status).toBe(401);
    isSyncServerOn.mockResolvedValue(false);
    expect((await list(get(""), { params: Promise.resolve({}) })).status).toBe(404);
    expect(createActivity).not.toHaveBeenCalled();
  });

  it("the list asked again within the hour (the card's poll during a download): one row", async () => {
    await list(get(""), { params: Promise.resolve({}) });
    await list(get(""), { params: Promise.resolve({}) });
    await list(get(""), { params: Promise.resolve({}) });
    expect(createActivity).toHaveBeenCalledTimes(1);
  });
});
