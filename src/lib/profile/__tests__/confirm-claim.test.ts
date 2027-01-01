import { describe, it, expect, vi, beforeEach } from "vitest";

const mockUserUpsert = vi.fn();
const mockProfileFindUnique = vi.fn();
const mockProfileUpsert = vi.fn();
const mockTokenDelete = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      upsert: (...args: unknown[]) => mockUserUpsert(...args),
    },
    playerProfile: {
      findUnique: (...args: unknown[]) => mockProfileFindUnique(...args),
      upsert: (...args: unknown[]) => mockProfileUpsert(...args),
    },
    magicLinkToken: {
      delete: (...args: unknown[]) => mockTokenDelete(...args),
    },
  },
}));

const mockFireBadgeSync = vi.fn();
vi.mock("@/lib/badges/fire", () => ({
  fireBadgeSyncForProfile: (...args: unknown[]) => mockFireBadgeSync(...args),
}));

const verified = {
  email: "claimer@example.com",
  profileKey: "fide-12345678",
  tokenId: "token-1",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUserUpsert.mockResolvedValue({ id: "user-claimer" });
  mockProfileUpsert.mockResolvedValue({ id: "profile-1", profileKey: verified.profileKey });
  mockTokenDelete.mockResolvedValue({});
});

async function run() {
  const { confirmProfileClaim } = await import("../confirm-claim");
  return confirmProfileClaim(verified);
}

describe("confirmProfileClaim", () => {
  it("refuses to rebind a profile already claimed by a DIFFERENT user (claim hijack)", async () => {
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: verified.profileKey,
      claimedByUserId: "user-OTHER",
    });

    const result = await run();

    expect(result.status).toBe("conflict");
    // The previous owner's binding must remain untouched.
    expect(mockProfileUpsert).not.toHaveBeenCalled();
  });

  it("consumes the token even on conflict (single-use semantics)", async () => {
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: verified.profileKey,
      claimedByUserId: "user-OTHER",
    });

    await run();

    expect(mockTokenDelete).toHaveBeenCalledWith({
      where: { id: verified.tokenId },
    });
  });

  it("allows the same user to re-claim their own profile (regression)", async () => {
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: verified.profileKey,
      claimedByUserId: "user-claimer",
    });

    const result = await run();

    expect(result.status).toBe("claimed");
    expect(mockProfileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { profileKey: verified.profileKey },
        update: expect.objectContaining({ claimedByUserId: "user-claimer" }),
      }),
    );
    expect(mockTokenDelete).toHaveBeenCalledWith({
      where: { id: verified.tokenId },
    });
  });

  it("claims an unclaimed (non-existent) profile via upsert (regression)", async () => {
    mockProfileFindUnique.mockResolvedValue(null);

    const result = await run();

    expect(result.status).toBe("claimed");
    expect(mockProfileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          profileKey: verified.profileKey,
          claimedByUserId: "user-claimer",
          consent: "OPT_IN",
        }),
      }),
    );
  });

  it("claims a profile row that exists but has no claimant (regression)", async () => {
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: verified.profileKey,
      claimedByUserId: null,
    });

    const result = await run();

    expect(result.status).toBe("claimed");
    expect(mockProfileUpsert).toHaveBeenCalled();
  });

  it("BUG-004: normalizes a mixed-case token email before the User upsert (no duplicate case-variant account)", async () => {
    // The PROFILE_CLAIM token stores the raw on-file Player.email — arbiters
    // type mixed-case addresses all the time. Every other User-creation path
    // lowercases + trims; without normalizing here the upsert would miss the
    // canonical "claimer@example.com" row and create a second User keyed
    // "Claimer@Example.COM", binding the claim to an account the normalized
    // magic-link login can never resolve.
    mockProfileFindUnique.mockResolvedValue(null);
    const { confirmProfileClaim } = await import("../confirm-claim");
    const result = await confirmProfileClaim({
      ...verified,
      email: "  Claimer@Example.COM  ",
    });

    expect(result.status).toBe("claimed");
    expect(mockUserUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "claimer@example.com" },
        create: expect.objectContaining({ email: "claimer@example.com" }),
      }),
    );
  });

  it("upserts the User by email (concurrent-click race safety, regression)", async () => {
    mockProfileFindUnique.mockResolvedValue(null);

    await run();

    expect(mockUserUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: verified.email },
        create: expect.objectContaining({
          email: verified.email,
          role: "ARBITER",
          passwordHash: null,
        }),
        update: {},
      }),
    );
  });

  // docs/plans/player-journey-bundle.md, D2: a claim awards the badges the
  // profile has already earned (fire-and-forget, after the claim is written).
  it("syncs the claimed profile's badges after the claim", async () => {
    mockProfileFindUnique.mockResolvedValue(null);
    const result = await run();
    expect(result.status).toBe("claimed");
    expect(mockFireBadgeSync).toHaveBeenCalledWith("profile-1", verified.profileKey);
    expect(mockFireBadgeSync.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockProfileUpsert.mock.invocationCallOrder[0],
    );
  });

  it("a refused claim (conflict) syncs nothing", async () => {
    mockProfileFindUnique.mockResolvedValue({ id: "profile-1", profileKey: verified.profileKey, claimedByUserId: "user-OTHER" });
    await run();
    expect(mockFireBadgeSync).not.toHaveBeenCalled();
  });
});
