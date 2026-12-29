import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateToken, hashToken } from "../magic-link";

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

// createMagicLinkToken dynamically imports the audit module on success;
// stub it so issuance tests don't pull in real audit wiring.
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  systemActor: vi.fn().mockReturnValue({ kind: "SYSTEM", id: "magic-link" }),
  hashEmail: vi.fn().mockReturnValue("email-hash"),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("magic-link", () => {
  describe("generateToken", () => {
    it("produces a hex string of correct length", () => {
      const token = generateToken();
      // 48 bytes => 96 hex chars
      expect(token).toMatch(/^[0-9a-f]{96}$/);
    });

    it("produces unique tokens on each call", () => {
      const t1 = generateToken();
      const t2 = generateToken();
      expect(t1).not.toBe(t2);
    });
  });

  describe("hashToken", () => {
    it("produces a deterministic SHA-256 hex hash", () => {
      const token = "abc123";
      const h1 = hashToken(token);
      const h2 = hashToken(token);
      expect(h1).toBe(h2);
      // SHA-256 hex = 64 chars
      expect(h1).toMatch(/^[0-9a-f]{64}$/);
    });

    it("produces different hashes for different inputs", () => {
      expect(hashToken("token-a")).not.toBe(hashToken("token-b"));
    });

    it("hash is not the same as the input", () => {
      const token = generateToken();
      expect(hashToken(token)).not.toBe(token);
    });
  });

  describe("single-use semantics for portal tokens", () => {
    // The TOURNAMENT_PORTAL / WALK_IN_PORTAL TTLs are 30 / 90 days. A URL
    // that keeps working for the entire TTL means a single leak (mail
    // forwarding, browser sync, log capture, screen share, archive) yields
    // a multi-month live session. After successful verification the token
    // row MUST be deleted; the cookie minted on first redemption carries
    // the session forward and the URL is dead.

    it("verifyMagicLinkToken deletes the token row on success (TOURNAMENT_PORTAL)", async () => {
      const token = generateToken();
      mockFindUnique.mockResolvedValue({
        id: "row-1",
        email: "p@example.com",
        tournamentId: "t-1",
        scope: "TOURNAMENT_PORTAL",
        expiresAt: new Date(Date.now() + 86400_000),
        tournament: { status: "IN_PROGRESS" },
      });

      const { verifyMagicLinkToken } = await import("../magic-link");
      const result = await verifyMagicLinkToken(token);

      expect(result).toEqual({ email: "p@example.com", tournamentId: "t-1" });
      expect(mockDelete).toHaveBeenCalledTimes(1);
      expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-1" } });
    });

    it("verifyWalkInToken deletes the token row on success (WALK_IN_PORTAL)", async () => {
      const token = generateToken();
      mockFindUnique.mockResolvedValue({
        id: "row-2",
        playerId: "pl-1",
        tournamentId: "t-1",
        scope: "WALK_IN_PORTAL",
        expiresAt: new Date(Date.now() + 86400_000),
        tournament: { status: "IN_PROGRESS" },
      });

      const { verifyWalkInToken } = await import("../magic-link");
      const result = await verifyWalkInToken(token);

      expect(result).toEqual({ playerId: "pl-1", tournamentId: "t-1" });
      expect(mockDelete).toHaveBeenCalledTimes(1);
      expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-2" } });
    });

    it("verifyMagicLinkToken looks up by tokenHash, so multiple live rows for the same email cannot collide", async () => {
      // After the rate-limit fix, several unexpired tokens for the same
      // email+tournament may coexist within an hour. Verification must key
      // on the (unique) tokenHash, not on email/tournament.
      const token = generateToken();
      mockFindUnique.mockResolvedValue({
        id: "row-9",
        email: "p@example.com",
        tournamentId: "t-1",
        scope: "TOURNAMENT_PORTAL",
        expiresAt: new Date(Date.now() + 86400_000),
        tournament: { status: "IN_PROGRESS" },
      });

      const { verifyMagicLinkToken } = await import("../magic-link");
      const result = await verifyMagicLinkToken(token);

      expect(result).toEqual({ email: "p@example.com", tournamentId: "t-1" });
      expect(mockFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: hashToken(token) } })
      );
      // Only the redeemed row is deleted — sibling live tokens stay valid.
      expect(mockDelete).toHaveBeenCalledWith({ where: { id: "row-9" } });
    });

    it("a TOURNAMENT_PORTAL token cannot be reused after first verification", async () => {
      const token = generateToken();
      // First call: token exists. Second call: deleted, findUnique returns null.
      mockFindUnique
        .mockResolvedValueOnce({
          id: "row-3",
          email: "p@example.com",
          tournamentId: "t-1",
          scope: "TOURNAMENT_PORTAL",
          expiresAt: new Date(Date.now() + 86400_000),
          tournament: { status: "IN_PROGRESS" },
        })
        .mockResolvedValueOnce(null);

      const { verifyMagicLinkToken } = await import("../magic-link");
      const first = await verifyMagicLinkToken(token);
      const second = await verifyMagicLinkToken(token);

      expect(first).not.toBeNull();
      expect(second).toBeNull();
    });
  });

  describe("createMagicLinkToken rate limiting (public route is a mail cannon otherwise)", () => {
    // Stateful in-memory fake of the magicLinkToken table. `count` counts
    // surviving rows per its where-filter, `deleteMany` removes per its
    // where-filter, `create` inserts. This reproduces the real DB
    // interaction the unit mocks otherwise hide: if the pre-create
    // deleteMany wipes ALL rows for the email (instead of only EXPIRED
    // ones), at most one row ever exists and the per-hour cap never trips.
    type Row = {
      id: string;
      email: string | null;
      tournamentId: string | null;
      scope: string;
      createdAt: Date;
      expiresAt: Date;
    };

    type Where = {
      email?: string | null;
      tournamentId?: string | null;
      scope?: string;
      createdAt?: { gte?: Date };
      expiresAt?: { lt?: Date };
    };

    type CreateData = {
      email?: string | null;
      tournamentId?: string | null;
      scope?: string;
      expiresAt: Date;
    };

    function rowMatches(row: Row, where: Where): boolean {
      if (where.email !== undefined && row.email !== where.email) return false;
      if (where.tournamentId !== undefined && row.tournamentId !== where.tournamentId)
        return false;
      if (where.scope !== undefined && row.scope !== where.scope) return false;
      if (where.createdAt?.gte !== undefined && row.createdAt < where.createdAt.gte)
        return false;
      if (where.expiresAt?.lt !== undefined && !(row.expiresAt < where.expiresAt.lt))
        return false;
      return true;
    }

    function installStatefulFake(rows: Row[]) {
      let nextId = 0;
      mockCount.mockImplementation(async ({ where }: { where: Where }) => {
        return rows.filter((r) => rowMatches(r, where)).length;
      });
      mockDeleteMany.mockImplementation(
        async ({ where }: { where: Where }) => {
          const before = rows.length;
          for (let i = rows.length - 1; i >= 0; i--) {
            if (rowMatches(rows[i], where)) rows.splice(i, 1);
          }
          return { count: before - rows.length };
        }
      );
      mockCreate.mockImplementation(
        async ({ data }: { data: CreateData }) => {
          const row: Row = {
            id: `row-${++nextId}`,
            email: data.email ?? null,
            tournamentId: data.tournamentId ?? null,
            scope: data.scope ?? "TOURNAMENT_PORTAL",
            createdAt: new Date(),
            expiresAt: data.expiresAt,
          };
          rows.push(row);
          return row;
        }
      );
    }

    it("blocks the 4th request for the same email+tournament within an hour", async () => {
      const rows: Row[] = [];
      installStatefulFake(rows);

      const { createMagicLinkToken } = await import("../magic-link");

      const r1 = await createMagicLinkToken("victim@example.com", "t-1");
      const r2 = await createMagicLinkToken("victim@example.com", "t-1");
      const r3 = await createMagicLinkToken("victim@example.com", "t-1");
      const r4 = await createMagicLinkToken("victim@example.com", "t-1");

      expect(r1).toHaveProperty("token");
      expect(r2).toHaveProperty("token");
      expect(r3).toHaveProperty("token");
      // MAX_TOKENS_PER_HOUR = 3 — the 4th must be rejected.
      expect(r4).toHaveProperty("error");
    });

    it("pre-create cleanup only deletes EXPIRED tokens (expiresAt < now)", async () => {
      mockCount.mockResolvedValue(0);
      mockDeleteMany.mockResolvedValue({ count: 0 });
      mockCreate.mockResolvedValue({ id: "row-1" });

      const { createMagicLinkToken } = await import("../magic-link");
      await createMagicLinkToken("p@example.com", "t-1");

      expect(mockDeleteMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          email: "p@example.com",
          tournamentId: "t-1",
          expiresAt: { lt: expect.any(Date) },
        }),
      });
    });
  });

  describe("createWalkInToken reissue invalidates prior slips", () => {
    // The walkin-slips route mints a fresh WALK_IN_PORTAL token for EVERY
    // active player on EVERY print. Unlike the email magic-link creators,
    // createWalkInToken has NO per-hour rate-limit count, so there is no
    // counter to preserve — every prior token for (player, tournament) must
    // die on reissue. Otherwise a lost/photographed slip stays redeemable
    // for its full 90-day TTL even after the arbiter "replaced" it, and the
    // verifyWalkInToken comment ("force the arbiter to print a new one")
    // promises the opposite.

    // Stateful in-memory fake of the magicLinkToken table that also models
    // tokenHash lookup, so we can prove the FIRST printed URL stops
    // verifying once a SECOND slip is issued for the same player.
    type WalkInRow = {
      id: string;
      tokenHash: string;
      playerId: string | null;
      tournamentId: string | null;
      scope: string;
      expiresAt: Date;
    };

    type WalkInWhere = {
      playerId?: string | null;
      tournamentId?: string | null;
      scope?: string;
      expiresAt?: { lt?: Date };
    };

    function walkInRowMatches(row: WalkInRow, where: WalkInWhere): boolean {
      if (where.playerId !== undefined && row.playerId !== where.playerId) return false;
      if (where.tournamentId !== undefined && row.tournamentId !== where.tournamentId)
        return false;
      if (where.scope !== undefined && row.scope !== where.scope) return false;
      if (where.expiresAt?.lt !== undefined && !(row.expiresAt < where.expiresAt.lt))
        return false;
      return true;
    }

    function installWalkInFake(rows: WalkInRow[]) {
      let nextId = 0;
      mockCreate.mockImplementation(
        async ({
          data,
        }: {
          data: {
            tokenHash: string;
            playerId?: string | null;
            tournamentId?: string | null;
            scope?: string;
            expiresAt: Date;
          };
        }) => {
          const row: WalkInRow = {
            id: `row-${++nextId}`,
            tokenHash: data.tokenHash,
            playerId: data.playerId ?? null,
            tournamentId: data.tournamentId ?? null,
            scope: data.scope ?? "TOURNAMENT_PORTAL",
            expiresAt: data.expiresAt,
          };
          rows.push(row);
          return row;
        }
      );
      mockDeleteMany.mockImplementation(async ({ where }: { where: WalkInWhere }) => {
        const before = rows.length;
        for (let i = rows.length - 1; i >= 0; i--) {
          if (walkInRowMatches(rows[i], where)) rows.splice(i, 1);
        }
        return { count: before - rows.length };
      });
      mockFindUnique.mockImplementation(
        async ({ where }: { where: { tokenHash?: string } }) => {
          const row = rows.find((r) => r.tokenHash === where.tokenHash);
          if (!row) return null;
          return { ...row, tournament: { status: "IN_PROGRESS" } };
        }
      );
      mockDelete.mockImplementation(async ({ where }: { where: { id: string } }) => {
        const idx = rows.findIndex((r) => r.id === where.id);
        if (idx >= 0) rows.splice(idx, 1);
        return {};
      });
    }

    it("deletes prior WALK_IN_PORTAL rows for (player, tournament) before creating the new one", async () => {
      mockDeleteMany.mockResolvedValue({ count: 0 });
      mockCreate.mockResolvedValue({ id: "row-1" });

      const { createWalkInToken } = await import("../magic-link");
      await createWalkInToken("pl-1", "t-1");

      expect(mockDeleteMany).toHaveBeenCalledWith({
        where: {
          playerId: "pl-1",
          tournamentId: "t-1",
          scope: "WALK_IN_PORTAL",
        },
      });
      // Invalidation must happen BEFORE the new row exists, so a crash
      // between the two calls can never leave both tokens live.
      expect(mockDeleteMany.mock.invocationCallOrder[0]).toBeLessThan(
        mockCreate.mock.invocationCallOrder[0]
      );
    });

    it("the first slip's token no longer verifies after a reprint for the same player", async () => {
      const rows: WalkInRow[] = [];
      installWalkInFake(rows);

      const { createWalkInToken, verifyWalkInToken } = await import("../magic-link");

      const { token: firstToken } = await createWalkInToken("pl-1", "t-1");
      const { token: secondToken } = await createWalkInToken("pl-1", "t-1");

      // Reprint contract: the old slip is dead, only the new one works.
      expect(await verifyWalkInToken(firstToken)).toBeNull();
      expect(await verifyWalkInToken(secondToken)).toEqual({
        playerId: "pl-1",
        tournamentId: "t-1",
      });
    });

    it("reprinting for one player does not invalidate another player's slip", async () => {
      const rows: WalkInRow[] = [];
      installWalkInFake(rows);

      const { createWalkInToken, verifyWalkInToken } = await import("../magic-link");

      const { token: otherPlayersToken } = await createWalkInToken("pl-2", "t-1");
      await createWalkInToken("pl-1", "t-1");
      await createWalkInToken("pl-1", "t-1");

      expect(await verifyWalkInToken(otherPlayersToken)).toEqual({
        playerId: "pl-2",
        tournamentId: "t-1",
      });
    });
  });
});
