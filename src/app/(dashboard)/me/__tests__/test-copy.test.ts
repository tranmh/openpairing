import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `/me` and `/account/profile` list the signed-in user's Player rows. A test
 * copy (docs/plans/arbiter-flexibility.md, Phase 6) blanks `userId` on its
 * rows, but the pages must not rely on that: they skip test copies by the
 * tournament flag, so a rehearsal never shows up as an active portal or a
 * tournament to claim.
 */

const mockPlayerFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: (...a: unknown[]) => mockPlayerFindMany(...a) },
    playerProfile: { findMany: vi.fn(async () => []) },
    user: { findUnique: vi.fn(async () => ({ id: "u1", name: "Anna", email: "a@x", slug: null })) },
    arbiterAlias: { findMany: vi.fn(async () => []) },
    profileErasureRequest: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1", name: "Anna", email: "a@x", role: "PLAYER" } })),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import MePage from "../page";
import AccountProfilePage from "../../account/profile/page";

beforeEach(() => {
  vi.clearAllMocks();
  mockPlayerFindMany.mockResolvedValue([]);
});

describe("the user's own player rows skip test copies", () => {
  it("/me", async () => {
    await MePage();
    expect(mockPlayerFindMany.mock.calls[0][0].where).toMatchObject({
      userId: "u1",
      tournament: { isTestCopy: false },
    });
  });

  it("/account/profile", async () => {
    await AccountProfilePage();
    expect(mockPlayerFindMany.mock.calls[0][0].where).toMatchObject({
      userId: "u1",
      tournament: { isTestCopy: false },
    });
  });
});
