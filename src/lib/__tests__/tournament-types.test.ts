import { describe, it, expect } from "vitest";
import {
  TOURNAMENT_TYPES,
  STAGE_SYSTEMS,
  TEAM_TYPES,
  INDIVIDUAL_TYPES,
  KNOCKOUT_TYPES,
  SWISS_TYPES,
  ROUND_ROBIN_TYPES,
  STAGE_SYSTEM_BY_TOURNAMENT_TYPE,
  isTeamSystem,
  isIndividualSystem,
  isKnockoutSystem,
  isBracketSystem,
  isSwissSystem,
  isRoundRobinSystem,
  isSystem,
  isTournamentType,
  entrantKind,
  effectiveSystem,
  isTeamContext,
  assertNever,
  isTeamTournament,
  isKnockoutTournament,
  getStandingsCategory,
  type SystemInput,
} from "../tournament-types";
import { StagePairingSystem, TournamentType } from "@/generated/prisma/client";

const ALL_TYPES = Object.values(TournamentType);

// ─── Partition against the Prisma enums ───────────────────

describe("constants match the generated Prisma enums", () => {
  it("TOURNAMENT_TYPES equals the TournamentType enum (same order)", () => {
    expect([...TOURNAMENT_TYPES]).toEqual(Object.values(TournamentType));
  });

  it("STAGE_SYSTEMS equals the StagePairingSystem enum (same order)", () => {
    expect([...STAGE_SYSTEMS]).toEqual(Object.values(StagePairingSystem));
  });

  it("TEAM_TYPES and INDIVIDUAL_TYPES are disjoint", () => {
    for (const type of TEAM_TYPES) expect(INDIVIDUAL_TYPES.has(type)).toBe(false);
  });

  it("TEAM_TYPES and INDIVIDUAL_TYPES together cover TOURNAMENT_TYPES exactly", () => {
    const union = new Set([...TEAM_TYPES, ...INDIVIDUAL_TYPES]);
    expect([...union].sort()).toEqual([...TOURNAMENT_TYPES].sort());
  });

  it("family sets only contain tournament types", () => {
    for (const set of [KNOCKOUT_TYPES, SWISS_TYPES, ROUND_ROBIN_TYPES]) {
      for (const type of set) expect(TOURNAMENT_TYPES).toContain(type);
    }
  });

  it("STAGE_SYSTEM_BY_TOURNAMENT_TYPE is the identity over TOURNAMENT_TYPES", () => {
    expect(Object.keys(STAGE_SYSTEM_BY_TOURNAMENT_TYPE).sort()).toEqual(
      [...TOURNAMENT_TYPES].sort(),
    );
    for (const type of TOURNAMENT_TYPES) {
      expect(STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type]).toBe(type);
    }
  });
});

// ─── Literal truth table ──────────────────────────────────

type Row = {
  team: boolean;
  individual: boolean;
  knockout: boolean;
  bracket: boolean;
  swiss: boolean;
  roundRobin: boolean;
  kind: "team" | "individual";
};

// Spelled out literally on purpose: this table is the specification, not a
// re-derivation of the sets.
const TRUTH_TABLE: [SystemInput, Row][] = [
  ["SWISS", { team: false, individual: true, knockout: false, bracket: false, swiss: true, roundRobin: false, kind: "individual" }],
  ["ROUND_ROBIN", { team: false, individual: true, knockout: false, bracket: false, swiss: false, roundRobin: true, kind: "individual" }],
  ["WAM", { team: false, individual: true, knockout: false, bracket: false, swiss: false, roundRobin: false, kind: "individual" }],
  ["KNOCKOUT", { team: false, individual: true, knockout: true, bracket: true, swiss: false, roundRobin: false, kind: "individual" }],
  ["PLACEMENT_BRACKET", { team: false, individual: true, knockout: false, bracket: true, swiss: false, roundRobin: false, kind: "individual" }],
  ["SWISS_TEAM", { team: true, individual: false, knockout: false, bracket: false, swiss: true, roundRobin: false, kind: "team" }],
  ["RR_TEAM", { team: true, individual: false, knockout: false, bracket: false, swiss: false, roundRobin: true, kind: "team" }],
  ["KNOCKOUT_TEAM", { team: true, individual: false, knockout: true, bracket: true, swiss: false, roundRobin: false, kind: "team" }],
  [undefined, { team: false, individual: false, knockout: false, bracket: false, swiss: false, roundRobin: false, kind: "individual" }],
  [null, { team: false, individual: false, knockout: false, bracket: false, swiss: false, roundRobin: false, kind: "individual" }],
  ["garbage", { team: false, individual: false, knockout: false, bracket: false, swiss: false, roundRobin: false, kind: "individual" }],
];

describe("predicate truth table", () => {
  it("covers every stage system", () => {
    const covered = TRUTH_TABLE.map(([s]) => s).filter((s) => typeof s === "string");
    for (const system of STAGE_SYSTEMS) expect(covered).toContain(system);
  });

  it.each(TRUTH_TABLE)("%s", (system, row) => {
    expect(isTeamSystem(system)).toBe(row.team);
    expect(isIndividualSystem(system)).toBe(row.individual);
    expect(isKnockoutSystem(system)).toBe(row.knockout);
    expect(isBracketSystem(system)).toBe(row.bracket);
    expect(isSwissSystem(system)).toBe(row.swiss);
    expect(isRoundRobinSystem(system)).toBe(row.roundRobin);
    expect(entrantKind(system)).toBe(row.kind);
    expect(isTeamTournament(system ?? "")).toBe(row.team);
    expect(isKnockoutTournament(system ?? "")).toBe(row.knockout);
  });

  it("every stage system is exactly one of team / individual", () => {
    for (const system of STAGE_SYSTEMS) {
      expect(isTeamSystem(system) !== isIndividualSystem(system)).toBe(true);
    }
  });
});

describe("isSystem", () => {
  it("matches only the given literals", () => {
    expect(isSystem("WAM", "WAM")).toBe(true);
    expect(isSystem("ROUND_ROBIN", "ROUND_ROBIN")).toBe(true);
    expect(isSystem("RR_TEAM", "ROUND_ROBIN")).toBe(false);
    expect(isSystem("PLACEMENT_BRACKET", "KNOCKOUT", "PLACEMENT_BRACKET")).toBe(true);
    expect(isSystem("KNOCKOUT_TEAM", "KNOCKOUT", "PLACEMENT_BRACKET")).toBe(false);
  });

  it("is false for null, undefined, garbage and no literals", () => {
    expect(isSystem(null, "SWISS")).toBe(false);
    expect(isSystem(undefined, "SWISS")).toBe(false);
    expect(isSystem("garbage", "SWISS")).toBe(false);
    expect(isSystem("SWISS")).toBe(false);
  });

  it("narrows the type", () => {
    const value: string = "KNOCKOUT";
    if (isSystem(value, "KNOCKOUT", "KNOCKOUT_TEAM")) {
      const narrowed: "KNOCKOUT" | "KNOCKOUT_TEAM" = value;
      expect(narrowed).toBe("KNOCKOUT");
    } else {
      throw new Error("expected KNOCKOUT to match");
    }
  });
});

describe("isTournamentType", () => {
  it.each(TOURNAMENT_TYPES)("is true for %s", (type) => {
    expect(isTournamentType(type)).toBe(true);
  });

  it("is true for exactly the TournamentType enum values", () => {
    expect(STAGE_SYSTEMS.filter((s) => isTournamentType(s))).toEqual(
      STAGE_SYSTEMS.filter((s) => (ALL_TYPES as string[]).includes(s)),
    );
  });

  it.each([["PLACEMENT_BRACKET"], [null], [undefined], [""], ["garbage"], ["swiss"]] as const)(
    "is false for %s",
    (value) => {
      expect(isTournamentType(value)).toBe(false);
    },
  );

  it("narrows to TournamentType", () => {
    const value: string = "RR_TEAM";
    if (isTournamentType(value)) {
      const narrowed: TournamentType = value;
      expect(narrowed).toBe("RR_TEAM");
    } else {
      throw new Error("expected RR_TEAM to be a TournamentType");
    }
  });
});

// ─── effectiveSystem / isTeamContext ──────────────────────

describe("effectiveSystem / isTeamContext", () => {
  it("no stage: falls back to the tournament type", () => {
    for (const type of TOURNAMENT_TYPES) {
      expect(effectiveSystem({ type })).toBe(type);
      expect(effectiveSystem({ type }, null)).toBe(type);
      expect(isTeamContext({ type })).toBe(isTeamSystem(type));
      expect(isTeamContext({ type }, null)).toBe(isTeamSystem(type));
    }
  });

  it("individual tournament + team stage: the stage wins", () => {
    const tournament = { type: "SWISS" as const };
    const stage = { pairingSystem: "KNOCKOUT_TEAM" as const };
    expect(effectiveSystem(tournament, stage)).toBe("KNOCKOUT_TEAM");
    expect(isTeamContext(tournament, stage)).toBe(true);
  });

  it("team tournament + individual stage: the stage wins", () => {
    const tournament = { type: "SWISS_TEAM" as const };
    const stage = { pairingSystem: "PLACEMENT_BRACKET" as const };
    expect(effectiveSystem(tournament, stage)).toBe("PLACEMENT_BRACKET");
    expect(isTeamContext(tournament, stage)).toBe(false);
  });
});

describe("assertNever", () => {
  it("throws with the label and value", () => {
    expect(() => assertNever("X" as never, "tournament type")).toThrow(
      "Unexpected tournament type: X",
    );
    expect(() => assertNever("Y" as never)).toThrow("Unexpected value: Y");
  });
});

// ─── isTeamTournament ──────────────────────────────────────

describe("isTeamTournament", () => {
  it("SWISS_TEAM is a team tournament", () => {
    expect(isTeamTournament("SWISS_TEAM")).toBe(true);
  });

  it("RR_TEAM is a team tournament", () => {
    expect(isTeamTournament("RR_TEAM")).toBe(true);
  });

  it("KNOCKOUT_TEAM is a team tournament", () => {
    expect(isTeamTournament("KNOCKOUT_TEAM")).toBe(true);
  });

  it("SWISS is not a team tournament", () => {
    expect(isTeamTournament("SWISS")).toBe(false);
  });

  it("ROUND_ROBIN is not a team tournament", () => {
    expect(isTeamTournament("ROUND_ROBIN")).toBe(false);
  });

  it("KNOCKOUT is not a team tournament", () => {
    expect(isTeamTournament("KNOCKOUT")).toBe(false);
  });

  it("WAM is not a team tournament", () => {
    expect(isTeamTournament("WAM")).toBe(false);
  });
});

// ─── isKnockoutTournament ──────────────────────────────────

describe("isKnockoutTournament", () => {
  it("KNOCKOUT is a knockout tournament", () => {
    expect(isKnockoutTournament("KNOCKOUT")).toBe(true);
  });

  it("KNOCKOUT_TEAM is a knockout tournament", () => {
    expect(isKnockoutTournament("KNOCKOUT_TEAM")).toBe(true);
  });

  it("SWISS is not a knockout tournament", () => {
    expect(isKnockoutTournament("SWISS")).toBe(false);
  });

  it("SWISS_TEAM is not a knockout tournament", () => {
    expect(isKnockoutTournament("SWISS_TEAM")).toBe(false);
  });

  it("ROUND_ROBIN is not a knockout tournament", () => {
    expect(isKnockoutTournament("ROUND_ROBIN")).toBe(false);
  });

  it("RR_TEAM is not a knockout tournament", () => {
    expect(isKnockoutTournament("RR_TEAM")).toBe(false);
  });

  it("WAM is not a knockout tournament", () => {
    expect(isKnockoutTournament("WAM")).toBe(false);
  });
});

// ─── getStandingsCategory ─────────────────────────────────

describe("getStandingsCategory", () => {
  it("returns 'ko' for KNOCKOUT", () => {
    expect(getStandingsCategory("KNOCKOUT")).toBe("ko");
  });

  it("returns 'ko-team' for KNOCKOUT_TEAM", () => {
    expect(getStandingsCategory("KNOCKOUT_TEAM")).toBe("ko-team");
  });

  it("returns 'wam' for WAM", () => {
    expect(getStandingsCategory("WAM")).toBe("wam");
  });

  it("returns 'team' for SWISS_TEAM", () => {
    expect(getStandingsCategory("SWISS_TEAM")).toBe("team");
  });

  it("returns 'team' for RR_TEAM", () => {
    expect(getStandingsCategory("RR_TEAM")).toBe("team");
  });

  it("returns 'individual' for SWISS", () => {
    expect(getStandingsCategory("SWISS")).toBe("individual");
  });

  it("returns 'individual' for ROUND_ROBIN", () => {
    expect(getStandingsCategory("ROUND_ROBIN")).toBe("individual");
  });

  it("returns 'individual' for unknown strings", () => {
    expect(getStandingsCategory("garbage")).toBe("individual");
  });

  it("every type has a category", () => {
    for (const type of ALL_TYPES) {
      expect(getStandingsCategory(type)).toBeTruthy();
    }
  });
});
