/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BUG-011: `JSON.parse("null")` is valid JSON, so `await request.json()` can
 * resolve to null. Three in-scope handlers dereferenced the body before any
 * validation (`body.action`, `body.confirmSlug`, `body.splitBy`), turning a
 * client-sendable `null` body into a TypeError → catch-all 500 instead of a
 * 400 validation error. Root PUT and split also 500'd on syntactically
 * malformed JSON (reset already mapped that to 400).
 *
 * Per src/app/api/CLAUDE.md the contract for invalid input is a 400 with
 * { error } / { error, details } — everything newly rejected here previously
 * 500'd, so the fix is rule-1/rule-4 SAFE.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue("backup-1"),
}));

vi.mock("@/lib/images/service", () => ({
  deleteAllTournamentImages: vi.fn(),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    round: { count: vi.fn(), findFirst: vi.fn() },
    player: { findMany: vi.fn(), update: vi.fn() },
    registration: { count: vi.fn() },
    checkIn: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTransaction = vi.mocked(db.$transaction);

type MockResponse = { status: number; body?: unknown };

const TOURNAMENT = {
  id: "t1",
  createdById: "owner-id",
  publicSlug: "my-slug",
  type: "SWISS",
  rounds: 5,
  players: [],
  tiebreakConfigs: [],
  categoryConfigs: [],
  roundSchedules: [],
  reportLayouts: [],
  prizeConfigs: [],
  name: "T",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    user: { id: "owner-id", role: "ARBITER", email: "o@x", name: "O" },
  } as never);
  mockUserFindUnique.mockResolvedValue({
    id: "owner-id",
    role: "ARBITER",
    email: "o@x",
    name: "O",
  } as never);
  mockTournamentFindUnique.mockResolvedValue(TOURNAMENT as never);
  vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null as never);
  mockTransaction.mockImplementation(async (arg: unknown) => {
    if (typeof arg === "function") {
      return (arg as (tx: unknown) => unknown)({
        tournament: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
        round: { deleteMany: vi.fn() },
        forbiddenPair: { deleteMany: vi.fn() },
        registration: { deleteMany: vi.fn() },
        checkIn: { deleteMany: vi.fn() },
        magicLinkToken: { deleteMany: vi.fn() },
      });
    }
    return arg;
  });
});

const idParams = Promise.resolve({ id: "t1" });

function nullBodyRequest(): Request {
  return {
    url: "http://localhost/api/tournaments/t1",
    json: () => Promise.resolve(null), // JSON body "null"
  } as unknown as Request;
}

function malformedBodyRequest(): Request {
  return {
    url: "http://localhost/api/tournaments/t1",
    json: () => Promise.reject(new SyntaxError("Unexpected token")),
  } as unknown as Request;
}

describe("JSON null / malformed bodies must be 400, not 500", () => {
  test("PUT / with body null → 400 validationFailed", async () => {
    const { PUT } = await import("../route");
    const res = (await PUT(nullBodyRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "validationFailed" });
  });

  test("PUT / with malformed JSON → 400 validationFailed", async () => {
    const { PUT } = await import("../route");
    const res = (await PUT(malformedBodyRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "validationFailed" });
  });

  test("POST /reset with body null → 400 slugConfirmationRequired (nothing deleted)", async () => {
    const { POST } = await import("../reset/route");
    const res = (await POST(nullBodyRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "slugConfirmationRequired" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("POST /split with body null → 400 splitInvalidSplitBy", async () => {
    const { POST } = await import("../split/route");
    const res = (await POST(nullBodyRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "splitInvalidSplitBy" });
  });

  test("POST /split with malformed JSON → 400 splitInvalidSplitBy", async () => {
    const { POST } = await import("../split/route");
    const res = (await POST(malformedBodyRequest(), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "splitInvalidSplitBy" });
  });
});
