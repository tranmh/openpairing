/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

let mockPathname = "/tournaments/a/pairings";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

const mockLoadEventSiblings = vi.fn();
vi.mock("@/lib/event/siblings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/event/siblings")>();
  return {
    ...actual,
    loadEventSiblings: (...a: unknown[]) => mockLoadEventSiblings(...a),
  };
});
vi.mock("@/lib/db", () => ({ db: {} }));

const mockAuth = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: (...a: unknown[]) => mockAuth(...a) }));

const mockGetTournamentAccess = vi.fn();
// Batched resolver, driven by a per-id fake so tests stay readable.
vi.mock("@/lib/tournament-access", () => ({
  getTournamentAccessBatch: async (ids: string[]) =>
    new Map(await Promise.all(ids.map(async (id) => [id, await mockGetTournamentAccess(id)] as const))),
}));

// The real checkOwnership runs (only its inputs — session + event — are
// faked), so the owner/admin/foreign event-link tests follow the helper.
// Its module's API-token import is stubbed only to keep next/headers out.
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));

import { EventSiblingStrip } from "../event-sibling-strip";
import { DashboardEventStrip } from "../dashboard-event-strip";

const siblings = [
  { id: "a", name: "A Open", base: "/tournaments/a", paths: ["", "/pairings", "/players"] },
  { id: "b", name: "B Team", base: "/tournaments/b", paths: ["", "/pairings", "/teams"] },
];

function hrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
}

describe("EventSiblingStrip", () => {
  beforeEach(() => {
    mockPathname = "/tournaments/a/pairings";
  });

  it("renders the event link, a labelled nav and one pill per sibling", () => {
    const html = renderToStaticMarkup(
      <EventSiblingStrip
        eventName="Summer Series"
        eventHref="/events/ev1/edit"
        siblings={siblings}
        currentId="a"
        currentBase="/tournaments/a"
      />,
    );
    expect(html).toContain('data-testid="event-breadcrumb"');
    expect(html).toContain('aria-label="publicNav.siblingSwitcher"');
    expect(html).toContain("overflow-x-auto");
    expect(hrefs(html)).toEqual([
      "/events/ev1/edit",
      "/tournaments/a/pairings",
      "/tournaments/b/pairings",
    ]);
    // aria-current only on the current pill.
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page" class="bg-chip shrink-0 on"[^>]*>A Open/);
  });

  it("falls back to the sibling overview for a tab it lacks", () => {
    mockPathname = "/tournaments/b/teams";
    const html = renderToStaticMarkup(
      <EventSiblingStrip
        eventName="Summer Series"
        eventHref="/public/events/summer"
        siblings={siblings}
        currentId="b"
        currentBase="/tournaments/b"
      />,
    );
    expect(hrefs(html)).toEqual([
      "/public/events/summer",
      "/tournaments/a",
      "/tournaments/b/teams",
    ]);
  });

  it("hides the pills for a single-tournament event but keeps the event link", () => {
    const html = renderToStaticMarkup(
      <EventSiblingStrip
        eventName="Solo"
        eventHref="/public/events/solo"
        siblings={[siblings[0]]}
        currentId="a"
        currentBase="/tournaments/a"
      />,
    );
    expect(html).toContain('data-testid="event-breadcrumb"');
    expect(html).not.toContain("<nav");
    expect(hrefs(html)).toEqual(["/public/events/solo"]);
  });

  // RTL mirroring of the back chevron is checked with computed styles in
  // e2e/tests/ui/event-hub.spec.ts ("RTL") — a class-string check here
  // could not tell whether the CSS actually applies.
});

describe("DashboardEventStrip", () => {
  const event = {
    id: "ev1",
    name: "Summer Series",
    publicSlug: "summer",
    createdById: "owner",
    tournaments: [
      { id: "a", name: "A Open", publicSlug: "a", type: "SWISS", registrationOpen: false, checkInEnabled: false, onlinePlay: false },
      { id: "b", name: "B Team", publicSlug: "b", type: "SWISS_TEAM", registrationOpen: false, checkInEnabled: false, onlinePlay: false },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/tournaments/a/activity";
    mockLoadEventSiblings.mockResolvedValue(event);
  });

  async function render() {
    const el = await DashboardEventStrip({ eventId: "ev1", tournamentId: "a" });
    return el ? renderToStaticMarkup(el) : "";
  }

  it("event owner gets the event editor link", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner", role: "ARBITER" } });
    mockGetTournamentAccess.mockResolvedValue({ readOnly: false, canAccessConfig: true });
    const html = await render();
    expect(hrefs(html)[0]).toBe("/events/ev1/edit");
    expect(html).toContain('title="event.edit"');
    expect(mockLoadEventSiblings).toHaveBeenCalledWith("ev1", "dashboard");
  });

  it("admins get the event editor link too", async () => {
    mockAuth.mockResolvedValue({ user: { id: "adm", role: "ADMIN" } });
    mockGetTournamentAccess.mockResolvedValue({ readOnly: false, canAccessConfig: true });
    expect(hrefs(await render())[0]).toBe("/events/ev1/edit");
  });

  it("a foreign arbiter gets the public event hub link", async () => {
    mockAuth.mockResolvedValue({ user: { id: "other", role: "ARBITER" } });
    mockGetTournamentAccess.mockResolvedValue({ readOnly: true, canAccessConfig: false });
    const html = await render();
    expect(hrefs(html)[0]).toBe("/public/events/summer");
    expect(html).toContain('title="publicNav.eventBreadcrumb"');
  });

  it("a non-manage role never gets the editor link, even as the event's creator", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner", role: "PLAYER" } });
    mockGetTournamentAccess.mockResolvedValue(null);
    expect(hrefs(await render())[0]).toBe("/public/events/summer");
  });

  it("resolves tab paths with the viewer's access on EACH sibling", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner", role: "ARBITER" } });
    // Owner of A, read-only on B: /activity is kept on A, dropped on B.
    mockGetTournamentAccess.mockImplementation(async (id: string) =>
      id === "a"
        ? { readOnly: false, canAccessConfig: true }
        : { readOnly: true, canAccessConfig: false },
    );
    const html = await render();
    expect(hrefs(html)).toEqual([
      "/events/ev1/edit",
      "/tournaments/a/activity",
      "/tournaments/b",
    ]);
    expect(mockGetTournamentAccess).toHaveBeenCalledWith("a");
    expect(mockGetTournamentAccess).toHaveBeenCalledWith("b");
  });

  it("renders nothing when the event is gone", async () => {
    mockLoadEventSiblings.mockResolvedValue(null);
    mockAuth.mockResolvedValue({ user: { id: "owner", role: "ARBITER" } });
    expect(await DashboardEventStrip({ eventId: "ev1", tournamentId: "a" })).toBeNull();
  });
});
