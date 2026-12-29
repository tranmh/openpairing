import { describe, test, expect } from "vitest";
import {
  buildMilestoneRecordsSql,
  personColumnFor,
} from "../milestone-query";
import { RANKINGS_PAGE_SIZE } from "../ranking-query";

describe("personColumnFor", () => {
  test("DWZ joins on pkz, FIDE types on fideId", () => {
    expect(personColumnFor("DWZ")).toBe("pkz");
    expect(personColumnFor("FIDE_STANDARD")).toBe("fideId");
    expect(personColumnFor("FIDE_RAPID")).toBe("fideId");
    expect(personColumnFor("FIDE_BLITZ")).toBe("fideId");
  });
});

describe("buildMilestoneRecordsSql", () => {
  test("default DWZ board: censored hidden, age guard, pkz join, youngest-first", () => {
    const { listSql, countSql, values, countParamCount } =
      buildMilestoneRecordsSql({ type: "DWZ", threshold: 1800 }, 1);

    expect(listSql).toContain(`re."pkz" = m."subjectKey"`);
    expect(listSql).toContain(`m."ageAtCrossing" IS NOT NULL`);
    expect(listSql).toContain(`m."censored" = false`);
    expect(listSql).toContain(
      `ORDER BY m."ageAtCrossing" ASC, m."observedAt" ASC, m."subjectKey" ASC`,
    );
    expect(countSql).toContain(`count(*)::int AS total`);
    // $1 type, $2 threshold, $3 limit, $4 offset.
    expect(values).toEqual(["DWZ", 1800, RANKINGS_PAGE_SIZE, 0]);
    expect(countParamCount).toBe(2);
  });

  test("includeCensored drops the censored guard", () => {
    const { listSql, countSql } = buildMilestoneRecordsSql(
      { type: "DWZ", threshold: 1600, includeCensored: true },
      1,
    );
    expect(listSql).not.toContain(`m."censored" = false`);
    expect(countSql).not.toContain(`m."censored" = false`);
  });

  test("FIDE board joins on fideId", () => {
    const { listSql } = buildMilestoneRecordsSql(
      { type: "FIDE_STANDARD", threshold: 2000 },
      1,
    );
    expect(listSql).toContain(`re."fideId" = m."subjectKey"`);
  });

  test("sex + state add positional predicates and grow the count param count", () => {
    const { listSql, values, countParamCount } = buildMilestoneRecordsSql(
      { type: "DWZ", threshold: 1800, sex: "F", state: "Bayern" },
      1,
    );
    expect(listSql).toContain(`re."sex" = $3`);
    expect(listSql).toContain(`re."state" = $4`);
    // type, threshold, sex, state, then limit, offset.
    expect(values).toEqual(["DWZ", 1800, "F", "Bayern", RANKINGS_PAGE_SIZE, 0]);
    expect(countParamCount).toBe(4);
  });

  test("lv + bezirk add organization-code predicates on the joined RankingEntry", () => {
    const { listSql, values, countParamCount } = buildMilestoneRecordsSql(
      { type: "DWZ", threshold: 1800, lv: "C00", bezirk: "C03" },
      1,
    );
    expect(listSql).toContain(`re."lvCode" = $3`);
    expect(listSql).toContain(`re."bezirkCode" = $4`);
    // type, threshold, lv, bezirk, then limit, offset.
    expect(values).toEqual(["DWZ", 1800, "C00", "C03", RANKINGS_PAGE_SIZE, 0]);
    expect(countParamCount).toBe(4);
  });

  test("pagination computes the OFFSET from the page", () => {
    const { values } = buildMilestoneRecordsSql(
      { type: "DWZ", threshold: 1800 },
      3,
    );
    // offset = (3 - 1) * PAGE_SIZE.
    expect(values[values.length - 1]).toBe(2 * RANKINGS_PAGE_SIZE);
    expect(values[values.length - 2]).toBe(RANKINGS_PAGE_SIZE);
  });
});
