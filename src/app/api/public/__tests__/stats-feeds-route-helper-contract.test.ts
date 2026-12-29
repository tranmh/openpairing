/**
 * /api/public/stats, /api/public/tournaments.ics, /api/public/tournaments.rss
 * and /api/public/tournaments/map — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): every 5xx goes through the
 * admin-alerting errorResponse. For the iCal and RSS feeds this also turns
 * the plain-text "Internal server error" body into the JSON
 * `{ error: common.internalServerError }`; the iCal build-error 500 keeps
 * its `{ error }` JSON body.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const tournamentFindMany = vi.fn();
const tournamentCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findMany: (...a: unknown[]) => tournamentFindMany(...a),
      count: (...a: unknown[]) => tournamentCount(...a),
      findFirst: vi.fn(),
      groupBy: vi.fn(),
    },
    player: { count: vi.fn() },
    pairing: { count: vi.fn() },
  },
}));
const buildCalendar = vi.fn();
vi.mock("@/lib/landing/ical", () => ({
  buildCalendar: (...a: unknown[]) => buildCalendar(...a),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";

const req = (path: string) => new Request(`http://localhost:3000/api/public/${path}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("public stats/feeds: unexpected failure → alerting 500", () => {
  const cases = [
    { label: "GET /api/public/stats", ns: "apiError", call: async () => (await import("../stats/route")).GET(req("stats")) },
    { label: "GET /api/public/tournaments.ics", ns: "common", call: async () => (await import("../tournaments.ics/route")).GET(req("tournaments.ics")) },
    { label: "GET /api/public/tournaments.rss", ns: "common", call: async () => (await import("../tournaments.rss/route")).GET(req("tournaments.rss")) },
    { label: "GET /api/public/tournaments/map", ns: "apiError", call: async () => (await import("../tournaments/map/route")).GET(req("tournaments/map")) },
  ];

  it.each(cases)("$label", async ({ label, ns, call }) => {
    tournamentFindMany.mockRejectedValue(new Error("db down"));
    tournamentCount.mockRejectedValue(new Error("db down"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: `${ns}.internalServerError` });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });

  it("tournaments.ics: a calendar build error keeps its { error } body and alerts", async () => {
    tournamentFindMany.mockResolvedValue([]);
    buildCalendar.mockReturnValue({ value: "", error: "ics build failed" });
    const { GET } = await import("../tournaments.ics/route");
    const res = await GET(req("tournaments.ics"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "ics build failed" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/tournaments.ics", status: 500 },
    });
  });
});
