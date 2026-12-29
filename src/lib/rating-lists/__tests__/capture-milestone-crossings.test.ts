import { describe, test, expect } from "vitest";
import { buildMilestoneCaptureSql } from "../capture-milestone-crossings";

describe("buildMilestoneCaptureSql", () => {
  test("NATIONAL (no subject column) → null (no-op capture)", () => {
    expect(buildMilestoneCaptureSql("NATIONAL")).toBeNull();
  });

  test("carries the frozen threshold VALUES list", () => {
    const sql = buildMilestoneCaptureSql("DWZ")!;
    expect(sql).toContain("VALUES (1200),(1400),(1600),(1800),(2000),(2200)");
  });

  test("DWZ variant collapses per-club rows via DISTINCT ON and joins pkz", () => {
    const sql = buildMilestoneCaptureSql("DWZ")!;
    expect(sql).toContain(`DISTINCT ON (e."pkz")`);
    expect(sql).toContain(`e."pkz" IS NOT NULL`);
    expect(sql).toContain(`(e."membershipActive" IS TRUE) DESC`);
  });

  test("FIDE variant skips DISTINCT ON and joins fideId", () => {
    const sql = buildMilestoneCaptureSql("FIDE_STANDARD")!;
    expect(sql).not.toContain("DISTINCT ON (e.");
    expect(sql).toContain(`e."fideId" IS NOT NULL`);
  });

  test("prefix invariant: only thresholds above the recorded max are inserted", () => {
    const sql = buildMilestoneCaptureSql("DWZ")!;
    expect(sql).toContain(`WHERE th.t > coalesce(r.mt, 0)`);
  });

  test("first-crossing-only via ON CONFLICT DO NOTHING", () => {
    const sql = buildMilestoneCaptureSql("FIDE_RAPID")!;
    expect(sql).toContain(
      `ON CONFLICT ("type","subjectKey","threshold") DO NOTHING`,
    );
  });

  test("censoring: censored when there is no snapshot strictly before now", () => {
    const sql = buildMilestoneCaptureSql("DWZ")!;
    expect(sql).toContain(`(f.fs IS NULL OR f.fs >= $3::timestamptz)`);
  });

  test("every $3 occurrence is cast — Postgres types a parameter at its FIRST use, and a bare $3 before a $3::timestamptz raises 'inconsistent types deduced for parameter $3'", () => {
    for (const type of ["DWZ", "FIDE_STANDARD"] as const) {
      const sql = buildMilestoneCaptureSql(type)!;
      const bare = sql.match(/\$3(?!::)/g) ?? [];
      expect(bare, `${type}: uncast $3 occurrences`).toHaveLength(0);
    }
  });

  test("age uses the July-1 (month 7, day 1) birth-year anchor", () => {
    const sql = buildMilestoneCaptureSql("DWZ")!;
    expect(sql).toContain(`make_timestamptz(b."birthYear", 7, 1, 0, 0, 0, 'UTC')`);
    expect(sql).toContain(`/ 31557600.0`);
  });
});
