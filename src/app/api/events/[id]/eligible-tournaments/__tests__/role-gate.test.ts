import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireEventAccess: vi.fn(),
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/db", () => ({
  db: { tournament: { findMany: vi.fn() } },
}));

import { requireEventAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { GET } from "../route";

const mockAccess = vi.mocked(requireEventAccess);
const mockFindMany = vi.mocked(db.tournament.findMany);

function asUser(role: string) {
  mockAccess.mockResolvedValue({
    session: { user: { id: "u1", role } } as never,
    event: { id: "e1", createdById: "u1" } as never,
    permission: "OWNER",
  });
}

async function call(): Promise<Response> {
  const res = await GET(new Request("http://localhost/api/events/e1/eligible-tournaments"), {
    params: Promise.resolve({ id: "e1" }),
  });
  if (!res) throw new Error("GET returned undefined");
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
});

describe("GET /api/events/[id]/eligible-tournaments — admin-tier scope", () => {
  test("SUPER_ADMIN sees all attachable tournaments (no createdById filter)", async () => {
    asUser("SUPER_ADMIN");
    const res = await call();
    expect(res.status).toBe(200);
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).not.toHaveProperty("createdById");
  });

  test("ADMIN sees all attachable tournaments", async () => {
    asUser("ADMIN");
    await call();
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).not.toHaveProperty("createdById");
  });

  test("ARBITER sees only own tournaments", async () => {
    asUser("ARBITER");
    await call();
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).toHaveProperty("createdById", "u1");
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: a test copy cannot be
  // attached (TEST_COPY_NOT_PUBLIC), so it is never offered.
  test.each(["ARBITER", "ADMIN"])("%s is never offered a test copy", async (role) => {
    asUser(role);
    await call();
    const where = (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).toHaveProperty("isTestCopy", false);
  });
});
