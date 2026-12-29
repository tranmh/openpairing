/**
 * POST /api/tournaments/[id]/players — the three error-contract changes of
 * the route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md):
 * malformed JSON → 400 apiError.invalidJson (was 500), Zod `details` is the
 * issues array (was the raw ZodError), unexpected failures → 500 through the
 * admin-alerting errorResponse.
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
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const aggregate = vi.fn();
const roundCount = vi.fn();
const transaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { aggregate: (...a: unknown[]) => aggregate(...a) },
    round: { count: (...a: unknown[]) => roundCount(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../route";

type Mock = { body: Record<string, unknown>; status: number };
const params = Promise.resolve({ id: "t1" });
const request = (json: () => unknown) => ({ json: vi.fn(json) }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  aggregate.mockResolvedValue({ _max: { startingRank: 0 } });
  roundCount.mockResolvedValue(0);
});

describe("POST /players error contract", () => {
  test("malformed JSON → 400 apiError.invalidJson, no alert, no write", async () => {
    const res = (await POST(request(() => Promise.reject(new SyntaxError("bad"))), {
      params,
    })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  test("Zod failure → 400 common.validationFailed with the issues array", async () => {
    const res = (await POST(request(async () => ({ name: "" })), { params })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(transaction).not.toHaveBeenCalled();
  });

  test("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    aggregate.mockRejectedValue(new Error("db down"));
    const res = (await POST(request(async () => ({ name: "Anna" })), { params })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/players", status: 500 },
    });
  });
});
