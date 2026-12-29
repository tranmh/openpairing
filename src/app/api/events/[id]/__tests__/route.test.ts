import { describe, test, expect, vi, beforeEach } from "vitest";

// GET/PUT/DELETE /api/events/[id] had ZERO tests before this file (only the
// sibling malformed-body.test.ts covers the BUG-025 exposing case). This
// suite fills that hole: auth delegation to requireEventAccess (which
// already enforces owner-or-admin-tier + 404), response-shape projection,
// Zod validation, and the slug-uniqueness conflict on PUT.

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireEventAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import { requireEventAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { GET, PUT, DELETE } from "../route";

const mockAccess = vi.mocked(requireEventAccess);
const mockFindUnique = vi.mocked(db.event.findUnique);
const mockUpdate = vi.mocked(db.event.update);
const mockDelete = vi.mocked(db.event.delete);

type ResShape = { status: number };

function ctx(id = "e1") {
  return { params: Promise.resolve({ id }) };
}

function putRequest(body: unknown) {
  return new Request("http://localhost/api/events/e1", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/events/[id]", () => {
  test("propagates requireEventAccess's error (403/404/401 IDOR guard lives there)", async () => {
    mockAccess.mockResolvedValue({
      error: new Response(null, { status: 403 }) as never,
    });
    const res = (await GET(new Request("http://localhost/api/events/e1"), ctx())) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  test("404 when the event row itself is gone (race between the access check and the read)", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    mockFindUnique.mockResolvedValue(null as never);
    const res = (await GET(new Request("http://localhost/api/events/e1"), ctx())) as unknown as ResShape;
    expect(res.status).toBe(404);
  });

  test("200 projects tournaments with playerCount derived from _count", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    mockFindUnique.mockResolvedValue({
      id: "e1",
      name: "Open 2026",
      tournaments: [
        {
          id: "t1", name: "Round 1", type: "SWISS", status: "SETUP",
          publicSlug: "round-1", dateFrom: null, dateTo: null,
          _count: { players: 12 },
        },
      ],
    } as never);
    const res = await GET(new Request("http://localhost/api/events/e1"), ctx());
    const body = await (res as Response).json();
    expect(body.tournaments).toEqual([
      {
        id: "t1", name: "Round 1", type: "SWISS", status: "SETUP",
        publicSlug: "round-1", dateFrom: null, dateTo: null, playerCount: 12,
      },
    ]);
  });
});

describe("PUT /api/events/[id]", () => {
  test("propagates requireEventAccess's error", async () => {
    mockAccess.mockResolvedValue({
      error: new Response(null, { status: 403 }) as never,
    });
    const res = (await PUT(putRequest({ name: "X" }), ctx())) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("400 on Zod validation failure (missing required name)", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    const res = (await PUT(putRequest({ name: "" }), ctx())) as unknown as ResShape;
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("409 slugAlreadyInUse when another event already holds the requested slug", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    mockFindUnique.mockResolvedValue({ id: "other-event" } as never);
    const res = (await PUT(
      putRequest({ name: "Open 2026", publicSlug: "taken-slug" }),
      ctx(),
    )) as unknown as ResShape;
    expect(res.status).toBe(409);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("409 slugAlreadyInUse when another event takes the slug between the check and the update (P2002)", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    mockFindUnique.mockResolvedValue(null as never);
    mockUpdate.mockRejectedValue(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));
    const res = (await PUT(
      putRequest({ name: "Open 2026", publicSlug: "raced-slug" }),
      ctx(),
    )) as unknown as ResShape & { json: () => Promise<unknown> };
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "slugAlreadyInUse", details: { field: "publicSlug" } });
  });

  test("keeping your OWN current slug is not a conflict", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    // The slug holder IS this event — not a collision.
    mockFindUnique.mockResolvedValue({ id: "e1" } as never);
    mockUpdate.mockResolvedValue({ id: "e1", name: "Open 2026" } as never);
    const res = (await PUT(
      putRequest({ name: "Open 2026", publicSlug: "own-slug" }),
      ctx(),
    )) as unknown as ResShape;
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalled();
  });

  test("200 happy path updates and returns the event", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    mockFindUnique.mockResolvedValue(null as never);
    mockUpdate.mockResolvedValue({ id: "e1", name: "Renamed" } as never);
    const res = await PUT(putRequest({ name: "Renamed" }), ctx());
    const body = await (res as Response).json();
    expect((res as Response).status).toBe(200);
    expect(body).toEqual({ id: "e1", name: "Renamed" });
  });
});

describe("DELETE /api/events/[id]", () => {
  test("propagates requireEventAccess's error (IDOR/404/403 guard lives there)", async () => {
    mockAccess.mockResolvedValue({
      error: new Response(null, { status: 404 }) as never,
    });
    const res = (await DELETE(new Request("http://localhost/api/events/e1", { method: "DELETE" }), ctx())) as unknown as ResShape;
    expect(res.status).toBe(404);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test("200 happy path deletes by id (does not cascade to tournaments)", async () => {
    mockAccess.mockResolvedValue({
      session: {} as never,
      event: { id: "e1", createdById: "u1" } as never,
      permission: "OWNER",
    });
    mockDelete.mockResolvedValue({ id: "e1" } as never);
    const res = await DELETE(new Request("http://localhost/api/events/e1", { method: "DELETE" }), ctx());
    const body = await (res as Response).json();
    expect((res as Response).status).toBe(200);
    expect(body).toEqual({ success: true });
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "e1" } });
  });
});
