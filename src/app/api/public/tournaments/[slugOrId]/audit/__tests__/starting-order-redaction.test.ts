/// <reference types="vitest/globals" />
import { describe, test, expect, vi } from "vitest";

/**
 * R4(b): GET /api/public/tournaments/<slug>/audit must not expose the
 * starting-order override fields of a round-1 ROUND_GENERATED entry.
 */
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(async () => ({ id: "t1" })),
}));
vi.mock("@/lib/audit/query", () => ({
  parseAuditQuery: vi.fn(() => ({})),
  encodeCursor: vi.fn(() => null),
  listAuditEvents: vi.fn(async () => ({
    nextCursor: null,
    items: [
      {
        id: "e1",
        tournamentId: "t1",
        type: "ROUND_GENERATED",
        severity: "NOTICE",
        actorKind: "USER",
        actorUserId: "u1",
        actorLabel: null,
        actor: null,
        entityType: "round",
        entityId: "1",
        payload: {
          meta: {
            roundNumber: 1,
            mode: "swiss-team",
            startingOrderOverride: {
              criterion: "NATIONAL_RATING",
              fideRelevant: true,
              violations: { boardOrder: [{ teamId: "tm1", teamName: "Secret Team" }] },
            },
          },
        },
        createdAt: new Date("2026-11-28T10:00:00Z"),
      },
    ],
  })),
}));

describe("public audit API", () => {
  test("response contains no starting-order override fields", async () => {
    const { GET } = await import("../route");
    const res = (await GET(new Request("http://x/api/public/tournaments/s/audit"), {
      params: Promise.resolve({ slugOrId: "s" }),
    })) as unknown as { status: number; body: { items: { payload: { meta?: unknown } }[] } };
    expect(res.status).toBe(200);
    expect(res.body.items[0].payload.meta).toEqual({ roundNumber: 1, mode: "swiss-team" });
    const json = JSON.stringify(res.body);
    for (const leaked of ["startingOrderOverride", "fideRelevant", "violations", "tm1", "Secret Team"]) {
      expect(json).not.toContain(leaked);
    }
  });
});
