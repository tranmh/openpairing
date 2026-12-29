import { describe, it, expect } from "vitest";
import {
  playerPatchSchema,
  seedingSchema,
  bulkActiveSchema,
  bulkPlayersSchema,
} from "../player";
import { teamSortSchema } from "../team";
import { resolveTiedMatchSchema } from "../pairing";
import { manualCheckInSchema, checkInScanSchema } from "../check-in";
import {
  standingsQuerySchema,
  trfExportQuerySchema,
  opponentHistoryQuerySchema,
} from "../standings-query";
import { adminUserCreateSchema, adminUserPatchSchema } from "../admin-user";
import { fideSyncJobSchema, percentileBackfillSchema } from "../admin-jobs";
import { wamGroupsCreateSchema } from "../wam";
import { disputeResolutionSchema, disputeListQuerySchema } from "../dispute";
import {
  tournamentListQuerySchema,
  TOURNAMENTS_PAGE_SIZE,
  TOURNAMENTS_PAGE_SIZE_MAX,
} from "../tournament-list-query";

/**
 * Pins for the schemas lifted out of route files (docs/plans/mcp-full-surface.md
 * §B10) so the REST routes and the MCP tools validate with the same object.
 */

describe("playerPatchSchema", () => {
  it("accepts each field alone, null unassigns group/subgroup", () => {
    expect(playerPatchSchema.parse({ active: false })).toEqual({ active: false });
    expect(playerPatchSchema.parse({ group: null })).toEqual({ group: null });
    expect(playerPatchSchema.parse({ subgroupId: "sg1" })).toEqual({ subgroupId: "sg1" });
  });

  it("strips unknown keys", () => {
    expect(playerPatchSchema.parse({ active: true, name: "x" })).toEqual({ active: true });
  });

  it("rejects wrong types", () => {
    expect(playerPatchSchema.safeParse({ active: "yes" }).success).toBe(false);
    expect(playerPatchSchema.safeParse({ group: 5 }).success).toBe(false);
    expect(playerPatchSchema.safeParse({ subgroupId: 5 }).success).toBe(false);
  });
});

describe("wamGroupsCreateSchema", () => {
  it.each(["SEQUENTIAL", "SERPENTINE", "RANDOM"])("accepts %s", (method) => {
    expect(wamGroupsCreateSchema.parse({ method })).toEqual({ method });
  });

  it("rejects unknown / missing method", () => {
    expect(wamGroupsCreateSchema.safeParse({ method: "SNAKE" }).success).toBe(false);
    expect(wamGroupsCreateSchema.safeParse({}).success).toBe(false);
    expect(wamGroupsCreateSchema.safeParse(null).success).toBe(false);
  });
});

describe("tournamentListQuerySchema", () => {
  it("defaults scope=mine, page=1, pageSize=TOURNAMENTS_PAGE_SIZE", () => {
    expect(tournamentListQuerySchema.parse({})).toEqual({
      scope: "mine",
      page: 1,
      pageSize: TOURNAMENTS_PAGE_SIZE,
    });
  });

  it("coerces numeric strings and trims q", () => {
    expect(
      tournamentListQuerySchema.parse({ scope: "all", page: "2", pageSize: "10", q: " Open " }),
    ).toEqual({ scope: "all", page: 2, pageSize: 10, q: "Open" });
  });

  it("caps pageSize", () => {
    expect(
      tournamentListQuerySchema.safeParse({ pageSize: String(TOURNAMENTS_PAGE_SIZE_MAX + 1) })
        .success,
    ).toBe(false);
  });
});

describe("lifted schemas keep their original semantics", () => {
  it("seeding needs ≥2 ids", () => {
    expect(seedingSchema.safeParse({ playerIds: ["a"] }).success).toBe(false);
    expect(seedingSchema.safeParse({ playerIds: ["a", "b"] }).success).toBe(true);
  });

  it("bulk-active needs a boolean", () => {
    expect(bulkActiveSchema.safeParse({ active: "true" }).success).toBe(false);
    expect(bulkActiveSchema.safeParse({ active: true }).success).toBe(true);
  });

  it("bulk players needs ≥1 player", () => {
    expect(bulkPlayersSchema.safeParse({ players: [] }).success).toBe(false);
  });

  it("team sort modes", () => {
    expect(teamSortSchema.safeParse({ mode: "manual", order: ["t1"] }).success).toBe(true);
    expect(teamSortSchema.safeParse({ mode: "elo" }).success).toBe(false);
  });

  it("resolve tied match needs positive int slot", () => {
    expect(resolveTiedMatchSchema.safeParse({ slotNumber: 0, winnerId: "p" }).success).toBe(false);
    expect(resolveTiedMatchSchema.safeParse({ slotNumber: 1, winnerId: "p" }).success).toBe(true);
  });

  it("check-in bodies", () => {
    expect(manualCheckInSchema.safeParse({ playerId: "" }).success).toBe(false);
    expect(checkInScanSchema.parse({ playerId: "p" })).toEqual({ playerId: "p" });
  });

  it("standings query transforms round, rejects round=0 and unknown view", () => {
    expect(standingsQuerySchema.parse({ round: "3" })).toEqual({ round: 3 });
    expect(standingsQuerySchema.safeParse({ round: "0" }).success).toBe(false);
    expect(standingsQuerySchema.safeParse({ view: "live" }).success).toBe(false);
    expect(trfExportQuerySchema.parse({ stageId: " s1 " })).toEqual({ stageId: "s1" });
    expect(opponentHistoryQuerySchema.parse({ excludeRound: "2" })).toEqual({ excludeRound: 2 });
  });

  it("admin user create / patch", () => {
    expect(
      adminUserCreateSchema.safeParse({ email: "a@b.de", name: "A", role: "ARBITER" }).success,
    ).toBe(true);
    expect(adminUserCreateSchema.safeParse({ email: "nope", name: "A", role: "ARBITER" }).success).toBe(false);
    expect(adminUserPatchSchema.safeParse({ role: "ROOT" }).success).toBe(false);
    expect(adminUserPatchSchema.parse({})).toEqual({});
  });

  it("admin jobs", () => {
    expect(fideSyncJobSchema.safeParse({ type: "FIDE_RAPID" }).success).toBe(true);
    expect(fideSyncJobSchema.safeParse({ type: "DWZ" }).success).toBe(false);
    const parsed = percentileBackfillSchema.parse({ until: "2018-01-01T00:00:00Z" });
    expect(parsed.until).toBeInstanceOf(Date);
  });

  it("dispute resolution + list query", () => {
    expect(
      disputeResolutionSchema.safeParse({ status: "RESOLVED", resolution: "ok", finalResult: "DRAW" })
        .success,
    ).toBe(true);
    expect(
      disputeResolutionSchema.safeParse({
        status: "RESOLVED",
        resolution: "ok",
        finalResult: "DRAW_FORFEIT",
      }).success,
    ).toBe(true);
    expect(disputeResolutionSchema.safeParse({ status: "PENDING", resolution: "ok" }).success).toBe(
      false,
    );
    expect(disputeListQuerySchema.parse({})).toEqual({});
    expect(disputeListQuerySchema.safeParse({ status: "OPEN" }).success).toBe(false);
  });
});
