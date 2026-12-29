import { describe, test, expect, vi, beforeEach } from "vitest";

// All mocks must be set up before importing the route module.
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { PATCH } from "../route";
import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";

const USER = { id: "u-1", role: "ARBITER", email: "u@x", name: "U" } as const;

beforeEach(() => {
  vi.mocked(requireAuth).mockResolvedValue({
    session: { user: USER } as never,
    user: USER as never,
  });
  vi.mocked(db.user.findFirst).mockResolvedValue(null);
  vi.mocked(db.user.findUnique).mockResolvedValue({ publicSlug: null } as never);
  vi.mocked(db.user.update).mockReset();
});

function fakeRequest(body: unknown): Request {
  return {
    json: async () => body,
  } as unknown as Request;
}

describe("PATCH /api/me/profile", () => {
  test("returns 409 with slugTaken when pre-check finds another owner", async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({
      id: "other",
    } as never);
    const res = (await PATCH(
      fakeRequest({ publicSlug: "taken-slug" })
    )) as unknown as { status: number; body: { error: string } };
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("slugTaken");
  });

  test("returns 409 when DB unique-constraint trips at update time (race)", async () => {
    // Pre-check passes (returns null), but the update throws P2002 — simulating
    // a race where another request grabbed the slug between check and write.
    vi.mocked(db.user.findFirst).mockResolvedValueOnce(null);
    const p2002 = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
      meta: { target: ["publicSlug"] },
    });
    vi.mocked(db.user.update).mockRejectedValueOnce(p2002);

    const res = (await PATCH(
      fakeRequest({ publicSlug: "race-slug" })
    )) as unknown as { status: number; body: { error: string } };

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("slugTaken");
  });

  test("returns 200 when slug is free and update succeeds", async () => {
    vi.mocked(db.user.findFirst).mockResolvedValueOnce(null);
    vi.mocked(db.user.update).mockResolvedValueOnce({
      id: USER.id,
      publicSlug: "fresh-slug",
    } as never);

    const res = (await PATCH(
      fakeRequest({ publicSlug: "fresh-slug" })
    )) as unknown as { status: number; body: unknown };
    expect(res.status).toBe(200);
  });

  test("rejects invalid slug with 400 (Zod)", async () => {
    const res = (await PATCH(
      fakeRequest({ publicSlug: "Has Spaces" })
    )) as unknown as { status: number; body: { error: string } };
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
  });

  test("rejects non-https avatarUrl", async () => {
    const res = (await PATCH(
      fakeRequest({ avatarUrl: "http://insecure.example/me.jpg" })
    )) as unknown as { status: number };
    expect(res.status).toBe(400);
  });
});
