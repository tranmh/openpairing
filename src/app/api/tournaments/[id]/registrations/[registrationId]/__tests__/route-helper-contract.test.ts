/**
 * PATCH /api/tournaments/[id]/registrations/[registrationId] — the three
 * error-contract changes of the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): malformed JSON → 400
 * apiError.invalidJson (was 500), Zod `details` is the issues array (was the
 * raw ZodError), unexpected failures → 500 through the admin-alerting
 * errorResponse.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  })),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const registrationFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    registration: { findUnique: (...a: unknown[]) => registrationFindUnique(...a) },
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { PATCH } from "../route";

type Mock = { body: Record<string, unknown>; status: number };
const params = Promise.resolve({ id: "t1", registrationId: "r1" });
const request = (json: () => unknown) => ({ json: vi.fn(json) }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("PATCH /registrations/[registrationId] error contract", () => {
  test("malformed JSON → 400 apiError.invalidJson, no alert, no lookup", async () => {
    const res = (await PATCH(request(() => Promise.reject(new SyntaxError("bad"))), {
      params,
    })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(registrationFindUnique).not.toHaveBeenCalled();
  });

  test("Zod failure → 400 apiError.invalidData with the issues array", async () => {
    const res = (await PATCH(request(async () => ({ status: "MAYBE" })), {
      params,
    })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.invalidData");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    registrationFindUnique.mockRejectedValue(new Error("db down"));
    const res = (await PATCH(request(async () => ({ status: "REJECTED" })), {
      params,
    })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: {
        route: "PATCH /api/tournaments/[id]/registrations/[registrationId]",
        status: 500,
      },
    });
  });
});
