import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/address-limit", () => ({ addressMayTry: vi.fn(async () => true) }));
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
vi.mock("@/lib/db", () => {
  const db = {
    user: { update: vi.fn() },
    apiToken: { updateMany: vi.fn(async () => ({ count: 0 })) },
    adminAuditEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
  };
  return { db };
});
vi.mock("@/lib/password-reset", () => ({ consumePasswordResetToken: vi.fn() }));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn(async () => "new-hashed") } }));

import { db } from "@/lib/db";
import { consumePasswordResetToken } from "@/lib/password-reset";
import { POST } from "../route";

const mockedConsume = vi.mocked(consumePasswordResetToken);

function makeRequest(body: unknown) {
  return new Request("http://localhost:3000/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.user.update).mockResolvedValue({ id: "u1", email: "u@example.com" } as never);
});

describe("POST /api/auth/reset-password", () => {
  test("400 on a short password, without consuming the token", async () => {
    const res = await POST(makeRequest({ token: "t", password: "short" }));
    expect((res as { status: number }).status).toBe(400);
    expect(mockedConsume).not.toHaveBeenCalled();
  });

  test("400 on an invalid/expired token; nothing is written", async () => {
    mockedConsume.mockResolvedValueOnce(null);
    const res = await POST(makeRequest({ token: "t", password: "longenough" }));
    expect((res as { status: number }).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.apiToken.updateMany).not.toHaveBeenCalled();
  });

  test("sets the password and revokes every active API token in one transaction", async () => {
    mockedConsume.mockResolvedValueOnce({ email: "u@example.com" });
    vi.mocked(db.apiToken.updateMany).mockResolvedValueOnce({ count: 4 } as never);

    const res = await POST(makeRequest({ token: "t", password: "longenough" }));

    expect((res as { status: number }).status).toBe(200);
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(vi.mocked(db.user.update).mock.calls[0][0]).toMatchObject({
      where: { email: "u@example.com" },
      data: { passwordHash: "new-hashed", mustChangePassword: false },
    });
    expect(vi.mocked(db.apiToken.updateMany).mock.calls[0][0]).toMatchObject({
      where: { userId: "u1", revokedAt: null },
    });
    const audit = vi.mocked(db.adminAuditEvent.create);
    expect(audit).toHaveBeenCalledOnce();
    expect(audit.mock.calls[0][0].data).toMatchObject({
      type: "API_TOKEN_REVOKED",
      actorUserId: "u1",
      targetUserId: "u1",
      payload: { by: "password-reset", count: 4 },
    });
  });
});
