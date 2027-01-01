/**
 * The permission rule core behind every tournament guard
 * (`src/lib/auth-helpers.ts`): `needsCollaboratorLookup`,
 * `permissionFromParts`, `readAccessFromPermission`, `checkOwnership`, the
 * second-step guards, and the batched dashboard resolver that must agree
 * with the per-tournament one.
 *
 * The matrix is the role table of CLAUDE.md / docs/plans/one-account.md and
 * docs/plans/multi-arbiter-permissions.md, worked out by hand:
 *
 *   caller                     permission     read access
 *   ADMIN / SUPER_ADMIN        OWNER          OWNER        (any tournament)
 *   account, creator           OWNER          OWNER
 *   account, FULL row          FULL           FULL
 *   account, OPERATIONS row    OPERATIONS     OPERATIONS
 *   account, no row            null           null
 *   unknown role               null           null         (even with a row,
 *                                                           even as creator)
 *
 * An ordinary account is stored as ARBITER; PLAYER and VIEWER (sessions from
 * before the migration) are the same.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), findMany: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn(), findMany: vi.fn() },
  },
}));

import {
  checkOwnership,
  checkTournamentPermission,
  needsCollaboratorLookup,
  permissionFromParts,
  readAccessFromPermission,
  requireConfigPermission,
  requireOwnerPermission,
  type PermissionLevel,
} from "../auth-helpers";
import { getTournamentAccessBatch, toDashboardAccess } from "../tournament-access";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const ROLES = ["SUPER_ADMIN", "ADMIN", "ARBITER", "PLAYER", "VIEWER", "admin", "", "ROOT"] as const;
const ROWS: Array<PermissionLevel | null> = [null, "FULL", "OPERATIONS"];

/** The table above, written out independently of the code. */
function expected(role: string, isCreator: boolean, row: PermissionLevel | null) {
  const manage = ["ARBITER", "PLAYER", "VIEWER", "ADMIN", "SUPER_ADMIN"].includes(role);
  if (!manage) return { permission: null, read: null, lookup: false };
  if (role === "ADMIN" || role === "SUPER_ADMIN") return { permission: "OWNER", read: "OWNER", lookup: false };
  if (isCreator) return { permission: "OWNER", read: "OWNER", lookup: false };
  return { permission: row, read: row, lookup: true };
}

const MATRIX = ROLES.flatMap((role) =>
  [true, false].flatMap((isCreator) => ROWS.map((row) => ({ role, isCreator, row }))),
);

describe.each(MATRIX)("role $role, creator $isCreator, collaborator row $row", ({ role, isCreator, row }) => {
  const userId = "u1";
  const createdById = isCreator ? "u1" : "someone-else";
  const want = expected(role, isCreator, row);

  test(`permission → ${String(want.permission)}, read access → ${String(want.read)}`, () => {
    const permission = permissionFromParts(role, userId, createdById, row);
    expect(permission).toBe(want.permission);
    expect(readAccessFromPermission(role, permission)).toBe(want.read);
  });

  test(`collaborator lookup needed: ${want.lookup}`, () => {
    expect(needsCollaboratorLookup(role, userId, createdById)).toBe(want.lookup);
  });
});

describe("invariants of the rule core", () => {
  test.each(ROLES)("%s: checkOwnership is exactly 'OWNER without any collaborator row'", (role) => {
    for (const createdById of ["u1", "u2"]) {
      expect(checkOwnership(role, "u1", createdById)).toBe(permissionFromParts(role, "u1", createdById, null) === "OWNER");
    }
  });

  test.each(ROLES)("%s: a lookup is needed exactly when the row can change the answer", (role) => {
    for (const createdById of ["u1", "u2"]) {
      const answers = new Set(ROWS.map((row) => permissionFromParts(role, "u1", createdById, row)));
      expect(needsCollaboratorLookup(role, "u1", createdById)).toBe(answers.size > 1);
    }
  });

  test("READ_ONLY is never a mutation permission: no row ever yields it from permissionFromParts", () => {
    for (const { role, isCreator, row } of MATRIX) {
      expect(permissionFromParts(role, "u1", isCreator ? "u1" : "u2", row)).not.toBe("READ_ONLY");
    }
  });

  test("an unknown role with a FULL row: no access at all", () => {
    expect(permissionFromParts("ROOT", "u1", "u2", "FULL")).toBeNull();
    expect(readAccessFromPermission("ROOT", "FULL")).toBeNull();
  });

  test("role names are case-sensitive: 'admin' is not ADMIN", () => {
    expect(permissionFromParts("admin", "u1", "u2", null)).toBeNull();
  });
});

describe("second-step guards", () => {
  test.each([
    ["OWNER", null],
    ["FULL", null],
    ["OPERATIONS", "apiError.requiresFullAccess"],
  ] as const)("config guard for %s", async (permission, error) => {
    const res = (await requireConfigPermission(permission)) as unknown as { status: number } | null;
    if (error === null) expect(res).toBeNull();
    else expect(res?.status).toBe(403);
  });

  test.each([
    ["OWNER", true],
    ["FULL", false],
    ["OPERATIONS", false],
  ] as const)("owner guard for %s passes: %s", async (permission, passes) => {
    const res = (await requireOwnerPermission(permission)) as unknown as { status: number } | null;
    expect(res === null).toBe(passes);
    if (!passes) expect(res?.status).toBe(403);
  });
});

describe("checkTournamentPermission reads the collaborator row only when needed", () => {
  beforeEach(() => vi.clearAllMocks());

  test.each([
    ["ADMIN", "someone-else"],
    ["SUPER_ADMIN", "someone-else"],
    ["ARBITER", "u1"],
    ["ROOT", "someone-else"],
  ])("%s on a tournament created by %s: no collaborator query", async (role, createdById) => {
    await checkTournamentPermission(role, "u1", "t1", createdById);
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
  });

  test("a foreign ARBITER's row is looked up by (tournamentId, userId) of THIS tournament", async () => {
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue({ permission: "OPERATIONS" } as never);
    expect(await checkTournamentPermission("ARBITER", "u1", "t9", "u2")).toBe("OPERATIONS");
    expect(db.tournamentCollaborator.findUnique).toHaveBeenCalledWith({
      where: { tournamentId_userId: { tournamentId: "t9", userId: "u1" } },
      select: { permission: true },
    });
  });
});

describe("the batched dashboard resolver agrees with the rule core for every caller", () => {
  // Tournaments: t-own (created by the caller), t-full / t-ops (collaborator
  // rows), t-foreign (nothing), plus an id that does not exist.
  const TOURNAMENTS = [
    { id: "t-own", createdById: "me" },
    { id: "t-full", createdById: "other" },
    { id: "t-ops", createdById: "other" },
    { id: "t-foreign", createdById: "other" },
  ];
  const ROW_OF: Record<string, PermissionLevel> = { "t-full": "FULL", "t-ops": "OPERATIONS" };
  const IDS = [...TOURNAMENTS.map((t) => t.id), "t-missing"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: "me" } } as never);
    vi.mocked(db.tournament.findMany).mockImplementation((async ({ where }: { where: { id: { in: string[] } } }) =>
      TOURNAMENTS.filter((t) => where.id.in.includes(t.id))) as never);
    vi.mocked(db.tournamentCollaborator.findMany).mockImplementation((async ({
      where,
    }: {
      where: { tournamentId: { in: string[] } };
    }) =>
      where.tournamentId.in.filter((id) => ROW_OF[id]).map((id) => ({ tournamentId: id, permission: ROW_OF[id] }))) as never);
  });

  test.each(["ARBITER", "ADMIN", "SUPER_ADMIN", "PLAYER", "VIEWER"])("%s", async (role) => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ role } as never);
    const batch = await getTournamentAccessBatch(IDS);
    for (const t of TOURNAMENTS) {
      const read = readAccessFromPermission(role, permissionFromParts(role, "me", t.createdById, ROW_OF[t.id] ?? null));
      expect(batch.get(t.id)).toEqual(read ? toDashboardAccess(read, "me") : null);
    }
    expect(batch.get("t-missing")).toBeNull();
  });

  test("an ADMIN needs no collaborator query at all", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ role: "ADMIN" } as never);
    await getTournamentAccessBatch(IDS);
    expect(db.tournamentCollaborator.findMany).not.toHaveBeenCalled();
  });

  test("a foreign tournament is closed; edit controls only in the own ones and the collaborations", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ role: "ARBITER" } as never);
    const batch = await getTournamentAccessBatch(IDS);
    expect(batch.get("t-foreign")).toBeNull();
    expect(batch.get("t-ops")).toMatchObject({ readOnly: false, canAccessConfig: false });
    expect(batch.get("t-full")).toMatchObject({ readOnly: false, canAccessConfig: true });
    expect(batch.get("t-own")).toMatchObject({ readOnly: false, canAccessConfig: true });
  });

  test("no session: every id maps to null, nothing queried", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const batch = await getTournamentAccessBatch(IDS);
    expect([...batch.values()].every((v) => v === null)).toBe(true);
    expect(db.tournament.findMany).not.toHaveBeenCalled();
  });

  test("a session of a deleted user: every id maps to null", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null as never);
    const batch = await getTournamentAccessBatch(IDS);
    expect([...batch.values()].every((v) => v === null)).toBe(true);
  });

  test("the DB role wins over a stale session claim (claims ADMIN, is ARBITER)", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "me", role: "ADMIN" } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({ role: "ARBITER" } as never);
    const batch = await getTournamentAccessBatch(["t-foreign"]);
    expect(batch.get("t-foreign")).toBeNull();
  });

  test("an empty id list answers an empty map without a session read", async () => {
    const batch = await getTournamentAccessBatch([]);
    expect(batch.size).toBe(0);
    expect(auth).not.toHaveBeenCalled();
  });
});
