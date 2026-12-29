import { describe, it, expect, vi } from "vitest";
import { findWamGroupChangeBlock, findWamGroupsClearBlock, wamGroupScheduleBoundBlock } from "../group-change";
import { BLOCKS } from "@/lib/blocks/definitions";

/**
 * Altbach FINDING-28: a WAM player the schedule paired keeps their group —
 * the group tables are built from the current groups, so a move turned the
 * player's games into cross-group games and re-scored both groups silently.
 */

function client(type: string, rounds: number[]) {
  return {
    tournament: { findUnique: vi.fn(async () => ({ type })) },
    pairing: { findMany: vi.fn(async () => rounds.map((roundNumber) => ({ round: { roundNumber } }))) },
  };
}
type Client = Parameters<typeof findWamGroupChangeBlock>[0];

const player = { id: "p1", name: "Player A006", group: "B" };

describe("findWamGroupChangeBlock", () => {
  it("refuses moving a player the schedule paired (WAM_GROUP_SCHEDULE_BOUND, class ii)", async () => {
    const block = await findWamGroupChangeBlock(client("WAM", [3, 1, 2]) as unknown as Client, "t1", player, "A");
    expect(block).toEqual({
      code: "WAM_GROUP_SCHEDULE_BOUND",
      error: { ns: "tournamentApi", key: "wamGroupChangeScheduleBound" },
      params: { name: "Player A006", group: "B", rounds: "1, 2, 3" },
    });
    expect(BLOCKS.WAM_GROUP_SCHEDULE_BOUND).toMatchObject({
      overridable: false,
      workarounds: ["openPairings", "copyTournament"],
    });
  });

  it("refuses clearing the group of a paired player too", async () => {
    const block = await findWamGroupChangeBlock(client("WAM", [1]) as unknown as Client, "t1", player, null);
    expect(block?.code).toBe("WAM_GROUP_SCHEDULE_BOUND");
  });

  it("lets a player no round pairs (a late entrant) get a group", async () => {
    const c = client("WAM", []);
    expect(await findWamGroupChangeBlock(c as unknown as Client, "t1", { ...player, group: null }, "A")).toBeNull();
    expect(c.pairing.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { round: { tournamentId: "t1" }, OR: [{ whitePlayerId: "p1" }, { blackPlayerId: "p1" }] },
      }),
    );
  });

  it("the same group, or another type (a WAM converted to Swiss), is no change to refuse", async () => {
    const c = client("WAM", [1]);
    expect(await findWamGroupChangeBlock(c as unknown as Client, "t1", player, "B")).toBeNull();
    expect(await findWamGroupChangeBlock(c as unknown as Client, "t1", { ...player, group: null }, "")).toBeNull();
    expect(c.tournament.findUnique).not.toHaveBeenCalled();
    expect(await findWamGroupChangeBlock(client("SWISS", [1]) as unknown as Client, "t1", player, "A")).toBeNull();
  });
});

describe("findWamGroupsClearBlock", () => {
  it("refuses clearing every group once the schedule exists", async () => {
    const block = await findWamGroupsClearBlock(client("WAM", [1, 2, 3]) as unknown as Client, "t1");
    expect(block).toEqual({
      code: "WAM_GROUP_SCHEDULE_BOUND",
      error: { ns: "tournamentApi", key: "wamGroupsClearScheduleBound" },
      params: { rounds: "1, 2, 3" },
    });
  });

  it("allows it before the schedule, and outside a WAM", async () => {
    expect(await findWamGroupsClearBlock(client("WAM", []) as unknown as Client, "t1")).toBeNull();
    expect(await findWamGroupsClearBlock(client("ROUND_ROBIN", [1]) as unknown as Client, "t1")).toBeNull();
  });
});

describe("wamGroupScheduleBoundBlock", () => {
  it("lists each round once, in order", () => {
    expect(wamGroupScheduleBoundBlock({ name: "X", group: "A", rounds: [2, 2, 1] }).params).toMatchObject({ rounds: "1, 2" });
  });
});
