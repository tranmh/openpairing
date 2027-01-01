import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * TournamentHero without explicit `readOnly` / `canAccessConfig`: both come
 * from getTournamentAccess(id). When the lookup finds no access the hero
 * fails closed on both — read-only presentation, no config tabs — like the
 * dashboard pages (`access?.readOnly ?? true`). The layout redirects a
 * visitor without access before the hero renders, so this is the fallback
 * only.
 */

const db = vi.hoisted(() => ({
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
  tournament: { findUnique: vi.fn(async () => ({ chess960: false, heroImageUrl: null, eventId: null })) },
  tournamentImage: { findFirst: vi.fn(async () => null) },
}));
vi.mock("@/lib/db", () => ({ db }));
const getTournamentAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess }));
vi.mock("@/components/nav/tournament-nav", () => ({
  TournamentNav: ({ readOnly, canAccessConfig }: { readOnly?: boolean; canAccessConfig?: boolean }) => (
    <nav data-read-only={String(readOnly)} data-can-access-config={String(canAccessConfig)} />
  ),
}));
vi.mock("@/components/tournament/public-view-link", () => ({ PublicViewLink: () => null }));
vi.mock("@/components/event/dashboard-event-strip", () => ({ DashboardEventStrip: () => null }));

import { TournamentHero } from "../tournament-hero";

const render = async () =>
  renderToStaticMarkup(
    (await TournamentHero({ id: "t1", name: "Open", type: "SWISS", status: "IN_PROGRESS" })) as React.ReactElement,
  );

beforeEach(() => {
  getTournamentAccess.mockReset();
});

describe("TournamentHero access fallback", () => {
  it("fails closed without an access: read-only badge, read-only nav, no config tabs", async () => {
    getTournamentAccess.mockResolvedValue(null);
    const html = await render();
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
    expect(html).toContain("tournament.readOnlyBadge");
    expect(html).toContain('data-read-only="true"');
    expect(html).toContain('data-can-access-config="false"');
  });

  it("follows a writer's access: no badge, writable nav", async () => {
    getTournamentAccess.mockResolvedValue({ readOnly: false, canAccessConfig: true });
    const html = await render();
    expect(html).not.toContain("tournament.readOnlyBadge");
    expect(html).toContain('data-read-only="false"');
    expect(html).toContain('data-can-access-config="true"');
  });
});
