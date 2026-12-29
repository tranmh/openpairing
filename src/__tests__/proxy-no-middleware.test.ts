import { describe, test, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Next.js 16 deprecated `middleware.ts` in favor of `proxy.ts`. Having both
// triggers a hard error at dev-server boot. This guard catches accidental
// reintroduction (which has happened once via an agent that didn't know
// the convention).
describe("proxy convention (Next.js 16)", () => {
  const root = resolve(__dirname, "../..");

  test("src/middleware.ts must not exist (use src/proxy.ts)", () => {
    expect(existsSync(resolve(root, "src/middleware.ts"))).toBe(false);
  });

  test("src/proxy.ts handles force-change-password redirect", () => {
    const source = readFileSync(resolve(root, "src/proxy.ts"), "utf8");
    expect(source).toContain("mustChangePassword");
    expect(source).toContain("/account/change-password");
  });

  test("src/proxy.ts handles auth-protected paths", () => {
    const source = readFileSync(resolve(root, "src/proxy.ts"), "utf8");
    expect(source).toContain("authProtectedPaths");
    expect(source).toContain("/login");
  });

  test("src/proxy.ts sets locale header for next-intl", () => {
    const source = readFileSync(resolve(root, "src/proxy.ts"), "utf8");
    expect(source).toContain("X-NEXT-INTL-LOCALE");
  });
});
