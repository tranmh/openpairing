import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: Record<string, unknown>) => {
    if (params) return `${key}:${JSON.stringify(params)}`;
    return key;
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: vi.fn(),
  // Real semantics — the tier guard under test depends on it.
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/db", () => {
  const db = {
    user: { findUnique: vi.fn() },
    apiToken: { updateMany: vi.fn(async () => ({ count: 0 })) },
    adminAuditEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
  };
  return { db };
});
vi.mock("@/lib/password-reset", () => ({
  createPasswordResetTokenForAdmin: vi.fn(),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/email-templates", () => ({
  passwordResetEmail: vi.fn(async () => "<html>reset</html>"),
}));

import { auth } from "@/lib/auth";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { createPasswordResetTokenForAdmin } from "@/lib/password-reset";
import { sendEmail } from "@/lib/email";
import { POST } from "../route";

const mockedAuth = vi.mocked(auth);
const mockedRequireAdmin = vi.mocked(requireAdmin);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedCreateToken = vi.mocked(createPasswordResetTokenForAdmin);
const mockedSendEmail = vi.mocked(sendEmail);

const ADMIN_USER = { id: "admin1", email: "admin@example.com", name: "Admin", role: "ADMIN" };
const ADMIN_SESSION = { user: ADMIN_USER };

const TARGET_ARBITER = {
  id: "user2",
  email: "arbiter@example.com",
  role: "ARBITER",
};

function makeRequest() {
  return new Request("http://localhost:3000/api/admin/users/user2/reset-password", {
    method: "POST",
  });
}

function makeContext() {
  return { params: Promise.resolve({ id: "user2" }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Stub requireAdmin/auth — return shapes match the success branch of
  // their discriminated unions; cast through unknown because vi.mocked()
  // narrows mockResolvedValue to whichever branch comes first.
  (mockedRequireAdmin as unknown as {
    mockImplementation: (fn: () => Promise<{ user: typeof ADMIN_USER }>) => void;
  }).mockImplementation(async () => ({ user: ADMIN_USER }));
  (mockedAuth as unknown as {
    mockResolvedValue: (val: { user: typeof ADMIN_USER }) => void;
  }).mockResolvedValue(ADMIN_SESSION);
  delete process.env.SMTP_HOST;
});

describe("POST /api/admin/users/[id]/reset-password", () => {
  test("returns 404 when target user does not exist", async () => {
    mockedFindUnique.mockResolvedValue(null);
    const res = await POST(makeRequest(), makeContext());
    expect((res as { status: number }).status).toBe(404);
  });

  test("returns 403 when admin tries to reset their own account", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "admin1",
      email: "admin@example.com",
    } as never);
    const res = await POST(makeRequest(), makeContext());
    expect((res as { status: number }).status).toBe(403);
  });

  test("self-reset guard holds for API-token callers (no cookie session)", async () => {
    // A Bearer caller has no NextAuth cookie, so auth() is null. The guard
    // must use the requireAdmin-resolved user, not a second auth() call.
    (mockedAuth as unknown as { mockResolvedValue: (v: null) => void }).mockResolvedValue(null);
    (mockedRequireAdmin as unknown as {
      mockImplementation: (fn: () => Promise<unknown>) => void;
    }).mockImplementation(async () => ({ user: ADMIN_USER, authKind: "token" }));
    mockedFindUnique.mockResolvedValue({
      id: "admin1",
      email: "admin@example.com",
      role: "ADMIN",
    } as never);
    const res = (await POST(makeRequest(), makeContext())) as unknown as {
      status: number;
      body: { error: string };
    };
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("passwordResetSelfDenied");
    expect(mockedCreateToken).not.toHaveBeenCalled();
  });

  test("issues a reset token for PLAYER targets (PLAYER now has a password)", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    mockedFindUnique.mockResolvedValue({
      id: "user2",
      email: "player@example.com",
    } as never);
    mockedCreateToken.mockResolvedValue({ token: "tok-for-player" });
    const res = (await POST(makeRequest(), makeContext())) as unknown as {
      status: number;
      body: { email: string };
    };
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("player@example.com");
    expect(mockedCreateToken).toHaveBeenCalledOnce();
  });

  test("returns 429 when rate-limited", async () => {
    mockedFindUnique.mockResolvedValue(TARGET_ARBITER as never);
    mockedCreateToken.mockResolvedValue({ error: "Too many reset requests." });
    const res = await POST(makeRequest(), makeContext());
    expect((res as { status: number }).status).toBe(429);
  });

  test("sends email and returns smtpConfigured=true when SMTP_HOST is set", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    mockedFindUnique.mockResolvedValue(TARGET_ARBITER as never);
    mockedCreateToken.mockResolvedValue({ token: "abc123" });

    const res = (await POST(makeRequest(), makeContext())) as unknown as {
      body: { email: string; smtpConfigured: boolean; fallbackUrl: string | null };
      status: number;
    };

    expect(res.status).toBe(200);
    expect(res.body.smtpConfigured).toBe(true);
    expect(res.body.fallbackUrl).toBeNull();
    expect(res.body.email).toBe("arbiter@example.com");
    expect(mockedSendEmail).toHaveBeenCalledOnce();
    expect(mockedSendEmail.mock.calls[0][0].to).toBe("arbiter@example.com");
  });

  test("returns fallbackUrl when SMTP is not configured (dev/offline mode)", async () => {
    delete process.env.SMTP_HOST;
    mockedFindUnique.mockResolvedValue(TARGET_ARBITER as never);
    mockedCreateToken.mockResolvedValue({ token: "abc123" });

    const res = (await POST(makeRequest(), makeContext())) as unknown as {
      body: { email: string; smtpConfigured: boolean; fallbackUrl: string | null };
    };

    expect(res.body.smtpConfigured).toBe(false);
    expect(res.body.fallbackUrl).toContain("/reset-password?token=abc123");
    // Email is still attempted (logs to console in dev), so the admin sees
    // the link in both the response AND server logs.
    expect(mockedSendEmail).toHaveBeenCalledOnce();
  });

  test("never returns a plaintext password (the legacy field)", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    mockedFindUnique.mockResolvedValue(TARGET_ARBITER as never);
    mockedCreateToken.mockResolvedValue({ token: "abc123" });
    const res = (await POST(makeRequest(), makeContext())) as unknown as {
      body: Record<string, unknown>;
    };
    expect(res.body).not.toHaveProperty("tempPassword");
  });
});

describe("admin-tier target guard (privilege escalation via fallbackUrl)", () => {
  // Without SMTP configured the route RETURNS the reset URL to the caller.
  // If a plain ADMIN may target an admin-tier account, that URL is a
  // SUPER_ADMIN takeover. Mirror the PATCH/DELETE tier rule: only
  // SUPER_ADMIN may reset an ADMIN/SUPER_ADMIN password.
  test("plain ADMIN cannot reset another ADMIN's password", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "user2",
      email: "other-admin@example.com",
      role: "ADMIN",
    } as never);

    const res = await POST(makeRequest(), makeContext());
    expect((res as { status: number }).status).toBe(403);
    expect(mockedCreateToken).not.toHaveBeenCalled();
    expect(mockedSendEmail).not.toHaveBeenCalled();
  });

  test("plain ADMIN cannot reset a SUPER_ADMIN's password", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "user2",
      email: "su@example.com",
      role: "SUPER_ADMIN",
    } as never);

    const res = await POST(makeRequest(), makeContext());
    expect((res as { status: number }).status).toBe(403);
    expect(mockedCreateToken).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN can reset another ADMIN's password", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    (mockedRequireAdmin as unknown as {
      mockImplementation: (fn: () => Promise<unknown>) => void;
    }).mockImplementation(async () => ({
      user: { id: "su1", email: "su@example.com", name: "Super", role: "SUPER_ADMIN" },
    }));
    mockedFindUnique.mockResolvedValue({
      id: "user2",
      email: "other-admin@example.com",
      role: "ADMIN",
    } as never);
    mockedCreateToken.mockResolvedValue({ token: "tok-1" });

    const res = await POST(makeRequest(), makeContext());
    expect((res as { status: number }).status).toBe(200);
    expect(mockedCreateToken).toHaveBeenCalledOnce();
  });
});

describe("audit trail", () => {
  test("a successful reset writes a USER_PASSWORD_RESET admin audit event", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    mockedFindUnique.mockResolvedValue(TARGET_ARBITER as never);
    mockedCreateToken.mockResolvedValue({ token: "abc123" });

    await POST(makeRequest(), makeContext());

    const mockedAudit = vi.mocked(db.adminAuditEvent.create);
    expect(mockedAudit).toHaveBeenCalledOnce();
    expect(mockedAudit.mock.calls[0][0].data).toMatchObject({
      type: "USER_PASSWORD_RESET",
      actorUserId: "admin1",
      targetUserId: "user2",
      targetEmail: "arbiter@example.com",
    });
  });

  test("a successful reset revokes the target's API tokens (admin-reset) atomically", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    mockedFindUnique.mockResolvedValue(TARGET_ARBITER as never);
    mockedCreateToken.mockResolvedValue({ token: "abc123" });
    vi.mocked(db.apiToken.updateMany).mockResolvedValueOnce({ count: 2 } as never);

    await POST(makeRequest(), makeContext());

    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(vi.mocked(db.apiToken.updateMany).mock.calls[0][0]).toMatchObject({
      where: { userId: "user2", revokedAt: null },
    });
    const rows = vi.mocked(db.adminAuditEvent.create).mock.calls.map((c) => c[0].data);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.type === "API_TOKEN_REVOKED")).toEqual([
      expect.objectContaining({
        actorUserId: "admin1",
        targetUserId: "user2",
        payload: { by: "admin-reset", count: 2 },
      }),
    ]);
  });

  test("a refused reset (403) writes no audit event", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "user2",
      email: "other-admin@example.com",
      role: "ADMIN",
    } as never);

    await POST(makeRequest(), makeContext());
    expect(vi.mocked(db.adminAuditEvent.create)).not.toHaveBeenCalled();
    expect(vi.mocked(db.apiToken.updateMany)).not.toHaveBeenCalled();
  });
});
