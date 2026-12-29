import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: { json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status })) },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    event: { findUnique: vi.fn() },
  },
}));

import {
  checkOwnership,
  checkTournamentPermission,
  checkTournamentReadAccess,
  requireAuth,
  requireAdmin,
  requireArbiterOrAdmin,
  requireSuperAdmin,
  requireTournamentAccess,
  requireTournamentReadAccess,
  requireEventAccess,
  assertEventAttachable,
  requireConfigPermission,
  requireOwnerPermission,
  canManageTournaments,
  isAdminTier,
  type PermissionLevel,
} from "../auth-helpers";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";

describe("canManageTournaments", () => {
  test("returns true for ADMIN, SUPER_ADMIN, and ARBITER", () => {
    expect(canManageTournaments("ADMIN")).toBe(true);
    expect(canManageTournaments("SUPER_ADMIN")).toBe(true);
    expect(canManageTournaments("ARBITER")).toBe(true);
  });

  test("returns false for PLAYER and VIEWER", () => {
    expect(canManageTournaments("PLAYER")).toBe(false);
    expect(canManageTournaments("VIEWER")).toBe(false);
  });

  test("returns false for unknown roles and the empty string", () => {
    expect(canManageTournaments("UNKNOWN")).toBe(false);
    expect(canManageTournaments("")).toBe(false);
  });
});

describe("checkOwnership", () => {
  test("ADMIN can access any tournament", () => {
    expect(checkOwnership("ADMIN", "user-1", "user-2")).toBe(true);
  });

  test("SUPER_ADMIN can access any tournament", () => {
    expect(checkOwnership("SUPER_ADMIN", "user-1", "user-2")).toBe(true);
  });

  test("ARBITER can access own tournament", () => {
    expect(checkOwnership("ARBITER", "user-1", "user-1")).toBe(true);
  });

  test("ARBITER cannot access another user's tournament", () => {
    expect(checkOwnership("ARBITER", "user-1", "user-2")).toBe(false);
  });

  test("PLAYER cannot access any tournament for mutations", () => {
    expect(checkOwnership("PLAYER", "user-1", "user-1")).toBe(false);
  });

  test("VIEWER cannot access any tournament for mutations", () => {
    expect(checkOwnership("VIEWER", "user-1", "user-1")).toBe(false);
    expect(checkOwnership("VIEWER", "user-1", "user-2")).toBe(false);
  });

  test("unknown role has no access (default-deny)", () => {
    expect(checkOwnership("UNKNOWN_ROLE", "user-1", "user-2")).toBe(false);
    // Unknown role does NOT get an implicit ownership override, even when
    // the IDs match: VIEWER must not slip through via a stale token.
    expect(checkOwnership("UNKNOWN_ROLE", "user-1", "user-1")).toBe(false);
  });

  test("empty string role has no access", () => {
    expect(checkOwnership("", "user-1", "user-2")).toBe(false);
  });
});

describe("checkTournamentPermission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("PLAYER always returns null", async () => {
    const result = await checkTournamentPermission("PLAYER", "user-1", "t-1", "user-1");
    expect(result).toBeNull();
    // Should not even check the collaborator table
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("VIEWER always returns null (mirrors PLAYER until the read-only flow ships)", async () => {
    const result = await checkTournamentPermission("VIEWER", "user-1", "t-1", "user-1");
    expect(result).toBeNull();
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("ADMIN always returns OWNER regardless of tournament creator", async () => {
    const result = await checkTournamentPermission("ADMIN", "user-1", "t-1", "user-2");
    expect(result).toBe("OWNER");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN always returns OWNER regardless of tournament creator", async () => {
    const result = await checkTournamentPermission("SUPER_ADMIN", "user-1", "t-1", "user-2");
    expect(result).toBe("OWNER");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("tournament creator returns OWNER", async () => {
    const result = await checkTournamentPermission("ARBITER", "user-1", "t-1", "user-1");
    expect(result).toBe("OWNER");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("FULL collaborator returns FULL", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-1", permission: "FULL", createdAt: new Date(), tournamentId: "t-1", userId: "user-2",
    });

    const result = await checkTournamentPermission("ARBITER", "user-2", "t-1", "user-1");
    expect(result).toBe("FULL");
    expect(db.tournamentCollaborator.findUnique).toHaveBeenCalledWith({
      where: { tournamentId_userId: { tournamentId: "t-1", userId: "user-2" } },
      select: { permission: true },
    });
  });

  test("OPERATIONS collaborator returns OPERATIONS", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-1", permission: "OPERATIONS", createdAt: new Date(), tournamentId: "t-1", userId: "user-2",
    });

    const result = await checkTournamentPermission("ARBITER", "user-2", "t-1", "user-1");
    expect(result).toBe("OPERATIONS");
  });

  test("non-collaborator returns null", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null);

    const result = await checkTournamentPermission("ARBITER", "user-3", "t-1", "user-1");
    expect(result).toBeNull();
  });

  test("only queries collaborator table when not admin and not owner", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null);

    // ADMIN — no query
    await checkTournamentPermission("ADMIN", "user-1", "t-1", "user-2");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();

    // Owner — no query
    await checkTournamentPermission("ARBITER", "user-1", "t-1", "user-1");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();

    // Non-owner ARBITER — queries
    await checkTournamentPermission("ARBITER", "user-2", "t-1", "user-1");
    expect(db.tournamentCollaborator.findUnique).toHaveBeenCalledTimes(1);
  });
});

describe("checkTournamentReadAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("tournament creator returns OWNER", async () => {
    const result = await checkTournamentReadAccess("ARBITER", "user-1", "t-1", "user-1");
    expect(result).toBe("OWNER");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("ADMIN and SUPER_ADMIN return OWNER on any tournament", async () => {
    expect(await checkTournamentReadAccess("ADMIN", "user-1", "t-1", "user-2")).toBe("OWNER");
    expect(await checkTournamentReadAccess("SUPER_ADMIN", "user-1", "t-1", "user-2")).toBe("OWNER");
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("FULL collaborator passes through as FULL", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-1", permission: "FULL", createdAt: new Date(), tournamentId: "t-1", userId: "user-2",
    });

    const result = await checkTournamentReadAccess("ARBITER", "user-2", "t-1", "user-1");
    expect(result).toBe("FULL");
  });

  test("OPERATIONS collaborator passes through as OPERATIONS", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-1", permission: "OPERATIONS", createdAt: new Date(), tournamentId: "t-1", userId: "user-2",
    });

    const result = await checkTournamentReadAccess("ARBITER", "user-2", "t-1", "user-1");
    expect(result).toBe("OPERATIONS");
  });

  test("foreign ARBITER (no collaborator row) returns READ_ONLY", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null);

    const result = await checkTournamentReadAccess("ARBITER", "user-3", "t-1", "user-1");
    expect(result).toBe("READ_ONLY");
    expect(db.tournamentCollaborator.findUnique).toHaveBeenCalledTimes(1);
  });

  test.each([["PLAYER"], ["VIEWER"], ["UNKNOWN"], [""]])(
    "%s returns null and never queries the collaborator table",
    async (role) => {
      const result = await checkTournamentReadAccess(role, "user-1", "t-1", "user-2");
      expect(result).toBeNull();
      expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
    },
  );
});

describe("requireAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns 401 when no session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    const result = await requireAuth();
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 401);
    }
  });

  test("returns 401 when session has no user id", async () => {
    vi.mocked(auth).mockResolvedValue({ user: {}, expires: "" } as never);

    const result = await requireAuth();
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 401);
    }
  });

  test("allows PLAYER role (authentication only, no authorization)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "PLAYER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "PLAYER", email: "viewer@example.com", name: "Viewer",
    } as never);

    const result = await requireAuth();
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.user.id).toBe("user-1");
      expect(result.user.role).toBe("PLAYER");
    }
  });

  test("returns 401 with clear message when user not found in DB (stale JWT)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "stale-user-id", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);

    const result = await requireAuth();
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 401);
      const mocked = result.error as unknown as { status: number; body: { error: string } };
      expect(mocked.body.error).toBe("sessionInvalid");
    }
  });

  test("returns session and user when user exists in DB", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);

    const result = await requireAuth();
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.user.id).toBe("user-1");
      expect(result.session.user.id).toBe("user-1");
    }
  });

  test("queries DB with correct user id", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-42", role: "ADMIN" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-42", role: "ADMIN", email: "admin@example.com", name: "Admin",
    } as never);

    await requireAuth();
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { id: "user-42" },
      select: { id: true, role: true, email: true, name: true },
    });
  });
});

describe("requireTournamentAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns 401 when no session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 401);
    }
  });

  test("returns 401 when session has no user id", async () => {
    vi.mocked(auth).mockResolvedValue({ user: {}, expires: "" } as never);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 401);
    }
  });

  test("returns 403 for PLAYER role", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "PLAYER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "PLAYER", email: "viewer@example.com", name: "Viewer",
    } as never);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 403);
    }
    // Should not look up tournament for non-managers
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  test("returns 403 for VIEWER role", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "VIEWER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "VIEWER", email: "viewer@example.com", name: "Viewer",
    } as never);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 403);
    }
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  test("returns OWNER for SUPER_ADMIN on any tournament", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "su-1", role: "SUPER_ADMIN" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "su-1", role: "SUPER_ADMIN", email: "su@example.com", name: "Super",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);

    const result = await requireTournamentAccess("t-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.permission).toBe("OWNER");
  });

  test("exposes the DB-authoritative role, not the stale JWT claim, for secondary authorization (e.g. event attach)", async () => {
    // JWT says ARBITER (token predates the promotion); DB says ADMIN.
    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "admin-1", role: "ADMIN", email: "a@example.com", name: "Admin",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "someone-else",
    } as never);

    const result = await requireTournamentAccess("t-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.permission).toBe("OWNER");
    // Callers must authorize follow-up checks (assertEventAttachable) on the
    // DB role, never authResult.session.user.role (the stale JWT claim).
    expect(result.role).toBe("ADMIN");
  });

  test("returns 401 when user not found in DB (stale JWT)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "stale-user-id", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 401);
    }
    // Should not even try to look up the tournament
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  test("returns 404 when tournament not found", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);

    const result = await requireTournamentAccess("t-not-exist");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 404);
    }
  });

  test("returns 403 for ARBITER with no access to tournament", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-2", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-2", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error).toHaveProperty("status", 403);
    }
  });

  test("REGRESSION: foreign ARBITER is STILL 403 on the mutation guard after read-access shipped (READ_ONLY must never leak into requireTournamentAccess)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "foreign-arbiter", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "foreign-arbiter", role: "ARBITER", email: "f@example.com", name: "Foreign",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "someone-else",
    } as never);
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null);

    const result = await requireTournamentAccess("t-1");
    if (!("error" in result)) throw new Error("foreign arbiter must NOT pass the mutation guard");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("returns permission OWNER for tournament creator", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.permission).toBe("OWNER");
      expect(result.tournament.id).toBe("t-1");
      expect(result.session.user.id).toBe("user-1");
    }
  });

  test("returns permission OWNER for ADMIN on any tournament", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin-1", role: "ADMIN" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "admin-1", role: "ADMIN", email: "admin@example.com", name: "Admin",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.permission).toBe("OWNER");
    }
  });

  test("returns FULL permission for FULL collaborator", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-2", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-2", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-1", permission: "FULL", createdAt: new Date(), tournamentId: "t-1", userId: "user-2",
    });

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.permission).toBe("FULL");
    }
  });

  test("returns OPERATIONS permission for OPERATIONS collaborator", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-3", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-3", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-2", permission: "OPERATIONS", createdAt: new Date(), tournamentId: "t-1", userId: "user-3",
    });

    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.permission).toBe("OPERATIONS");
    }
  });

  test("defaults to empty string role when role is missing from session", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "test@example.com", name: "Test",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);

    // Empty string role is not PLAYER, not ADMIN, so falls through to owner check
    // user-1 === createdById user-1, so OWNER
    const result = await requireTournamentAccess("t-1");
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
      expect(result.permission).toBe("OWNER");
    }
  });
});

describe("requireTournamentReadAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns 401 when no session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    const result = await requireTournamentReadAccess("t-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });

  test("returns 401 when user not found in DB (stale JWT)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "stale-user-id", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);

    const result = await requireTournamentReadAccess("t-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  test.each([["PLAYER"], ["VIEWER"]])("returns 403 for %s (read access is for the manage tier only)", async (role) => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role, email: "v@example.com", name: "V",
    } as never);

    const result = await requireTournamentReadAccess("t-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  test("returns 404 when tournament not found", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "a@example.com", name: "A",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);

    const result = await requireTournamentReadAccess("t-missing");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 404);
  });

  test("foreign ARBITER succeeds with access READ_ONLY", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-2", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-2", role: "ARBITER", email: "b@example.com", name: "B",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null);

    const result = await requireTournamentReadAccess("t-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.access).toBe("READ_ONLY");
    expect(result.tournament.id).toBe("t-1");
    expect(result.session.user.id).toBe("user-2");
  });

  test("tournament creator gets access OWNER", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "a@example.com", name: "A",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);

    const result = await requireTournamentReadAccess("t-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.access).toBe("OWNER");
  });

  test("FULL collaborator gets access FULL", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-2", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-2", role: "ARBITER", email: "b@example.com", name: "B",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({
      id: "c-1", permission: "FULL", createdAt: new Date(), tournamentId: "t-1", userId: "user-2",
    });

    const result = await requireTournamentReadAccess("t-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.access).toBe("FULL");
  });

  test("ADMIN gets access OWNER on any tournament", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin-1", role: "ADMIN" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "admin-1", role: "ADMIN", email: "admin@example.com", name: "Admin",
    } as never);
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t-1", createdById: "user-1",
    } as never);

    const result = await requireTournamentReadAccess("t-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.access).toBe("OWNER");
  });
});

describe("requireConfigPermission", () => {
  const cases: [PermissionLevel, boolean][] = [
    ["OWNER", false],
    ["FULL", false],
    ["OPERATIONS", true],
  ];

  test.each(cases)("%s permission returns error: %s", async (permission, shouldBlock) => {
    const result = await requireConfigPermission(permission);
    if (shouldBlock) {
      expect(result).not.toBeNull();
      expect(result).toHaveProperty("status", 403);
    } else {
      expect(result).toBeNull();
    }
  });
});

describe("requireOwnerPermission", () => {
  const cases: [PermissionLevel, boolean][] = [
    ["OWNER", false],
    ["FULL", true],
    ["OPERATIONS", true],
  ];

  test.each(cases)("%s permission returns error: %s", async (permission, shouldBlock) => {
    const result = await requireOwnerPermission(permission);
    if (shouldBlock) {
      expect(result).not.toBeNull();
      expect(result).toHaveProperty("status", 403);
    } else {
      expect(result).toBeNull();
    }
  });
});

describe("assertEventAttachable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns null when eventId is null (detach is always allowed)", async () => {
    const result = await assertEventAttachable("ARBITER", "user-1", null);
    expect(result).toBeNull();
    expect(db.event.findUnique).not.toHaveBeenCalled();
  });

  test("returns null when eventId is empty string (treated as detach)", async () => {
    const result = await assertEventAttachable("ARBITER", "user-1", "");
    expect(result).toBeNull();
    expect(db.event.findUnique).not.toHaveBeenCalled();
  });

  test("returns 404 when the event does not exist", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue(null);
    const result = await assertEventAttachable("ARBITER", "user-1", "missing-event");
    expect(result).not.toBeNull();
    expect(result).toHaveProperty("status", 404);
  });

  test("returns null for ADMIN even on an event owned by another user", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-other",
    } as never);
    const result = await assertEventAttachable("ADMIN", "user-1", "e-1");
    expect(result).toBeNull();
  });

  test("returns null for SUPER_ADMIN even on an event owned by another user", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-other",
    } as never);
    const result = await assertEventAttachable("SUPER_ADMIN", "user-1", "e-1");
    expect(result).toBeNull();
  });

  test("returns 403 for VIEWER even when ID matches owner (no manage rights)", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-1",
    } as never);
    const result = await assertEventAttachable("VIEWER", "user-1", "e-1");
    expect(result).toHaveProperty("status", 403);
  });

  test("returns null when the user owns the event", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-1",
    } as never);
    const result = await assertEventAttachable("ARBITER", "user-1", "e-1");
    expect(result).toBeNull();
  });

  test("returns 403 when non-ADMIN user does not own the event", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-other",
    } as never);
    const result = await assertEventAttachable("ARBITER", "user-1", "e-1");
    expect(result).not.toBeNull();
    expect(result).toHaveProperty("status", 403);
  });

  test("treats unknown role like a non-ADMIN (no special access)", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-other",
    } as never);
    const result = await assertEventAttachable("UNKNOWN", "user-1", "e-1");
    expect(result).toHaveProperty("status", 403);
  });
});

describe("requireEventAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns 401 when no session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const result = await requireEventAccess("e-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });

  test("returns 403 for PLAYER role", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "PLAYER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "PLAYER", email: "p@e", name: "Player",
    } as never);

    const result = await requireEventAccess("e-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
    // Should not look up the event for PLAYERs
    expect(db.event.findUnique).not.toHaveBeenCalled();
  });

  test("returns 403 for VIEWER role", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "VIEWER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "VIEWER", email: "v@e", name: "Viewer",
    } as never);

    const result = await requireEventAccess("e-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
    expect(db.event.findUnique).not.toHaveBeenCalled();
  });

  test("returns OWNER for SUPER_ADMIN on any event", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "su-1", role: "SUPER_ADMIN" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "su-1", role: "SUPER_ADMIN", email: "s@s", name: "Super",
    } as never);
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-1",
    } as never);

    const result = await requireEventAccess("e-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.permission).toBe("OWNER");
  });

  test("returns 401 when user not found in DB (stale JWT)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "stale", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null);

    const result = await requireEventAccess("e-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
    expect(db.event.findUnique).not.toHaveBeenCalled();
  });

  test("returns 404 when event not found", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "a@b", name: "Arbiter",
    } as never);
    vi.mocked(db.event.findUnique).mockResolvedValue(null);

    const result = await requireEventAccess("missing");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 404);
  });

  test("returns 403 for non-owner ARBITER", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-2", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-2", role: "ARBITER", email: "b@b", name: "Other",
    } as never);
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-1",
    } as never);

    const result = await requireEventAccess("e-1");
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("returns OWNER for the event creator", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "user-1", role: "ARBITER" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "user-1", role: "ARBITER", email: "a@b", name: "Arbiter",
    } as never);
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-1",
    } as never);

    const result = await requireEventAccess("e-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.permission).toBe("OWNER");
    expect(result.event.id).toBe("e-1");
  });

  test("returns OWNER for ADMIN on any event", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "admin-1", role: "ADMIN" },
      expires: "",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "admin-1", role: "ADMIN", email: "a@b", name: "Admin",
    } as never);
    vi.mocked(db.event.findUnique).mockResolvedValue({
      id: "e-1", createdById: "user-1",
    } as never);

    const result = await requireEventAccess("e-1");
    if ("error" in result) throw new Error("expected success");
    expect(result.permission).toBe("OWNER");
  });
});

describe("requireAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns the authenticated ADMIN user", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u1", role: "ADMIN", email: "a@b", name: "Admin",
    } as never);

    const result = await requireAdmin();
    if ("error" in result) throw new Error("expected success");
    expect(result.user.role).toBe("ADMIN");
    expect(result.user.id).toBe("u1");
  });

  test("rejects ARBITER with 403", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u2" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u2", role: "ARBITER", email: "a@b", name: "Arbiter",
    } as never);

    const result = await requireAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("rejects PLAYER with 403", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u3" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u3", role: "PLAYER", email: "a@b", name: "Viewer",
    } as never);

    const result = await requireAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("rejects VIEWER with 403", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u4" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u4", role: "VIEWER", email: "v@b", name: "Viewer",
    } as never);

    const result = await requireAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("accepts SUPER_ADMIN (super-admin is a strict superset of admin)", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u5" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u5", role: "SUPER_ADMIN", email: "su@b", name: "Super",
    } as never);

    const result = await requireAdmin();
    if ("error" in result) throw new Error("expected success");
    expect(result.user.role).toBe("SUPER_ADMIN");
  });

  test("rejects unauthenticated with 401 (delegates to requireAuth)", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    const result = await requireAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });

  test("rejects stale-JWT (user no longer in DB) with 401", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-gone" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null as never);

    const result = await requireAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });
});

describe("requireArbiterOrAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns the auth context for ARBITER users", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-1" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u-1",
      role: "ARBITER",
      email: "a@example.com",
      name: "A",
    } as never);

    const result = await requireArbiterOrAdmin();
    if ("error" in result) throw new Error("expected success");
    expect(result.user.role).toBe("ARBITER");
  });

  test("returns the auth context for ADMIN users", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-1" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u-1",
      role: "ADMIN",
      email: "admin@example.com",
      name: "Admin",
    } as never);

    const result = await requireArbiterOrAdmin();
    if ("error" in result) throw new Error("expected success");
    expect(result.user.role).toBe("ADMIN");
  });

  test("rejects PLAYER with 403", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-2" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u-2",
      role: "PLAYER",
      email: "p@example.com",
      name: "P",
    } as never);

    const result = await requireArbiterOrAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("rejects VIEWER with 403 (allow-list semantics)", async () => {
    // Regression guard: VIEWER was added after this helper was written and
    // the old default-allow check (`if role === PLAYER return 403`) let
    // VIEWER through. Allow-list semantics: only ARBITER/ADMIN/SUPER_ADMIN.
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-v" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u-v",
      role: "VIEWER",
      email: "v@example.com",
      name: "V",
    } as never);

    const result = await requireArbiterOrAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("returns the auth context for SUPER_ADMIN users", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-sa" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u-sa",
      role: "SUPER_ADMIN",
      email: "sa@example.com",
      name: "Super",
    } as never);

    const result = await requireArbiterOrAdmin();
    if ("error" in result) throw new Error("expected success");
    expect(result.user.role).toBe("SUPER_ADMIN");
  });

  test("rejects an unknown/stale role with 403 (default-deny)", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-x" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u-x",
      role: "FUTURE_ROLE" as never,
      email: "x@example.com",
      name: "X",
    } as never);

    const result = await requireArbiterOrAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("rejects unauthenticated requests with 401", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    const result = await requireArbiterOrAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });

  test("rejects stale-JWT (user no longer in DB) with 401", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-gone" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null as never);

    const result = await requireArbiterOrAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });
});

describe("requireSuperAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("accepts SUPER_ADMIN", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "su1" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "su1", role: "SUPER_ADMIN", email: "s@s", name: "S",
    } as never);

    const result = await requireSuperAdmin();
    if ("error" in result) throw new Error("expected success");
    expect(result.user.role).toBe("SUPER_ADMIN");
  });

  test("rejects plain ADMIN with 403 (super-admin is strictly higher)", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "a1" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "a1", role: "ADMIN", email: "a@a", name: "A",
    } as never);

    const result = await requireSuperAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test.each([
    ["ARBITER"],
    ["PLAYER"],
    ["VIEWER"],
  ])("rejects %s with 403", async (role) => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u", role, email: "a@b", name: "X",
    } as never);

    const result = await requireSuperAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 403);
  });

  test("rejects unauthenticated with 401", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    const result = await requireSuperAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });

  test("rejects stale-JWT (user no longer in DB) with 401", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u-gone" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(null as never);

    const result = await requireSuperAdmin();
    if (!("error" in result)) throw new Error("expected error");
    expect(result.error).toHaveProperty("status", 401);
  });
});

describe("isAdminTier", () => {
  test("returns true for ADMIN and SUPER_ADMIN", () => {
    expect(isAdminTier("ADMIN")).toBe(true);
    expect(isAdminTier("SUPER_ADMIN")).toBe(true);
  });

  test("returns false for ARBITER, PLAYER, VIEWER", () => {
    expect(isAdminTier("ARBITER")).toBe(false);
    expect(isAdminTier("PLAYER")).toBe(false);
    expect(isAdminTier("VIEWER")).toBe(false);
  });

  test("default-denies unknown or empty role strings", () => {
    expect(isAdminTier("")).toBe(false);
    expect(isAdminTier("admin")).toBe(false);
    expect(isAdminTier("ROOT")).toBe(false);
  });
});
