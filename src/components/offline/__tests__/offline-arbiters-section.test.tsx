/** The "Arbiters" section of the card "Offline version" (docs/plans/offline-arbiter-activity.md, Phase 3). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
  getFormatter: vi.fn(async () => ({ dateTime: (d: Date) => d.toISOString() })),
}));
const loadRecentArbiters = vi.fn();
vi.mock("@/lib/offline/activity-read", async (orig) => ({
  ...(await orig<typeof import("@/lib/offline/activity-read")>()),
  loadRecentArbiters: (...a: unknown[]) => loadRecentArbiters(...a),
}));

import { OfflineArbitersSection } from "../offline-arbiters-section";

beforeEach(() => vi.clearAllMocks());

describe("OfflineArbitersSection", () => {
  it("the 10 most recent accounts, each linking to its timeline, and 'All arbiters'", async () => {
    loadRecentArbiters.mockResolvedValue([
      { id: "u1", name: "Anna", email: "anna@x.test", role: "ARBITER", lastAt: new Date("2026-12-18T10:00:00Z"), ops90: 4, refused90: 2, errors90: 1 },
    ]);
    const html = renderToStaticMarkup(await OfflineArbitersSection());
    expect(loadRecentArbiters).toHaveBeenCalledWith({}, 10);
    expect(html).toContain('href="/admin/offline/arbiters/u1"');
    expect(html).toContain('href="/admin/offline/arbiters"');
    expect(html).toContain("anna@x.test");
    expect(html).toContain("2026-12-18T10:00:00.000Z");
    expect(html).toContain("<caption");
    expect(html).not.toContain("offline-arbiters-empty");
  });

  it("nothing recorded: its own empty state, the link stays", async () => {
    loadRecentArbiters.mockResolvedValue([]);
    const html = renderToStaticMarkup(await OfflineArbitersSection());
    expect(html).toContain("offlineStats.arbiters.empty");
    expect(html).toContain('href="/admin/offline/arbiters"');
  });
});
