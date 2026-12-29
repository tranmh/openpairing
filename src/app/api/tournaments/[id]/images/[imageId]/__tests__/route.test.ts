import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));

vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({ userActor: () => ({ kind: "USER", userId: "u1" }) }));

const { deleteTournamentImage } = vi.hoisted(() => ({ deleteTournamentImage: vi.fn() }));
vi.mock("@/lib/images/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/images/service")>();
  return {
    cleanCaption: actual.cleanCaption,
    serializeImage: (img: { id: string; caption: string | null }) => ({
      id: img.id,
      caption: img.caption,
    }),
    deleteTournamentImage: (...a: unknown[]) => deleteTournamentImage(...a),
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: {
      findFirst: vi.fn(),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      update: vi.fn(),
    },
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { PATCH } from "../route";

const mockAccess = vi.mocked(requireTournamentAccess);
const mockFindFirst = vi.mocked(db.tournamentImage.findFirst);
const mockUpdate = vi.mocked(db.tournamentImage.update);

const existing = {
  id: "img1",
  tournamentId: "t1",
  kind: "GALLERY",
  status: "PENDING",
  caption: "Round 1",
  sortOrder: 0,
};

const ctx = { params: Promise.resolve({ id: "t1", imageId: "img1" }) };

function patchReq(body: unknown) {
  return new Request("http://localhost/api/tournaments/t1/images/img1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function run(body: unknown): Promise<Response> {
  return (await PATCH(patchReq(body), ctx))!;
}

function updateData(): Record<string, unknown> {
  return (mockUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAccess.mockResolvedValue({
    session: { user: { id: "u1" } },
    tournament: { id: "t1", createdById: "u1" },
    permission: "OWNER",
  } as never);
  mockFindFirst.mockResolvedValue(existing as never);
  mockUpdate.mockImplementation((async (args: { data: object }) => ({
    ...existing,
    ...args.data,
  })) as never);
});

describe("PATCH /api/tournaments/[id]/images/[imageId] — caption preservation", () => {
  test("status-only patch (moderate) does not touch caption", async () => {
    const res = await run({ status: "APPROVED" });
    expect(res.status).toBe(200);
    expect(updateData()).toStrictEqual({ status: "APPROVED" });
    const body = await res.json();
    expect(body.image.caption).toBe("Round 1");
  });

  test("sortOrder-only patch (reorder) does not touch caption", async () => {
    const res = await run({ sortOrder: 3 });
    expect(res.status).toBe(200);
    expect(updateData()).toStrictEqual({ sortOrder: 3 });
  });

  test("explicit null clears the caption", async () => {
    const res = await run({ caption: null });
    expect(res.status).toBe(200);
    expect(updateData()).toStrictEqual({ caption: null });
  });

  test("empty string clears the caption", async () => {
    const res = await run({ caption: "" });
    expect(res.status).toBe(200);
    expect(updateData()).toStrictEqual({ caption: null });
  });

  test("a new caption is sanitized and written", async () => {
    const res = await run({ caption: "  <b>Final</b>  " });
    expect(res.status).toBe(200);
    expect(updateData()).toStrictEqual({ caption: "Final" });
  });

  test("empty patch is rejected without a write", async () => {
    const res = await run({});
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
