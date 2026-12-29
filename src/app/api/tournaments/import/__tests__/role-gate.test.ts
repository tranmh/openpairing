import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) =>
    Response.json({ error: message }, { status }),
}));
vi.mock("@/lib/backup", () => ({
  buildTournamentData: vi.fn(),
  buildPlayerData: vi.fn(),
  buildTeamData: vi.fn(),
  restoreStages: vi.fn(async () => new Map()),
  healStagesAfterRestore: vi.fn(async () => {}),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: { $transaction: vi.fn() },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);

function asUser(role: string) {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "U" } as never,
  });
}

function req() {
  return new Request("http://localhost/api/tournaments/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/tournaments/import — manage-tier gate", () => {
  test("VIEWER cannot import tournaments (allow-list, not PLAYER-only deny)", async () => {
    asUser("VIEWER");
    const res = await POST(req());
    expect(res.status).toBe(403);
  });

  test("PLAYER cannot import tournaments", async () => {
    asUser("PLAYER");
    const res = await POST(req());
    expect(res.status).toBe(403);
  });

  test("SUPER_ADMIN passes the gate (invalid body then fails validation, not auth)", async () => {
    asUser("SUPER_ADMIN");
    const res = await POST(req());
    expect(res.status).toBe(400);
  });
});
