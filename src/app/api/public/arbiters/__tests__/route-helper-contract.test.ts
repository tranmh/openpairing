/**
 * GET /api/public/arbiters/[slugOrId]/** — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): every 5xx goes through the
 * admin-alerting errorResponse. For the feed routes (.ics/.rss) that turns the
 * old plain-text "Internal server error" body into JSON
 * `{ error: common.internalServerError }`; the iCal builder failure keeps its
 * `{ error: <ics message> }` JSON body and now alerts. 404s stay as they were
 * (JSON apiError.notFound / plain-text "Not found").
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const resolveArbiterScope = vi.fn();
vi.mock("@/lib/arbiter/scope", () => ({
  resolveArbiterScope: (...a: unknown[]) => resolveArbiterScope(...a),
}));
vi.mock("@/lib/arbiter/aggregate", () => ({
  getArbiterTournamentWhere: vi.fn(async () => ({})),
}));
const tournamentFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { tournament: { findMany: (...a: unknown[]) => tournamentFindMany(...a) } },
}));
const buildCalendar = vi.fn();
vi.mock("@/lib/landing/ical", () => ({
  buildCalendar: (...a: unknown[]) => buildCalendar(...a),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET as statsGET } from "../[slugOrId]/stats/route";
import { GET as tournamentsGET } from "../[slugOrId]/tournaments/route";
import { GET as icsGET } from "../[slugOrId]/tournaments.ics/route";
import { GET as rssGET } from "../[slugOrId]/tournaments.rss/route";

type Handler = (req: Request, ctx: { params: Promise<{ slugOrId: string }> }) => Promise<Response>;
const ctx = () => ({ params: Promise.resolve({ slugOrId: "anna" }) });
const req = (path: string) => new Request(`http://localhost/api/public/arbiters/anna/${path}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  resolveArbiterScope.mockResolvedValue({ scope: { kind: "user", userId: "u1" } });
  tournamentFindMany.mockResolvedValue([]);
});

describe("GET /api/public/arbiters/[slugOrId]/** error contract", () => {
  test.each<[string, Handler, string, string]>([
    ["stats", statsGET as Handler, "stats", "apiError.internalServerError"],
    ["tournaments", tournamentsGET as Handler, "tournaments", "apiError.internalServerError"],
    ["tournaments.ics", icsGET as Handler, "tournaments.ics", "common.internalServerError"],
    ["tournaments.rss", rssGET as Handler, "tournaments.rss", "common.internalServerError"],
  ])("%s: an unexpected failure → JSON 500 with an admin alert", async (_n, GET, path, error) => {
    resolveArbiterScope.mockRejectedValue(new Error("db down"));
    const res = await GET(req(path), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: `GET /api/public/arbiters/[slugOrId]/${path}`, status: 500 },
    });
  });

  test("tournaments.ics: an iCal builder failure → 500 { error: <ics message> } with an admin alert", async () => {
    buildCalendar.mockReturnValue({ value: "", error: "bad date" });
    const res = await icsGET(req("tournaments.ics"), ctx());
    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "bad date" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/arbiters/[slugOrId]/tournaments.ics", status: 500 },
    });
  });

  test("unknown arbiter: JSON 404 for the API routes, plain-text 404 for the feeds, no alert", async () => {
    resolveArbiterScope.mockResolvedValue(null);
    for (const [GET, path] of [
      [statsGET, "stats"],
      [tournamentsGET, "tournaments"],
    ] as const) {
      const res = await (GET as Handler)(req(path), ctx());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "apiError.notFound" });
    }
    for (const [GET, path] of [
      [icsGET, "tournaments.ics"],
      [rssGET, "tournaments.rss"],
    ] as const) {
      const res = await (GET as Handler)(req(path), ctx());
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("Not found");
    }
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
