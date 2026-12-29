/**
 * GET /audit after the route-helper sweep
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

const listAuditEvents = vi.fn();

vi.mock("@/lib/audit/query", () => ({
  parseAuditQuery: vi.fn(() => ({})),
  encodeCursor: vi.fn(() => null),
  listAuditEvents: (...a: unknown[]) => listAuditEvents(...a),
}));
vi.mock("@/lib/audit/registry", () => ({ AUDIT_REGISTRY: {} }));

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

describe("GET audit — route helper contract", () => {
  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    listAuditEvents.mockRejectedValue(new Error("db down"));
    const res = (await GET(new Request("http://x/api/tournaments/t1/audit"), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { body: unknown; status: number };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/tournaments/[id]/audit", status: 500 },
    });
  });
});
