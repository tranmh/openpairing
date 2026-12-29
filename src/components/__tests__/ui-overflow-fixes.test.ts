/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Two UI regressions:
 *  - A long location (e.g. a full street address) blew out the landing
 *    TournamentCard grid because the Meta grid item could not shrink below its
 *    content. Fixed with minWidth:0 (so the ellipsis engages).
 *  - The rating history chart logged recharts "width(-1) height(-1)" warnings
 *    because ResponsiveContainer was measured during SSR / first client render.
 *    Fixed by deferring the chart to the client render.
 */

describe("TournamentCard Meta ellipsizes long values", () => {
  const src = readFileSync(
    join(__dirname, "../landing/tournament-card.tsx"),
    "utf-8",
  );
  it("the Meta grid item sets minWidth:0 so long values truncate", () => {
    expect(src).toMatch(/minWidth:\s*0/);
  });
  it("the Meta value still uses ellipsis + nowrap", () => {
    expect(src).toContain("textOverflow:");
    expect(src).toMatch(/whiteSpace:\s*"nowrap"/);
  });
});

describe("rating charts avoid ResponsiveContainer (recharts -1 warning)", () => {
  const files = [
    join(__dirname, "../dwz/dwz-history-chart.tsx"),
    join(__dirname, "../profile/career-dwz-card.tsx"),
  ];
  for (const file of files) {
    const src = readFileSync(file, "utf-8");
    it(`${file.split("/").pop()} renders via MeasuredChart, not <ResponsiveContainer>`, () => {
      expect(src).toContain("MeasuredChart");
      // No ResponsiveContainer import or JSX element (mentions in comments OK).
      expect(src).not.toContain("<ResponsiveContainer");
      expect(src).not.toMatch(/ResponsiveContainer,?\n/);
    });
  }

  it("MeasuredChart only renders the chart once width > 0", () => {
    const src = readFileSync(
      join(__dirname, "../charts/measured-chart.tsx"),
      "utf-8",
    );
    expect(src).toContain("ResizeObserver");
    expect(src).toMatch(/width > 0 \?/);
  });
});
