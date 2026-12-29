/**
 * Portal GET routes — approved error-contract change of the route-helper
 * sweep (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure
 * answers the same 500 common.internalServerError, now through the
 * admin-alerting errorResponse. 4xx answers still never alert.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
    redirect: vi.fn((url: URL) => ({ status: 307, redirect: String(url) })),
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
const mockVerify = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...a: unknown[]) => mockGetPortalEmail(...a),
  verifyAndSetCookie: (...a: unknown[]) => mockVerify(...a),
}));
vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));
vi.mock("@/lib/dwz/loader", () => ({ loadPlayerDwzHistory: vi.fn(async () => null) }));

const mockRegistrationFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    registration: { findMany: (...a: unknown[]) => mockRegistrationFindMany(...a) },
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET as portalGET } from "../route";
import { GET as verifyGET } from "../verify/route";

type Res = { status: number; body: Record<string, unknown> };
const params = { params: Promise.resolve({ slugOrId: "t1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockResolve.mockResolvedValue({ id: "t1", publicSlug: "t1", rounds: 5 });
  mockGetPortalEmail.mockResolvedValue("player@example.com");
});

describe("GET /portal error contract", () => {
  it("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    mockRegistrationFindMany.mockRejectedValue(new Error("db down"));
    const res = (await portalGET(new Request("http://x/"), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/tournaments/[slugOrId]/portal", status: 500 },
    });
  });

  it("no portal cookie → 401 without an alert", async () => {
    mockGetPortalEmail.mockResolvedValue(null);
    const res = (await portalGET(new Request("http://x/"), params)) as unknown as Res;
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "apiError.notAuthenticated" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});

describe("GET /portal/verify error contract", () => {
  it("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    mockVerify.mockRejectedValue(new Error("db down"));
    const res = (await verifyGET(new Request("http://x/?token=abc"), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/tournaments/[slugOrId]/portal/verify", status: 500 },
    });
  });
});
