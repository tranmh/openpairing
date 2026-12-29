import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireSuperAdmin: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    ingestFeed: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { PATCH } from "../route";

const mockedAuth = vi.mocked(requireSuperAdmin);
const mockedFind = vi.mocked(db.ingestFeed.findUnique);
const mockedUpdate = vi.mocked(db.ingestFeed.update);

const ctx = { params: Promise.resolve({ id: "f1" }) };

function patchReq(body: unknown) {
  return new Request("http://localhost/api/admin/ingest-feeds/f1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedAuth.mockResolvedValue({ session: { user: { id: "su" } } } as never);
  mockedFind.mockResolvedValue({ id: "f1" } as never);
  mockedUpdate.mockImplementation((async (args: { data: unknown }) => ({
    id: "f1",
    ...(args.data as object),
  })) as never);
});

describe("PATCH /api/admin/ingest-feeds/[id]", () => {
  test("label-only patch writes only label (no defaults reset other fields)", async () => {
    const res = await PATCH(patchReq({ label: "x" }), ctx);
    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalledTimes(1);
    const { data, where } = mockedUpdate.mock.calls[0][0] as {
      data: Record<string, unknown>;
      where: unknown;
    };
    expect(where).toEqual({ id: "f1" });
    expect(data).toStrictEqual({ label: "x" });
  });

  test("multi-field patch writes exactly the provided keys", async () => {
    await PATCH(patchReq({ status: "ACTIVE", publishOnIngest: false }), ctx);
    const { data } = mockedUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data).toStrictEqual({ status: "ACTIVE", publishOnIngest: false });
  });

  test("400 on invalid field value, no write", async () => {
    const res = await PATCH(patchReq({ intervalMinutes: 1 }), ctx);
    expect(res.status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("404 when the feed does not exist", async () => {
    mockedFind.mockResolvedValue(null as never);
    const res = await PATCH(patchReq({ label: "x" }), ctx);
    expect(res.status).toBe(404);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("returns the auth error for non-super-admins", async () => {
    mockedAuth.mockResolvedValue({
      error: new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }),
    } as never);
    const res = await PATCH(patchReq({ label: "x" }), ctx);
    expect(res.status).toBe(403);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});
