/**
 * GET /api/public/clubs/** — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 apiError.internalServerError through the admin-alerting errorResponse;
 * the talent-pipeline.json 400 carries the Zod issues array as `details` (was
 * `flatten()`); a 429 stays a plain 429 with Retry-After and never alerts.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const consumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a),
}));
const clubFindMany = vi.fn();
const clubFindFirst = vi.fn();
const clubCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    club: {
      findMany: (...a: unknown[]) => clubFindMany(...a),
      findFirst: (...a: unknown[]) => clubFindFirst(...a),
      count: (...a: unknown[]) => clubCount(...a),
    },
  },
}));
const getRatingStats = vi.fn();
vi.mock("@/lib/clubs/rating-stats", () => ({
  getRatingStats: (...a: unknown[]) => getRatingStats(...a),
}));
vi.mock("@/lib/clubs/load-club-roster", () => ({
  loadClubRoster: vi.fn(async () => []),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET as directoryGET } from "../route";
import { GET as exportGET } from "../export.json/route";
import { GET as mapGET } from "../map/route";
import { GET as statsGET } from "../stats/route";
import { GET as pipelineGET } from "../talent-pipeline.json/route";
import { GET as profileGET } from "../[slugOrId]/route";
import { GET as rosterExportGET } from "../[slugOrId]/export.json/route";

type Handler = (req: Request, ctx: { params: Promise<{ slugOrId: string }> }) => Promise<Response>;
const ctx = () => ({ params: Promise.resolve({ slugOrId: "osg" }) });
const req = (path: string) => new Request(`http://localhost/api/public/clubs${path}`);

const ROUTES: [string, Handler, string][] = [
  ["GET /api/public/clubs", directoryGET as unknown as Handler, ""],
  ["GET /api/public/clubs/export.json", exportGET as unknown as Handler, "/export.json"],
  ["GET /api/public/clubs/map", mapGET as unknown as Handler, "/map"],
  ["GET /api/public/clubs/stats", statsGET as unknown as Handler, "/stats"],
  ["GET /api/public/clubs/talent-pipeline.json", pipelineGET as unknown as Handler, "/talent-pipeline.json"],
  ["GET /api/public/clubs/[slugOrId]", profileGET as unknown as Handler, "/osg"],
  ["GET /api/public/clubs/[slugOrId]/export.json", rosterExportGET as unknown as Handler, "/osg/export.json"],
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

describe("GET /api/public/clubs/** error contract", () => {
  test.each(ROUTES)("%s: an unexpected failure → 500 with an admin alert", async (label, GET, path) => {
    const boom = new Error("db down");
    clubFindMany.mockRejectedValue(boom);
    clubFindFirst.mockRejectedValue(boom);
    clubCount.mockRejectedValue(boom);
    getRatingStats.mockRejectedValue(boom);
    const res = await GET(req(path), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });

  test.each(ROUTES)("%s: 429 keeps Retry-After and does not alert", async (_label, GET, path) => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 4500 });
    const res = await GET(req(path), ctx());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(await res.json()).toEqual({ error: "apiError.tooManyRequests" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("talent-pipeline.json: an unknown sort → 400 apiError.invalidRequest with the issues array", async () => {
    const res = await pipelineGET(req("/talent-pipeline.json?sort=bogus"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("apiError.invalidRequest");
    expect(Array.isArray(body.details)).toBe(true);
    expect(body.details[0].path).toEqual(["sort"]);
    expect(clubFindMany).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
