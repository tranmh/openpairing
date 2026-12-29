/**
 * PUT …/push/follows and POST …/push/follows/query (docs/plans/web-push-notifications.md §4):
 * push disabled → 404, unknown / draft tournament → 404, rate limits → 429
 * with Retry-After, body validation → 400 { error, details }, foreign ids →
 * 400 with the push key, and the fire-and-forget confirmation that never
 * fails the request.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({
      body,
      status: init?.status ?? 200,
      headers: init?.headers ?? {},
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => (ns ? `${ns}.${key}` : key)),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  pushEnabled: vi.fn(),
  rateLimit: vi.fn(),
  playerFindMany: vi.fn(),
  teamFindMany: vi.fn(),
  replaceFollows: vi.fn(),
  readFollows: vi.fn(),
  confirm: vi.fn(),
  rateLimitStore: new Map<string, { key: string; count: number; windowStart: Date }>(),
}));
vi.mock("@/lib/public/resolve-public-tournament", () => ({ resolvePublicTournamentForApi: mocks.resolve }));
vi.mock("@/lib/push/config", () => ({ pushEnabled: mocks.pushEnabled }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: mocks.rateLimit }));
vi.mock("@/lib/db", () => {
  // An in-memory `rateLimitEntry` table, so the real `consumeRateLimit` counts (hall tests below).
  type Entry = { key: string; count: number; windowStart: Date };
  const store = mocks.rateLimitStore;
  const rateLimitEntry = {
    findUnique: async ({ where }: { where: { key: string } }) => store.get(where.key) ?? null,
    upsert: async ({ where, create }: { where: { key: string }; create: Entry }) => {
      store.set(where.key, { ...create });
    },
    update: async ({ where, data }: { where: { key: string }; data: { count: number } }) => {
      const entry = store.get(where.key);
      if (entry) entry.count = data.count;
    },
    deleteMany: async ({ where }: { where: { key: string } }) => {
      store.delete(where.key);
    },
  };
  // The limiter's atomic count (finding 99: one INSERT … ON CONFLICT … RETURNING), modelled on the
  // same table from its bound values [id, key, now, cutoff, cutoff, now, cutoff, max].
  const $queryRaw = async (_sql: TemplateStringsArray, ...values: unknown[]) => {
    const [, key, nowTs, cutoffTs, , , , max] = values as [string, string, string, string, string, string, string, number];
    const now = new Date(nowTs);
    const entry = store.get(key);
    if (!entry || entry.windowStart <= new Date(cutoffTs)) {
      store.set(key, { key, count: 1, windowStart: now });
      return [{ count: 1 }];
    }
    if (entry.count >= max) return [];
    entry.count += 1;
    return [{ count: entry.count }];
  };
  return {
    db: { player: { findMany: mocks.playerFindMany }, team: { findMany: mocks.teamFindMany }, rateLimitEntry, $queryRaw },
  };
});
vi.mock("@/lib/push/follow-store", () => ({ replaceFollows: mocks.replaceFollows, readFollows: mocks.readFollows }));
vi.mock("@/lib/push/confirm", () => ({ sendFollowConfirmation: mocks.confirm }));

import { PUT } from "../route";
import { POST } from "../query/route";

type Res = { status: number; body: Record<string, unknown>; headers: Record<string, string> };
const params = { params: Promise.resolve({ slugOrId: "stadt" }) };
const request = (json: unknown, ip = "1.2.3.4") =>
  ({
    json: vi.fn(async () => json),
    headers: new Headers({ "x-forwarded-for": ip }),
  }) as unknown as Request;

const P256DH = Buffer.from([0x04, ...Array.from({ length: 64 }, (_, i) => i)]).toString("base64url");
const AUTH = Buffer.from(Array.from({ length: 16 }, (_, i) => i + 1)).toString("base64url");
const SUBSCRIPTION = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: P256DH, auth: AUTH } };
const TOURNAMENT = { id: "T1", name: "Stadt", publicSlug: "stadt" };

const put = (body: unknown) => PUT(request(body), params) as unknown as Promise<Res>;
const realRateLimit = async () => {
  const actual = await vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit");
  mocks.rateLimit.mockImplementation(actual.consumeRateLimit);
};
const device = (i: number) => ({ ...SUBSCRIPTION, endpoint: `https://fcm.googleapis.com/fcm/send/device-${i}` });
const query = (body: unknown) => POST(request(body), params) as unknown as Promise<Res>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rateLimitStore.clear();
  mocks.pushEnabled.mockReturnValue(true);
  mocks.resolve.mockResolvedValue(TOURNAMENT);
  mocks.rateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mocks.playerFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
  mocks.teamFindMany.mockResolvedValue([]);
  mocks.replaceFollows.mockResolvedValue({
    subscriptionId: "sub1",
    created: true,
    targets: [{ playerId: "p1", name: "Anna" }],
  });
  mocks.readFollows.mockResolvedValue([{ playerId: "p1", name: "Anna" }]);
  mocks.confirm.mockResolvedValue("sent");
});

describe("PUT /push/follows", () => {
  it("saves the follow set, sends the confirmation and answers the targets", async () => {
    const res = await put({ subscription: SUBSCRIPTION, locale: "en-US", targets: [{ playerId: "p1" }] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ targets: [{ playerId: "p1", name: "Anna" }] });
    expect(mocks.replaceFollows).toHaveBeenCalledWith("T1", SUBSCRIPTION, "en", [{ playerId: "p1" }]);
    expect(mocks.confirm).toHaveBeenCalledWith({
      subscriptionId: "sub1",
      subscription: SUBSCRIPTION,
      locale: "en",
      tournament: TOURNAMENT,
      targets: [{ playerId: "p1", name: "Anna" }],
    });
    expect(mocks.rateLimit).toHaveBeenCalledWith("push-follow:ip:1.2.3.4", 600, 15 * 60 * 1000);
    expect(mocks.rateLimit).toHaveBeenCalledWith("push-follow:tournament:T1", 2000, 15 * 60 * 1000);
    expect(mocks.rateLimit).toHaveBeenCalledWith(
      expect.stringMatching(/^push-follow:device:[0-9a-f]{64}$/),
      20,
      15 * 60 * 1000,
    );
  });

  it("answers 200 although the confirmation push fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.confirm.mockRejectedValue(new Error("push service down"));
    const res = await put({ subscription: SUBSCRIPTION, locale: "de", targets: [{ playerId: "p1" }] });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 0));
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("unfollows with an empty set and sends no confirmation", async () => {
    mocks.replaceFollows.mockResolvedValue({ subscriptionId: null, created: false, targets: [] });
    const res = await put({ subscription: SUBSCRIPTION, locale: "de", targets: [] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ targets: [] });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("404 when push is not configured, before any lookup", async () => {
    mocks.pushEnabled.mockReturnValue(false);
    const res = await put({ subscription: SUBSCRIPTION, targets: [] });
    expect(res).toMatchObject({ status: 404, body: { error: "push.api.disabled" } });
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it("404 for an unknown or draft tournament", async () => {
    mocks.resolve.mockResolvedValue(null);
    const res = await put({ subscription: SUBSCRIPTION, targets: [] });
    expect(res).toMatchObject({ status: 404, body: { error: "apiError.tournamentNotFound" } });
  });

  it.each([
    [0, "IP"],
    [1, "tournament"],
  ])("429 with Retry-After when the %s limit (%s) is spent", async (index) => {
    mocks.rateLimit.mockImplementation(async () => ({ allowed: true, retryAfterMs: 0 }));
    mocks.rateLimit.mockImplementationOnce(async () =>
      index === 0 ? { allowed: false, retryAfterMs: 61_500 } : { allowed: true, retryAfterMs: 0 },
    );
    if (index === 1) mocks.rateLimit.mockImplementationOnce(async () => ({ allowed: false, retryAfterMs: 61_500 }));
    const res = await put({ subscription: SUBSCRIPTION, targets: [] });
    expect(res.status).toBe(429);
    expect(res.headers["Retry-After"]).toBe("62");
    expect(res.body).toEqual({ error: "apiError.tooManyRequests" });
    expect(mocks.replaceFollows).not.toHaveBeenCalled();
  });

  it("400 { error, details } for a disallowed endpoint host", async () => {
    const res = await put({
      subscription: { ...SUBSCRIPTION, endpoint: "https://169.254.169.254/latest" },
      targets: [{ playerId: "p1" }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(mocks.replaceFollows).not.toHaveBeenCalled();
    // The per-device limit is taken only after the body validated.
    expect(mocks.rateLimit.mock.calls.some((c) => String(c[0]).startsWith("push-follow:device:"))).toBe(false);
  });

  it("400 with the push key for a player of another tournament", async () => {
    const res = await put({ subscription: SUBSCRIPTION, targets: [{ playerId: "foreign" }] });
    expect(res).toMatchObject({ status: 400, body: { error: "push.follow.unknownPlayer", code: "follow.unknownPlayer" } });
    expect(mocks.replaceFollows).not.toHaveBeenCalled();
  });

  it("checks targets against every player and team of the tournament, withdrawn included", async () => {
    await put({ subscription: SUBSCRIPTION, targets: [{ playerId: "p2" }] });
    expect(mocks.playerFindMany).toHaveBeenCalledWith({ where: { tournamentId: "T1" }, select: { id: true } });
    expect(mocks.teamFindMany).toHaveBeenCalledWith({ where: { tournamentId: "T1" }, select: { id: true } });
  });
});

describe("a tournament hall behind one public IP (real limiter, in-memory table)", () => {
  it("200 phones saving within one window from the same IP are all accepted", async () => {
    await realRateLimit();
    const statuses: number[] = [];
    for (let i = 0; i < 200; i++) {
      statuses.push((await put({ subscription: device(i), locale: "de", targets: [{ playerId: "p1" }] })).status);
    }
    expect(statuses.filter((s) => s !== 200)).toEqual([]);
  });

  it("400 dialog queries within one window from the same IP are all answered", async () => {
    await realRateLimit();
    const statuses: number[] = [];
    for (let i = 0; i < 400; i++) {
      statuses.push((await query({ endpoint: device(i % 200).endpoint })).status);
    }
    expect(statuses.filter((s) => s !== 200)).toEqual([]);
  });

  it("one device: the 21st save within the window is a 429 with Retry-After", async () => {
    await realRateLimit();
    const body = { subscription: device(1), locale: "de", targets: [{ playerId: "p1" }] };
    for (let i = 0; i < 20; i++) expect((await put(body)).status).toBe(200);
    const res = await put(body);
    expect(res.status).toBe(429);
    expect(Number(res.headers["Retry-After"])).toBeGreaterThan(0);
    expect(res.body).toEqual({ error: "apiError.tooManyRequests" });
    expect(mocks.replaceFollows).toHaveBeenCalledTimes(20);
  });

  it("the per-device key is a SHA-256 hash of the endpoint, never the endpoint itself", async () => {
    await put({ subscription: SUBSCRIPTION, locale: "de", targets: [{ playerId: "p1" }] });
    const keys = mocks.rateLimit.mock.calls.map((c) => String(c[0]));
    const hash = createHash("sha256").update(SUBSCRIPTION.endpoint).digest("hex");
    expect(keys).toContain(`push-follow:device:${hash}`);
    expect(keys.some((k) => k.includes(SUBSCRIPTION.endpoint))).toBe(false);
  });
});

describe("POST /push/follows/query", () => {
  it("answers the device's targets", async () => {
    const res = await query({ endpoint: SUBSCRIPTION.endpoint });
    expect(res).toMatchObject({ status: 200, body: { targets: [{ playerId: "p1", name: "Anna" }] } });
    expect(mocks.readFollows).toHaveBeenCalledWith("T1", SUBSCRIPTION.endpoint);
    expect(mocks.rateLimit).toHaveBeenCalledWith("push-follow-query:ip:1.2.3.4", 2400, 15 * 60 * 1000);
  });

  it("400 without an endpoint", async () => {
    const res = await query({});
    expect(res.status).toBe(400);
    expect(mocks.readFollows).not.toHaveBeenCalled();
  });

  it("404 when push is off or the tournament is not public", async () => {
    mocks.pushEnabled.mockReturnValue(false);
    expect((await query({ endpoint: "x" })).status).toBe(404);
    mocks.pushEnabled.mockReturnValue(true);
    mocks.resolve.mockResolvedValue(null);
    expect((await query({ endpoint: "x" })).status).toBe(404);
  });

  it("429 with Retry-After", async () => {
    mocks.rateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 1000 });
    const res = await query({ endpoint: "x" });
    expect(res.status).toBe(429);
    expect(res.headers["Retry-After"]).toBe("1");
  });
});
