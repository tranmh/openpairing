import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { GET } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindMany = vi.mocked(db.user.findMany);
const mockCount = vi.mocked(db.user.count);

const arbiter = {
  session: {} as never,
  user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue(arbiter);
});

function req(params: Record<string, string>) {
  const url = new URL("http://localhost/api/users/search");
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return new Request(url.toString());
}

async function callGet(request: Request): Promise<Response> {
  const res = await GET(request);
  if (!res) throw new Error("GET returned undefined");
  return res;
}

describe("GET /api/users/search", () => {
  test("requires authentication", async () => {
    mockRequireAuth.mockResolvedValue({
      error: new Response("Unauthorized", { status: 401 }) as never,
    });

    const res = await callGet(req({ q: "Test" }));
    expect(res.status).toBe(401);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("PLAYER role is forbidden", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "PLAYER", email: "v@b", name: "V" } as never,
    });

    const res = await callGet(req({ q: "Test" }));
    expect(res.status).toBe(403);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("VIEWER role is forbidden (allow-list, not PLAYER-only deny)", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "VIEWER", email: "v@b", name: "V" } as never,
    });

    const res = await callGet(req({ q: "Test" }));
    expect(res.status).toBe(403);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("returns empty shape when q is shorter than 2", async () => {
    const res = await callGet(req({ q: "T" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ entries: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("returns empty shape when q is missing", async () => {
    const res = await callGet(req({}));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ entries: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("filters by name OR email, restricted to ARBITER/ADMIN, excluding the caller", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          role: { in: ["ARBITER", "ADMIN"] },
          id: { notIn: ["u1"] },
          OR: [
            { name: { contains: "Test", mode: "insensitive" } },
            { email: { contains: "Test", mode: "insensitive" } },
          ],
        },
      }),
    );
  });

  test("response shape is { entries, total }", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u2", name: "Test Arbiter", email: "t@b" },
    ] as never);
    mockCount.mockResolvedValue(42);

    const res = await callGet(req({ q: "Test" }));
    const body = await res.json();

    expect(body).toEqual({
      entries: [{ id: "u2", name: "Test Arbiter", email: "t@b" }],
      total: 42,
    });
  });

  test("count uses the same where clause as findMany", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test" }));

    const findCall = mockFindMany.mock.calls[0][0] as { where: unknown };
    const countCall = mockCount.mock.calls[0][0] as { where: unknown };
    expect(countCall.where).toEqual(findCall.where);
  });

  test("default page size is 10, default offset is 0", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10, skip: 0 }),
    );
  });

  test("limit and offset are honored", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", limit: "10", offset: "20" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10, skip: 20 }),
    );
  });

  test("limit is clamped to max 50", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", limit: "9999" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 50 }),
    );
  });

  test("limit is clamped to min 1", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", limit: "0" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 1 }),
    );
  });

  test("non-numeric limit falls back to default", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", limit: "abc" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10 }),
    );
  });

  test("offset clamps to 0 for negative values", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", offset: "-5" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0 }),
    );
  });

  test("offset is capped so offset+limit cannot exceed 400", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", limit: "10", offset: "9999" }));

    const call = mockFindMany.mock.calls[0][0] as { take: number; skip: number };
    expect(call.skip + call.take).toBeLessThanOrEqual(400);
  });

  test("orders by name asc", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { name: "asc" } }),
    );
  });

  test("selects only id, name, email (no password etc.)", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test" }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true, name: true, email: true },
      }),
    );
  });

  test("trims the query before applying length check", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    const res = await callGet(req({ q: "  T  " }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ entries: [], total: 0 });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("returns 500 on unexpected error", async () => {
    mockFindMany.mockRejectedValue(new Error("boom"));
    mockCount.mockResolvedValue(0);

    const res = await callGet(req({ q: "Test" }));
    expect(res.status).toBe(500);
  });

  test("trims whitespace from q before passing to contains filter", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "  Test  " }));

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { name: { contains: "Test", mode: "insensitive" } },
            { email: { contains: "Test", mode: "insensitive" } },
          ],
        }),
      }),
    );
  });

  test("excludeIds excludes the given user IDs from results and total", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", excludeIds: "u2,u3" }));

    const findCall = mockFindMany.mock.calls[0][0] as {
      where: { id: { notIn: string[] } };
    };
    const countCall = mockCount.mock.calls[0][0] as {
      where: { id: { notIn: string[] } };
    };

    // The caller (u1) and the explicit excludes (u2, u3) all live in notIn,
    // so neither findMany nor count returns them.
    expect(findCall.where.id.notIn).toEqual(
      expect.arrayContaining(["u1", "u2", "u3"]),
    );
    expect(countCall.where.id.notIn).toEqual(findCall.where.id.notIn);
  });

  test("excludeIds with empty value leaves caller-only exclusion in place", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", excludeIds: "" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { id: { notIn: string[] } };
    };
    expect(call.where.id.notIn).toEqual(["u1"]);
  });

  test("excludeIds ignores blank entries from sloppy joins", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", excludeIds: "u2,,u3," }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { id: { notIn: string[] } };
    };
    expect(call.where.id.notIn).toEqual(
      expect.arrayContaining(["u1", "u2", "u3"]),
    );
    expect(call.where.id.notIn).not.toContain("");
  });

  test("excludeIds dedupes the caller's own ID if passed in", async () => {
    mockFindMany.mockResolvedValue([] as never);
    mockCount.mockResolvedValue(0);

    await callGet(req({ q: "Test", excludeIds: "u1,u2" }));

    const call = mockFindMany.mock.calls[0][0] as {
      where: { id: { notIn: string[] } };
    };
    // u1 (the caller) appears exactly once.
    const u1Count = call.where.id.notIn.filter((x) => x === "u1").length;
    expect(u1Count).toBe(1);
  });
});
