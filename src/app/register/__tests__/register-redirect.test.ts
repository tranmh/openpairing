import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Signing up opens the account's tournaments: there is one kind of account. */
const SRC = readFileSync(resolve(__dirname, "../page.tsx"), "utf-8");

describe("/register post-success redirect", () => {
  it("goes to /tournaments, whoever registers", () => {
    expect(SRC).toMatch(/router\.push\(\s*["']\/tournaments["']/);
    expect(SRC).not.toMatch(/PLAYER|ARBITER|setRole/);
  });
});
