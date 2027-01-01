/// <reference types="vite/client" />
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Next renders a page beside its layouts: a page that leaves the refusal to
 * its layout still sends its data to the visitor who is turned away. Every
 * page of the two guarded areas is rendered here for a signed-in account
 * without access, and must turn it away before it reads the database.
 */
const reads = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db", () => {
  const spy = (path: string): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) => (typeof key === "symbol" || key === "then" ? undefined : spy(`${path}.${key}`)),
      apply: () => {
        reads.push(path);
        throw new Error(`${path} read before the page's guard`);
      },
    });
  return { db: spy("db") };
});
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "stranger", role: "PLAYER" } }) }));
vi.mock("@/lib/current-user", () => ({ getCurrentUserRole: async () => "PLAYER" }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: async () => null }));
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
  getLocale: async () => "de",
  getFormatter: async () => ({}),
}));

const pages = Object.entries(import.meta.glob<{ default: (props: unknown) => unknown }>("../**/page.tsx")).filter(
  ([path]) => path.startsWith("../tournaments/[id]/") || path.startsWith("../admin/"),
);

beforeEach(() => {
  reads.length = 0;
});

describe("a signed-in account without access", () => {
  it("is tried on the tournament pages and on the admin pages", () => {
    expect(pages.filter(([path]) => path.includes("/tournaments/")).length).toBeGreaterThanOrEqual(18);
    expect(pages.filter(([path]) => path.includes("/admin/")).length).toBeGreaterThanOrEqual(8);
  });

  it.each(pages)("%s turns it away before the first read", async (_path, load) => {
    const { runPage } = await import("@/test/server-page");
    const { default: Page } = await load();
    const outcome = await runPage(() =>
      Page({
        params: Promise.resolve({ id: "draft", playerId: "p1", userId: "u1" }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(outcome).toHaveProperty("redirect");
    expect(reads).toEqual([]);
  }, 60_000);
});
