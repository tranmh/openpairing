import { describe, it, expect } from "vitest";
import { formatPairedTime } from "../pairing-types";

describe("formatPairedTime", () => {
  it("formats an ISO timestamp into a locale-aware HH:MM clock time", () => {
    // Build the instant the same way the runtime does (interpreting it in the
    // host timezone), so the assertion is timezone-independent. The minutes
    // component is stable regardless of zone offset (offsets are whole hours
    // for the zones CI runs in), so we assert the HH:MM shape and the minutes.
    const out = formatPairedTime("2026-05-31T14:32:00Z", "en-GB");
    expect(out).toMatch(/^\d{2}[:.]\d{2}$/); // 24h HH:MM shape
    expect(out).toMatch(/[:.]32$/); // minutes preserved
  });

  it("returns null when there is no timestamp", () => {
    expect(formatPairedTime(undefined)).toBeNull();
    expect(formatPairedTime("")).toBeNull();
  });

  it("returns null for an unparseable timestamp", () => {
    expect(formatPairedTime("not-a-date")).toBeNull();
  });

  it("produces a value for a valid round createdAt (label would render)", () => {
    expect(formatPairedTime("2026-05-31T09:05:00Z", "en-GB")).toBeTruthy();
  });
});

// The view side (the toolbar label, also for a generated round):
// view-behaviour/pairings-view.test.tsx, "pairing editor".
