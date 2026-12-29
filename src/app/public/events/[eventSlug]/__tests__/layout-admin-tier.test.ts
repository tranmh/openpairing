import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Source-level guard for the public event layout's edit affordance.
 *
 * The edit link must show for the whole admin tier (ADMIN + SUPER_ADMIN),
 * not just ADMIN — same invariant as src/lib/public/chrome-data.ts. The
 * layout derives it via isAdminTier() so the tier definition stays
 * centralized in auth-helpers.
 */
const SRC = readFileSync(resolve(__dirname, "../layout.tsx"), "utf-8");

describe("public event layout — edit affordance admin tier", () => {
  it("uses isAdminTier() from auth-helpers", () => {
    expect(SRC).toMatch(
      /import\s*\{[^}]*\bisAdminTier\b[^}]*\}\s*from\s*["']@\/lib\/auth-helpers["']/,
    );
    expect(SRC).toMatch(/isAdminTier\(/);
  });

  it("does NOT derive isAdmin from a bare ADMIN-only comparison", () => {
    expect(SRC).not.toMatch(/=\s*role\s*===\s*["']ADMIN["']\s*;/);
  });
});
