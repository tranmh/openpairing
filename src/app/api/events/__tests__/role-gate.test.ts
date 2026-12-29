import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", async () => (await import("@/test/mocks/intl")).intlKeyOnly());
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET, POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindMany = vi.mocked(db.event.findMany);
const mockCount = vi.mocked(db.event.count);
const mockFindUnique = vi.mocked(db.event.findUnique);
const mockCreate = vi.mocked(db.event.create);

function asUser(role: string) {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "U" } as never,
  });
}

function getReq() {
  return new Request("http://localhost/api/events");
}

function postReq() {
  return new Request("http://localhost/api/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Open 2026" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
  mockCount.mockResolvedValue(0);
  mockFindUnique.mockResolvedValue(null as never);
  mockCreate.mockResolvedValue({ id: "e1" } as never);
});

describe("GET /api/events — role gating", () => {
  test("VIEWER is forbidden (allow-list, not PLAYER-only deny)", async () => {
    asUser("VIEWER");
    const res = await GET(getReq());
    expect(res.status).toBe(403);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("PLAYER is forbidden", async () => {
    asUser("PLAYER");
    const res = await GET(getReq());
    expect(res.status).toBe(403);
  });

  test("SUPER_ADMIN sees all events (no createdById filter)", async () => {
    asUser("SUPER_ADMIN");
    const res = await GET(getReq());
    expect(res.status).toBe(200);
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).not.toHaveProperty("createdById");
  });

  test("ADMIN sees all events", async () => {
    asUser("ADMIN");
    await GET(getReq());
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).toEqual({});
  });

  test("ARBITER sees only own events", async () => {
    asUser("ARBITER");
    await GET(getReq());
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).toEqual({ createdById: "u1" });
  });
});

describe("POST /api/events — role gating", () => {
  test("VIEWER cannot create events", async () => {
    asUser("VIEWER");
    const res = await POST(postReq());
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("PLAYER cannot create events", async () => {
    asUser("PLAYER");
    const res = await POST(postReq());
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN can create events", async () => {
    asUser("SUPER_ADMIN");
    const res = await POST(postReq());
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalled();
  });
});

describe("/api/events — error contract", () => {
  test("POST Zod failure → 400 validationFailed, details is the issues array", async () => {
    asUser("ARBITER");
    const res = await POST(
      new Request("http://localhost/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "" }),
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("GET DB failure → 500 internalServerError with an admin alert", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    asUser("ARBITER");
    mockFindMany.mockRejectedValueOnce(new Error("db down"));
    const res = await GET(getReq());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ route: "GET /api/events", status: 500 }),
      }),
    );
    spy.mockRestore();
  });
});

describe("POST /api/events — slug collision", () => {
  function postWith(body: Record<string, unknown>) {
    return new Request("http://localhost/api/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  test("decision 2026-12-13: a user-given publicSlug another event holds → 409 slugAlreadyInUse (field publicSlug), nothing created", async () => {
    asUser("ARBITER");
    mockFindUnique.mockResolvedValue({ id: "other" } as never);
    const res = await POST(postWith({ name: "Open 2026", publicSlug: "open-2026" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "slugAlreadyInUse", details: { field: "publicSlug" } });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("a free user-given publicSlug is kept", async () => {
    asUser("ARBITER");
    const res = await POST(postWith({ name: "Open 2026", publicSlug: "open-2026" }));
    expect(res.status).toBe(201);
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({ data: { publicSlug: "open-2026" } });
  });

  test("no publicSlug: a generated one, generated again while taken", async () => {
    asUser("ARBITER");
    mockFindUnique.mockResolvedValueOnce({ id: "other" } as never).mockResolvedValue(null as never);
    const res = await POST(postWith({ name: "Open 2026" }));
    expect(res.status).toBe(201);
    expect(mockFindUnique).toHaveBeenCalledTimes(2);
    const probed = mockFindUnique.mock.calls.map((c) => (c[0] as { where: { publicSlug: string } }).where.publicSlug);
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({ data: { publicSlug: probed[1] } });
  });

  test("another event takes the slug between the probe and the create (P2002): 409 slugAlreadyInUse, no alert", async () => {
    asUser("ARBITER");
    mockCreate.mockRejectedValue(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));
    const res = await POST(postReq());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "slugAlreadyInUse", details: { field: "publicSlug" } });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
