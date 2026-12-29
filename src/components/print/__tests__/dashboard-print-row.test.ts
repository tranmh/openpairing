import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * `DashboardPrintRow` had zero coverage. It calls `useOrigin()`
 * (`useSyncExternalStore`, see `src/lib/url/use-origin.ts`) directly in its
 * own body, so — like `use-origin.ts` itself (deferred in Batch 26's
 * `src/lib/url/` review: no jsdom in this repo, hooks can't be invoked
 * outside a real render) — it can't be direct-call rendered. Source-guard
 * style, mirroring `print-confirm-dialog.test.ts`'s sibling coverage of
 * `print-button.tsx`/`print-banner.tsx` in this same directory.
 */
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "dashboard-print-row.tsx"), "utf8");

describe("dashboard-print-row.tsx", () => {
  it("is a Client Component", () => {
    expect(src).toMatch(/^["']use client["'];?/m);
  });

  it("bails out to null when the origin is empty (SSR pass / no window)", () => {
    // useOrigin() returns "" during SSR — the row must render nothing rather
    // than a live URL pointing at an empty origin (e.g. "/tournaments/x").
    expect(src).toMatch(/if\s*\(!liveUrl\)\s*return\s+null/);
  });

  it("builds the live URL via buildPublicTournamentUrl + publicSubpathFor(surface)", () => {
    expect(src).toMatch(/from\s+["']@\/lib\/url\/public-url["']/);
    expect(src).toMatch(/buildPublicTournamentUrl\(\s*origin\s*,\s*slugOrId\s*,\s*publicSubpathFor\(surface\)\s*\)/);
  });

  it("renders both PrintBanner and PrintButton with the same liveUrl", () => {
    expect(src).toMatch(/<PrintBanner\s+liveUrl=\{liveUrl\}\s*\/>/);
    expect(src).toMatch(/<PrintButton[\s\S]*?liveUrl=\{liveUrl\}/);
  });

  it("wraps the on-screen PrintButton in a print:hidden container so it never appears on paper", () => {
    const buttonBlock = src.slice(src.indexOf("<PrintBanner"));
    expect(buttonBlock).toMatch(/className="flex justify-end print:hidden"/);
  });

  it("forwards the optional label prop through to PrintButton", () => {
    expect(src).toMatch(/label\?:\s*string/);
    expect(src).toMatch(/<PrintButton[\s\S]*?label=\{label\}/);
  });

  it("passes variant=\"ghost\" so the dashboard button doesn't compete visually with primary actions", () => {
    expect(src).toMatch(/<PrintButton[\s\S]*?variant="ghost"/);
  });
});
