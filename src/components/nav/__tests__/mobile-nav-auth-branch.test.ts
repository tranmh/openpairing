import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// navbar-integration.test.ts checks mobile-nav.tsx imports isActivePath and
// role-config, but never exercises the isAuthenticated conditional itself
// (anon -> Login button vs. authenticated -> user name/role badge/sign-out
// form) or the role-badge fallback for an unrecognized role. MobileNav is
// stateful (useState/useCallback), so it can't be called directly — source-scan.

const source = readFileSync(resolve(__dirname, "..", "mobile-nav.tsx"), "utf8");

describe("MobileNav auth branch", () => {
  test("shows the sign-out form only when authenticated AND a userName is present", () => {
    expect(source).toMatch(/\{isAuthenticated && userName \? \(/);
  });

  test("falls back to the login link/button in every other case (else branch of the auth ternary)", () => {
    // The ternary's else must render a login Link, not silently omit any
    // auth affordance for e.g. isAuthenticated=true but userName missing.
    const authTernaryStart = source.indexOf("{isAuthenticated && userName ? (");
    expect(authTernaryStart).toBeGreaterThan(-1);
    const elseBranch = source.slice(authTernaryStart);
    expect(elseBranch).toMatch(/\) : \(\s*<Link href="\/login"/);
  });

  test("an unrecognized userRole falls back to the roleViewer badge label, not a blank/undefined key", () => {
    expect(source).toMatch(/t\(roleLabelKey\[userRole\] \?\? "roleViewer"\)/);
  });

  test("the role badge itself is gated on userRole being truthy (no empty badge for a user with no role)", () => {
    expect(source).toMatch(/\{userRole && \(\s*<Badge/);
  });

  test("closing the sheet is wired to every nav link's onClick, not just the sign-out/login actions", () => {
    // Regression: a link that navigates without closing the sheet leaves a
    // stale open drawer behind after client-side navigation.
    const linkOnClicks = source.match(/onClick=\{closeSheet\}/g) ?? [];
    // Brand link, each nav link (via .map), and the login link — at least 3
    // distinct wiring points.
    expect(linkOnClicks.length).toBeGreaterThanOrEqual(3);
  });

  test("the sign-out form posts to signOutAction (server action), not a client-side fetch", () => {
    expect(source).toMatch(/<form action=\{signOutAction\}>/);
  });
});
