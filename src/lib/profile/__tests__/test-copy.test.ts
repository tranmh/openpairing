import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * Test copies (docs/plans/arbiter-flexibility.md, Phase 6) on the profile
 * surfaces. A test copy keeps the players' FIDE id / PKZ / national id (it
 * only blanks userId, email and claim code), so a profile key would match its
 * rows and the profile, the OG image, compare, badges and the lifetime stats
 * would count random results. The matching skips them; the GDPR erasure and
 * export ask for them explicitly (a test copy still holds the person's name).
 */

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    player: { findMany: vi.fn(), findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));

import { findPlayersForProfileKey } from "../aggregate";
import { derivePlayerProfileKey } from "../key";
import { recognizeReturningPlayer } from "../load-profile-data";

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.player.findMany.mockResolvedValue([]);
  dbMock.player.findFirst.mockResolvedValue(null);
  dbMock.user.findUnique.mockResolvedValue(null);
});

const emailKey = derivePlayerProfileKey({ email: "anna@example.com" })!;

describe("findPlayersForProfileKey skips test copies", () => {
  it.each([
    ["fide", "fide-1503014"],
    ["dsb", "dsb-B12-5"],
    ["nat", derivePlayerProfileKey({ nationalId: "GER-42" })!],
    ["email", emailKey],
  ])("%s key", async (_kind, key) => {
    await findPlayersForProfileKey(key);
    expect(dbMock.player.findMany).toHaveBeenCalledTimes(1);
    expect(dbMock.player.findMany.mock.calls[0][0].where).toMatchObject({
      tournament: { isTestCopy: false },
    });
  });

  it("includeTestCopies (erasure, GDPR export) drops the filter", async () => {
    await findPlayersForProfileKey("fide-1503014", { includeTestCopies: true });
    expect(dbMock.player.findMany.mock.calls[0][0].where).toEqual({ fideId: "1503014" });
  });
});

describe("recognizeReturningPlayer skips test copies", () => {
  it("the last player row is looked up in real tournaments only", async () => {
    await recognizeReturningPlayer("anna@example.com");
    expect(dbMock.player.findFirst.mock.calls[0][0].where).toMatchObject({
      tournament: { isTestCopy: false },
    });
  });
});
