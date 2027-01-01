import { addressWhere, firstStageOf } from "../address";
import { runningStage } from "../running";

const stage = (number: number, status: string, started = status !== "SETUP") => ({ number, status, started });

it.each([
  ["nothing has begun", [stage(1, "SETUP"), stage(2, "SETUP")], 1],
  ["the first stage is played", [stage(1, "IN_PROGRESS"), stage(2, "SETUP")], 1],
  ["over, the next one not drawn yet", [stage(1, "COMPLETED"), stage(2, "SETUP")], 1],
  ["two finals at once", [stage(1, "COMPLETED"), stage(3, "IN_PROGRESS"), stage(2, "IN_PROGRESS")], 2],
  ["one final is over", [stage(1, "COMPLETED"), stage(2, "COMPLETED"), stage(3, "IN_PROGRESS")], 3],
  ["all over", [stage(1, "COMPLETED"), stage(2, "COMPLETED")], 2],
])("opens the stage being played: %s", (_name, stages, number) => {
  expect(runningStage(stages).number).toBe(number);
});

it("~1 names the first stage; any other address may be a stage's former one", () => {
  expect([firstStageOf("open~1"), firstStageOf("open~11"), firstStageOf("open")]).toEqual(["open", null, null]);
  expect(addressWhere("open~1").OR).toContainEqual({ publicSlug: "open" });
  expect(addressWhere("old").OR).toContainEqual({ followUpOf: { is: { formerSlug: "old" } } });
});
