import { describe, it, expect } from "vitest";
import type {
  TournamentType,
  TournamentStatus,
  StagePairingSystem,
  StageStatus,
} from "@/generated/prisma/client";
import {
  STAGE_SYSTEM_BY_TOURNAMENT_TYPE,
  STAGE_STATUS_BY_TOURNAMENT_STATUS,
  stageSystemForTournamentType,
  stageStatusForTournamentStatus,
} from "../mapping";

// These maps are the TS mirror of the backfill CASE expressions in
// prisma/migrations/*_add_stage_pipeline/migration.sql. If they ever disagree,
// the "every tournament has exactly one stage whose system == tournament.type"
// invariant breaks — hence the exhaustiveness assertions below.

const ALL_TOURNAMENT_TYPES: TournamentType[] = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
];

const ALL_TOURNAMENT_STATUSES: TournamentStatus[] = [
  "SETUP",
  "IN_PROGRESS",
  "COMPLETED",
];

describe("STAGE_SYSTEM_BY_TOURNAMENT_TYPE", () => {
  it("covers all seven tournament types", () => {
    expect(Object.keys(STAGE_SYSTEM_BY_TOURNAMENT_TYPE).sort()).toEqual(
      [...ALL_TOURNAMENT_TYPES].sort(),
    );
  });

  it("maps every type 1:1 onto the same-named stage system", () => {
    for (const type of ALL_TOURNAMENT_TYPES) {
      expect(STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type]).toBe(
        type as unknown as StagePairingSystem,
      );
      expect(stageSystemForTournamentType(type)).toBe(
        STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type],
      );
    }
  });

  it("includes WAM so the backfill invariant holds for WAM tournaments", () => {
    // WAM is deliberately not offered by the v1 stage builder, but a WAM
    // tournament still needs a stage or "every tournament has >= 1 stage"
    // would be false right after the migration.
    expect(STAGE_SYSTEM_BY_TOURNAMENT_TYPE.WAM).toBe("WAM");
  });

  it("has no stage system for PLACEMENT_BRACKET (stage-only system)", () => {
    expect(
      Object.values(STAGE_SYSTEM_BY_TOURNAMENT_TYPE) as string[],
    ).not.toContain("PLACEMENT_BRACKET");
  });

  it("throws on an unknown tournament type", () => {
    expect(() =>
      stageSystemForTournamentType("SCHEVENINGEN" as TournamentType),
    ).toThrow(/unknown tournament type/i);
  });
});

describe("STAGE_STATUS_BY_TOURNAMENT_STATUS", () => {
  it("covers all tournament statuses", () => {
    expect(Object.keys(STAGE_STATUS_BY_TOURNAMENT_STATUS).sort()).toEqual(
      [...ALL_TOURNAMENT_STATUSES].sort(),
    );
  });

  it("maps SETUP -> PENDING, IN_PROGRESS -> ACTIVE, COMPLETED -> COMPLETED", () => {
    const expected: Record<TournamentStatus, StageStatus> = {
      SETUP: "PENDING",
      IN_PROGRESS: "ACTIVE",
      COMPLETED: "COMPLETED",
    };
    for (const status of ALL_TOURNAMENT_STATUSES) {
      expect(STAGE_STATUS_BY_TOURNAMENT_STATUS[status]).toBe(expected[status]);
      expect(stageStatusForTournamentStatus(status)).toBe(expected[status]);
    }
  });

  it("throws on an unknown tournament status", () => {
    expect(() =>
      stageStatusForTournamentStatus("ABANDONED" as TournamentStatus),
    ).toThrow(/unknown tournament status/i);
  });
});


describe("defaultStageName (localized)", () => {
  it("German: the backfill's \"Hauptrunde\"; English: a real English name", async () => {
    const { defaultStageName } = await import("../mapping");
    const { bundleTranslator } = await import("@/test/bundle-translator");
    const de = (await import("../../../../messages/de.json")).default;
    const en = (await import("../../../../messages/en.json")).default;
    expect(defaultStageName(bundleTranslator(de as Record<string, unknown>, "stages"))).toBe("Hauptrunde");
    expect(defaultStageName(bundleTranslator(en as Record<string, unknown>, "stages"))).toBe("Main stage");
  });
});
