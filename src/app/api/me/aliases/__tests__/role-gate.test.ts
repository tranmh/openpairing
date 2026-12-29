import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/db", () => ({
  db: {
    arbiterAlias: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { POST } from "../route";
import { GET as suggestGET } from "../suggest/route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindUnique = vi.mocked(db.arbiterAlias.findUnique);
const mockFindMany = vi.mocked(db.arbiterAlias.findMany);
const mockUpdate = vi.mocked(db.arbiterAlias.update);

function asUser(role: string) {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "User One" } as never,
  });
}

function claimRequest() {
  return new Request("http://localhost/api/me/aliases", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ aliasId: "a1" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/me/aliases — manage-tier gate", () => {
  test("SUPER_ADMIN can claim an alias (superset of ADMIN)", async () => {
    asUser("SUPER_ADMIN");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: null } as never);
    mockUpdate.mockResolvedValue({ id: "a1", userId: "u1" } as never);

    const res = await POST(claimRequest());
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalled();
  });

  test("ARBITER can claim an alias", async () => {
    asUser("ARBITER");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: null } as never);
    mockUpdate.mockResolvedValue({ id: "a1", userId: "u1" } as never);

    const res = await POST(claimRequest());
    expect(res.status).toBe(200);
  });

  test("PLAYER is forbidden (impersonation guard)", async () => {
    asUser("PLAYER");
    const res = await POST(claimRequest());
    expect(res.status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("VIEWER is forbidden", async () => {
    asUser("VIEWER");
    const res = await POST(claimRequest());
    expect(res.status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("GET /api/me/aliases/suggest — manage-tier gate", () => {
  test("SUPER_ADMIN gets suggestions", async () => {
    asUser("SUPER_ADMIN");
    mockFindMany.mockResolvedValue([] as never);

    const res = await suggestGET(new Request("http://localhost/api/me/aliases/suggest"));
    expect(res.status).toBe(200);
  });

  test("PLAYER is forbidden", async () => {
    asUser("PLAYER");
    const res = await suggestGET(new Request("http://localhost/api/me/aliases/suggest"));
    expect(res.status).toBe(403);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("VIEWER is forbidden", async () => {
    asUser("VIEWER");
    const res = await suggestGET(new Request("http://localhost/api/me/aliases/suggest"));
    expect(res.status).toBe(403);
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});
