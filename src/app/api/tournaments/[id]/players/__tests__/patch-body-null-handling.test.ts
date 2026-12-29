/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BUG-014 exposing suite: PATCH /api/tournaments/[id]/players/[playerId]
 * dereferenced the parsed body before any shape check. JSON.parse("null") is
 * valid JSON, so `request.json()` can resolve to null (→ `body.active` threw
 * a TypeError) and to primitives like 5 or "x" (→ `"group" in body` threw a
 * TypeError). Both are client-sendable bodies that turned a validation error
 * into a catch-all 500. Same class as BUG-011 (Batch 16) on the [id] core
 * routes. After the fix every non-object body answers 400 validationFailed;
 * malformed JSON likewise.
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
    player: { update: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockUpdate = vi.mocked(db.player.update);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1", playerId: "p1" });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
});

async function callPatch(request: Request) {
  const { PATCH } = await import("../[playerId]/route");
  return PATCH(request, { params }) as Promise<{ body: unknown; status: number }>;
}

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

describe("PATCH /players/[playerId] — non-object bodies → 400, never 500 (BUG-014)", () => {
  test.each([
    ["JSON null", null],
    ["JSON number", 5],
    ["JSON string", "active"],
    ["JSON boolean", true],
  ])("body %s → 400 validationFailed", async (_label, body) => {
    const res = await callPatch(jsonRequest(body));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "validationFailed" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("malformed JSON → 400 validationFailed", async () => {
    const req = {
      json: () => Promise.reject(new SyntaxError("Unexpected token")),
    } as unknown as Request;
    const res = await callPatch(req);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "validationFailed" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("JSON array body has no allowed fields → 400", async () => {
    const res = await callPatch(jsonRequest([{ active: false }]));
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
