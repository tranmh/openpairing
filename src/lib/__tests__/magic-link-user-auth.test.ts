import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    magicLinkToken: {
      count: vi.fn(),
      deleteMany: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("../db", () => ({ db: dbMock }));

import { createUserAuthToken, verifyUserAuthToken, hashToken } from "../magic-link";

beforeEach(() => {
  for (const fn of [
    dbMock.magicLinkToken.count,
    dbMock.magicLinkToken.deleteMany,
    dbMock.magicLinkToken.create,
    dbMock.magicLinkToken.findUnique,
    dbMock.magicLinkToken.delete,
  ]) {
    fn.mockReset();
  }
  dbMock.magicLinkToken.count.mockResolvedValue(0);
  dbMock.magicLinkToken.deleteMany.mockResolvedValue({ count: 0 });
  dbMock.magicLinkToken.create.mockResolvedValue({ id: "tok1" });
});

describe("createUserAuthToken", () => {
  it("creates a USER_AUTH-scoped row with no tournamentId", async () => {
    const out = await createUserAuthToken("anna@x.com");
    expect("token" in out).toBe(true);
    expect(dbMock.magicLinkToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "anna@x.com",
        scope: "USER_AUTH",
      }),
    });
    // tournamentId must NOT be set — USER_AUTH is cross-tournament
    const callData = dbMock.magicLinkToken.create.mock.calls[0][0].data;
    expect(callData.tournamentId).toBeUndefined();
  });

  it("normalises email (lowercase + trim)", async () => {
    await createUserAuthToken("  ANNA@X.com  ");
    expect(dbMock.magicLinkToken.create.mock.calls[0][0].data.email).toBe("anna@x.com");
  });

  it("rejects when 3 or more tokens exist in the past hour", async () => {
    dbMock.magicLinkToken.count.mockResolvedValue(3);
    const out = await createUserAuthToken("anna@x.com");
    expect("error" in out).toBe(true);
    expect(dbMock.magicLinkToken.create).not.toHaveBeenCalled();
  });

  it("clears prior EXPIRED USER_AUTH tokens for the same email", async () => {
    // Only expired rows are swept here — live rows must survive so the
    // per-hour rate-limit count can reach its cap. Single-use semantics
    // are enforced at redemption (the verified row is deleted there).
    await createUserAuthToken("anna@x.com");
    expect(dbMock.magicLinkToken.deleteMany).toHaveBeenCalledWith({
      where: {
        email: "anna@x.com",
        scope: "USER_AUTH",
        expiresAt: { lt: expect.any(Date) },
      },
    });
  });

  it("rate-limit count query is scoped to USER_AUTH only (not other scopes)", async () => {
    await createUserAuthToken("anna@x.com");
    const where = dbMock.magicLinkToken.count.mock.calls[0][0].where;
    expect(where.scope).toBe("USER_AUTH");
  });

  it("returns a token in the success path", async () => {
    const out = await createUserAuthToken("anna@x.com");
    if (!("token" in out)) throw new Error("expected success");
    expect(typeof out.token).toBe("string");
    expect(out.token.length).toBeGreaterThan(20);
  });

  describe("rate limiting actually trips (stateful DB fake)", () => {
    // The plain mocks above hide the real interaction: if the pre-create
    // deleteMany wipes ALL USER_AUTH rows for the email (instead of only
    // EXPIRED ones), at most one row survives between calls and the
    // per-hour cap can never trip — unlimited sign-in mail to any address.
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

    type CreateData = {
      email?: string | null;
      scope: string;
      expiresAt: Date;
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

    it("blocks the 4th request for the same email within an hour", async () => {
      const rows: Row[] = [];
      let nextId = 0;
      dbMock.magicLinkToken.count.mockImplementation(
        async ({ where }: { where: Where }) =>
          rows.filter((r) => rowMatches(r, where)).length
      );
      dbMock.magicLinkToken.deleteMany.mockImplementation(
        async ({ where }: { where: Where }) => {
          const before = rows.length;
          for (let i = rows.length - 1; i >= 0; i--) {
            if (rowMatches(rows[i], where)) rows.splice(i, 1);
          }
          return { count: before - rows.length };
        }
      );
      dbMock.magicLinkToken.create.mockImplementation(
        async ({ data }: { data: CreateData }) => {
          const row: Row = {
            id: `row-${++nextId}`,
            email: data.email ?? null,
            scope: data.scope,
            createdAt: new Date(),
            expiresAt: data.expiresAt,
          };
          rows.push(row);
          return row;
        }
      );

      const r1 = await createUserAuthToken("victim@x.com");
      const r2 = await createUserAuthToken("victim@x.com");
      const r3 = await createUserAuthToken("victim@x.com");
      const r4 = await createUserAuthToken("victim@x.com");

      expect(r1).toHaveProperty("token");
      expect(r2).toHaveProperty("token");
      expect(r3).toHaveProperty("token");
      // MAX_TOKENS_PER_HOUR = 3 — the 4th must be rejected.
      expect(r4).toHaveProperty("error");
    });

    it("pre-create cleanup only deletes EXPIRED USER_AUTH tokens (expiresAt < now)", async () => {
      await createUserAuthToken("anna@x.com");
      expect(dbMock.magicLinkToken.deleteMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          email: "anna@x.com",
          scope: "USER_AUTH",
          expiresAt: { lt: expect.any(Date) },
        }),
      });
    });
  });
});

describe("verifyUserAuthToken", () => {
  it("returns email + tokenId for a valid USER_AUTH row", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue({
      id: "tok1",
      email: "anna@x.com",
      scope: "USER_AUTH",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const out = await verifyUserAuthToken("raw");
    expect(out).toEqual({ email: "anna@x.com", tokenId: "tok1" });
    // Caller is responsible for deleting on success — verifier does NOT auto-delete
    expect(dbMock.magicLinkToken.delete).not.toHaveBeenCalled();
  });

  it("returns null when token is not found", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue(null);
    expect(await verifyUserAuthToken("raw")).toBeNull();
  });

  it("returns null when scope is wrong (TOURNAMENT_PORTAL leaks blocked)", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue({
      id: "tok1",
      email: "anna@x.com",
      scope: "TOURNAMENT_PORTAL",
    });
    expect(await verifyUserAuthToken("raw")).toBeNull();
  });

  it("returns null when scope is PROFILE_CLAIM (cross-scope block)", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue({
      id: "tok1",
      email: "anna@x.com",
      scope: "PROFILE_CLAIM",
    });
    expect(await verifyUserAuthToken("raw")).toBeNull();
  });

  it("returns null when scope is WALK_IN_PORTAL", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue({
      id: "tok1",
      email: null,
      scope: "WALK_IN_PORTAL",
      playerId: "p1",
    });
    expect(await verifyUserAuthToken("raw")).toBeNull();
  });

  it("returns null when row exists but email is null", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue({
      id: "tok1",
      email: null,
      scope: "USER_AUTH",
    });
    expect(await verifyUserAuthToken("raw")).toBeNull();
  });

  it("looks up by tokenHash (sha256 of raw token)", async () => {
    dbMock.magicLinkToken.findUnique.mockResolvedValue(null);
    await verifyUserAuthToken("raw-token");
    const where = dbMock.magicLinkToken.findUnique.mock.calls[0][0].where;
    expect(where.tokenHash).toBe(hashToken("raw-token"));
  });
});
