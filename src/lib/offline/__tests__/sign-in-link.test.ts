const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  deleteMany: vi.fn(async () => ({ count: 2 })),
  createUserAuthToken: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: { user: { findFirst: mocks.findFirst }, magicLinkToken: { deleteMany: mocks.deleteMany } },
}));
vi.mock("@/lib/magic-link", () => ({ createUserAuthToken: mocks.createUserAuthToken }));

import { OWNER_LANDING_PATH, issueOwnerSignInLink, ownerSignInUrl } from "../sign-in-link";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("OPENPAIRING_PROFILE", "offline");
  vi.stubEnv("NEXTAUTH_URL", "");
  vi.stubEnv("PORT", "3100");
});
afterEach(() => vi.unstubAllEnvs());

describe("ownerSignInUrl", () => {
  it("points at the existing magic-link verify route with the token and the landing page", () => {
    const url = new URL(ownerSignInUrl("http://localhost:3100", "ab cd"));
    expect(url.origin + url.pathname).toBe("http://localhost:3100/api/auth/email-link/verify");
    expect(url.searchParams.get("token")).toBe("ab cd");
    expect(url.searchParams.get("next")).toBe(OWNER_LANDING_PATH);
  });
});

describe("issueOwnerSignInLink", () => {
  it("drops the owner's earlier sign-in tokens, then mints one USER_AUTH token on this machine's URL", async () => {
    mocks.findFirst.mockResolvedValue({ email: "Admin@OpenPairing2.local" });
    mocks.createUserAuthToken.mockResolvedValue({ token: "raw-token" });
    const link = await issueOwnerSignInLink();
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { isSystemAdmin: true } }));
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { email: "admin@openpairing2.local", scope: "USER_AUTH" } });
    expect(mocks.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.createUserAuthToken.mock.invocationCallOrder[0],
    );
    expect(link).toEqual({
      email: "Admin@OpenPairing2.local",
      url: "http://localhost:3100/api/auth/email-link/verify?token=raw-token&next=%2Ftournaments",
    });
  });

  it("a link asked for while running keeps the last minute's tokens (two second starts at once both work)", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-16T12:00:00Z") });
    try {
      mocks.findFirst.mockResolvedValue({ email: "admin@openpairing2.local" });
      mocks.createUserAuthToken.mockResolvedValue({ token: "t2" });
      await issueOwnerSignInLink({ keepRecentMs: 60_000 });
      expect(mocks.deleteMany).toHaveBeenCalledWith({
        where: { email: "admin@openpairing2.local", scope: "USER_AUTH", createdAt: { lt: new Date("2026-12-16T11:59:00Z") } },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers null without an owner, and when the token is refused", async () => {
    mocks.findFirst.mockResolvedValueOnce(null);
    await expect(issueOwnerSignInLink()).resolves.toBeNull();
    expect(mocks.createUserAuthToken).not.toHaveBeenCalled();
    mocks.findFirst.mockResolvedValueOnce({ email: "a@b.c" });
    mocks.createUserAuthToken.mockResolvedValueOnce({ error: "Too many" });
    await expect(issueOwnerSignInLink()).resolves.toBeNull();
  });
});
