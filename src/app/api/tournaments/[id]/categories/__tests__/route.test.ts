/**
 * GET/PUT /api/tournaments/[id]/categories — error contract after the
 * route-helper conversion (docs/plans/api-route-helpers-sweep-guide.md):
 * guard order and lazy body parsing, malformed JSON → 400, Zod details are
 * the issues array, unexpected failures → alerting 500.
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
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const findMany = vi.fn();
const transaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    categoryConfig: { findMany: (...a: unknown[]) => findMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import {
  requireConfigPermission,
  requireTournamentAccess,
  requireTournamentReadAccess,
} from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET, PUT } from "../route";

type Mock = { body: Record<string, unknown>; status: number };
const params = Promise.resolve({ id: "t1" });

function request(json: () => unknown): Request {
  return { json: vi.fn(json) } as unknown as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({
    permission: "READ_ONLY",
    session: { user: { id: "u2" } },
  } as never);
  vi.mocked(requireConfigPermission).mockResolvedValue(null);
  findMany.mockResolvedValue([]);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      $queryRaw: vi.fn(async () => [{ type: "SWISS" }]),
      categoryConfig: { findMany: vi.fn(async () => []), deleteMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    }),
  );
});

describe("GET categories", () => {
  test("returns the configs through the read-tier guard", async () => {
    findMany.mockResolvedValue([{ id: "c1" }]);
    const res = (await GET(new Request("http://x"), { params })) as unknown as Mock;
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: "c1" }]);
    expect(requireTournamentReadAccess).toHaveBeenCalledWith("t1");
  });

  test("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    findMany.mockRejectedValue(new Error("db down"));
    const res = (await GET(new Request("http://x"), { params })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/tournaments/[id]/categories", status: 500 },
    });
  });
});

describe("PUT categories", () => {
  test("a guard denial is returned and the body is never read", async () => {
    const denied = { body: { error: "forbidden" }, status: 403 };
    vi.mocked(requireTournamentAccess).mockResolvedValue({ error: denied } as never);
    const req = request(() => ({ categories: [] }));
    expect(await PUT(req, { params })).toBe(denied);
    expect(req.json).not.toHaveBeenCalled();
  });

  test("an OPERATIONS collaborator gets the config-permission 403 before the body is read", async () => {
    const forbidden = { body: { error: "requiresFullAccess" }, status: 403 };
    vi.mocked(requireConfigPermission).mockResolvedValue(forbidden as never);
    const req = request(() => ({ categories: [] }));
    expect(await PUT(req, { params })).toBe(forbidden);
    expect(req.json).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("malformed JSON → 400 apiError.invalidJson, not 500", async () => {
    const req = request(() => Promise.reject(new SyntaxError("Unexpected end of JSON input")));
    const res = (await PUT(req, { params })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(notifyAdmin).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  test("Zod-invalid body → 400 common.validationFailed with the issues array", async () => {
    const req = request(() => ({ categories: [{ type: "SHOE_SIZE", name: "X", maxValue: 1, priority: 1 }] }));
    const res = (await PUT(req, { params })) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(transaction).not.toHaveBeenCalled();
  });

  test("a valid body replaces the configs", async () => {
    findMany.mockResolvedValue([{ id: "new" }]);
    const req = request(() => ({
      categories: [{ type: "AGE", name: "U18", maxValue: 2008, priority: 1 }],
    }));
    const res = (await PUT(req, { params })) as unknown as Mock;
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: "new" }]);
  });

  test("a GRADE range keeps its lower grade; an AGE category stores none (FINDING-12)", async () => {
    const create = vi.fn();
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ $queryRaw: vi.fn(async () => [{ type: "SWISS" }]), categoryConfig: { findMany: vi.fn(async () => []), deleteMany: vi.fn(), create, update: vi.fn() } }),
    );
    const req = request(() => ({
      categories: [
        { type: "GRADE", name: "Kl 5/7", minValue: 5, maxValue: 7, priority: 1 },
        { type: "AGE", name: "U18", minValue: 3, maxValue: 2008, priority: 1 },
      ],
    }));
    const res = (await PUT(req, { params })) as unknown as Mock;
    expect(res.status).toBe(200);
    expect(create.mock.calls.map((c) => [c[0].data.type, c[0].data.minValue])).toEqual([
      ["GRADE", 5],
      ["AGE", null],
    ]);
  });
});
