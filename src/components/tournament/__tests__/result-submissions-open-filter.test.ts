import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The result-submissions table renders without jsdom in this project, so we
// scan the source for the OPEN-filter wiring. The open rows themselves are
// selected by the results page's query (`result: "NOT_PLAYED"`).

const source = readFileSync(
  resolve(process.cwd(), "src/components/tournament/result-submissions-table.tsx"),
  "utf8"
);

describe("result-submissions-table OPEN filter wiring", () => {
  it("offers an OPEN filter chip", () => {
    expect(source).toMatch(/"OPEN"/);
    // Localised label, not a raw enum string.
    expect(source).toContain('t("open")');
  });

  it("counts open pairings on the OPEN chip", () => {
    expect(source).toContain("openPairings.length");
  });

  it("renders open pairing rows and an empty state for them", () => {
    expect(source).toContain("showingOpen");
    expect(source).toContain('t("noOpenResults")');
  });

  it("does not show the no-submissions empty state while viewing open games", () => {
    expect(source).toContain("!showingOpen && filtered.length === 0");
  });
});
