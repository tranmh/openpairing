import { describe, test, expect } from "vitest";
import { ALL_NOTIFY_CATEGORIES, type NotifyCategory } from "../categories";

/**
 * categories.ts was a GAP file (zero dedicated tests) — it's a small pure
 * type + const array, but ALL_NOTIFY_CATEGORIES is the enumeration every
 * other notify module (templates.categorySubject's switch, dedup, admin
 * alerts) implicitly assumes is complete and duplicate-free. A TS union type
 * can't drift out of sync with itself at compile time if a case is dropped
 * from the switch (exhaustiveness checking would catch that), but the const
 * array itself has no such guardrail — this pins it directly.
 */
describe("ALL_NOTIFY_CATEGORIES", () => {
  test("contains exactly the eight documented categories, no duplicates", () => {
    const expected: NotifyCategory[] = [
      "BACKUP_FAILED",
      "BACKUP_MISSING",
      "HTTP_5XX",
      "HTTP_4XX",
      "IMPORT_FAILED",
      "CRON_FAILED",
      "STARTUP_FAILED",
      "UNCAUGHT_EXCEPTION",
    ];
    expect(ALL_NOTIFY_CATEGORIES).toEqual(expected);
    expect(new Set(ALL_NOTIFY_CATEGORIES).size).toBe(ALL_NOTIFY_CATEGORIES.length);
  });
});
