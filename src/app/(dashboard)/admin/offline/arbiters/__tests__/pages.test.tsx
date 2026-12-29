/**
 * The offline activity pages (docs/plans/offline-arbiter-activity.md, Phase 3):
 * SUPER_ADMIN only (gate before any read, DB role), 404 in the offline
 * profile, URL-driven search / filters / pages, the empty states, outcome
 * badges with text, links only to targets that still exist.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { rendered, runPage } from "@/test/server-page";

vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", () => ({ db: {} }));
const getCurrentUserRole = vi.fn();
vi.mock("@/lib/current-user", () => ({ getCurrentUserRole: () => getCurrentUserRole() }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string, params?: Record<string, unknown>) => `${ns}.${key}${params ? JSON.stringify(params) : ""}`),
  getFormatter: vi.fn(async () => ({ dateTime: (d: Date) => d.toISOString() })),
}));
const loadArbiterSummary = vi.fn();
const loadArbiterActivity = vi.fn();
vi.mock("@/lib/offline/activity-read", async (orig) => ({
  ...(await orig<typeof import("@/lib/offline/activity-read")>()),
  loadArbiterSummary: (...a: unknown[]) => loadArbiterSummary(...a),
  loadArbiterActivity: (...a: unknown[]) => loadArbiterActivity(...a),
}));

import ListPage from "../page";
import DetailPage from "../[userId]/page";

const sp = (v: Record<string, string> = {}) => Promise.resolve(v);
const html = (node: unknown) => renderToStaticMarkup(node as ReactElement);
const zeroKinds = { connect: 0, checkout: 0, push: 0, checkin: 0, release: 0, payload: 0, upload: 0, ratingListList: 0, ratingListDownload: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUserRole.mockResolvedValue("SUPER_ADMIN");
});
afterEach(() => vi.unstubAllEnvs());

describe("/admin/offline/arbiters", () => {
  it.each(["ADMIN", "ARBITER", "PLAYER", null])("DB role %s: redirected to /admin/jobs, nothing read", async (role) => {
    getCurrentUserRole.mockResolvedValue(role);
    expect(await runPage(() => ListPage({ searchParams: sp() }))).toEqual({ redirect: "/admin/jobs" });
    expect(loadArbiterSummary).not.toHaveBeenCalled();
  });

  it("404 in the offline profile, before the role read", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect(await runPage(() => ListPage({ searchParams: sp() }))).toEqual({ notFound: true });
    expect(getCurrentUserRole).not.toHaveBeenCalled();
  });

  it("the page of the search, links to each account, the pager keeps the search", async () => {
    loadArbiterSummary.mockResolvedValue({
      rows: [{ id: "u1", name: "Anna", email: "anna@x.test", role: "ARBITER", installations: 2, firstAt: new Date("2026-01-01T00:00:00Z"), lastAt: new Date("2026-12-18T10:00:00Z"), opsTotal: 9, ops90: 4, byKind90: zeroKinds, refused90: 1, errors90: 0, polls90: 3 }],
      total: 60,
      page: 2,
      pageSize: 25,
      totalPages: 3,
    });
    const out = html(rendered(await runPage(() => ListPage({ searchParams: sp({ q: " anna ", page: "2" }) }))));
    expect(loadArbiterSummary).toHaveBeenCalledWith({}, { page: 2, q: "anna" });
    expect(out).toContain('href="/admin/offline/arbiters/u1"');
    expect(out).toContain("anna@x.test");
    expect(out).toContain('scope="col"');
    expect(out).toContain("<caption");
    expect(out).toContain('href="/admin/offline/arbiters?q=anna"'); // previous: page 1 drops the page
    expect(out).toContain('href="/admin/offline/arbiters?q=anna&amp;page=3"');
    expect(out).toContain('href="/admin/system"');
  });

  it("empty states: nothing recorded / nothing matches", async () => {
    loadArbiterSummary.mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25, totalPages: 0 });
    expect(html(rendered(await runPage(() => ListPage({ searchParams: sp() }))))).toContain("offlineStats.arbiters.empty");
    expect(html(rendered(await runPage(() => ListPage({ searchParams: sp({ q: "zz" }) }))))).toContain('offlineStats.arbiters.noMatch{&quot;q&quot;:&quot;zz&quot;}');
  });
});

const account = { id: "u1", name: "Anna", email: "anna@x.test", role: "ARBITER" };
const counts = { installations: 1, firstAt: new Date("2026-01-01T00:00:00Z"), lastAt: new Date("2026-12-18T10:00:00Z"), opsTotal: 2, ops90: 2, byKind90: zeroKinds, refused90: 1, errors90: 0, polls90: 3 };
const tRow = (over: Record<string, unknown>) => ({
  id: "r", at: new Date("2026-12-18T10:00:00Z"), kind: "checkout", outcome: "ok", status: 200, code: null, source: "app",
  installationId: "0123456789abcdef", appVersion: "0.4.0", os: "win-x64", device: "Laptop", targetType: "tournament", targetId: "t1", targetName: "Open", targetExists: true, ...over,
});
const detail = (over: Record<string, unknown> = {}) => ({
  account,
  counts,
  installations: [{ installationId: "0123456789abcdef", appVersion: "0.4.0", os: "win-x64", firstAt: counts.firstAt, lastAt: counts.lastAt, rows: 2 }],
  polls: [{ day: "2026-12-18", count: 3 }],
  timeline: {
    rows: [
      tRow({ id: "r1" }),
      tRow({ id: "r2", kind: "checkout", outcome: "refused", status: 409, code: "ALREADY_CHECKED_OUT", targetId: "gone", targetName: "Deleted Open", targetExists: false }),
    ],
    total: 120, page: 1, pageSize: 50, totalPages: 3,
  },
  filters: { kind: null, outcome: null },
  ...over,
});
const params = (userId = "u1") => Promise.resolve({ userId });

describe("/admin/offline/arbiters/[userId]", () => {
  it.each(["ADMIN", "ARBITER", null])("DB role %s: redirected, nothing read", async (role) => {
    getCurrentUserRole.mockResolvedValue(role);
    expect(await runPage(() => DetailPage({ params: params(), searchParams: sp() }))).toEqual({ redirect: "/admin/jobs" });
    expect(loadArbiterActivity).not.toHaveBeenCalled();
  });

  it("404 in the offline profile", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect(await runPage(() => DetailPage({ params: params(), searchParams: sp() }))).toEqual({ notFound: true });
  });

  it("tiles, installations, polls, timeline with outcome text, links only to existing targets, CSV, filters in the URL", async () => {
    loadArbiterActivity.mockResolvedValue(detail());
    const out = html(rendered(await runPage(() => DetailPage({ params: params(), searchParams: sp({ kind: "checkout", outcome: "bogus", page: "1" }) }))));
    expect(loadArbiterActivity).toHaveBeenCalledWith({}, "u1", { page: 1, kind: "checkout", outcome: null });
    expect(out).toContain("anna@x.test");
    expect(out).toContain('href="/api/offline/stats/activity.csv?userId=u1"');
    expect(out).toContain('href="/tournaments/t1"');
    expect(out).not.toContain('href="/tournaments/gone"');
    expect(out).toContain("Deleted Open");
    expect(out).toContain('data-outcome="refused"');
    expect(out).toContain("offlineStats.arbiters.outcomes.refused (409)");
    expect(out).toContain("ALREADY_CHECKED_OUT");
    expect(out).toContain("offlineStats.arbiters.kinds.checkout");
    expect(out).toContain("01234567");
    expect(out).toContain("2026-12-18");
    expect(out).toContain('href="/admin/offline/arbiters/u1?kind=checkout&amp;page=2"');
    expect(out).toContain('<option value="checkout" selected="">');
  });

  it("an unknown account: an explained empty state", async () => {
    loadArbiterActivity.mockResolvedValue(detail({ account: null }));
    const out = html(rendered(await runPage(() => DetailPage({ params: params("x"), searchParams: sp() }))));
    expect(out).toContain("offlineStats.arbiters.unknownUser");
    expect(out).not.toContain("activity.csv");
  });

  it("an account without activity: its own empty state, no CSV link", async () => {
    loadArbiterActivity.mockResolvedValue(detail({ counts: { ...counts, opsTotal: 0, ops90: 0, firstAt: null, lastAt: null }, installations: [], polls: [], timeline: { rows: [], total: 0, page: 1, pageSize: 50, totalPages: 0 } }));
    const out = html(rendered(await runPage(() => DetailPage({ params: params(), searchParams: sp() }))));
    expect(out).toContain("offlineStats.arbiters.noActivity");
    expect(out).not.toContain("activity.csv");
  });

  it("a filter without matches: the timeline says so", async () => {
    loadArbiterActivity.mockResolvedValue(detail({ timeline: { rows: [], total: 0, page: 1, pageSize: 50, totalPages: 0 } }));
    const out = html(rendered(await runPage(() => DetailPage({ params: params(), searchParams: sp({ outcome: "error" }) }))));
    expect(out).toContain("offlineStats.arbiters.noRows");
    expect(out).toContain("offlineStats.arbiters.resetFilter");
  });
});
