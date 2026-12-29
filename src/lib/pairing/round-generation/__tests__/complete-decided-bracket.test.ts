import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * completeDecidedBracketStage: the knockout writer of COMPLETED (KNOCKOUT in
 * its three configurations, KNOCKOUT_TEAM, a pipeline's last bracket stage).
 * Reaching COMPLETED fires the completion hook (badges, D2); a stage with a
 * next stage only closes the stage.
 */
const { update, markStageCompleted, fire } = vi.hoisted(() => ({
  update: vi.fn(),
  markStageCompleted: vi.fn(),
  fire: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { tournament: { update }, stageSlot: { count: vi.fn() } } }));
vi.mock("@/lib/stages/stage-status", () => ({ markStageCompleted }));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: fire }));

import { completeDecidedBracketStage } from "../stage-support";

const stage = { id: "s1" } as never;

beforeEach(() => vi.clearAllMocks());

describe("completeDecidedBracketStage — the completion hook", () => {
  it("the last bracket decided: COMPLETED, then the hook fires after the writes", async () => {
    await completeDecidedBracketStage("t1", stage, false);
    expect(update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(fire).toHaveBeenCalledWith("t1");
    expect(fire.mock.invocationCallOrder[0]).toBeGreaterThan(markStageCompleted.mock.invocationCallOrder[0]);
  });

  it("a bracket stage with a next stage: no completion, no hook", async () => {
    await completeDecidedBracketStage("t1", stage, true);
    expect(update).not.toHaveBeenCalled();
    expect(fire).not.toHaveBeenCalled();
  });
});
