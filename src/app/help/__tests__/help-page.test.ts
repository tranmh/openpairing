/// <reference types="vitest/globals" />
import { readFileSync } from "fs";
import { join } from "path";

describe("help-page component", () => {
  const src = readFileSync(
    join(process.cwd(), "src/app/help/help-page.tsx"),
    "utf-8"
  );

  it("is a server component (no 'use client' directive)", () => {
    expect(src).not.toMatch(/^["']use client["']/m);
  });

  it("does not import any React hooks", () => {
    expect(src).not.toMatch(/import\s+{[^}]*use[A-Z]/);
  });

  it("renders all four section titles (player, arbiter, admin, developer)", () => {
    expect(src).toMatch(/content\.playerSectionTitle/);
    expect(src).toMatch(/content\.arbiterSectionTitle/);
    expect(src).toMatch(/content\.adminSectionTitle/);
    expect(src).toMatch(/content\.developerSectionTitle/);
  });

  it("renders all four sections with SectionCards", () => {
    expect(src).toMatch(/content\.playerSection\b/);
    expect(src).toMatch(/content\.arbiterSection\b/);
    expect(src).toMatch(/content\.adminSection\b/);
    expect(src).toMatch(/content\.developerSection\b/);
  });

  it("TOC supports four columns at large breakpoint", () => {
    // The TOC grid must reflow to four columns on lg screens so all four
    // section indexes fit, while still stacking gracefully on narrow.
    expect(src).toMatch(/lg:grid-cols-4/);
  });

  it("lets any unbreakable word wrap instead of widening the page", () => {
    // Inherited by every title, TOC entry and paragraph of the page.
    expect(src).toMatch(/<div style=\{\{ overflowWrap: "anywhere" \}\}>/);
  });
});
