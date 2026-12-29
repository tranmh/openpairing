/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

// resolveArbiter had NO test coverage before this suite.

const mockUserFindFirst = vi.fn();
const mockAliasFindFirst = vi.fn();
const mockAliasFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    user: { findFirst: (...a: unknown[]) => mockUserFindFirst(...a) },
    arbiterAlias: {
      findFirst: (...a: unknown[]) => mockAliasFindFirst(...a),
      findMany: (...a: unknown[]) => mockAliasFindMany(...a),
    },
  },
}));

import { resolveArbiter } from "../resolve-arbiter";

beforeEach(() => {
  vi.clearAllMocks();
  mockUserFindFirst.mockResolvedValue(null);
  mockAliasFindFirst.mockResolvedValue(null);
  mockAliasFindMany.mockResolvedValue([]);
});

describe("resolveArbiter", () => {
  it("returns null for an empty slugOrId without querying", async () => {
    const result = await resolveArbiter("");
    expect(result).toBeNull();
    expect(mockUserFindFirst).not.toHaveBeenCalled();
    expect(mockAliasFindFirst).not.toHaveBeenCalled();
  });

  it("resolves a canonical user by publicSlug first, gated on profileEnabled", async () => {
    mockUserFindFirst.mockResolvedValueOnce({ id: "u1", name: "Jane Arbiter" });
    const result = await resolveArbiter("jane-arbiter");
    expect(result).toEqual({ kind: "canonical", user: { id: "u1", name: "Jane Arbiter" } });
    expect(mockUserFindFirst.mock.calls[0][0].where).toEqual({
      publicSlug: "jane-arbiter",
      profileEnabled: true,
    });
    // Slug hit short-circuits before the id lookup and the alias lookup.
    expect(mockUserFindFirst).toHaveBeenCalledTimes(1);
    expect(mockAliasFindFirst).not.toHaveBeenCalled();
  });

  it("falls back to a user lookup by id when the slug lookup misses", async () => {
    mockUserFindFirst
      .mockResolvedValueOnce(null) // slug miss
      .mockResolvedValueOnce({ id: "u1", name: "Jane Arbiter" }); // id hit
    const result = await resolveArbiter("u1");
    expect(result).toEqual({ kind: "canonical", user: { id: "u1", name: "Jane Arbiter" } });
    expect(mockUserFindFirst.mock.calls[1][0].where).toEqual({ id: "u1", profileEnabled: true });
    expect(mockAliasFindFirst).not.toHaveBeenCalled();
  });

  it("falls back to an unclaimed ArbiterAlias when no User matches", async () => {
    mockAliasFindFirst.mockResolvedValue({
      id: "a1",
      normalizedName: "jane arbiter",
      rawNames: ["Jane Arbiter", "J. Arbiter"],
    });
    const result = await resolveArbiter("jane arbiter");
    expect(result).toEqual({
      kind: "stub",
      alias: { id: "a1", normalizedName: "jane arbiter", rawNames: ["Jane Arbiter", "J. Arbiter"] },
    });
    expect(mockAliasFindFirst.mock.calls[0][0].where).toEqual({
      normalizedName: "jane arbiter",
      userId: null,
    });
  });

  it("returns null when nothing matches at all", async () => {
    const result = await resolveArbiter("nobody");
    expect(result).toBeNull();
  });

  it("does not surface a User whose profile is disabled (query-level gate)", async () => {
    // profileEnabled:false rows never come back from the mocked findFirst
    // because the where-clause itself excludes them; assert the gate is
    // actually present in the query rather than trusting the mock.
    await resolveArbiter("some-arbiter");
    expect(mockUserFindFirst.mock.calls[0][0].where.profileEnabled).toBe(true);
    expect(mockUserFindFirst.mock.calls[1][0].where.profileEnabled).toBe(true);
  });

  it("does not surface an ArbiterAlias already claimed by a user (query-level gate)", async () => {
    await resolveArbiter("claimed-name");
    expect(mockAliasFindFirst.mock.calls[0][0].where.userId).toBeNull();
    // The old-link lookup: the candidate current keys, unclaimed only.
    expect(mockAliasFindMany.mock.calls[0][0].where).toMatchObject({ userId: null, normalizedName: { in: expect.any(Array) } });
  });
});

describe("resolveArbiter: keys after D5.8", () => {
  const weiss = { id: "a1", normalizedName: "hans-weiss", rawNames: ["Hans Weiß", "Hans Weiss"] };

  it("an old link (pre-D5.8 key 'hans-wei') finds the stub now keyed 'hans-weiss'", async () => {
    mockAliasFindMany.mockResolvedValue([
      { id: "a0", normalizedName: "anna", rawNames: ["Anna"] },
      weiss,
    ]);
    expect(await resolveArbiter("hans-wei")).toEqual({ kind: "stub", alias: weiss });
  });

  it("the old-link search runs only after the key lookup missed", async () => {
    mockAliasFindFirst.mockResolvedValue(weiss);
    expect(await resolveArbiter("hans-weiss")).toEqual({ kind: "stub", alias: weiss });
    expect(mockAliasFindMany).not.toHaveBeenCalled();
  });

  it("a key that was never an old key (non-ASCII) skips the old-link search", async () => {
    expect(await resolveArbiter("иванов-иван")).toBeNull();
    expect(mockAliasFindMany).not.toHaveBeenCalled();
  });

  it("a percent-encoded Cyrillic key is decoded before the lookup", async () => {
    await resolveArbiter(encodeURIComponent("иванов-иван"));
    expect(mockAliasFindFirst.mock.calls[0][0].where).toEqual({
      normalizedName: "иванов-иван",
      userId: null,
    });
  });

  it("a malformed percent sequence is looked up as it stands", async () => {
    await resolveArbiter("abc%E0%A4%A");
    expect(mockAliasFindFirst.mock.calls[0][0].where.normalizedName).toBe("abc%E0%A4%A");
  });

  it("an old key no stored raw name produces stays not found", async () => {
    mockAliasFindMany.mockResolvedValue([weiss]);
    expect(await resolveArbiter("hans-wolf")).toBeNull();
  });
});
