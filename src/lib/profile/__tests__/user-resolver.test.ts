import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    playerProfile: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    player: { update: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));

import {
  findOrCreatePlayerUser,
  autoClaimMatchingProfile,
  shouldAutoClaim,
} from "../user-resolver";

beforeEach(() => {
  for (const fn of [
    dbMock.user.findUnique,
    dbMock.user.create,
    dbMock.playerProfile.findUnique,
    dbMock.playerProfile.update,
    dbMock.playerProfile.create,
    dbMock.player.update,
  ]) {
    fn.mockReset();
  }
});

describe("findOrCreatePlayerUser", () => {
  it("returns existing User when email already registered", async () => {
    dbMock.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "anna@x.com",
      role: "PLAYER",
    });
    const out = await findOrCreatePlayerUser("anna@x.com");
    expect(out).toMatchObject({ id: "u1", role: "PLAYER" });
    expect(dbMock.user.create).not.toHaveBeenCalled();
  });

  it("creates a new ordinary account when email is unknown", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({
      id: "u-new",
      email: "anna@x.com",
      role: "PLAYER",
    });
    const out = await findOrCreatePlayerUser("anna@x.com");
    expect(out.id).toBe("u-new");
    expect(dbMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "anna@x.com",
          role: "ARBITER",
        }),
      })
    );
  });

  it("normalizes email (lowercase + trim) before lookup and create", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({
      id: "u-new",
      email: "anna@x.com",
      role: "PLAYER",
    });
    await findOrCreatePlayerUser("  ANNA@x.COM  ");
    expect(dbMock.user.findUnique).toHaveBeenCalledWith({
      where: { email: "anna@x.com" },
    });
    expect(dbMock.user.create.mock.calls[0][0].data.email).toBe("anna@x.com");
  });

  it("uses provided name when creating; falls back to email local-part", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "u", email: "a@x.com", role: "PLAYER" });
    await findOrCreatePlayerUser("a@x.com", "Anna");
    expect(dbMock.user.create.mock.calls[0][0].data.name).toBe("Anna");

    dbMock.user.create.mockReset();
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "u", email: "anna@x.com", role: "PLAYER" });
    await findOrCreatePlayerUser("anna@x.com");
    expect(dbMock.user.create.mock.calls[0][0].data.name).toBe("anna");
  });

  /**
   * Concurrency contract: two parallel registrations for the same email both
   * pass the findUnique gate; one wins create() and the other hits Prisma
   * P2002. The previous implementation propagated that as an unhandled
   * Promise rejection → opaque 500 in the API route. The fix re-reads and
   * returns the winner's row.
   */
  it("recovers from P2002 unique-violation on concurrent create (race)", async () => {
    dbMock.user.findUnique
      .mockResolvedValueOnce(null) // first read in our call: no row yet
      .mockResolvedValueOnce({
        // second read after the P2002: the winner's row
        id: "u-winner",
        email: "anna@x.com",
        role: "PLAYER",
      });
    const p2002 = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    dbMock.user.create.mockRejectedValue(p2002);

    const out = await findOrCreatePlayerUser("anna@x.com");
    expect(out).toMatchObject({ id: "u-winner", role: "PLAYER" });
    // Two reads (initial + post-race), one failed create.
    expect(dbMock.user.findUnique).toHaveBeenCalledTimes(2);
    expect(dbMock.user.create).toHaveBeenCalledTimes(1);
  });

  it("re-throws non-P2002 errors from create()", async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    const boom = Object.assign(new Error("connection refused"), { code: "P1001" });
    dbMock.user.create.mockRejectedValue(boom);
    await expect(findOrCreatePlayerUser("anna@x.com")).rejects.toMatchObject({
      code: "P1001",
    });
  });

  it("re-throws when post-race re-read returns null (should be unreachable)", async () => {
    // P2002 thrown but the row vanished before we could re-read. This
    // shouldn't happen in production (Prisma unique-violation means a row
    // exists) but the helper guards against it explicitly so we don't
    // silently swallow the original error.
    dbMock.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    const p2002 = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    dbMock.user.create.mockRejectedValue(p2002);
    await expect(findOrCreatePlayerUser("anna@x.com")).rejects.toMatchObject({
      code: "P2002",
    });
  });
});

describe("shouldAutoClaim — gated by relationship", () => {
  it("auto-claims when relationship is SELF", () => {
    expect(shouldAutoClaim("SELF")).toBe(true);
  });

  it("auto-claims when relationship is null/undefined (treat as SELF)", () => {
    expect(shouldAutoClaim(null)).toBe(true);
    expect(shouldAutoClaim(undefined)).toBe(true);
  });

  it("does NOT auto-claim for PARENT (kid autonomy)", () => {
    expect(shouldAutoClaim("PARENT")).toBe(false);
  });

  it("does NOT auto-claim for COACH", () => {
    expect(shouldAutoClaim("COACH")).toBe(false);
  });

  it("does NOT auto-claim for OTHER", () => {
    expect(shouldAutoClaim("OTHER")).toBe(false);
  });
});

describe("autoClaimMatchingProfile", () => {
  it("creates a new claimed PlayerProfile when none exists", async () => {
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.playerProfile.create.mockResolvedValue({ id: "pp1" });
    const out = await autoClaimMatchingProfile("fide-12345", "user-1");
    expect(out).toBe("pp1");
    expect(dbMock.playerProfile.create).toHaveBeenCalledWith({
      data: {
        profileKey: "fide-12345",
        claimedByUserId: "user-1",
        claimedAt: expect.any(Date),
        consent: "OPT_IN",
      },
    });
  });

  it("claims an existing unclaimed PlayerProfile", async () => {
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: null,
    });
    dbMock.playerProfile.update.mockResolvedValue({ id: "pp1" });
    const out = await autoClaimMatchingProfile("fide-12345", "user-1");
    expect(out).toBe("pp1");
    expect(dbMock.playerProfile.update).toHaveBeenCalledWith({
      where: { id: "pp1" },
      data: expect.objectContaining({
        claimedByUserId: "user-1",
        consent: "OPT_IN",
      }),
    });
  });

  it("returns null and does NOT touch a profile already claimed by someone else", async () => {
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: "different-user",
    });
    const out = await autoClaimMatchingProfile("fide-12345", "user-1");
    expect(out).toBeNull();
    expect(dbMock.playerProfile.update).not.toHaveBeenCalled();
    expect(dbMock.playerProfile.create).not.toHaveBeenCalled();
  });

  it("is a no-op when profile is already claimed by the same user", async () => {
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: "user-1",
    });
    const out = await autoClaimMatchingProfile("fide-12345", "user-1");
    expect(out).toBe("pp1");
    expect(dbMock.playerProfile.update).not.toHaveBeenCalled();
    expect(dbMock.playerProfile.create).not.toHaveBeenCalled();
  });

  /**
   * Concurrency: two parallel approvals with the same identity (e.g. a
   * SELF self-registration and a SELF re-registration in a different
   * tournament with the same FIDE-id) both observe `existing == null` and
   * both attempt to create. The loser hits P2002 — historical behaviour
   * was an unhandled rejection → opaque 500 from the approval route.
   * The fix re-reads the winner's row and applies the regular branching
   * logic to it.
   */
  it("on P2002 from create() re-reads the winner and claims if unclaimed", async () => {
    dbMock.playerProfile.findUnique
      .mockResolvedValueOnce(null) // we lose the existence check
      .mockResolvedValueOnce({
        id: "pp-winner",
        profileKey: "fide-12345",
        claimedByUserId: null, // race winner created an unclaimed row first
      });
    const p2002 = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    dbMock.playerProfile.create.mockRejectedValue(p2002);
    dbMock.playerProfile.update.mockResolvedValue({ id: "pp-winner" });

    const out = await autoClaimMatchingProfile("fide-12345", "user-1");
    expect(out).toBe("pp-winner");
    expect(dbMock.playerProfile.update).toHaveBeenCalledWith({
      where: { id: "pp-winner" },
      data: expect.objectContaining({
        claimedByUserId: "user-1",
        consent: "OPT_IN",
      }),
    });
  });

  it("on P2002 from create() returns null when winner is claimed by a different user", async () => {
    dbMock.playerProfile.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "pp-winner",
        profileKey: "fide-12345",
        claimedByUserId: "different-user",
      });
    const p2002 = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    dbMock.playerProfile.create.mockRejectedValue(p2002);

    const out = await autoClaimMatchingProfile("fide-12345", "user-1");
    expect(out).toBeNull();
    expect(dbMock.playerProfile.update).not.toHaveBeenCalled();
  });

  it("re-throws non-P2002 errors from create()", async () => {
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    const boom = Object.assign(new Error("connection refused"), { code: "P1001" });
    dbMock.playerProfile.create.mockRejectedValue(boom);
    await expect(
      autoClaimMatchingProfile("fide-12345", "user-1"),
    ).rejects.toMatchObject({ code: "P1001" });
  });
});
