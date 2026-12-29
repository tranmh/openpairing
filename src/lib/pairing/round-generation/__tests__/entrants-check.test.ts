import { describe, expect, it, vi } from "vitest";
import { refuseWithdrawnInNewRound, refuseWithdrawnTeamsInNewRounds } from "../entrants-check";

/**
 * A Swiss generation racing a withdrawal or a post-start move
 * (docs/plans/arbiter-flexibility.md, Phase 4): after the Tournament row
 * lock, a game of the new round with a withdrawn player refuses.
 *
 * Which generators call the two checks, and that they call them after the
 * Tournament row lock, is checked on the recorded write logs:
 * persist-characterization/invariants.test.ts ("withdrawn re-check").
 */
describe("refuseWithdrawnInNewRound", () => {
  it("counts the new round's games with a withdrawn player and the pairing-allocated byes of withdrawn players", async () => {
    const count = vi.fn(async () => 0);
    await refuseWithdrawnInNewRound({ pairing: { count } } as never, "r9");
    expect(count).toHaveBeenCalledWith({
      where: {
        roundId: "r9",
        OR: [
          // A game (an opponent on the board) with a withdrawn player.
          {
            blackPlayerId: { not: null },
            OR: [{ whitePlayer: { active: false } }, { blackPlayer: { active: false } }],
          },
          // A bye of a withdrawn player that is not their requested bye
          // (an approved / arbiter exclusion of this round).
          {
            blackPlayerId: null,
            whitePlayer: {
              active: false,
              excludedRounds: { none: { roundId: "r9", status: { in: ["AUTO", "APPROVED"] } } },
            },
          },
        ],
      },
    });
  });

  it("a withdrawn player in the new round: 409 entrantsChangedDuringGeneration", async () => {
    const err = await refuseWithdrawnInNewRound({ pairing: { count: vi.fn(async () => 1) } } as never, "r9").catch((e) => e);
    expect(err).toMatchObject({ status: 409, i18nKey: "entrantsChangedDuringGeneration", code: "ENTRANTS_CHANGED_DURING_GENERATION" });
  });
});

/**
 * The team generators' twin (Team.active): a team withdrawn while the plan
 * was made must not be newly paired — a match or a bye (a bye scores match
 * points, a bracket bye advances).
 */
describe("refuseWithdrawnTeamsInNewRounds", () => {
  it("counts every row of the new rounds (matches and byes) with a withdrawn team", async () => {
    const count = vi.fn(async () => 0);
    await refuseWithdrawnTeamsInNewRounds({ teamPairing: { count } } as never, ["r1", "r2"]);
    expect(count).toHaveBeenCalledWith({
      where: {
        roundId: { in: ["r1", "r2"] },
        OR: [{ homeTeam: { active: false } }, { awayTeam: { active: false } }],
      },
    });
  });

  it("a withdrawn team in a new round: 409 entrantsChangedDuringGeneration", async () => {
    const err = await refuseWithdrawnTeamsInNewRounds({ teamPairing: { count: vi.fn(async () => 2) } } as never, ["r1"]).catch((e) => e);
    expect(err).toMatchObject({ status: 409, i18nKey: "entrantsChangedDuringGeneration", code: "ENTRANTS_CHANGED_DURING_GENERATION" });
  });

  it("no new round: no query", async () => {
    const count = vi.fn(async () => 0);
    await refuseWithdrawnTeamsInNewRounds({ teamPairing: { count } } as never, []);
    expect(count).not.toHaveBeenCalled();
  });
});
