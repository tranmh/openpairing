/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BUG-015 exposing suite: src/app/api/CLAUDE.md mandates Zod failures →
 * `{ error, details }` with HTTP 400. PUT /players/[playerId] and
 * POST /players/update-ratings returned `{ error }` only, dropping the issue
 * array clients (and the UI's field-level error rendering) rely on — every
 * sibling players/registrations handler already ships `details`. Same
 * conformance class as BUG-012 (Batch 16).
 */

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
vi.mock("@/lib/db", () => ({
  db: {
    player: { update: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    ratingList: { findUnique: vi.fn() },
    ratingListEntry: { findMany: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  AUDIT_SAMPLE_CAP: 20,
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockAuth = vi.mocked(requireTournamentAccess);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(db.round.count).mockResolvedValue(0 as never);
});

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

describe("Zod 400s carry { error, details } (BUG-015)", () => {
  test("PUT /players/[playerId] with invalid body → 400 { error: validationFailed, details }", async () => {
    const { PUT } = await import("../[playerId]/route");
    const res = (await PUT(jsonRequest({ name: "" }), {
      params: Promise.resolve({ id: "t1", playerId: "p1" }),
    })) as unknown as { body: Record<string, unknown>; status: number };
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.player.update).not.toHaveBeenCalled();
  });

  test("POST /players/update-ratings with invalid body → 400 { error: validationFailed, details }", async () => {
    const { POST } = await import("../update-ratings/route");
    const res = (await POST(jsonRequest({ ratingListId: 42 }), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { body: Record<string, unknown>; status: number };
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.ratingList.findUnique).not.toHaveBeenCalled();
  });
});
