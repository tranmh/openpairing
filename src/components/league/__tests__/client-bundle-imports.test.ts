import { describe, expect, it, vi } from "vitest";

/**
 * Client-bundle guard for the league UI. Every module under
 * src/components/league but the server component excluded below ends up in a
 * browser bundle (a "use client" component or a module one imports), so none
 * may reach the Prisma runtime client or the
 * database singleton through a runtime import: Turbopack then fails the
 * production build ("the chunking context does not support external modules
 * (request: node:module)"). That happened once through
 * season-panel → regulation-presets → lineup-rules → team-lists →
 * event/moved-out (Prisma.raw); the pure rule now lives in
 * event/moved-out-rules.ts.
 *
 * The check runs the code instead of reading it: both server modules are
 * mocked with a factory that throws, so importing a league module fails
 * exactly when its runtime import graph reaches one of them. `import type`
 * is erased and does not count, as in the real bundle.
 */
vi.mock("@/generated/prisma/client", () => {
  throw new Error("client bundle reaches @/generated/prisma/client");
});
vi.mock("@/lib/db", () => {
  throw new Error("client bundle reaches @/lib/db");
});

// Server components are left out: public/league-chrome.tsx renders
// PublicTournamentChrome, which reads the database.
const modules = import.meta.glob(["../**/*.{ts,tsx}", "!../**/__tests__/**", "!../public/league-chrome.tsx"]);

describe("league client modules", () => {
  it("finds the league modules", () => {
    expect(Object.keys(modules).length).toBeGreaterThan(20);
  });

  it.each(Object.keys(modules))("%s imports neither the Prisma runtime client nor @/lib/db", async (path) => {
    await expect(modules[path]()).resolves.toBeDefined();
  });
});
