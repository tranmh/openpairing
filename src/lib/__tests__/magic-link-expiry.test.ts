import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Expiry / scope / completed-tournament branches of the four token verifiers,
// none of which the main suites exercise, plus exact TTL pins for the three
// token creators. TTLs and single-use semantics are documented in
// src/lib/magic-link.ts (MAGIC_LINK_TTL_MS) — a silently widened TTL or a
// dropped delete-on-expiry turns a leaked URL into a long-lived credential.

const mockFindUnique = vi.fn();
const mockDelete = vi.fn();
const mockCreate = vi.fn();
const mockCount = vi.fn();
const mockDeleteMany = vi.fn();

vi.mock("../db", () => ({
  db: {
    magicLinkToken: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      delete: (...args: unknown[]) => mockDelete(...args),
      create: (...args: unknown[]) => mockCreate(...args),
      count: (...args: unknown[]) => mockCount(...args),
      deleteMany: (...args: unknown[]) => mockDeleteMany(...args),
    },
  },
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  systemActor: vi.fn().mockReturnValue({ kind: "SYSTEM", id: "magic-link" }),
  hashEmail: vi.fn().mockReturnValue("email-hash"),
}));

const T0 = new Date("2026-07-07T12:00:00.000Z").getTime();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  mockCount.mockResolvedValue(0);
  mockDeleteMany.mockResolvedValue({ count: 0 });
  mockCreate.mockResolvedValue({ id: "row-new" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("verifyMagicLinkToken — expiry and status", () => {
  const baseRow = {
    id: "row-1",
    email: "p@example.com",
    tournamentId: "t-1",
    scope: "TOURNAMENT_PORTAL",
    tournament: { status: "IN_PROGRESS" },
  };

  it("returns null for an expired token AND deletes the row (no zombie rows)", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0 - 1),
    });
    const { verifyMagicLinkToken } = await import("../magic-link");

    expect(await verifyMagicLinkToken("raw")).toBeNull();
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-1" } });
  });

  it("treats expiresAt === now as already expired (<= boundary)", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0),
    });
    const { verifyMagicLinkToken } = await import("../magic-link");

    expect(await verifyMagicLinkToken("raw")).toBeNull();
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-1" } });
  });

  it("still valid 1 ms before expiry", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0 + 1),
    });
    const { verifyMagicLinkToken } = await import("../magic-link");

    expect(await verifyMagicLinkToken("raw")).toEqual({
      email: "p@example.com",
      tournamentId: "t-1",
    });
  });

  // The tournament-completed mail (src/lib/notify/tournament-completed.ts)
  // links to the portal, where the personal report is: an email portal link
  // of a finished tournament still logs in, single use and within its TTL.
  // (The completion check stood in for the expiry removed in 95256a92; the
  // TTL is back.) Walk-in slips still end with the tournament.
  it("logs in with a live link of a COMPLETED tournament, consuming it", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0 + 86_400_000),
      tournament: { status: "COMPLETED" },
    });
    const { verifyMagicLinkToken } = await import("../magic-link");

    expect(await verifyMagicLinkToken("raw")).toEqual({ email: "p@example.com", tournamentId: "t-1" });
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-1" } });
  });

  it("rejects a wrong-scope row WITHOUT consuming it (cross-endpoint probe must not burn the token)", async () => {
    // A live USER_AUTH-style row that happens to carry email+tournamentId:
    // probing it through the portal verifier returns null but leaves the row
    // alone — the legitimate flow can still redeem it at its own endpoint.
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      scope: "USER_AUTH",
      expiresAt: new Date(T0 + 86_400_000),
    });
    const { verifyMagicLinkToken } = await import("../magic-link");

    expect(await verifyMagicLinkToken("raw")).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("returns null for rows missing email or tournamentId", async () => {
    const { verifyMagicLinkToken } = await import("../magic-link");

    mockFindUnique.mockResolvedValueOnce({
      ...baseRow,
      email: null,
      expiresAt: new Date(T0 + 86_400_000),
    });
    expect(await verifyMagicLinkToken("raw")).toBeNull();

    mockFindUnique.mockResolvedValueOnce({
      ...baseRow,
      tournamentId: null,
      expiresAt: new Date(T0 + 86_400_000),
    });
    expect(await verifyMagicLinkToken("raw")).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

describe("verifyWalkInToken — expiry and status", () => {
  const baseRow = {
    id: "row-2",
    playerId: "pl-1",
    tournamentId: "t-1",
    scope: "WALK_IN_PORTAL",
    tournament: { status: "IN_PROGRESS" },
  };

  it("returns null for an expired slip AND deletes the row", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0 - 1),
    });
    const { verifyWalkInToken } = await import("../magic-link");

    expect(await verifyWalkInToken("raw")).toBeNull();
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-2" } });
  });

  it("returns null and deletes the row when the tournament is COMPLETED", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0 + 86_400_000),
      tournament: { status: "COMPLETED" },
    });
    const { verifyWalkInToken } = await import("../magic-link");

    expect(await verifyWalkInToken("raw")).toBeNull();
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-2" } });
  });

  it("rejects a TOURNAMENT_PORTAL row without consuming it (scope checked first)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "row-3",
      email: "p@example.com",
      tournamentId: "t-1",
      scope: "TOURNAMENT_PORTAL",
      playerId: null,
      expiresAt: new Date(T0 + 86_400_000),
      tournament: { status: "IN_PROGRESS" },
    });
    const { verifyWalkInToken } = await import("../magic-link");

    expect(await verifyWalkInToken("raw")).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("returns null for a WALK_IN row missing playerId", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      playerId: null,
      expiresAt: new Date(T0 + 86_400_000),
    });
    const { verifyWalkInToken } = await import("../magic-link");

    expect(await verifyWalkInToken("raw")).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

describe("verifyProfileClaimToken", () => {
  const baseRow = {
    id: "tok-pc",
    email: "On-File@Example.com",
    profileKey: "pk-1",
    scope: "PROFILE_CLAIM",
    tournamentId: null,
    playerId: null,
  };

  it("returns email + profileKey + tokenId and does NOT delete (caller-consumes contract)", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0 + 60_000),
    });
    const { verifyProfileClaimToken } = await import("../magic-link");

    expect(await verifyProfileClaimToken("raw")).toEqual({
      email: "On-File@Example.com",
      profileKey: "pk-1",
      tokenId: "tok-pc",
    });
    // Single-use is enforced by confirmProfileClaim, which deletes tok-pc in
    // every outcome — the verifier itself must leave the row for it.
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("returns null for an expired token AND deletes the row (<= boundary)", async () => {
    mockFindUnique.mockResolvedValue({
      ...baseRow,
      expiresAt: new Date(T0),
    });
    const { verifyProfileClaimToken } = await import("../magic-link");

    expect(await verifyProfileClaimToken("raw")).toBeNull();
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "tok-pc" } });
  });

  it("rejects wrong scopes (USER_AUTH / TOURNAMENT_PORTAL rows are not claim tokens)", async () => {
    const { verifyProfileClaimToken } = await import("../magic-link");

    for (const scope of ["USER_AUTH", "TOURNAMENT_PORTAL", "WALK_IN_PORTAL"]) {
      mockFindUnique.mockResolvedValueOnce({
        ...baseRow,
        scope,
        expiresAt: new Date(T0 + 60_000),
      });
      expect(await verifyProfileClaimToken("raw")).toBeNull();
    }
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("returns null when email or profileKey is missing", async () => {
    const { verifyProfileClaimToken } = await import("../magic-link");

    mockFindUnique.mockResolvedValueOnce({
      ...baseRow,
      email: null,
      expiresAt: new Date(T0 + 60_000),
    });
    expect(await verifyProfileClaimToken("raw")).toBeNull();

    mockFindUnique.mockResolvedValueOnce({
      ...baseRow,
      profileKey: null,
      expiresAt: new Date(T0 + 60_000),
    });
    expect(await verifyProfileClaimToken("raw")).toBeNull();
  });

  it("returns null when the token is unknown", async () => {
    mockFindUnique.mockResolvedValue(null);
    const { verifyProfileClaimToken } = await import("../magic-link");
    expect(await verifyProfileClaimToken("raw")).toBeNull();
  });
});

describe("verifyUserAuthToken — expiry (main suite covers scope/shape)", () => {
  it("returns null for an expired token AND deletes the row", async () => {
    mockFindUnique.mockResolvedValue({
      id: "tok-ua",
      email: "anna@x.com",
      scope: "USER_AUTH",
      expiresAt: new Date(T0 - 1),
    });
    const { verifyUserAuthToken } = await import("../magic-link");

    expect(await verifyUserAuthToken("raw")).toBeNull();
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "tok-ua" } });
  });

  it("treats expiresAt === now as expired (<= boundary)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "tok-ua",
      email: "anna@x.com",
      scope: "USER_AUTH",
      expiresAt: new Date(T0),
    });
    const { verifyUserAuthToken } = await import("../magic-link");

    expect(await verifyUserAuthToken("raw")).toBeNull();
  });
});

describe("token creators — exact TTL pins (MAGIC_LINK_TTL_MS)", () => {
  it("createMagicLinkToken persists expiresAt = now + 30 days (TOURNAMENT_PORTAL)", async () => {
    const { createMagicLinkToken } = await import("../magic-link");
    await createMagicLinkToken("p@example.com", "t-1");

    const data = mockCreate.mock.calls[0][0].data;
    expect(data.expiresAt.getTime()).toBe(T0 + 30 * 24 * 60 * 60 * 1000);
  });

  it("createUserAuthToken persists expiresAt = now + 15 minutes (USER_AUTH)", async () => {
    const { createUserAuthToken } = await import("../magic-link");
    await createUserAuthToken("anna@x.com");

    const data = mockCreate.mock.calls[0][0].data;
    expect(data.expiresAt.getTime()).toBe(T0 + 15 * 60 * 1000);
  });

  it("createWalkInToken persists expiresAt = now + 90 days (WALK_IN_PORTAL)", async () => {
    const { createWalkInToken } = await import("../magic-link");
    await createWalkInToken("pl-1", "t-1");

    const data = mockCreate.mock.calls[0][0].data;
    expect(data.expiresAt.getTime()).toBe(T0 + 90 * 24 * 60 * 60 * 1000);
  });

  it("MAGIC_LINK_TTL_MS constants are pinned", async () => {
    const { MAGIC_LINK_TTL_MS } = await import("../magic-link");
    expect(MAGIC_LINK_TTL_MS).toEqual({
      USER_AUTH: 15 * 60 * 1000,
      PROFILE_CLAIM: 15 * 60 * 1000,
      TOURNAMENT_PORTAL: 30 * 24 * 60 * 60 * 1000,
      WALK_IN_PORTAL: 90 * 24 * 60 * 60 * 1000,
    });
  });
});

describe("createUserAuthToken — the hourly cap survives token expiry (count runs BEFORE the expired-row sweep)", () => {
  // MAX_TOKENS_PER_HOUR = 3 but the USER_AUTH TTL is only 15 minutes. The
  // per-hour cap only holds because the createdAt-window COUNT runs before
  // the expiresAt sweep: on a capped email the function returns early, so
  // the expired-but-recent rows survive and keep counting. A mutant that
  // sweeps first (or a refactor that "cleans up before counting") silently
  // turns the cap into 3-per-TTL ≈ 12 sign-in mails per hour per victim.
  type Row = {
    id: string;
    email: string | null;
    scope: string;
    createdAt: Date;
    expiresAt: Date;
  };
  type Where = {
    email?: string | null;
    scope?: string;
    createdAt?: { gte?: Date };
    expiresAt?: { lt?: Date };
  };

  function rowMatches(row: Row, where: Where): boolean {
    if (where.email !== undefined && row.email !== where.email) return false;
    if (where.scope !== undefined && row.scope !== where.scope) return false;
    if (where.createdAt?.gte !== undefined && row.createdAt < where.createdAt.gte)
      return false;
    if (where.expiresAt?.lt !== undefined && !(row.expiresAt < where.expiresAt.lt))
      return false;
    return true;
  }

  function installStatefulFake(rows: Row[]) {
    let nextId = 0;
    mockCount.mockImplementation(
      async ({ where }: { where: Where }) =>
        rows.filter((r) => rowMatches(r, where)).length,
    );
    mockDeleteMany.mockImplementation(async ({ where }: { where: Where }) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rowMatches(rows[i], where)) rows.splice(i, 1);
      }
      return { count: before - rows.length };
    });
    mockCreate.mockImplementation(
      async ({ data }: { data: { email?: string | null; scope: string; expiresAt: Date } }) => {
        const row: Row = {
          id: `row-${++nextId}`,
          email: data.email ?? null,
          scope: data.scope,
          createdAt: new Date(),
          expiresAt: data.expiresAt,
        };
        rows.push(row);
        return row;
      },
    );
  }

  it("still rejects the 4th request 16 minutes later, when the first three tokens are expired but inside the hour", async () => {
    const rows: Row[] = [];
    installStatefulFake(rows);
    const { createUserAuthToken } = await import("../magic-link");

    expect(await createUserAuthToken("victim@x.com")).toHaveProperty("token");
    expect(await createUserAuthToken("victim@x.com")).toHaveProperty("token");
    expect(await createUserAuthToken("victim@x.com")).toHaveProperty("token");

    // 16 minutes later every issued token is past its 15-minute TTL...
    vi.setSystemTime(T0 + 16 * 60 * 1000);
    // ...but the hourly cap must still hold.
    expect(await createUserAuthToken("victim@x.com")).toHaveProperty("error");
    // And the capped call must NOT have swept the counting rows away
    // (early return happens before the cleanup).
    expect(rows).toHaveLength(3);
  });

  it("allows again once the first tokens age out of the one-hour count window", async () => {
    const rows: Row[] = [];
    installStatefulFake(rows);
    const { createUserAuthToken } = await import("../magic-link");

    await createUserAuthToken("victim@x.com");
    await createUserAuthToken("victim@x.com");
    await createUserAuthToken("victim@x.com");

    vi.setSystemTime(T0 + 61 * 60 * 1000);
    const r4 = await createUserAuthToken("victim@x.com");
    expect(r4).toHaveProperty("token");
    // The successful call sweeps the expired rows: only the new one remains.
    expect(rows).toHaveLength(1);
  });
});
