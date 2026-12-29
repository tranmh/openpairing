import { describe, test, expect, vi, beforeEach } from "vitest";

// getCurrentUserRole is the DB-authoritative role resolver for server
// components / layouts. It must NOT trust the JWT role claim, which can be
// stale (a user promoted after their last login still carries the old role in
// the token). The API guards already re-read the DB role; UI gates must agree.

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: { user: { findUnique: vi.fn() } },
}));

import { getCurrentUserRole } from "../current-user";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";

function mockSession(userId: string | null, jwtRole?: string) {
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
    userId ? { user: { id: userId, role: jwtRole } } : null,
  );
}

function mockDbUserRole(role: string | null) {
  (db.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(
    role === null ? null : { role },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getCurrentUserRole", () => {
  test("returns the DB role, not the stale JWT claim", async () => {
    mockSession("admin-1", "ARBITER"); // stale token
    mockDbUserRole("ADMIN"); // authoritative

    expect(await getCurrentUserRole()).toBe("ADMIN");
  });

  test("returns the DB role for a SUPER_ADMIN whose token still says ADMIN", async () => {
    mockSession("sa-1", "ADMIN");
    mockDbUserRole("SUPER_ADMIN");

    expect(await getCurrentUserRole()).toBe("SUPER_ADMIN");
  });

  test("returns null when unauthenticated", async () => {
    mockSession(null);

    expect(await getCurrentUserRole()).toBeNull();
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  test("returns null when the token references a since-deleted user", async () => {
    mockSession("ghost-1", "ADMIN");
    mockDbUserRole(null);

    expect(await getCurrentUserRole()).toBeNull();
  });

  test("returns the plain role unchanged for a non-admin user", async () => {
    mockSession("p-1", "PLAYER");
    mockDbUserRole("PLAYER");

    expect(await getCurrentUserRole()).toBe("PLAYER");
  });
});
