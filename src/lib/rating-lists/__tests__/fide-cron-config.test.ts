import { describe, test, expect } from "vitest";
import { isFideSyncEnabled } from "../fide-cron-config";

describe("isFideSyncEnabled", () => {
  test("returns true when FIDE_SYNC_ENABLED is unset (production-safe default)", () => {
    expect(isFideSyncEnabled({})).toBe(true);
  });

  test("returns true when FIDE_SYNC_ENABLED is undefined", () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: undefined })).toBe(true);
  });

  test("returns true when FIDE_SYNC_ENABLED is the empty string", () => {
    // Empty value treated the same as unset — operator did not opt out explicitly.
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "" })).toBe(true);
  });

  test('returns true when FIDE_SYNC_ENABLED="true"', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "true" })).toBe(true);
  });

  test('returns true when FIDE_SYNC_ENABLED="TRUE" (case-insensitive)', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "TRUE" })).toBe(true);
  });

  test('returns false when FIDE_SYNC_ENABLED="false" (explicit opt-out)', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "false" })).toBe(false);
  });

  test('returns false when FIDE_SYNC_ENABLED="FALSE" (case-insensitive opt-out)', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "FALSE" })).toBe(false);
  });

  test('returns false when FIDE_SYNC_ENABLED="  false  " (whitespace-trimmed opt-out)', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "  false  " })).toBe(false);
  });

  test('returns true when FIDE_SYNC_ENABLED="0" (only literal "false" disables — fail safe to ON)', () => {
    // We do not interpret "0" / "no" / "off" as disabled, because the contract
    // is "only an explicit FIDE_SYNC_ENABLED=false opts out". Anything else
    // keeps the cron running so production never silently skips the schedule.
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "0" })).toBe(true);
  });

  test('returns true when FIDE_SYNC_ENABLED="no" (only literal "false" disables)', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "no" })).toBe(true);
  });

  test('returns true for arbitrary non-"false" values', () => {
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "yes" })).toBe(true);
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "1" })).toBe(true);
    expect(isFideSyncEnabled({ FIDE_SYNC_ENABLED: "enabled" })).toBe(true);
  });
});
