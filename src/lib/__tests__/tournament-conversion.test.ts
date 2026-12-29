import { describe, it, expect } from "vitest";
import {
  allowedConversionTargets,
  defaultConversionTarget,
  planTypeConversion,
  type ConversionContext,
} from "@/lib/tournament-conversion";
import {
  tournamentDefaults,
  tournamentFormSchema,
  type TournamentFormValues,
} from "@/lib/validations/tournament";

/**
 * Type conversion before round 1 (docs/plans/convert-type-stage-sync.md,
 * Part B): any type may convert into any other type of its own family
 * (individual: SWISS, ROUND_ROBIN, WAM, KNOCKOUT; team: SWISS_TEAM, RR_TEAM,
 * KNOCKOUT_TEAM). The plan resets the source system's own settings and seeds
 * the target system's creation defaults, so the converted tournament is
 * pairable and still passes the settings form.
 */

const INDIVIDUAL = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const;
const TEAM = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const ALL_SEVEN = [...INDIVIDUAL, ...TEAM];
type Type = (typeof ALL_SEVEN)[number];

const ctx: ConversionContext = { activePlayerCount: 6, fideMode: "NONE" };

function allowedPairs(): Array<[Type, Type]> {
  const pairs: Array<[Type, Type]> = [];
  for (const family of [INDIVIDUAL, TEAM] as const) {
    for (const from of family) {
      for (const to of family) {
        if (from !== to) pairs.push([from, to]);
      }
    }
  }
  return pairs;
}

function plan(from: Type, to: Type, c: ConversionContext = ctx) {
  const result = planTypeConversion(from, to, c);
  if (!result.ok) throw new Error(`expected ${from} -> ${to} to be allowed, got ${result.reason}`);
  return result.data;
}

describe("allowedConversionTargets", () => {
  it.each([
    ["SWISS", ["ROUND_ROBIN", "WAM", "KNOCKOUT"]],
    ["ROUND_ROBIN", ["SWISS", "WAM", "KNOCKOUT"]],
    ["WAM", ["SWISS", "ROUND_ROBIN", "KNOCKOUT"]],
    ["KNOCKOUT", ["SWISS", "ROUND_ROBIN", "WAM"]],
    ["SWISS_TEAM", ["RR_TEAM", "KNOCKOUT_TEAM"]],
    ["RR_TEAM", ["SWISS_TEAM", "KNOCKOUT_TEAM"]],
    ["KNOCKOUT_TEAM", ["SWISS_TEAM", "RR_TEAM"]],
  ] as const)("%s -> %j", (type, expected) => {
    expect(allowedConversionTargets(type)).toEqual(expected);
  });

  it("returns nothing for an unknown type", () => {
    expect(allowedConversionTargets("SCHEVENINGEN")).toEqual([]);
  });
});

describe("defaultConversionTarget (legacy toggle without targetType)", () => {
  it("keeps the historical Swiss <-> round-robin flips", () => {
    expect(defaultConversionTarget("SWISS")).toBe("ROUND_ROBIN");
    expect(defaultConversionTarget("ROUND_ROBIN")).toBe("SWISS");
    expect(defaultConversionTarget("SWISS_TEAM")).toBe("RR_TEAM");
    expect(defaultConversionTarget("RR_TEAM")).toBe("SWISS_TEAM");
  });

  it("has no implicit target for WAM and the knockout types", () => {
    expect(defaultConversionTarget("WAM")).toBeNull();
    expect(defaultConversionTarget("KNOCKOUT")).toBeNull();
    expect(defaultConversionTarget("KNOCKOUT_TEAM")).toBeNull();
  });
});

describe("planTypeConversion — refusals", () => {
  it.each(ALL_SEVEN)("%s -> itself is refused as SAME_TYPE", (type) => {
    expect(planTypeConversion(type, type, ctx)).toEqual({
      ok: false,
      reason: "SAME_TYPE",
    });
  });

  it.each(
    INDIVIDUAL.flatMap((i) => TEAM.flatMap((t) => [[i, t], [t, i]] as Array<[Type, Type]>)),
  )("%s -> %s crosses the individual/team boundary and is refused", (from, to) => {
    expect(planTypeConversion(from, to, ctx)).toEqual({
      ok: false,
      reason: "CROSS_FAMILY",
    });
  });

  // Final review, finding 10: no bare refusal. FIDE mode is Swiss-only and
  // cannot be switched off, so leaving Swiss asks for the break-glass
  // (CONVERT_FIDE_MODE, class i, ack FIDE_MODE_LOCKED): accepting revokes it.
  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT"] as const)(
    "SWISS in active FIDE mode -> %s asks for the FIDE break-glass (CONVERT_FIDE_MODE)",
    (to) => {
      const plan = planTypeConversion("SWISS", to, { ...ctx, fideMode: "ACTIVE" });
      expect(plan).toMatchObject({ ok: true, mode: "in-place", data: { type: to } });
      if (!plan.ok) throw new Error("expected a plan");
      expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_FIDE_MODE"]);
    },
  );

  it("a stage plan before round 1 asks to replace it (CONVERT_REPLACES_STAGE_PLAN)", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", { ...ctx, stageCount: 3 });
    expect(plan).toMatchObject({ ok: true, mode: "in-place", data: { type: "ROUND_ROBIN" } });
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.blocks).toEqual([
      expect.objectContaining({ code: "CONVERT_REPLACES_STAGE_PLAN", params: { count: 3 } }),
    ]);
  });

  it("a revoked FIDE mode does not block the conversion", () => {
    expect(planTypeConversion("SWISS", "KNOCKOUT", { ...ctx, fideMode: "REVOKED" }).ok).toBe(true);
  });
});

describe("planTypeConversion — the four historical branches are unchanged", () => {
  it("SWISS -> ROUND_ROBIN: rounds = active players - 1, Swiss-only options reset", () => {
    expect(plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 9, fideMode: "NONE" })).toEqual({
      type: "ROUND_ROBIN",
      rounds: 8,
      accelerationType: "NONE",
      initialColor: "AUTO",
      clubProtection: false,
      clubProtectionUntilRound: null,
      clubProtectionMinScore: null,
    });
  });

  it("SWISS -> ROUND_ROBIN with fewer than two active players plans one round", () => {
    expect(plan("SWISS", "ROUND_ROBIN", { activePlayerCount: 0, fideMode: "NONE" }).rounds).toBe(1);
  });

  it("ROUND_ROBIN -> SWISS: round-robin options reset, rounds untouched", () => {
    expect(plan("ROUND_ROBIN", "SWISS")).toEqual({
      type: "SWISS",
      rrSortOrder: "rank",
      rrMode: "standard",
      rrHostPlayerId: null,
    });
  });

  it("SWISS_TEAM -> RR_TEAM: Swiss-only options reset, rounds untouched, the standard round robin", () => {
    expect(plan("SWISS_TEAM", "RR_TEAM")).toEqual({
      type: "RR_TEAM",
      accelerationType: "NONE",
      initialColor: "AUTO",
      clubProtection: false,
      clubProtectionUntilRound: null,
      clubProtectionMinScore: null,
      // A team round robin has no Scheveningen / simultaneous mode
      // (altbach-day FINDING-18): the Swiss tournament's hidden rrMode does
      // not carry over.
      rrMode: "standard",
    });
  });

  it("RR_TEAM -> SWISS_TEAM: round-robin options reset", () => {
    expect(plan("RR_TEAM", "SWISS_TEAM")).toEqual({
      type: "SWISS_TEAM",
      rrSortOrder: "rank",
      rrMode: "standard",
      rrHostPlayerId: null,
    });
  });
});

/** The knockout settings every wizard-created tournament carries. */
const KO_CREATION_DEFAULTS = {
  koBracketFormat: tournamentDefaults.koBracketFormat,
  koGrandFinalMode: tournamentDefaults.koGrandFinalMode,
  koGamesPerMatch: tournamentDefaults.koGamesPerMatch,
  koSeedingMethod: tournamentDefaults.koSeedingMethod,
  koThirdPlaceMatch: tournamentDefaults.koThirdPlaceMatch,
  koTiebreakPolicy: tournamentDefaults.koTiebreakPolicy,
  koTiebreakRapidTime: tournamentDefaults.koTiebreakRapidTime,
  koTiebreakBlitzTime: tournamentDefaults.koTiebreakBlitzTime,
  koTiebreakArmageddonWhiteTime: tournamentDefaults.koTiebreakArmageddonWhiteTime,
  koTiebreakArmageddonBlackTime: tournamentDefaults.koTiebreakArmageddonBlackTime,
  koTotalRounds: null,
};

describe("planTypeConversion — knockout targets", () => {
  it.each(["SWISS", "ROUND_ROBIN", "WAM"] as const)(
    "%s -> KNOCKOUT seeds the wizard's knockout defaults",
    (from) => {
      expect(plan(from, "KNOCKOUT")).toMatchObject({
        type: "KNOCKOUT",
        ...KO_CREATION_DEFAULTS,
      });
    },
  );

  it("the wizard defaults are single elimination, rating seeding, one game per match", () => {
    expect(plan("SWISS", "KNOCKOUT")).toMatchObject({
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 1,
    });
  });

  it.each(["SWISS_TEAM", "RR_TEAM"] as const)(
    "%s -> KNOCKOUT_TEAM is single elimination (team KO has no double elimination)",
    (from) => {
      expect(plan(from, "KNOCKOUT_TEAM")).toMatchObject({
        type: "KNOCKOUT_TEAM",
        ...KO_CREATION_DEFAULTS,
        koBracketFormat: "SINGLE_ELIMINATION",
      });
    },
  );

  it("SWISS -> KNOCKOUT also resets the Swiss-only options", () => {
    expect(plan("SWISS", "KNOCKOUT")).toMatchObject({
      accelerationType: "NONE",
      initialColor: "AUTO",
      clubProtection: false,
      clubProtectionUntilRound: null,
      clubProtectionMinScore: null,
    });
  });

  it("does not touch the planned rounds (a bracket derives its length at round 1)", () => {
    expect(plan("SWISS", "KNOCKOUT")).not.toHaveProperty("rounds");
    expect(plan("SWISS_TEAM", "KNOCKOUT_TEAM")).not.toHaveProperty("rounds");
  });

  it("keeps the team board count", () => {
    expect(plan("SWISS_TEAM", "KNOCKOUT_TEAM")).not.toHaveProperty("boardCount");
  });
});

describe("planTypeConversion — leaving a knockout", () => {
  it.each([
    ["KNOCKOUT", "SWISS"],
    ["KNOCKOUT", "ROUND_ROBIN"],
    ["KNOCKOUT", "WAM"],
    ["KNOCKOUT_TEAM", "SWISS_TEAM"],
    ["KNOCKOUT_TEAM", "RR_TEAM"],
  ] as const)("%s -> %s resets the bracket settings to the creation defaults", (from, to) => {
    expect(plan(from, to)).toMatchObject(KO_CREATION_DEFAULTS);
  });

  it("KNOCKOUT -> ROUND_ROBIN plans active players - 1 rounds", () => {
    expect(plan("KNOCKOUT", "ROUND_ROBIN", { activePlayerCount: 8, fideMode: "NONE" }).rounds).toBe(7);
  });
});

describe("planTypeConversion — WAM", () => {
  const WAM_RESET = {
    boardCount: 1,
    wamKoEnabled: false,
    wamKoGamesPerMatch: 1,
    wamKoQualifyCount: null,
    wamKoSeedingMethod: "BY_GROUP_RANK",
    wamKoBracketMode: "BYES_TOP_SEEDS",
  };

  it.each(["SWISS", "ROUND_ROBIN", "KNOCKOUT"] as const)(
    "%s -> WAM sets the creation group size (boardCount 1 = the default the group dialog falls back from)",
    (from) => {
      expect(plan(from, "WAM")).toMatchObject({ type: "WAM", boardCount: 1 });
    },
  );

  it("SWISS -> WAM keeps the planned rounds (the group draw sets them at round 1)", () => {
    expect(plan("SWISS", "WAM")).not.toHaveProperty("rounds");
  });

  it.each(["SWISS", "ROUND_ROBIN", "KNOCKOUT"] as const)(
    "WAM -> %s clears the WAM group size and the WAM final-stage settings",
    (to) => {
      expect(plan("WAM", to)).toMatchObject(WAM_RESET);
    },
  );

  it("WAM -> ROUND_ROBIN plans active players - 1 rounds", () => {
    expect(plan("WAM", "ROUND_ROBIN", { activePlayerCount: 5, fideMode: "NONE" }).rounds).toBe(4);
  });

  it("ROUND_ROBIN -> WAM resets the round-robin options", () => {
    expect(plan("ROUND_ROBIN", "WAM")).toMatchObject({
      rrSortOrder: "rank",
      rrMode: "standard",
      rrHostPlayerId: null,
    });
  });
});

/**
 * PENDING placeholder rounds (a Swiss bye request, a TRF import, a restored
 * backup) are reused only by the Swiss generators; every other system creates
 * its own round 1 and would collide on (tournamentId, roundNumber).
 */
describe("planTypeConversion — PENDING placeholder rounds", () => {
  it.each(allowedPairs())("%s -> %s", (from, to) => {
    const result = planTypeConversion(from, to, ctx);
    if (!result.ok) throw new Error(result.reason);
    expect(result.discardPendingRounds).toBe(to !== "SWISS" && to !== "SWISS_TEAM");
  });
});

/**
 * Settings-form round trip: what the edit page loads after the conversion must
 * still pass `tournamentFormSchema` (incl. its superRefine). Two creation
 * shapes per source type: the wizard (sends every default) and a minimal API
 * client (knockout columns left NULL unless the type needs them).
 */
describe("planTypeConversion — the converted tournament passes the settings form", () => {
  const NULLABLE_FORM_FIELDS = [
    "koBracketFormat",
    "koGrandFinalMode",
    "koSeedingMethod",
    "rrHostPlayerId",
  ] as const;

  function createdAs(type: Type, shape: "wizard" | "minimal"): Record<string, unknown> {
    const isTeam = (TEAM as readonly string[]).includes(type);
    const isKo = type === "KNOCKOUT" || type === "KNOCKOUT_TEAM";
    const base: Record<string, unknown> =
      shape === "wizard"
        ? { ...tournamentDefaults }
        : {
            ...tournamentDefaults,
            koBracketFormat: null,
            koGrandFinalMode: null,
            koSeedingMethod: null,
          };
    return {
      ...base,
      name: "Converted",
      type,
      boardCount: isTeam ? 4 : 1,
      rrHostPlayerId: null,
      ...(isKo ? { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" } : {}),
    };
  }

  /** Mirror of the edit page's DB-row -> form-values mapping for NULLs. */
  function asFormValues(row: Record<string, unknown>): TournamentFormValues {
    const values = { ...row };
    for (const field of NULLABLE_FORM_FIELDS) {
      if (values[field] == null) values[field] = undefined;
    }
    delete values.koTotalRounds;
    for (const key of Object.keys(values)) {
      if (key.startsWith("wamKo")) delete values[key];
    }
    return values as TournamentFormValues;
  }

  for (const shape of ["wizard", "minimal"] as const) {
    it.each(allowedPairs())(`${shape}: %s -> %s`, (from, to) => {
      const after = { ...createdAs(from, shape), ...plan(from, to) };
      const parsed = tournamentFormSchema.safeParse(asFormValues(after));
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
      expect(after.type).toBe(to);
    });
  }
});
