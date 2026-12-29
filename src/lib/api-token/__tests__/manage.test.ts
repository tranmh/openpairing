import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => {
  const db = {
    apiToken: { count: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    adminAuditEvent: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };
  return { db };
});

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { createApiTokenForUser, revokeAllApiTokensForUser } from "../manage";
import { MAX_ACTIVE_TOKENS_PER_USER } from "../constants";

const USER = { id: "u1", email: "u@example.com" };
const tx = db as unknown as Prisma.TransactionClient;
const INPUT = { name: "ci", scope: "READ" as const, allowDestructive: false, expiresInDays: 30 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) => fn(db)) as never);
});

describe("revokeAllApiTokensForUser", () => {
  it("revokes every non-revoked token and writes ONE audit row with the count", async () => {
    vi.mocked(db.apiToken.updateMany).mockResolvedValueOnce({ count: 3 } as never);
    const now = new Date("2026-11-07T10:00:00Z");

    const n = await revokeAllApiTokensForUser(tx, USER, "password-change", { now });

    expect(n).toBe(3);
    expect(db.apiToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", revokedAt: null },
      data: { revokedAt: now },
    });
    expect(db.adminAuditEvent.create).toHaveBeenCalledOnce();
    expect(vi.mocked(db.adminAuditEvent.create).mock.calls[0][0].data).toMatchObject({
      type: "API_TOKEN_REVOKED",
      actorUserId: "u1",
      targetUserId: "u1",
      payload: { by: "password-change", count: 3 },
    });
  });

  it("records the acting admin when given", async () => {
    vi.mocked(db.apiToken.updateMany).mockResolvedValueOnce({ count: 1 } as never);
    await revokeAllApiTokensForUser(tx, USER, "admin-reset", { actor: { id: "a1", email: "a@x.de" } });
    expect(vi.mocked(db.adminAuditEvent.create).mock.calls[0][0].data).toMatchObject({
      actorUserId: "a1",
      targetUserId: "u1",
      payload: { by: "admin-reset", count: 1 },
    });
  });

  it("writes no audit row when nothing was active", async () => {
    vi.mocked(db.apiToken.updateMany).mockResolvedValueOnce({ count: 0 } as never);
    expect(await revokeAllApiTokensForUser(tx, USER, "password-reset")).toBe(0);
    expect(db.adminAuditEvent.create).not.toHaveBeenCalled();
  });
});

describe("createApiTokenForUser — active-token cap", () => {
  it("takes a per-user advisory lock before counting and inserting (no cap race)", async () => {
    vi.mocked(db.apiToken.count).mockResolvedValueOnce(0 as never);
    vi.mocked(db.apiToken.create).mockResolvedValueOnce({
      id: "t1",
      name: "ci",
      tokenPrefix: "opk_abcdef",
      scope: "READ",
      allowDestructive: false,
      expiresAt: null,
    } as never);

    const r = await createApiTokenForUser(USER, INPUT);

    expect(r.ok).toBe(true);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    const lockCall = vi.mocked(db.$executeRaw).mock.calls[0];
    expect(Array.from(lockCall[0] as unknown as readonly string[]).join("?")).toContain(
      "pg_advisory_xact_lock",
    );
    expect(lockCall[1]).toBe(USER.id);
    expect(vi.mocked(db.$executeRaw).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db.apiToken.count).mock.invocationCallOrder[0],
    );
    expect(vi.mocked(db.$transaction).mock.calls[0][1]).not.toHaveProperty("isolationLevel");
  });

  it("refuses at the cap without inserting", async () => {
    vi.mocked(db.apiToken.count).mockResolvedValueOnce(MAX_ACTIVE_TOKENS_PER_USER as never);

    const r = await createApiTokenForUser(USER, INPUT);

    expect(r).toEqual({ ok: false, reason: "limitReached" });
    expect(db.apiToken.create).not.toHaveBeenCalled();
  });
});
