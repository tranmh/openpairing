/**
 * GET /disputes after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure
 * answers 500 with an admin alert keyed by the route label.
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
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const disputeFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    resultDispute: { findMany: (...a: unknown[]) => disputeFindMany(...a) },
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
});

describe("GET disputes — route helper contract", () => {
  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    disputeFindMany.mockRejectedValue(new Error("db down"));
    const res = (await GET(new Request("http://x/api/tournaments/t1/disputes"), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { body: unknown; status: number };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/tournaments/[id]/disputes", status: 500 },
    });
  });
});
