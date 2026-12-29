import { describe, test, expect, vi, beforeEach } from "vitest";

// getTournamentAccess is the per-request resolver behind every dashboard page.
// It must agree with the API mutation guard (requireTournamentAccess), which
// re-reads the role from the DB. The UI hid admin affordances (backup export,
// restore, edit) because it trusted the JWT role claim instead — a stale token
// (e.g. a user promoted to ADMIN after login) was treated as a foreign arbiter.

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
  },
}));

import { getTournamentAccess } from "../tournament-access";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";

const TOURNAMENT_ID = "t-1";
const OWNER_ID = "owner-1";

/** Build a session whose JWT role claim may differ from the DB role. */
function mockSession(userId: string, jwtRole: string | undefined) {
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
    userId ? { user: { id: userId, role: jwtRole } } : null,
  );
}

function mockTournament(createdById: string | null) {
  (db.tournament.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(
    createdById === null ? null : { createdById },
  );
}

function mockDbUserRole(role: string | null) {
  (db.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(
    role === null ? null : { role },
  );
}

function mockCollaborator(permission: string | null) {
  (db.tournamentCollaborator.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(
    permission === null ? null : { permission },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCollaborator(null);
});

describe("getTournamentAccess — ADMIN does EVERYTHING to ALL tournaments", () => {
  test("ADMIN on a foreign tournament is not read-only and may access config", async () => {
    mockSession("admin-1", "ADMIN");
    mockDbUserRole("ADMIN");
    mockTournament(OWNER_ID);

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access).not.toBeNull();
    expect(access!.access).toBe("OWNER");
    expect(access!.readOnly).toBe(false);
    expect(access!.canAccessConfig).toBe(true);
  });

  test("SUPER_ADMIN on a foreign tournament is not read-only and may access config", async () => {
    mockSession("sa-1", "SUPER_ADMIN");
    mockDbUserRole("SUPER_ADMIN");
    mockTournament(OWNER_ID);

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access!.access).toBe("OWNER");
    expect(access!.readOnly).toBe(false);
    expect(access!.canAccessConfig).toBe(true);
  });

  // The reported bug: an admin whose JWT predates their promotion (token still
  // says ARBITER) was hidden the backup-export / restore / edit controls,
  // because the resolver trusted the stale JWT role. The DB is authoritative.
  test("admin with a stale JWT role still gets full (DB-authoritative) access", async () => {
    mockSession("admin-1", "ARBITER"); // stale JWT claim
    mockDbUserRole("ADMIN"); // authoritative
    mockTournament(OWNER_ID);

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access!.access).toBe("OWNER");
    expect(access!.readOnly).toBe(false);
    expect(access!.canAccessConfig).toBe(true);
  });
});

describe("getTournamentAccess — other roles are unchanged", () => {
  test("foreign ARBITER (no ownership, no collaborator) is READ_ONLY", async () => {
    mockSession("arb-1", "ARBITER");
    mockDbUserRole("ARBITER");
    mockTournament(OWNER_ID);
    mockCollaborator(null);

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access!.access).toBe("READ_ONLY");
    expect(access!.readOnly).toBe(true);
    expect(access!.canAccessConfig).toBe(false);
  });

  test("collaborator with FULL permission may access config and is not read-only", async () => {
    mockSession("arb-2", "ARBITER");
    mockDbUserRole("ARBITER");
    mockTournament(OWNER_ID);
    mockCollaborator("FULL");

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access!.access).toBe("FULL");
    expect(access!.readOnly).toBe(false);
    expect(access!.canAccessConfig).toBe(true);
  });

  test("collaborator with OPERATIONS permission is not read-only but cannot access config", async () => {
    mockSession("arb-3", "ARBITER");
    mockDbUserRole("ARBITER");
    mockTournament(OWNER_ID);
    mockCollaborator("OPERATIONS");

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access!.access).toBe("OPERATIONS");
    expect(access!.readOnly).toBe(false);
    expect(access!.canAccessConfig).toBe(false);
  });

  test("tournament owner (ARBITER) gets OWNER access", async () => {
    mockSession(OWNER_ID, "ARBITER");
    mockDbUserRole("ARBITER");
    mockTournament(OWNER_ID);

    const access = await getTournamentAccess(TOURNAMENT_ID);

    expect(access!.access).toBe("OWNER");
    expect(access!.readOnly).toBe(false);
    expect(access!.canAccessConfig).toBe(true);
  });

  test("PLAYER has no dashboard access", async () => {
    mockSession("p-1", "PLAYER");
    mockDbUserRole("PLAYER");
    mockTournament(OWNER_ID);

    expect(await getTournamentAccess(TOURNAMENT_ID)).toBeNull();
  });
});

describe("getTournamentAccess — guards", () => {
  test("no session returns null", async () => {
    mockSession("", undefined);

    expect(await getTournamentAccess(TOURNAMENT_ID)).toBeNull();
  });

  test("missing tournament returns null", async () => {
    mockSession("admin-1", "ADMIN");
    mockDbUserRole("ADMIN");
    mockTournament(null);

    expect(await getTournamentAccess(TOURNAMENT_ID)).toBeNull();
  });

  test("stale token referencing a deleted user returns null (no access)", async () => {
    mockSession("ghost-1", "ADMIN");
    mockDbUserRole(null); // user no longer in DB
    mockTournament(OWNER_ID);

    expect(await getTournamentAccess(TOURNAMENT_ID)).toBeNull();
  });
});
