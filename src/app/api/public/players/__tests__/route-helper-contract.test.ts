/**
 * /api/public/players/** — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure
 * answers 500 apiError.internalServerError through the admin-alerting
 * errorResponse (the hand-written catches answered 500 without an alert),
 * while the 429 rate-limit answer stays a plain, non-alerting 4xx.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const consumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a),
}));
const loadPlayerBadgeData = vi.fn();
vi.mock("@/lib/public/player-badge-data", () => ({
  loadPlayerBadgeData: (...a: unknown[]) => loadPlayerBadgeData(...a),
}));
vi.mock("@/lib/db", () => ({ db: {} }));

import { notifyAdmin } from "@/lib/notify/notify-admin";

type Handler = (request: Request) => Promise<Response>;

const RATE_LIMITED: { path: string; load: () => Promise<{ GET: Handler }> }[] = [
  { path: "export.json", load: () => import("../export.json/route") },
  { path: "milestones.json", load: () => import("../milestones.json/route") },
  { path: "movers.json", load: () => import("../movers.json/route") },
  { path: "percentile-map.json", load: () => import("../percentile-map.json/route") },
  { path: "perf-gap.json", load: () => import("../perf-gap.json/route") },
  { path: "rankings-export.csv", load: () => import("../rankings-export.csv/route") },
  { path: "rankings-export.json", load: () => import("../rankings-export.json/route") },
  { path: "rankings.json", load: () => import("../rankings.json/route") },
  { path: "search", load: () => import("../search/route") },
  { path: "talent-index.json", load: () => import("../talent-index.json/route") },
  { path: "talents.json", load: () => import("../talents.json/route") },
];

const req = (path: string) => new Request(`http://localhost:3000/api/public/players/${path}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("public players routes: error contract", () => {
  it.each(RATE_LIMITED)("$path: an unexpected failure → 500 with an admin alert", async ({ path, load }) => {
    consumeRateLimit.mockRejectedValue(new Error("db down"));
    const { GET } = await load();
    const res = await GET(req(path));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: `GET /api/public/players/${path}`, status: 500 },
    });
  });

  it.each(RATE_LIMITED)("$path: 429 keeps Retry-After and does not alert", async ({ path, load }) => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 5000 });
    const { GET } = await load();
    const res = await GET(req(path));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(await res.json()).toEqual({ error: "apiError.tooManyRequests" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("[slugOrId]/badge.svg: an unexpected failure → 500 with an admin alert", async () => {
    loadPlayerBadgeData.mockRejectedValue(new Error("db down"));
    const { GET } = await import("../[slugOrId]/badge.svg/route");
    const res = await GET(req("dsb-1/badge.svg"), { params: Promise.resolve({ slugOrId: "dsb-1" }) });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/players/[slugOrId]/badge.svg", status: 500 },
    });
  });
});
