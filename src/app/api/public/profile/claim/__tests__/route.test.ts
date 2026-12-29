import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockPlayerFindMany = vi.fn();
const mockPlayerFindFirst = vi.fn();
const mockPlayerUpdate = vi.fn();
const mockProfileFindUnique = vi.fn();
const mockProfileUpsert = vi.fn();
const mockUserFindUnique = vi.fn();
const mockUserCreate = vi.fn();
const mockTokenCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findMany: (...args: unknown[]) => mockPlayerFindMany(...args),
      findFirst: (...args: unknown[]) => mockPlayerFindFirst(...args),
      update: (...args: unknown[]) => mockPlayerUpdate(...args),
    },
    playerProfile: {
      findUnique: (...args: unknown[]) => mockProfileFindUnique(...args),
      upsert: (...args: unknown[]) => mockProfileUpsert(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
      create: (...args: unknown[]) => mockUserCreate(...args),
    },
    magicLinkToken: {
      create: (...args: unknown[]) => mockTokenCreate(...args),
    },
  },
}));

const mockFireBadgeSync = vi.fn();
vi.mock("@/lib/badges/fire", () => ({
  fireBadgeSyncForProfile: (...args: unknown[]) => mockFireBadgeSync(...args),
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/magic-link", () => ({
  generateToken: vi.fn(() => "raw-token"),
  hashToken: vi.fn(() => "hashed-token"),
  MAGIC_LINK_TTL_MS: { PROFILE_CLAIM: 15 * 60 * 1000 },
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true })),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function fakeRequest(body: object): Request {
  return {
    json: async () => body,
    headers: { get: () => null },
  } as unknown as Request;
}

async function callRoute(body: object) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body))) as unknown as {
    status: number;
    body: { error?: string; magicLinkUrl?: string };
  };
}

// Candidate with a known birthDate on file (FIDE key → fide-12345678).
function candidateWithBirthDate() {
  return {
    id: "player-1",
    email: "owner@example.com",
    fideId: "12345678",
    pkz: null,
    dwzIndex: null,
    nationalId: null,
    birthDate: new Date("1985-06-15T00:00:00Z"),
  };
}

function candidateWithoutBirthDate() {
  return { ...candidateWithBirthDate(), birthDate: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockProfileFindUnique.mockResolvedValue(null);
  mockTokenCreate.mockResolvedValue({});
  mockSendEmail.mockResolvedValue(undefined);
});

describe("profile claim route — email mode, birth-year knowledge factor", () => {
  it("rejects when candidate HAS a birthDate but the request omits birthYear (no email sent)", async () => {
    mockPlayerFindMany.mockResolvedValue([candidateWithBirthDate()]);

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
      // birthYear deliberately absent
    });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("noMatchingEmailOnFile");
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockTokenCreate).not.toHaveBeenCalled();
  });

  it("rejects when birthYear is wrong (no email sent)", async () => {
    mockPlayerFindMany.mockResolvedValue([candidateWithBirthDate()]);

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
      birthYear: 1990,
    });

    expect(res.status).toBe(404);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("proceeds when birthYear matches the candidate's birthDate (regression)", async () => {
    mockPlayerFindMany.mockResolvedValue([candidateWithBirthDate()]);

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
      birthYear: 1985,
    });

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockTokenCreate).toHaveBeenCalledTimes(1);
  });

  it("still proceeds without birthYear when the candidate has NO birthDate on file (regression)", async () => {
    mockPlayerFindMany.mockResolvedValue([candidateWithoutBirthDate()]);

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
    });

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("profile claim route — email mode, already-claimed guard", () => {
  it("returns 409 and sends NO email when the profile is already claimed by a different user", async () => {
    mockPlayerFindMany.mockResolvedValue([candidateWithBirthDate()]);
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: "fide-12345678",
      claimedByUserId: "user-OTHER",
      claimedByUser: { email: "attacker-victim-other@example.com" },
    });

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
      birthYear: 1985,
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("profileAlreadyClaimed");
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockTokenCreate).not.toHaveBeenCalled();
  });

  it("still sends the link when the profile is claimed by the SAME on-file email's user (re-claim, regression)", async () => {
    mockPlayerFindMany.mockResolvedValue([candidateWithBirthDate()]);
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: "fide-12345678",
      claimedByUserId: "user-owner",
      claimedByUser: { email: "Owner@Example.com" },
    });

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
      birthYear: 1985,
    });

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("profile claim route — code mode, concurrent User-create race (Bug C)", () => {
  function claimablePlayer() {
    return {
      id: "player-1",
      email: "owner@example.com",
      fideId: "12345678",
      pkz: null,
      dwzIndex: null,
      nationalId: null,
    };
  }

  beforeEach(() => {
    // clearAllMocks does not drain mockResolvedValueOnce queues — reset the
    // user mocks fully so Onces from one test can't leak into the next.
    mockUserFindUnique.mockReset();
    mockUserCreate.mockReset();
    mockPlayerFindFirst.mockResolvedValue(claimablePlayer());
    mockPlayerUpdate.mockResolvedValue({});
    mockProfileFindUnique.mockResolvedValue(null);
    mockProfileUpsert.mockResolvedValue({
      id: "profile-1",
      profileKey: "fide-12345678",
    });
  });

  it("completes the claim (200) when the User create loses a P2002 race instead of erroring", async () => {
    // Two concurrent claim submissions for the same brand-new email: both
    // pass the findUnique gate, one create wins, the loser gets P2002 and
    // must re-read the winner's row rather than fail the claim.
    mockUserFindUnique.mockResolvedValueOnce(null);
    mockUserCreate.mockRejectedValueOnce({ code: "P2002" });
    mockUserFindUnique.mockResolvedValueOnce({
      id: "user-winner",
      email: "owner@example.com",
      role: "PLAYER",
    });

    const res = await callRoute({
      mode: "code",
      claimCode: "ABC123",
      email: "owner@example.com",
    });

    expect(res.status).toBe(200);
    expect(mockProfileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ claimedByUserId: "user-winner" }),
      }),
    );
  });

  it("still creates a fresh PLAYER user on the happy path (regression)", async () => {
    mockUserFindUnique.mockResolvedValue(null);
    mockUserCreate.mockResolvedValue({
      id: "user-new",
      email: "owner@example.com",
      role: "PLAYER",
    });

    const res = await callRoute({
      mode: "code",
      claimCode: "ABC123",
      email: "owner@example.com",
    });

    expect(res.status).toBe(200);
    expect(mockUserCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "owner@example.com",
          role: "PLAYER",
          passwordHash: null,
        }),
      }),
    );
    expect(mockProfileUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ claimedByUserId: "user-new" }),
      }),
    );
  });

  // docs/plans/player-journey-bundle.md, D2: the by-code claim awards the
  // profile's earned badges too.
  it("syncs the claimed profile's badges", async () => {
    mockUserFindUnique.mockResolvedValue({ id: "user-1", email: "owner@example.com", role: "PLAYER" });
    const res = await callRoute({ mode: "code", claimCode: "ABC123", email: "owner@example.com" });
    expect(res.status).toBe(200);
    expect(mockFireBadgeSync).toHaveBeenCalledWith("profile-1", "fide-12345678");
  });
});
