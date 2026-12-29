/**
 * PATCH /images/[imageId] after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): a malformed JSON body is a
 * 400 (was a 500), Zod `details` is the issues array (was `flatten()`), and
 * an unexpected failure answers 500 with an admin alert keyed by the route
 * label.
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
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({ userActor: () => ({ kind: "USER", userId: "u1" }) }));

const imageFindFirst = vi.fn();
const imageUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: {
      findFirst: (...a: unknown[]) => imageFindFirst(...a),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      update: (...a: unknown[]) => imageUpdate(...a),
    },
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  imageFindFirst.mockResolvedValue({
    id: "img1",
    tournamentId: "t1",
    kind: "GALLERY",
    status: "PENDING",
    caption: null,
  });
});

function callPatchRaw(raw: string) {
  return import("../route").then(({ PATCH }) =>
    PATCH(
      new Request("http://x/api/tournaments/t1/images/img1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: raw,
      }),
      { params: Promise.resolve({ id: "t1", imageId: "img1" }) },
    ) as unknown as Promise<{ body: { error: string; details?: unknown }; status: number }>,
  );
}

describe("PATCH images/[imageId] — route helper contract", () => {
  test("malformed JSON body → 400 invalidJson, nothing updated", async () => {
    const res = await callPatchRaw("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(imageUpdate).not.toHaveBeenCalled();
  });

  test("Zod-invalid body → 400 validationFailed, details is the issues array", async () => {
    const res = await callPatchRaw(JSON.stringify({ sortOrder: -1 }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    imageUpdate.mockRejectedValue(new Error("db down"));
    const res = await callPatchRaw(JSON.stringify({ sortOrder: 3 }));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "PATCH /api/tournaments/[id]/images/[imageId]", status: 500 },
    });
  });
});
