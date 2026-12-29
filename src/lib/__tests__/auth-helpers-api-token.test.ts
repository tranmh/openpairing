import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * requireAuth() routes through resolveApiSession() (personal API tokens,
 * docs/plans/mcp-full-surface.md A3). Every other require* guard inherits
 * token support from this one switch.
 */

const mockResolve = vi.fn();
const mockUserFindUnique = vi.fn();
const mockTournamentFindUnique = vi.fn();

vi.mock("@/lib/api-token/session", () => ({
  resolveApiSession: () => mockResolve(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    tournament: { findUnique: (...a: unknown[]) => mockTournamentFindUnique(...a) },
    tournamentCollaborator: { findUnique: vi.fn().mockResolvedValue(null) },
  },
}));

import { requireAuth, requireAdmin, requireTournamentAccess } from "../auth-helpers";

const session = {
  user: { id: "u1", role: "ADMIN", email: "a@x", name: "A", mustChangePassword: false },
  expires: "2099-01-01T00:00:00.000Z",
};
const dbUser = { id: "u1", role: "ADMIN", email: "a@x", name: "A" };

beforeEach(() => {
  mockResolve.mockReset();
  mockUserFindUnique.mockReset();
  mockTournamentFindUnique.mockReset();
});

describe("requireAuth with resolveApiSession", () => {
  it.each([
    [401, "apiTokenInvalid"],
    [403, "apiTokenReadOnly"],
    [403, "apiTokenDestructiveRequired"],
    [403, "apiTokenCookieOnly"],
  ] as const)("maps denied %i/%s to a translated error", async (status, errorKey) => {
    mockResolve.mockResolvedValue({ kind: "denied", status, errorKey });
    const r = await requireAuth();
    if (!("error" in r)) throw new Error("expected error");
    expect(r.error.status).toBe(status);
    expect(await r.error.json()).toEqual({ error: `apiError.${errorKey}` });
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it("401s anonymous callers", async () => {
    mockResolve.mockResolvedValue({ kind: "anonymous" });
    const r = await requireAuth();
    if (!("error" in r)) throw new Error("expected error");
    expect(r.error.status).toBe(401);
    expect(await r.error.json()).toEqual({ error: "apiError.unauthorized" });
  });

  it("returns authKind cookie for browser sessions", async () => {
    mockResolve.mockResolvedValue({ kind: "session", session, authKind: "cookie" });
    mockUserFindUnique.mockResolvedValue(dbUser);
    const r = await requireAuth();
    expect(r).toEqual({ session, user: dbUser, authKind: "cookie" });
  });

  it("returns authKind token + apiToken for Bearer sessions", async () => {
    const apiToken = { id: "tok1", scope: "READ_WRITE", allowDestructive: false };
    mockResolve.mockResolvedValue({ kind: "session", session, authKind: "token", apiToken });
    mockUserFindUnique.mockResolvedValue(dbUser);
    const r = await requireAuth();
    expect(r).toEqual({ session, user: dbUser, authKind: "token", apiToken });
  });

  it("still 401s a token whose user vanished", async () => {
    mockResolve.mockResolvedValue({ kind: "session", session, authKind: "token" });
    mockUserFindUnique.mockResolvedValue(null);
    const r = await requireAuth();
    if (!("error" in r)) throw new Error("expected error");
    expect(r.error.status).toBe(401);
  });
});

describe("guards inherit token support", () => {
  it("requireAdmin passes a token session through", async () => {
    mockResolve.mockResolvedValue({
      kind: "session",
      session,
      authKind: "token",
      apiToken: { id: "tok1", scope: "READ", allowDestructive: false },
    });
    mockUserFindUnique.mockResolvedValue(dbUser);
    const r = await requireAdmin();
    expect("error" in r).toBe(false);
    if (!("error" in r)) expect(r.authKind).toBe("token");
  });

  it("requireTournamentAccess surfaces the token denial unchanged", async () => {
    mockResolve.mockResolvedValue({ kind: "denied", status: 403, errorKey: "apiTokenReadOnly" });
    const r = await requireTournamentAccess("t1");
    if (!("error" in r) || !r.error) throw new Error("expected error");
    expect(r.error.status).toBe(403);
    expect(mockTournamentFindUnique).not.toHaveBeenCalled();
  });
});
