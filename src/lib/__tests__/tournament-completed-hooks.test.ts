import { describe, it, expect, vi, beforeEach } from "vitest";

const { sync } = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock("@/lib/badges/award", () => ({ syncBadgesForTournament: sync }));

import { fireTournamentCompleted } from "../tournament-completed-hooks";

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => vi.clearAllMocks());

describe("fireTournamentCompleted", () => {
  it("syncs the tournament's badges without being awaited", async () => {
    sync.mockResolvedValue({ profiles: 2 });
    expect(fireTournamentCompleted("t1")).toBeUndefined();
    await settle();
    expect(sync).toHaveBeenCalledWith("t1");
  });

  it("swallows and logs a failure", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    sync.mockRejectedValue(new Error("db down"));
    fireTournamentCompleted("t1");
    await settle();
    await settle();
    expect(error).toHaveBeenCalledWith(
      "[tournamentCompleted] badge sync failed for tournament",
      "t1",
      expect.any(Error),
    );
    error.mockRestore();
  });
});
