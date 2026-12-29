/// <reference types="vitest/globals" />
import { readFileSync } from "fs";
import { join } from "path";

describe("help link integration", () => {
  it("navbar links include /help", () => {
    const src = readFileSync(
      join(process.cwd(), "src/components/nav/nav-links.ts"),
      "utf-8"
    );
    expect(src).toContain('"/help"');
  });

  it("public tournament layout contains a link to /help", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/app/public/tournaments/[slugOrId]/layout.tsx"
      ),
      "utf-8"
    );
    expect(src).toContain('href="/help"');
  });

  it("login page contains a link to /help", () => {
    const src = readFileSync(
      join(process.cwd(), "src/app/login/page.tsx"),
      "utf-8"
    );
    expect(src).toContain('href="/help"');
  });

  it("user menu contains a link to /help", () => {
    const src = readFileSync(
      join(process.cwd(), "src/components/nav/user-menu.tsx"),
      "utf-8"
    );
    expect(src).toContain('href="/help"');
  });
});
