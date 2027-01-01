import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * H1 edge coverage for /register: what happens when sign-up is attempted
 * with an already-registered email, or the account is created but the
 * immediate sign-in fails. Neither branch was pinned before (only the
 * post-success redirect had a test — register-redirect.test.ts).
 *
 * No jsdom in this repo, so the form-submission/error-string flow can't be
 * driven end-to-end; this is a source-level guard that the two failure
 * branches exist, surface the right message, and — critically — don't
 * advance past the create-account step (no signIn()/redirect on failure).
 */
const SRC = readFileSync(resolve(__dirname, "../page.tsx"), "utf-8");

describe("/register — registration API failure (e.g. duplicate email)", () => {
  it("checks res.ok before proceeding to sign-in", () => {
    expect(SRC).toMatch(/if\s*\(\s*!res\.ok\s*\)\s*\{/);
  });

  it("surfaces the server's error message, falling back to a translated default", () => {
    expect(SRC).toMatch(/setError\(res\.error \|\| t\(["']registrationFailed["']\)\)/);
  });

  it("stops loading and returns without calling signIn() on failure", () => {
    const block = SRC.match(/if\s*\(\s*!res\.ok\s*\)\s*\{([\s\S]*?)\n\s*\}/);
    expect(block, "!res.ok block not found").not.toBeNull();
    expect(block![1]).toMatch(/setLoading\(false\)/);
    expect(block![1]).toMatch(/return;/);
    expect(block![1]).not.toMatch(/signIn\(/);
  });
});

describe("/register — account created but immediate sign-in fails", () => {
  it("checks result?.error after signIn()", () => {
    expect(SRC).toMatch(/const result = await signIn\(/);
    expect(SRC).toMatch(/if\s*\(\s*result\?\.error\s*\)\s*\{/);
  });

  it("surfaces a distinct message (account exists, but login itself failed)", () => {
    expect(SRC).toMatch(/setError\(t\(["']accountCreatedLoginFailed["']\)\)/);
  });

  it("does not redirect the user anywhere on sign-in failure", () => {
    const block = SRC.match(/if\s*\(\s*result\?\.error\s*\)\s*\{([\s\S]*?)\n\s*\}/);
    expect(block, "result?.error block not found").not.toBeNull();
    expect(block![1]).not.toMatch(/router\.push/);
  });
});

it("asks for as many characters as the server (8)", () => {
  expect(SRC).toMatch(/MIN_PASSWORD_LENGTH = 8;/);
});

describe("/register — client-side field constraints (framework-enforced)", () => {
  it("name and email are required inputs", () => {
    expect(SRC).toMatch(/id="name"[\s\S]{0,80}required/);
    expect(SRC).toMatch(/id="email"[\s\S]{0,80}type="email"[\s\S]{0,40}required/);
  });

  it("password is required with the 8 characters the server asks for", () => {
    expect(SRC).toMatch(/id="password"[\s\S]{0,120}minLength=\{MIN_PASSWORD_LENGTH\}/);
  });

  it("the submit button is disabled while a request is in flight (prevents double-submit)", () => {
    expect(SRC).toMatch(/disabled=\{loading\}/);
  });
});
