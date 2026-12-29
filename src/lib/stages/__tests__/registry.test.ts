import { describe, test, expect, vi } from "vitest";

/**
 * Registry exhaustiveness: every `StagePairingSystem` the schema can store must
 * resolve to an engine — including WAM (stage 0 of a WAM tournament, which a
 * knockout stage may follow) and PLACEMENT_BRACKET.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { StagePairingSystem, TournamentType } from "@/generated/prisma/enums";
import {
  getStageEngine,
  getStageEngineForTournamentType,
  registeredStageSystems,
} from "@/lib/stages/registry";
import { STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/stages/mapping";
import { StageError } from "@/lib/stages/types";

const ALL_SYSTEMS = Object.values(StagePairingSystem);
const ALL_TYPES = Object.values(TournamentType);

describe("getStageEngine", () => {
  test.each(ALL_SYSTEMS)("%s resolves to an engine tagged with its system", (system) => {
    const engine = getStageEngine(system);
    expect(engine.system).toBe(system);
    expect(typeof engine.generateNextRound).toBe("function");
    expect(typeof engine.isComplete).toBe("function");
    expect(typeof engine.rankStage).toBe("function");
  });

  test("registers exactly the enum's systems — no gaps, no extras", () => {
    expect(registeredStageSystems().sort()).toEqual([...ALL_SYSTEMS].sort());
  });

  test("engines are stable singletons (safe to hold per request)", () => {
    expect(getStageEngine("SWISS")).toBe(getStageEngine("SWISS"));
  });

  test("unknown system throws instead of returning undefined", () => {
    expect(() => getStageEngine("NOPE" as never)).toThrow(/Unknown stage pairing system/);
  });
});

describe("getStageEngineForTournamentType", () => {
  test.each(ALL_TYPES)("%s maps through the Phase-1 mapping", (type) => {
    expect(getStageEngineForTournamentType(type).system).toBe(
      STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type],
    );
  });
});

describe("out-of-scope systems fail loudly rather than silently", () => {
  // A9 (WAM knockout on stages): WAM ranks its groups (wam-stage-engine.test.ts);
  // only `generateNextRound` is refused, as for every other system.
  test("WAM only refuses generateNextRound", async () => {
    await expect(getStageEngine("WAM").generateNextRound({} as never)).rejects.toBeInstanceOf(
      StageError,
    );
  });

  // Phase 6 wired PLACEMENT_BRACKET (see placement-stage-engine.test.ts): only
  // `generateNextRound` is still refused, exactly as for every other system —
  // the rounds route owns generation.
  test("PLACEMENT_BRACKET only refuses generateNextRound", async () => {
    const engine = getStageEngine("PLACEMENT_BRACKET");
    await expect(engine.generateNextRound({} as never)).rejects.toBeInstanceOf(
      StageError,
    );
  });

  test("WAM isComplete still counts the group rounds", async () => {
    const ctx = {
      tournament: { id: "t1", rounds: 3 },
      stage: { id: "s1", rounds: 3 },
      slots: [],
      db: { round: { count: vi.fn().mockResolvedValue(3) } },
    } as never;
    expect(await getStageEngine("WAM").isComplete(ctx)).toBe(true);
  });
});
