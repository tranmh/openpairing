/**
 * GET /api/public/tournaments — public list with query parsing. Pins the
 * CDN cache header and the error contract after the route-helper conversion
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 through the admin-alerting `errorResponse`.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({
      body,
      status: init?.status ?? 200,
      headers: init?.headers,
    })),
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const findMany = vi.fn();
const count = vi.fn();
const groupBy = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findMany: (...a: unknown[]) => findMany(...a),
      count: (...a: unknown[]) => count(...a),
      groupBy: (...a: unknown[]) => groupBy(...a),
    },
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

type Mock = { body: Record<string, unknown>; status: number; headers?: Record<string, string> };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  findMany.mockResolvedValue([]);
  count.mockResolvedValue(0);
  groupBy.mockResolvedValue([]);
});

describe("GET /api/public/tournaments", () => {
  test("parses and clamps the query, answers with a CDN-cacheable page", async () => {
    const res = (await GET(
      new Request("http://x/api/public/tournaments?page=0&pageSize=999&sort=bogus&type=SWISS,NOPE"),
    )) as unknown as Mock;
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ items: [], total: 0, page: 1, pageSize: 60 });
    expect(res.headers?.["Cache-Control"]).toBe("public, s-maxage=60, stale-while-revalidate=300");
    const args = findMany.mock.calls[0][0] as { where: { type?: unknown }; orderBy: unknown };
    expect(args.where.type).toEqual({ in: ["SWISS"] });
    expect(args.orderBy).toEqual({ dateFrom: { sort: "desc", nulls: "last" } });
  });

  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    count.mockRejectedValue(new Error("db down"));
    const res = (await GET(new Request("http://x/api/public/tournaments"))) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      category: "HTTP_5XX",
      context: { route: "GET /api/public/tournaments", status: 500 },
    });
  });
});
