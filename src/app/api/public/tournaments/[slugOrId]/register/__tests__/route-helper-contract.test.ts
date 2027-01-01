/**
 * register + register-team — approved error-contract change of the
 * route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md): an
 * unexpected failure answers the same 500 common.internalServerError, now
 * through the admin-alerting errorResponse. The Zod 400 keeps its
 * detail-less apiError.invalidRegistrationData shape.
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
// Signed out; no limits here (src/lib/registration/__tests__/self-registration.pglite.test.ts has both).
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/address-limit", () => ({ addressMayTry: async () => true, mailboxMayTry: async () => true }));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRow: async () => null }));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) => mockResolve(...a),
}));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: vi.fn(async () => "captain@example.com"),
}));
vi.mock("@/lib/invite-token", () => ({
  checkInviteAccess: vi.fn(() => ({ allowed: true })),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/email-templates", () => ({
  registrationReceivedEmail: vi.fn(async () => "<html/>"),
}));
vi.mock("@/lib/landing/ical", () => ({
  buildSingleEvent: vi.fn(() => ({ value: undefined })),
}));
vi.mock("@/lib/landing/base-url", () => ({
  getBaseUrl: vi.fn(() => "http://localhost:3000"),
}));
vi.mock("@/lib/profile/load-profile-data", () => ({
  recognizeReturningPlayer: vi.fn(async () => null),
}));
const mockFindOrCreate = vi.fn();
vi.mock("@/lib/profile/user-resolver", () => ({
  findOrCreatePlayerUser: (...a: unknown[]) => mockFindOrCreate(...a),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), portalActor: vi.fn() }));

const mockTeamRegFindMany = vi.fn();
const mockTransaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    teamRegistration: { findMany: (...a: unknown[]) => mockTeamRegFindMany(...a) },
    $transaction: (...a: unknown[]) => mockTransaction(...a),
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as registerPOST } from "../route";
import { GET as teamGET, POST as teamPOST } from "../../register-team/route";

type Res = { status: number; body: Record<string, unknown> };
const params = { params: Promise.resolve({ slugOrId: "t1" }) };
const request = (body: unknown) =>
  ({ json: async () => body, url: "http://localhost:3000/x" }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockResolve.mockResolvedValue({
    id: "t1",
    type: "SWISS_TEAM",
    status: "SETUP",
    registrationOpen: true,
    allowTeamRegistration: true,
    registrationDeadline: null,
    rulesVersion: null,
    privacyVersion: "v1",
  });
  mockFindOrCreate.mockResolvedValue({ id: "u1" });
});

describe("POST /register error contract", () => {
  it("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    mockFindOrCreate.mockRejectedValue(new Error("db down"));
    const res = (await registerPOST(request({ name: "Anna", acceptedPrivacyVersion: "v1" }), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/public/tournaments/[slugOrId]/register", status: 500 },
    });
  });

  it("an invalid body → 400 apiError.invalidRegistrationData without details or alert", async () => {
    const res = (await registerPOST(request({ name: "" }), params)) as unknown as Res;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidRegistrationData" });
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("register-team error contract", () => {
  it("POST: an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    mockFindOrCreate.mockRejectedValue(new Error("db down"));
    const res = (await teamPOST(request({}), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/public/tournaments/[slugOrId]/register-team", status: 500 },
    });
  });

  it("POST: an invalid body → 400 apiError.invalidRegistrationData without details or alert", async () => {
    const res = (await teamPOST(request({ teamName: "" }), params)) as unknown as Res;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidRegistrationData" });
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("GET: an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    mockTeamRegFindMany.mockRejectedValue(new Error("db down"));
    const res = (await teamGET(request(null), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/tournaments/[slugOrId]/register-team", status: 500 },
    });
  });
});
