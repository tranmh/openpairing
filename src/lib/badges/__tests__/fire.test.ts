import { describe, it, expect, vi, beforeEach } from "vitest";

const { sync } = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock("../award", () => ({ syncBadgesForProfile: sync }));

import { fireBadgeSyncForProfile } from "../fire";

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => vi.clearAllMocks());

describe("fireBadgeSyncForProfile", () => {
  it("syncs the profile without being awaited", async () => {
    sync.mockResolvedValue({ awarded: 1, revoked: 0 });
    expect(fireBadgeSyncForProfile("p1", "fide-1")).toBeUndefined();
    await settle();
    expect(sync).toHaveBeenCalledWith("p1", "fide-1");
  });

  it("swallows and logs a failure", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    sync.mockRejectedValue(new Error("boom"));
    fireBadgeSyncForProfile("p1", "fide-1");
    await settle();
    await settle();
    expect(error).toHaveBeenCalledWith("[badges] sync failed for profile", "p1", expect.any(Error));
    error.mockRestore();
  });
});
