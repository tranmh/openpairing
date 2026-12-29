import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", async () => (await import("@/test/mocks/intl")).intlKeyOnly());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => {
  const db = {
    user: { findUnique: vi.fn(), update: vi.fn() },
    apiToken: { updateMany: vi.fn(async () => ({ count: 0 })) },
    adminAuditEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
  };
  return { db };
});
vi.mock("@/lib/session-cookie", () => ({
  mintAndSetSessionCookie: vi.fn(),
}));
vi.mock("bcryptjs", () => ({
  default: {
    compare: vi.fn(),
    hash: vi.fn(async () => "new-hashed"),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import bcrypt from "bcryptjs";
import { POST } from "../route";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedUpdate = vi.mocked(db.user.update);
const mockedMintCookie = vi.mocked(mintAndSetSessionCookie);
const mockedCompare = vi.mocked(bcrypt.compare);

const SESSION_USER = {
  id: "user1",
  email: "u@example.com",
  name: "User One",
  role: "ARBITER",
};

function makeRequest(body: unknown) {
  return new Request("http://localhost:3000/api/account/change-password", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (mockedAuth as unknown as {
    mockResolvedValue: (val: { user: typeof SESSION_USER }) => void;
  }).mockResolvedValue({ user: SESSION_USER });
  mockedFindUnique.mockResolvedValue({
    ...SESSION_USER,
    passwordHash: "current-hashed",
  } as never);
});

describe("POST /api/account/change-password", () => {
  test("returns 401 when no session", async () => {
    (mockedAuth as unknown as { mockResolvedValue: (v: null) => void }).mockResolvedValue(null);
    const res = await POST(makeRequest({ currentPassword: "x", newPassword: "yyyyyyyy" }));
    expect((res as { status: number }).status).toBe(401);
  });

  test("returns 400 for invalid JSON body", async () => {
    const req = new Request("http://localhost:3000/api/account/change-password", {
      method: "POST",
      body: "{not json",
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(req);
    expect((res as { status: number }).status).toBe(400);
  });

  test("returns 400 when newPassword is shorter than 8 chars", async () => {
    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "short" }));
    expect((res as { status: number }).status).toBe(400);
  });

  test("returns 400 when current password does not match", async () => {
    mockedCompare.mockResolvedValueOnce(false as never);
    const res = await POST(makeRequest({ currentPassword: "wrong", newPassword: "abcdefgh" }));
    expect((res as { status: number }).status).toBe(400);
  });

  test("returns 400 when new password is the same as current", async () => {
    mockedCompare
      .mockResolvedValueOnce(true as never) // current matches
      .mockResolvedValueOnce(true as never); // newPassword also matches
    const res = await POST(makeRequest({ currentPassword: "abcdefgh", newPassword: "abcdefgh" }));
    expect((res as { status: number }).status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("happy path: updates passwordHash, clears mustChangePassword, refreshes cookie", async () => {
    mockedCompare
      .mockResolvedValueOnce(true as never) // current matches
      .mockResolvedValueOnce(false as never); // new differs
    mockedUpdate.mockResolvedValueOnce({} as never);

    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "newpassword!" }));

    expect((res as { status: number }).status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalledOnce();
    const updateArgs = mockedUpdate.mock.calls[0][0];
    expect(updateArgs.data).toMatchObject({
      passwordHash: "new-hashed",
      mustChangePassword: false,
    });
    expect(mockedMintCookie).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user1", mustChangePassword: false }),
    );
  });

  test("revokes every active API token in the same transaction and audits once", async () => {
    mockedCompare
      .mockResolvedValueOnce(true as never)
      .mockResolvedValueOnce(false as never);
    mockedUpdate.mockResolvedValueOnce({} as never);
    vi.mocked(db.apiToken.updateMany).mockResolvedValueOnce({ count: 3 } as never);

    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "newpassword!" }));

    expect((res as { status: number }).status).toBe(200);
    expect(db.$transaction).toHaveBeenCalledOnce();
    const revoke = vi.mocked(db.apiToken.updateMany).mock.calls[0][0] as {
      where: unknown;
      data: { revokedAt: unknown };
    };
    expect(revoke.where).toEqual({ userId: "user1", revokedAt: null });
    expect(revoke.data.revokedAt).toBeInstanceOf(Date);
    const audit = vi.mocked(db.adminAuditEvent.create);
    expect(audit).toHaveBeenCalledOnce();
    expect(audit.mock.calls[0][0].data).toMatchObject({
      type: "API_TOKEN_REVOKED",
      actorUserId: "user1",
      targetUserId: "user1",
      payload: { by: "password-change", count: 3 },
    });
  });

  test("writes no revocation audit row when the user has no active tokens", async () => {
    mockedCompare
      .mockResolvedValueOnce(true as never)
      .mockResolvedValueOnce(false as never);
    mockedUpdate.mockResolvedValueOnce({} as never);

    await POST(makeRequest({ currentPassword: "old", newPassword: "newpassword!" }));

    expect(db.apiToken.updateMany).toHaveBeenCalledOnce();
    expect(db.adminAuditEvent.create).not.toHaveBeenCalled();
  });

  test("still returns success if cookie minting throws (password is updated regardless)", async () => {
    mockedCompare
      .mockResolvedValueOnce(true as never)
      .mockResolvedValueOnce(false as never);
    mockedUpdate.mockResolvedValueOnce({} as never);
    mockedMintCookie.mockRejectedValueOnce(new Error("NEXTAUTH_SECRET missing"));

    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "newpassword!" }));
    expect((res as { status: number }).status).toBe(200);
  });
});
