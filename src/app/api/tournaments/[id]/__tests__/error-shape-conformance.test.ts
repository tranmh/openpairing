/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * BUG-012: src/app/api/CLAUDE.md fixes the error contract —
 *   - Zod failures → { error: <i18n key>, details: <zod issue array> }, 400
 *   - not found    → { error: <i18n key> }, 404
 *   - "Return NextResponse.json(). Don't return raw Response objects."
 *
 * Two in-scope surfaces deviated:
 *   - root PUT returned { error: "validationFailed" } WITHOUT details;
 *   - report-layouts POST + [layoutId] PATCH returned { errors: issues }
 *     (wrong key, no error message), and the [layoutId] 404/500 paths
 *     returned raw text `new Response(...)` bodies that a client calling
 *     res.json() cannot parse.
 *
 * All sibling config routes (tiebreaks, categories, prizes, schedule,
 * forbidden-pairs, collaborators) already conform — pinned in
 * mutation-validation.test.ts. Consumers only check res.ok (verified:
 * layout-config-sheet.tsx, tournament-form.tsx), so aligning the shapes is
 * rule-4 SAFE.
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
  createAutoBackup: vi.fn(),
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
    reportLayout: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);

type MockResponse = { status: number; body?: unknown };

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
  mockTournamentFindUnique.mockResolvedValue({
    id: "t1",
    createdById: "owner-id",
    publicSlug: "my-slug",
    type: "SWISS",
    rounds: 5,
  } as never);
  vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null as never);
});

const idParams = Promise.resolve({ id: "t1" });
const layoutParams = Promise.resolve({ id: "t1", layoutId: "l1" });

function jsonRequest(body: unknown): Request {
  return {
    url: "http://localhost/api/tournaments/t1",
    json: () => Promise.resolve(body),
  } as unknown as Request;
}

describe("Zod failures return { error, details } (CLAUDE.md contract)", () => {
  test("PUT / with schema-invalid body → 400 with error AND details array", async () => {
    const { PUT } = await import("../route");
    const res = (await PUT(jsonRequest({ name: "" }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    const body = res.body as Record<string, unknown>;
    expect(body.error).toBe("validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect((body.details as unknown[]).length).toBeGreaterThan(0);
  });

  test("POST /report-layouts with schema-invalid body → 400 { error, details }, no `errors` key", async () => {
    const { POST } = await import("../report-layouts/route");
    const res = (await POST(jsonRequest({ name: "" }), { params: idParams })) as MockResponse;
    expect(res.status).toBe(400);
    const body = res.body as Record<string, unknown>;
    expect(body.error).toBe("validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(body.errors).toBeUndefined();
  });

  test("PATCH /report-layouts/[layoutId] with schema-invalid body → 400 { error, details }", async () => {
    vi.mocked(db.reportLayout.findFirst).mockResolvedValue({
      id: "l1",
      tournamentId: "t1",
      reportType: "STANDINGS",
      name: "Default",
      isDefault: false,
    } as never);
    const { PATCH } = await import("../report-layouts/[layoutId]/route");
    const res = (await PATCH(jsonRequest({ fontSize: 999 }), {
      params: layoutParams,
    })) as MockResponse;
    expect(res.status).toBe(400);
    const body = res.body as Record<string, unknown>;
    expect(body.error).toBe("validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(body.errors).toBeUndefined();
  });
});

describe("report-layouts/[layoutId] 404s are JSON { error }, not raw text Responses", () => {
  beforeEach(() => {
    vi.mocked(db.reportLayout.findFirst).mockResolvedValue(null as never);
  });

  test("GET nonexistent layout → 404 { error: notFound }", async () => {
    const { GET } = await import("../report-layouts/[layoutId]/route");
    const res = (await GET(jsonRequest(undefined), { params: layoutParams })) as MockResponse;
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "notFound" });
  });

  test("PATCH nonexistent layout → 404 { error: notFound }", async () => {
    const { PATCH } = await import("../report-layouts/[layoutId]/route");
    const res = (await PATCH(jsonRequest({ name: "X" }), { params: layoutParams })) as MockResponse;
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "notFound" });
  });

  test("DELETE nonexistent layout → 404 { error: notFound }", async () => {
    const { DELETE } = await import("../report-layouts/[layoutId]/route");
    const res = (await DELETE(jsonRequest(undefined), { params: layoutParams })) as MockResponse;
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "notFound" });
  });
});

describe("report-layouts 500s are JSON { error }", () => {
  test("GET /report-layouts with a throwing db → 500 { error: internalServerError }", async () => {
    vi.mocked(db.reportLayout.findMany).mockRejectedValue(new Error("boom") as never);
    const { GET } = await import("../report-layouts/route");
    const res = (await GET(jsonRequest(undefined), { params: idParams })) as MockResponse;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
  });
});
