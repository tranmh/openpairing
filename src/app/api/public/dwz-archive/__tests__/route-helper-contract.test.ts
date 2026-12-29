/**
 * GET /api/public/dwz-archive/** — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 apiError.internalServerError through the admin-alerting errorResponse.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/legacy-archive/rate-limit", () => ({
  checkArchiveRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}));
vi.mock("@/lib/legacy-archive/queries", () => {
  const boom = () => Promise.reject(new Error("db down"));
  return {
    listArchiveTournaments: vi.fn(boom),
    getArchiveTournament: vi.fn(boom),
    getArchivePlayer: vi.fn(boom),
  };
});

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET as listGET } from "../tournaments/route";
import { GET as detailGET } from "../tournaments/[id]/route";
import { GET as playerGET } from "../players/[pkz]/route";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/public/dwz-archive/** error contract", () => {
  test.each<[string, Handler, string, Record<string, string>]>([
    ["GET /api/public/dwz-archive/tournaments", listGET as Handler, "tournaments", {}],
    ["GET /api/public/dwz-archive/tournaments/[id]", detailGET as Handler, "tournaments/42", { id: "42" }],
    ["GET /api/public/dwz-archive/players/[pkz]", playerGET as Handler, "players/10001", { pkz: "10001" }],
  ])("%s: an unexpected failure → 500 with an admin alert", async (label, GET, path, params) => {
    const res = await GET(new Request(`http://localhost/api/public/dwz-archive/${path}`), {
      params: Promise.resolve(params),
    });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });
});
