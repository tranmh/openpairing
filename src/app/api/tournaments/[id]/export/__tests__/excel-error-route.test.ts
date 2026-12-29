// src/app/api/tournaments/[id]/export/__tests__/excel-error-route.test.ts
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/export/excel` error contract (route helpers,
 * docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 that goes through the admin-alerting `errorResponse`; 4xx answers keep
 * their plain-text body and never alert.
 */

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const tournamentFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: vi.fn(async () => []) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/excel/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";

const params = Promise.resolve({ id: "t1" });
const req = (query: string) => new Request(`https://x/api/tournaments/t1/export/excel${query}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET export/excel error contract", () => {
  test("an unexpected failure → 500 internalServerError through errorResponse (admin alert)", async () => {
    tournamentFindUnique.mockRejectedValue(new Error("db down"));
    const res = await GET(req("?type=standings"), { params });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/tournaments/[id]/export/excel", status: 500 },
    });
  });

  test("an unknown report type stays a plain-text 400 without an alert", async () => {
    const res = await GET(req("?type=nope"), { params });
    expect(res.status).toBe(400);
    expect(await res.text()).toBe("apiError.invalidReportType");
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("a missing tournament stays a plain-text 404", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await GET(req("?type=standings"), { params });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("apiError.tournamentNotFound");
  });

  test("the guard's error response is returned unchanged", async () => {
    const denied = Response.json({ error: "forbidden" }, { status: 403 });
    vi.mocked(requireTournamentReadAccess).mockResolvedValueOnce({ error: denied } as never);
    expect(await GET(req("?type=standings"), { params })).toBe(denied);
    expect(tournamentFindUnique).not.toHaveBeenCalled();
  });
});
