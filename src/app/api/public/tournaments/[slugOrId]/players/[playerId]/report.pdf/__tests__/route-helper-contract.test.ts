/**
 * Personal report download — approved error-contract change of the
 * route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md): the
 * literal 500 reportUnavailable and any unexpected failure go through the
 * admin-alerting errorResponse. The 403/404 answers never alert, and the
 * success response stays the raw HTML `Response`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) => mockResolve(...a),
}));
const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...a: unknown[]) => mockGetPortalEmail(...a),
  getPortalPlayerId: vi.fn(async () => null),
}));
const mockBuild = vi.fn();
vi.mock("@/lib/reports/player-report", () => ({
  buildReportData: (...a: unknown[]) => mockBuild(...a),
  renderReportHtml: vi.fn(async () => "<html>report</html>"),
}));
const mockPlayerFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { player: { findUnique: (...a: unknown[]) => mockPlayerFindUnique(...a) } },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

type Res = { status: number; body: Record<string, unknown> };
const params = { params: Promise.resolve({ slugOrId: "t1", playerId: "p1" }) };
const LABEL = "GET /api/public/tournaments/[slugOrId]/players/[playerId]/report.pdf";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockResolve.mockResolvedValue({ id: "t1", status: "COMPLETED" });
  mockGetPortalEmail.mockResolvedValue("me@example.com");
  mockPlayerFindUnique.mockResolvedValue({
    id: "p1",
    email: "me@example.com",
    tournamentId: "t1",
    preferredLocale: null,
  });
});

describe("GET report.pdf error contract", () => {
  it("report data unavailable → 500 apiError.reportUnavailable with an admin alert", async () => {
    mockBuild.mockResolvedValue(null);
    const res = (await GET(new Request("http://x/"), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.reportUnavailable" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: LABEL, status: 500 },
    });
  });

  it("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    mockBuild.mockRejectedValue(new Error("db down"));
    const res = (await GET(new Request("http://x/"), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: LABEL, status: 500 },
    });
  });

  it("a foreign player → 403 without an alert", async () => {
    mockGetPortalEmail.mockResolvedValue("other@example.com");
    const res = (await GET(new Request("http://x/"), params)) as unknown as Res;
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "apiError.forbidden" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("success → the raw HTML Response", async () => {
    mockBuild.mockResolvedValue({});
    const res = await GET(new Request("http://x/"), params);
    expect(res).toBeInstanceOf(Response);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toBe("<html>report</html>");
  });
});

describe("GET report.pdf — the owner's address in another casing", () => {
  it("serves the report when Player.email differs from the cookie only in case", async () => {
    mockPlayerFindUnique.mockResolvedValue({ id: "p1", email: "Me@Example.com ", tournamentId: "t1", preferredLocale: null });
    mockBuild.mockResolvedValue({});
    const res = (await GET(new Request("http://x/"), params)) as unknown as Response;
    expect(res.status).toBe(200);
  });
});

// The report is the personal record of a finished tournament
// (docs/plans/player-journey-bundle.md, C1): answered for a COMPLETED
// tournament only, and never stored by a shared cache (it carries the
// player's results behind the portal cookie).
describe("GET report.pdf — finished tournaments only, never cached", () => {
  it.each(["SETUP", "IN_PROGRESS"])("a %s tournament → 409 apiError.reportNotYetAvailable, no report built", async (status) => {
    mockResolve.mockResolvedValue({ id: "t1", status });
    const res = (await GET(new Request("http://x/"), params)) as unknown as Res;
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "apiError.reportNotYetAvailable", code: "REPORT_NOT_YET_AVAILABLE" });
    expect(mockBuild).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("the report response is private, no-store", async () => {
    mockBuild.mockResolvedValue({});
    const res = await GET(new Request("http://x/"), params);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
