import { describe, test, expect } from "vitest";
import {
  mapEvaluation,
  type RawEvaluationRow,
  type TournamentRef,
} from "../map-evaluation";

const OBSERVED = new Date("2019-04-07T21:15:00.000Z");

const persons = (id: number) => (id === 4711 ? "10012345" : null);
const tournaments = (id: number): TournamentRef | null =>
  id === 900123 ? { legacyId: 900123, observedAt: OBSERVED } : null;

const base: RawEvaluationRow = {
  id: 5550001,
  idMaster: 900123,
  idPerson: 4711,
  eCoefficient: 30,
  we: 3.44,
  achievement: 1512,
  level: 1,
  games: 7,
  unratedGames: 1,
  points: 4.5,
  dwzOld: 1498,
  dwzOldIndex: 62,
  dwzNew: 1521,
  dwzNewIndex: 63,
};

describe("mapEvaluation", () => {
  test("maps a full evaluation and denormalizes observedAt", () => {
    const result = mapEvaluation(base, persons, tournaments);
    expect(result.kind).toBe("mapped");
    if (result.kind !== "mapped") return;
    expect(result.evaluation).toEqual({
      legacyId: 5550001,
      pkz: "10012345",
      tournamentLegacyId: 900123,
      dwzOld: 1498,
      dwzOldIndex: 62,
      dwzNew: 1521,
      dwzNewIndex: 63,
      games: 7,
      unratedGames: 1,
      points: 4.5,
      we: 3.44,
      eCoefficient: 30,
      achievement: 1512,
      level: 1,
      observedAt: OBSERVED,
    });
  });

  test("accepts decimal columns delivered as strings", () => {
    const result = mapEvaluation(
      { ...base, points: "4.50", we: "3.4400", achievement: "1512" },
      persons,
      tournaments,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.evaluation).toMatchObject({
      points: 4.5,
      we: 3.44,
      achievement: 1512,
    });
  });

  test("first-ever evaluation with dwzOld 0 stays", () => {
    const result = mapEvaluation(
      { ...base, dwzOld: null, dwzOldIndex: null },
      persons,
      tournaments,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.evaluation).toMatchObject({ dwzOld: 0, dwzOldIndex: 0 });
  });

  test("skips evaluations of a person the Datenschutz gate removed", () => {
    expect(mapEvaluation({ ...base, idPerson: 999 }, persons, tournaments)).toEqual(
      { kind: "skipped", reason: "unknown-person" },
    );
  });

  test("skips evaluations pointing at an unknown tournament", () => {
    expect(mapEvaluation({ ...base, idMaster: 1 }, persons, tournaments)).toEqual({
      kind: "skipped",
      reason: "unknown-tournament",
    });
  });

  test.each([[0], [null], [-5]])("skips dwzNew=%s placeholder rows", (dwzNew) => {
    expect(mapEvaluation({ ...base, dwzNew }, persons, tournaments)).toEqual({
      kind: "skipped",
      reason: "no-rating",
    });
  });

  test("skips a row without a legacy id", () => {
    expect(mapEvaluation({ ...base, id: "" }, persons, tournaments)).toEqual({
      kind: "skipped",
      reason: "no-legacy-id",
    });
  });
});
