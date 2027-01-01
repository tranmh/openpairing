/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockEventFindUnique = vi.fn();
const mockRoundFindMany = vi.fn();
const mockImageGroupBy = vi.fn();
const mockStageFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    event: { findUnique: (...a: unknown[]) => mockEventFindUnique(...a) },
    round: { findMany: (...a: unknown[]) => mockRoundFindMany(...a) },
    tournamentImage: { groupBy: (...a: unknown[]) => mockImageGroupBy(...a) },
    stage: { findMany: (...a: unknown[]) => mockStageFindMany(...a) },
  },
}));

import {
  dashboardSiblingPaths,
  loadEventSiblings,
  loadPublicSiblingFlags,
  publicSiblingPaths,
  siblingBase,
} from "../siblings";

beforeEach(() => {
  vi.clearAllMocks();
  mockRoundFindMany.mockResolvedValue([]);
  mockImageGroupBy.mockResolvedValue([]);
  mockStageFindMany.mockResolvedValue([]);
});

const row = {
  id: "ev1",
  name: "Summer Series",
  publicSlug: "summer-series",
  createdById: "u1",
  tournaments: [
    {
      id: "t1",
      name: "A Open",
      publicSlug: "a-open",
      type: "SWISS",
      registrationOpen: false,
      checkInEnabled: false,
      onlinePlay: false,
    },
  ],
};

describe("loadEventSiblings", () => {
  it("returns the event with its tournaments ordered by name", async () => {
    mockEventFindUnique.mockResolvedValue(row);
    const result = await loadEventSiblings("ev1", "dashboard");
    expect(result).toEqual(row);
    const arg = mockEventFindUnique.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "ev1" });
    expect(arg.select.tournaments.orderBy).toEqual({ name: "asc" });
    expect(arg.select.tournaments.select).toEqual({
      id: true,
      name: true,
      publicSlug: true,
      type: true,
      registrationOpen: true,
      checkInEnabled: true,
      onlinePlay: true,
    });
    expect(arg.select.createdById).toBe(true);
  });

  it("dashboard scope keeps every sibling (no visibility filter)", async () => {
    mockEventFindUnique.mockResolvedValue(row);
    await loadEventSiblings("ev1", "dashboard");
    expect(mockEventFindUnique.mock.calls[0][0].select.tournaments.where).toEqual({ followUpOf: { is: null } });
  });

  it("public scope keeps only PUBLISHED siblings (a DRAFT one 404s publicly)", async () => {
    mockEventFindUnique.mockResolvedValue(row);
    await loadEventSiblings("ev1", "public");
    expect(mockEventFindUnique.mock.calls[0][0].select.tournaments.where).toEqual({
      visibility: "PUBLISHED",
      isTestCopy: false,
      followUpOf: { is: null },
    });
  });

  it("returns null for a missing event", async () => {
    mockEventFindUnique.mockResolvedValue(null);
    expect(await loadEventSiblings("gone", "public")).toBeNull();
  });
});

describe("siblingBase", () => {
  it("dashboard uses the id", () => {
    expect(siblingBase("dashboard", { id: "t1", publicSlug: "a" })).toBe("/tournaments/t1");
  });
  it("public prefers the slug and falls back to the id", () => {
    expect(siblingBase("public", { id: "t1", publicSlug: "a" })).toBe("/public/tournaments/a");
    expect(siblingBase("public", { id: "t1", publicSlug: null })).toBe("/public/tournaments/t1");
  });
});

describe("dashboardSiblingPaths", () => {
  const swiss = { type: "SWISS", registrationOpen: true, checkInEnabled: true, onlinePlay: false };

  it("owner gets the full tab set", () => {
    const paths = dashboardSiblingPaths(swiss, { readOnly: false, canAccessConfig: true });
    expect(paths).toEqual(
      expect.arrayContaining(["", "/pairings", "/registrations", "/check-in", "/activity", "/media", "/backups", "/edit"]),
    );
    expect(paths).not.toContain("/teams");
  });

  it("read-only viewer loses the operational tabs but keeps settings", () => {
    const paths = dashboardSiblingPaths(swiss, { readOnly: true, canAccessConfig: false });
    for (const hidden of ["/registrations", "/check-in", "/activity", "/media", "/backups"]) {
      expect(paths).not.toContain(hidden);
    }
    expect(paths).toContain("/pairings");
    expect(paths).toContain("/edit");
  });

  it("lists /online only while online play is on, read-only viewers included", () => {
    expect(dashboardSiblingPaths(swiss, { readOnly: false, canAccessConfig: true })).not.toContain("/online");
    const online = { ...swiss, onlinePlay: true };
    expect(dashboardSiblingPaths(online, { readOnly: false, canAccessConfig: true })).toContain("/online");
    expect(dashboardSiblingPaths(online, { readOnly: true, canAccessConfig: false })).toContain("/online");
  });

  it("no access resolves like read-only", () => {
    expect(dashboardSiblingPaths(swiss, null)).toEqual(
      dashboardSiblingPaths(swiss, { readOnly: true, canAccessConfig: false }),
    );
  });

  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s has /teams", (type) => {
    expect(
      dashboardSiblingPaths(
        { type, registrationOpen: false, checkInEnabled: false, onlinePlay: false },
        { readOnly: false, canAccessConfig: true },
      ),
    ).toContain("/teams");
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])("%s has no /teams", (type) => {
    expect(
      dashboardSiblingPaths(
        { type, registrationOpen: false, checkInEnabled: false, onlinePlay: false },
        { readOnly: false, canAccessConfig: true },
      ),
    ).not.toContain("/teams");
  });
});

describe("loadPublicSiblingFlags + publicSiblingPaths", () => {
  it("skips the queries for an empty list", async () => {
    const flags = await loadPublicSiblingFlags([]);
    expect(flags.size).toBe(0);
    expect(mockRoundFindMany).not.toHaveBeenCalled();
    expect(mockImageGroupBy).not.toHaveBeenCalled();
    expect(mockStageFindMany).not.toHaveBeenCalled();
  });

  it("marks games / photos per sibling from two grouped queries", async () => {
    mockRoundFindMany.mockResolvedValue([{ tournamentId: "t2" }]);
    mockImageGroupBy.mockResolvedValue([{ tournamentId: "t1" }]);
    const flags = await loadPublicSiblingFlags(["t1", "t2", "t3"]);
    expect(flags.get("t1")).toEqual({ hasBroadcastGames: false, hasPhotos: true, hasKnockoutStage: false });
    expect(flags.get("t2")).toEqual({ hasBroadcastGames: true, hasPhotos: false, hasKnockoutStage: false });
    expect(flags.get("t3")).toEqual({ hasBroadcastGames: false, hasPhotos: false, hasKnockoutStage: false });

    const roundArg = mockRoundFindMany.mock.calls[0][0];
    expect(roundArg.where.tournamentId).toEqual({ in: ["t1", "t2", "t3"] });
    expect(roundArg.distinct).toEqual(["tournamentId"]);
    const imgArg = mockImageGroupBy.mock.calls[0][0];
    expect(imgArg.where).toMatchObject({ kind: "GALLERY", status: "APPROVED" });
  });

  it("only offers /games, /photos, /register where the sibling shows them", () => {
    const sib = { type: "SWISS", registrationOpen: false };
    expect(publicSiblingPaths(sib, undefined)).not.toEqual(
      expect.arrayContaining(["/games"]),
    );
    const paths = publicSiblingPaths(
      { type: "SWISS", registrationOpen: true },
      { hasBroadcastGames: true, hasPhotos: true, hasKnockoutStage: false },
    );
    expect(paths).toEqual(expect.arrayContaining(["/games", "/photos", "/register"]));
  });

  it("KO siblings expose /bracket, not /crosstable", () => {
    const paths = publicSiblingPaths({ type: "KNOCKOUT_TEAM", registrationOpen: false }, undefined);
    expect(paths).toContain("/bracket");
    expect(paths).not.toContain("/crosstable");
  });

  // Phase 3 (docs/plans/arbiter-flexibility.md): a sibling converted to knockout
  // keeps its type but has a knockout stage — its pill may keep /bracket.
  it("marks a sibling with a knockout stage from one grouped stage query", async () => {
    mockStageFindMany.mockResolvedValue([{ tournamentId: "t2" }]);
    const flags = await loadPublicSiblingFlags(["t1", "t2"]);
    expect(flags.get("t1")?.hasKnockoutStage).toBe(false);
    expect(flags.get("t2")?.hasKnockoutStage).toBe(true);
    const stageArg = mockStageFindMany.mock.calls[0][0];
    expect(stageArg.where.tournamentId).toEqual({ in: ["t1", "t2"] });
    expect(stageArg.where.pairingSystem).toEqual({ in: ["KNOCKOUT", "KNOCKOUT_TEAM"] });
    expect(stageArg.distinct).toEqual(["tournamentId"]);

    const paths = publicSiblingPaths({ type: "SWISS", registrationOpen: false }, flags.get("t2"));
    expect(paths).toContain("/bracket");
    expect(paths).toContain("/crosstable");
  });
});
