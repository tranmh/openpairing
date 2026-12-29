import { describe, test, expect } from "vitest";
import { pickActiveStage, type PickActiveStageOptions } from "@/lib/stages/active-stage";
import { isStageError } from "@/lib/stages/types";

/**
 * `pickActiveStage` over its option matrix (2 × `single`, 2 × `onAmbiguous`,
 * 2 × `onAllCompleted`, 2 × `sort`: 16 combinations) on every pipeline shape.
 * Which site passes which options is pinned site by site in
 * `active-stage-pick-characterization.test.ts`.
 */

type Row = { id: string; index: number; status: "PENDING" | "ACTIVE" | "COMPLETED" };
const s = (id: string, index: number, status: Row["status"]): Row => ({ id, index, status });

const MATRIX: PickActiveStageOptions[] = (["it", "none"] as const).flatMap((single) =>
  (["throw", "first"] as const).flatMap((onAmbiguous) =>
    (["throw", "last"] as const).flatMap((onAllCompleted) =>
      [false, true].map((sort) => ({ single, onAmbiguous, onAllCompleted, sort, tournamentId: "t1" })),
    ),
  ),
);

type Outcome = string | null | { error: string; message: string; tournamentId?: string };

function run(stages: Row[], options: PickActiveStageOptions): Outcome {
  try {
    return pickActiveStage(stages, options)?.id ?? null;
  } catch (err) {
    if (!isStageError(err)) throw err;
    return { error: err.code, message: err.message, tournamentId: err.tournamentId };
  }
}

const label = (o: PickActiveStageOptions) =>
  `single=${o.single}, onAmbiguous=${o.onAmbiguous}, onAllCompleted=${o.onAllCompleted}, sort=${o.sort}`;

const SHAPES: Record<string, { stages: Row[]; expected: (o: PickActiveStageOptions) => Outcome }> = {
  "no stage: null": { stages: [], expected: () => null },
  "one PENDING stage: single decides": {
    stages: [s("s0", 0, "PENDING")],
    expected: (o) => (o.single === "it" ? "s0" : null),
  },
  "one COMPLETED stage: single decides (status ignored)": {
    stages: [s("s0", 0, "COMPLETED")],
    expected: (o) => (o.single === "it" ? "s0" : null),
  },
  "one ACTIVE among others: it": {
    stages: [s("s0", 0, "COMPLETED"), s("s1", 1, "ACTIVE"), s("s2", 2, "PENDING")],
    expected: () => "s1",
  },
  "ACTIVE after PENDING: ACTIVE wins": {
    stages: [s("s0", 0, "PENDING"), s("s1", 1, "ACTIVE")],
    expected: () => "s1",
  },
  "none ACTIVE: the first PENDING": {
    stages: [s("s0", 0, "COMPLETED"), s("s1", 1, "PENDING"), s("s2", 2, "PENDING")],
    expected: () => "s1",
  },
  "PENDING before COMPLETED: the PENDING one": {
    stages: [s("s0", 0, "PENDING"), s("s1", 1, "COMPLETED")],
    expected: () => "s0",
  },
  "several ACTIVE: onAmbiguous decides": {
    stages: [s("s0", 0, "ACTIVE"), s("s1", 1, "PENDING"), s("s2", 2, "ACTIVE")],
    expected: (o) =>
      o.onAmbiguous === "first"
        ? "s0"
        : { error: "AMBIGUOUS_ACTIVE_STAGE", message: "Tournament t1 has 2 ACTIVE stages (0, 2)", tournamentId: "t1" },
  },
  "all COMPLETED: onAllCompleted decides": {
    stages: [s("s0", 0, "COMPLETED"), s("s1", 1, "COMPLETED")],
    expected: (o) =>
      o.onAllCompleted === "last"
        ? "s1"
        : { error: "ALL_STAGES_COMPLETED", message: "Tournament t1 has no ACTIVE or PENDING stage left", tournamentId: "t1" },
  },
};

describe.each(Object.entries(SHAPES))("%s", (_name, shape) => {
  test.each(MATRIX.map((o) => [label(o), o] as const))("%s", (_l, options) => {
    expect(run(shape.stages, options)).toEqual(shape.expected(options));
  });
});

describe("input order", () => {
  const UNSORTED = [s("s2", 2, "PENDING"), s("s1", 1, "PENDING"), s("s0", 0, "COMPLETED")];
  const base = { single: "it", onAmbiguous: "first", onAllCompleted: "last" } as const;

  test("sort: true orders by index first; without it the given order counts", () => {
    expect(pickActiveStage(UNSORTED, { ...base, sort: true })?.id).toBe("s1");
    expect(pickActiveStage(UNSORTED, base)?.id).toBe("s2");
  });

  test("all COMPLETED + last: the highest index with sort, the last row without", () => {
    const done = [s("s1", 1, "COMPLETED"), s("s0", 0, "COMPLETED")];
    expect(pickActiveStage(done, { ...base, sort: true })?.id).toBe("s1");
    expect(pickActiveStage(done, base)?.id).toBe("s0");
  });

  test("the input array is not mutated by sorting", () => {
    const rows = [...UNSORTED];
    pickActiveStage(rows, { ...base, sort: true });
    expect(rows).toEqual(UNSORTED);
  });

  test("answers the caller's own row object", () => {
    const rows = [s("s0", 0, "COMPLETED"), { ...s("s1", 1, "ACTIVE"), extra: 1 }];
    expect(pickActiveStage(rows, base)).toBe(rows[1]);
  });
});
