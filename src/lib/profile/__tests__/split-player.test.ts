import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock, sendEmailMock, createUserAuthTokenMock, findPlayersMock } = vi.hoisted(() => ({
  dbMock: {
    player: { findMany: vi.fn(), updateMany: vi.fn() },
    playerProfile: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
    jobRun: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => {
      // Pass a tx that delegates to the same mocks — sufficient for behavior testing.
      return fn(dbMock);
    }),
  },
  sendEmailMock: vi.fn().mockResolvedValue(undefined),
  createUserAuthTokenMock: vi.fn().mockResolvedValue({ token: "test-token" }),
  findPlayersMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
// The welcome email is localized via getEmailTranslations; encode the resolved
// locale into the returned strings so tests can assert locale routing.
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(
    async (locale: string) =>
      (key: string, params?: Record<string, unknown>) =>
        params
          ? `[${locale}] ${key} ${Object.values(params).join(" ")}`
          : `[${locale}] ${key}`,
  ),
}));
vi.mock("@/lib/magic-link", () => ({
  createUserAuthToken: createUserAuthTokenMock,
}));
vi.mock("../aggregate", () => ({
  findPlayersForProfileKey: findPlayersMock,
}));
vi.mock("../user-resolver", () => ({
  findOrCreatePlayerUser: vi.fn(async (email: string, name?: string) => {
    const existing = await dbMock.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (existing) return existing;
    return dbMock.user.create({
      data: { email: email.toLowerCase().trim(), name: name ?? "x", role: "PLAYER", passwordHash: "h" },
    });
  }),
}));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn().mockResolvedValue("hash") } }));

import { splitPlayer, type SplitPlayerInput } from "../split-player";

beforeEach(() => {
  for (const fn of [
    dbMock.player.findMany,
    dbMock.player.updateMany,
    dbMock.playerProfile.findUnique,
    dbMock.playerProfile.update,
    dbMock.playerProfile.updateMany,
    dbMock.user.findUnique,
    dbMock.user.create,
    dbMock.jobRun.create,
    dbMock.$transaction,
    sendEmailMock,
    createUserAuthTokenMock,
    findPlayersMock,
  ]) {
    fn.mockReset();
  }
  // Re-install $transaction default
  dbMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(dbMock));
  createUserAuthTokenMock.mockResolvedValue({ token: "test-token" });
  // By default, the aggregate helper returns whatever findMany returned —
  // simulating "all caller-owned Player rows match the profileKey".
  findPlayersMock.mockImplementation(async () => {
    const rows = await dbMock.player.findMany.mock.results[
      dbMock.player.findMany.mock.results.length - 1
    ]?.value;
    return rows ?? [];
  });
});

const baseInput: SplitPlayerInput = {
  callerUserId: "caller-1",
  callerRole: "PLAYER",
  callerEmail: "trainer@x.com",
  profileKey: "fide-12345",
  newEmail: "anna@x.com",
  newName: "Anna",
};

describe("splitPlayer — happy path", () => {
  it("transfers Player rows + claim to a new User and writes audit", async () => {
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
      { id: "p2", tournamentId: "t2", preferredLocale: "de" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: "caller-1",
    });
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({
      id: "new-user",
      email: "anna@x.com",
      role: "PLAYER",
    });
    dbMock.player.updateMany.mockResolvedValue({ count: 2 });
    dbMock.playerProfile.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({
      ok: true,
      newUserId: "new-user",
      transferred: { players: 2, profileClaim: true },
    });
    // TOCTOU guard: the in-tx move re-pins the caller's ownership.
    expect(dbMock.player.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["p1", "p2"] }, userId: "caller-1" },
      data: { userId: "new-user", email: "anna@x.com" },
    });
    // TOCTOU guard: the claim transfer pins the pre-read claimant.
    expect(dbMock.playerProfile.updateMany).toHaveBeenCalledWith({
      where: { id: "pp1", claimedByUserId: "caller-1" },
      data: expect.objectContaining({ claimedByUserId: "new-user" }),
    });
    expect(dbMock.jobRun.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: "PLAYER_SPLIT",
          status: "SUCCESS",
        }),
      })
    );
  });

  it("transfers when target email already has a PLAYER User (merge into existing)", async () => {
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", tournamentId: "t1", preferredLocale: "de" }]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null); // unclaimed
    dbMock.user.findUnique.mockResolvedValue({
      id: "existing-user",
      email: "anna@x.com",
      role: "PLAYER",
    });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({
      ok: true,
      newUserId: "existing-user",
      transferred: { players: 1, profileClaim: false },
    });
    expect(dbMock.user.create).not.toHaveBeenCalled();
  });

  it("welcome USER_AUTH magic-link is fired (best-effort, doesn't block)", async () => {
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", tournamentId: "t1", preferredLocale: "de" }]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    await splitPlayer(baseInput);
    expect(createUserAuthTokenMock).toHaveBeenCalledWith("anna@x.com");
    expect(sendEmailMock).toHaveBeenCalled();
    const emailCall = sendEmailMock.mock.calls[0][0];
    expect(emailCall.to).toBe("anna@x.com");
    expect(emailCall.html).toContain("test-token");
  });
});

describe("splitPlayer — rejection paths", () => {
  it("rejects when caller has no Player rows for that profileKey (403)", async () => {
    dbMock.player.findMany.mockResolvedValue([]);
    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "no_matching_players" });
    expect(dbMock.player.updateMany).not.toHaveBeenCalled();
  });

  it("rejects split-to-self (callerEmail === newEmail)", async () => {
    const out = await splitPlayer({ ...baseInput, newEmail: baseInput.callerEmail });
    expect(out).toMatchObject({ ok: false, error: "split_to_self" });
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
  });

  it("rejects split-to-self case/whitespace-insensitively (emails are normalized first)", async () => {
    const out = await splitPlayer({ ...baseInput, newEmail: "  TRAINER@X.com " });
    expect(out).toMatchObject({ ok: false, error: "split_to_self" });
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
  });

  it("rejects when PlayerProfile is claimed by a different user", async () => {
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", tournamentId: "t1", preferredLocale: "de" }]);
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: "other-user",
    });
    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "profile_claimed_by_other" });
  });

  it("rejects when the new email belongs to an ARBITER", async () => {
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", tournamentId: "t1", preferredLocale: "de" }]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue({
      id: "arb-user",
      email: "anna@x.com",
      role: "ARBITER",
    });
    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "target_email_is_staff" });
  });

  it("rejects when the new email belongs to an ADMIN", async () => {
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", tournamentId: "t1", preferredLocale: "de" }]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue({
      id: "admin",
      email: "anna@x.com",
      role: "ADMIN",
    });
    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "target_email_is_staff" });
  });

  it("rejects when the new email belongs to a SUPER_ADMIN", async () => {
    dbMock.player.findMany.mockResolvedValue([{ id: "p1", tournamentId: "t1", preferredLocale: "de" }]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue({
      id: "root",
      email: "anna@x.com",
      role: "SUPER_ADMIN",
    });
    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "target_email_is_staff" });
  });

  it("admin override allows split when caller has no direct ownership (callerRole=ADMIN)", async () => {
    // ADMIN path now hits findPlayersForProfileKey directly (no findMany({})),
    // so seed the helper-mock and the locale-enrichment findMany.
    findPlayersMock.mockResolvedValue([{ id: "p1", tournamentId: "t1" }]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    const out = await splitPlayer({ ...baseInput, callerRole: "ADMIN" });
    expect(out).toMatchObject({ ok: true });
    // Audit row should record callerRole = ADMIN
    const auditMeta = dbMock.jobRun.create.mock.calls[0][0].data.metadata;
    expect(auditMeta.callerRole).toBe("ADMIN");
  });

  it("SUPER_ADMIN gets the admin override path too (superset of ADMIN)", async () => {
    findPlayersMock.mockResolvedValue([{ id: "p1", tournamentId: "t1" }]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    const out = await splitPlayer({ ...baseInput, callerRole: "SUPER_ADMIN" });
    expect(out).toMatchObject({ ok: true });
    const auditMeta = dbMock.jobRun.create.mock.calls[0][0].data.metadata;
    expect(auditMeta.callerRole).toBe("SUPER_ADMIN");
    // Discriminate the override path from the caller-owned PLAYER path: the
    // admin tier resolves rows via findPlayersForProfileKey, never via a
    // findMany scoped to the caller's own userId.
    expect(findPlayersMock).toHaveBeenCalledWith("fide-12345");
    for (const [args] of dbMock.player.findMany.mock.calls) {
      expect(args.where).not.toHaveProperty("userId");
    }
  });

  it("SUPER_ADMIN can override a profile claimed by another user (like ADMIN)", async () => {
    findPlayersMock.mockResolvedValue([{ id: "p1", tournamentId: "t1" }]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de", userId: "someone" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: "other-user",
    });
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.playerProfile.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    const out = await splitPlayer({ ...baseInput, callerRole: "SUPER_ADMIN" });
    expect(out).toMatchObject({ ok: true });
  });
});

describe("splitPlayer — bugfixes", () => {
  it("BUG: ADMIN split must not over-fetch — uses findPlayersForProfileKey directly, not findMany({})", async () => {
    findPlayersMock.mockResolvedValue([{ id: "p1", tournamentId: "t1" }]);
    // Locale-enrichment findMany after the helper resolves matching IDs.
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    await splitPlayer({ ...baseInput, callerRole: "ADMIN" });

    // For ADMIN, the helper should bypass the "all Players" findMany. Any
    // findMany call must scope by id list (id IN ...) — never an empty where.
    const findManyCalls = dbMock.player.findMany.mock.calls;
    expect(findManyCalls.length).toBeGreaterThan(0);
    for (const [args] of findManyCalls) {
      expect(args.where).not.toEqual({});
      // The only legitimate call is the locale-enrichment query.
      expect(args.where).toHaveProperty("id");
    }
  });

  it("BUG: welcome email greeting uses the player's name, not their FIDE-ID number", async () => {
    findPlayersMock.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de", fideId: "12345001" },
    ]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de", fideId: "12345001" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    // Caller doesn't supply a newName → fallback should NOT be the FIDE-ID
    await splitPlayer({ ...baseInput, newName: undefined });

    const emailCall = sendEmailMock.mock.calls[0]?.[0];
    expect(emailCall).toBeDefined();
    expect(emailCall.html).not.toContain("12345001");
    // Fallback to local-part of email or "there" — anything NOT a numeric ID.
    expect(emailCall.html).toMatch(/anna|player|there/i);
  });
});

describe("splitPlayer — TOCTOU guards (in-tx ownership re-verification)", () => {
  function seedHappyPath() {
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
      { id: "p2", tournamentId: "t2", preferredLocale: "de" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: "caller-1",
    });
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({
      id: "new-user",
      email: "anna@x.com",
      role: "PLAYER",
    });
    dbMock.player.updateMany.mockResolvedValue({ count: 2 });
    dbMock.playerProfile.updateMany.mockResolvedValue({ count: 1 });
    dbMock.playerProfile.update.mockResolvedValue({ id: "pp1" });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });
  }

  it("BUG: player move must re-verify ownership in-tx — short updateMany count aborts the split", async () => {
    seedHappyPath();
    // Simulate a row stolen mid-race: only 1 of 2 targeted rows still belongs
    // to the caller when the tx executes.
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });

    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "concurrent_modification" });
    // The tx must abort before audit + email side effects.
    expect(dbMock.jobRun.create).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("BUG: player move where-clause pins the pre-tx ownership (userId = caller)", async () => {
    seedHappyPath();

    await splitPlayer(baseInput);
    expect(dbMock.player.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ["p1", "p2"] },
          userId: "caller-1",
        }),
      })
    );
  });

  it("BUG: profile transfer must pin the previously-read claimant — count 0 aborts", async () => {
    seedHappyPath();
    // Simulate a third user claiming the profile between the pre-tx read and
    // the tx write: the conditional update matches no row.
    dbMock.playerProfile.updateMany.mockResolvedValue({ count: 0 });

    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: false, error: "concurrent_modification" });
    expect(dbMock.jobRun.create).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
    // The conditional write must pin the claimant value read pre-tx.
    expect(dbMock.playerProfile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "pp1", claimedByUserId: "caller-1" },
      })
    );
  });

  it("profile transfer pins claimedByUserId: null when the profile was unclaimed pre-tx", async () => {
    seedHappyPath();
    dbMock.playerProfile.findUnique.mockResolvedValue({
      id: "pp1",
      profileKey: "fide-12345",
      claimedByUserId: null,
    });

    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({ ok: true });
    expect(dbMock.playerProfile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "pp1", claimedByUserId: null },
      })
    );
  });

  it("ADMIN path pins each row's pre-read userId (per-row ownership snapshot)", async () => {
    findPlayersMock.mockResolvedValue([{ id: "p1", tournamentId: "t1" }]);
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de", userId: "some-owner" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 1 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    const out = await splitPlayer({ ...baseInput, callerRole: "ADMIN" });
    expect(out).toMatchObject({ ok: true });
    expect(dbMock.player.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ id: "p1", userId: "some-owner" }] },
      })
    );
  });

  it("regression: happy path still succeeds with matching counts under the conditional writes", async () => {
    seedHappyPath();

    const out = await splitPlayer(baseInput);
    expect(out).toMatchObject({
      ok: true,
      newUserId: "new-user",
      transferred: { players: 2, profileClaim: true },
    });
    expect(dbMock.playerProfile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ claimedByUserId: "new-user" }),
      })
    );
    expect(dbMock.jobRun.create).toHaveBeenCalled();
  });
});

describe("splitPlayer — audit + locale", () => {
  it("welcome email locale follows preferredLocale of the most-recent transferred Player", async () => {
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
      { id: "p2", tournamentId: "t2", preferredLocale: "en" },
    ]);
    // findMany order = caller-supplied order; the helper picks the locale of
    // the LAST element as "most recent". (findMany is configured by the helper
    // to orderBy createdAt desc, so the first element is most recent.)
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 2 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    await splitPlayer(baseInput);
    const emailCall = sendEmailMock.mock.calls[0][0];
    // The first player in findMany order has preferredLocale=de, so the email
    // must be localized to "de" (mock encodes the resolved locale).
    expect(emailCall.subject).toContain("[de]");
  });

  it("audit row contains profileKey, fromUserId, toUserId, playerCount", async () => {
    dbMock.player.findMany.mockResolvedValue([
      { id: "p1", tournamentId: "t1", preferredLocale: "de" },
      { id: "p2", tournamentId: "t2", preferredLocale: "de" },
    ]);
    dbMock.playerProfile.findUnique.mockResolvedValue(null);
    dbMock.user.findUnique.mockResolvedValue(null);
    dbMock.user.create.mockResolvedValue({ id: "new-user", email: "anna@x.com", role: "PLAYER" });
    dbMock.player.updateMany.mockResolvedValue({ count: 2 });
    dbMock.jobRun.create.mockResolvedValue({ id: "j1" });

    await splitPlayer(baseInput);
    const auditData = dbMock.jobRun.create.mock.calls[0][0].data;
    expect(auditData).toMatchObject({
      kind: "PLAYER_SPLIT",
      status: "SUCCESS",
      metadata: expect.objectContaining({
        profileKey: "fide-12345",
        fromUserId: "caller-1",
        toUserId: "new-user",
        playerCount: 2,
        callerRole: "PLAYER",
      }),
    });
  });
});
