/**
 * GET /api/public/leaderboards — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 apiError.internalServerError that goes through the admin-alerting
 * errorResponse.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const queryRaw = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { $queryRaw: (...a: unknown[]) => queryRaw(...a) },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { Prisma } from "@/generated/prisma/client";
import { movedOutRowSql } from "@/lib/event/moved-out";
import { GET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/public/leaderboards error contract", () => {
  test("returns the mapped rows", async () => {
    queryRaw.mockResolvedValue([
      { playerId: "p1", name: "Anna", wins: BigInt(3), events: BigInt(2), points: 3.5 },
    ]);
    const res = await GET(new Request("http://localhost/api/public/leaderboards"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [{ playerId: "p1", name: "Anna", wins: 3, events: 2, points: 3.5 }],
    });
  });

  test("events: a player moved within an event (A's withdrawn row + B's row) counts that event once", async () => {
    queryRaw.mockResolvedValue([]);
    await GET(new Request("http://localhost/api/public/leaderboards"));
    const [strings, ...values] = queryRaw.mock.calls[0] as [TemplateStringsArray, ...never[]];
    const text = Prisma.sql(strings, ...values).sql;
    const nameEvents = text.slice(text.indexOf("name_events AS"));
    // The moved-out rule (src/lib/event/moved-out.ts), over every tournament like the rest of this query.
    expect(nameEvents).toContain(`NOT ${movedOutRowSql({ player: "pl", tournament: "t" }).sql}`);
  });

  test("test copies (docs/plans/arbiter-flexibility.md, Phase 6) count neither points nor events", async () => {
    queryRaw.mockResolvedValue([]);
    await GET(new Request("http://localhost/api/public/leaderboards"));
    const [strings, ...values] = queryRaw.mock.calls[0] as [TemplateStringsArray, ...never[]];
    const text = Prisma.sql(strings, ...values).sql;
    const results = text.slice(0, text.indexOf("aggregated AS"));
    // Both colour branches of the points, and the events count.
    expect(results.match(/t\."isTestCopy" = false/g)?.length).toBe(2);
    expect(text.slice(text.indexOf("name_events AS"))).toContain(`t."isTestCopy" = false`);
  });

  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    queryRaw.mockRejectedValue(new Error("db down"));
    const res = await GET(new Request("http://localhost/api/public/leaderboards"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/leaderboards", status: 500 },
    });
  });
});
