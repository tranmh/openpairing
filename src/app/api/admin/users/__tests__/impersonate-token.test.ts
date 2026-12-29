import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Defence in depth: impersonation mints a session cookie and must never be
 * reachable with a personal API token, even if the proxy rule and the
 * resolver's cookie-only check were bypassed.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    adminAuditEvent: { create: vi.fn() },
  },
}));
vi.mock("@/lib/session-cookie", () => ({
  mintAndSetSessionCookie: vi.fn().mockResolvedValue(undefined),
}));

import { resolveApiSession } from "@/lib/api-token/session";
import { db } from "@/lib/db";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { POST } from "../[id]/impersonate/route";

const ADMIN = { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
const TARGET = { id: "u2", role: "ARBITER", email: "u2@x", name: "U2" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.user.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    where.id === ADMIN.id ? ADMIN : where.id === TARGET.id ? TARGET : null) as never);
});

async function call() {
  const req = new Request("http://localhost/api/admin/users/u2/impersonate", { method: "POST" });
  return (await POST(req, { params: Promise.resolve({ id: "u2" }) })) as unknown as {
    status: number;
    body: { error?: string };
  };
}

describe("POST /api/admin/users/[id]/impersonate — API tokens", () => {
  test("a token-authenticated admin gets 403 apiTokenCookieOnly", async () => {
    vi.mocked(resolveApiSession).mockResolvedValue({
      kind: "session",
      session: { user: { id: ADMIN.id, role: "ADMIN" }, expires: "2099-01-01" } as never,
      authKind: "token",
      apiToken: { id: "tok1", scope: "READ_WRITE", allowDestructive: true },
    });
    const res = await call();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("apiError.apiTokenCookieOnly");
    expect(mintAndSetSessionCookie).not.toHaveBeenCalled();
  });

  test("the same admin via cookie session may impersonate", async () => {
    vi.mocked(resolveApiSession).mockResolvedValue({
      kind: "session",
      session: { user: { id: ADMIN.id, role: "ADMIN" }, expires: "2099-01-01" } as never,
      authKind: "cookie",
    });
    const res = await call();
    expect(res.status).toBe(200);
    expect(mintAndSetSessionCookie).toHaveBeenCalled();
  });
});
