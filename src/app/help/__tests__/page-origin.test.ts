import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";

// The public MCP snippets on /help must always point at the canonical public
// server, never at the environment's base URL (which is localhost in dev).
describe("help page MCP origin", () => {
  it("passes PRODUCTION_BASE_URL (https://openpairing.org) as the snippet origin", async () => {
    const { PRODUCTION_BASE_URL } = await import("@/lib/url/server-base-url");
    expect(PRODUCTION_BASE_URL).toBe("https://openpairing.org");
    const src = readFileSync(path.join(__dirname, "..", "page.tsx"), "utf8");
    expect(src).toMatch(/origin=\{PRODUCTION_BASE_URL\}/);
    expect(src).not.toMatch(/getServerBaseUrl\(/);
  });
});
