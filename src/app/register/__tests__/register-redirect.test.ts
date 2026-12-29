import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Source-level guard for post-registration role-aware redirect.
 *
 * Sign-up currently creates a PLAYER row by default (the role selector in
 * the form, when present, can also produce ARBITER). The post-sign-up
 * redirect therefore needs to mirror /login's branching:
 *   - PLAYER  → /me
 *   - ARBITER → /tournaments
 *   - ADMIN / SUPER_ADMIN → /admin
 *
 * Without this, every fresh PLAYER landed on /tournaments (an empty page
 * with no actionable affordances after the manage-only buttons were
 * gated), which is a worse UX than dropping them on their actual
 * dashboard.
 */
const SRC = readFileSync(
  resolve(__dirname, "../page.tsx"),
  "utf-8",
);

describe("/register post-success redirect", () => {
  it("fetches the session after signIn to read the role", () => {
    expect(SRC).toMatch(/apiFetch(?:<[^(]*>)?\(\s*["']\/api\/auth\/session["']/);
  });

  it("redirects PLAYER to /me", () => {
    expect(SRC).toMatch(/role\s*===\s*["']PLAYER["'][\s\S]*router\.push\(\s*["']\/me["']/);
  });

  it("redirects ADMIN (and SUPER_ADMIN) to /admin", () => {
    expect(SRC).toMatch(/router\.push\(\s*["']\/admin["']/);
  });

  it("falls back to /tournaments for everyone else (ARBITER baseline)", () => {
    // The default-branch push, must still be present.
    expect(SRC).toMatch(/router\.push\(\s*["']\/tournaments["']/);
  });
});
