/**
 * Arbiter cases of the type classification (`src/lib/tournament-types.ts`):
 * every predicate for every stage system, plus inputs an arbiter's data can
 * carry (null, undefined, lower case, whitespace, prototype keys). The table
 * is written from the rules in CLAUDE.md: individual = SWISS, ROUND_ROBIN,
 * WAM, KNOCKOUT (+ PLACEMENT_BRACKET as a stage system); team = SWISS_TEAM,
 * RR_TEAM, KNOCKOUT_TEAM; a bracket = the two knockouts + PLACEMENT_BRACKET.
 */
import { describe, expect, it } from "vitest";
import type { StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import {
  assertNever,
  effectiveSystem,
  entrantKind,
  getStandingsCategory,
  isBracketSystem,
  isIndividualSystem,
  isKnockoutSystem,
  isKnockoutTournament,
  isRoundRobinSystem,
  isSwissSystem,
  isSystem,
  isTeamContext,
  isTeamSystem,
  isTeamTournament,
  isTournamentType,
  STAGE_SYSTEM_BY_TOURNAMENT_TYPE,
  STAGE_SYSTEMS,
  TOURNAMENT_TYPES,
} from "@/lib/tournament-types";

interface Row {
  system: StagePairingSystem;
  team: boolean;
  individual: boolean;
  knockout: boolean;
  bracket: boolean;
  swiss: boolean;
  roundRobin: boolean;
  tournamentType: boolean;
  standings: string | null;
}

const TABLE: Row[] = [
  { system: "SWISS", team: false, individual: true, knockout: false, bracket: false, swiss: true, roundRobin: false, tournamentType: true, standings: "individual" },
  { system: "ROUND_ROBIN", team: false, individual: true, knockout: false, bracket: false, swiss: false, roundRobin: true, tournamentType: true, standings: "individual" },
  { system: "WAM", team: false, individual: true, knockout: false, bracket: false, swiss: false, roundRobin: false, tournamentType: true, standings: "wam" },
  { system: "KNOCKOUT", team: false, individual: true, knockout: true, bracket: true, swiss: false, roundRobin: false, tournamentType: true, standings: "ko" },
  { system: "PLACEMENT_BRACKET", team: false, individual: true, knockout: false, bracket: true, swiss: false, roundRobin: false, tournamentType: false, standings: null },
  { system: "SWISS_TEAM", team: true, individual: false, knockout: false, bracket: false, swiss: true, roundRobin: false, tournamentType: true, standings: "team" },
  { system: "RR_TEAM", team: true, individual: false, knockout: false, bracket: false, swiss: false, roundRobin: true, tournamentType: true, standings: "team" },
  { system: "KNOCKOUT_TEAM", team: true, individual: false, knockout: true, bracket: true, swiss: false, roundRobin: false, tournamentType: true, standings: "ko-team" },
];

describe("every predicate for every stage system", () => {
  it.each(TABLE)("$system", (row) => {
    const s = row.system;
    expect(isTeamSystem(s)).toBe(row.team);
    expect(isIndividualSystem(s)).toBe(row.individual);
    expect(isKnockoutSystem(s)).toBe(row.knockout);
    expect(isBracketSystem(s)).toBe(row.bracket);
    expect(isSwissSystem(s)).toBe(row.swiss);
    expect(isRoundRobinSystem(s)).toBe(row.roundRobin);
    expect(isTournamentType(s)).toBe(row.tournamentType);
    expect(entrantKind(s)).toBe(row.team ? "team" : "individual");
    expect(isTeamTournament(s)).toBe(row.team);
    expect(isKnockoutTournament(s)).toBe(row.knockout);
    if (row.standings) expect(getStandingsCategory(s)).toBe(row.standings);
  });

  it("the table covers every stage system once", () => {
    expect(TABLE.map((r) => r.system).sort()).toEqual([...STAGE_SYSTEMS].sort());
  });
});

describe("partition invariants", () => {
  it.each([...STAGE_SYSTEMS])("%s is exactly one of team / individual", (s) => {
    expect(Number(isTeamSystem(s)) + Number(isIndividualSystem(s))).toBe(1);
  });

  it.each([...STAGE_SYSTEMS])("%s is at most one of Swiss / round robin / bracket", (s) => {
    expect(Number(isSwissSystem(s)) + Number(isRoundRobinSystem(s)) + Number(isBracketSystem(s))).toBeLessThanOrEqual(1);
  });

  it.each([...STAGE_SYSTEMS])("%s: a knockout is always a bracket", (s) => {
    if (isKnockoutSystem(s)) expect(isBracketSystem(s)).toBe(true);
  });

  it("seven tournament types, eight stage systems, PLACEMENT_BRACKET the only extra", () => {
    expect(TOURNAMENT_TYPES).toHaveLength(7);
    expect(STAGE_SYSTEMS).toHaveLength(8);
    expect(STAGE_SYSTEMS.filter((s) => !(TOURNAMENT_TYPES as readonly string[]).includes(s))).toEqual(["PLACEMENT_BRACKET"]);
  });

  it.each([...TOURNAMENT_TYPES])("%s maps 1:1 to its own stage system", (t) => {
    expect(STAGE_SYSTEM_BY_TOURNAMENT_TYPE[t]).toBe(t);
  });
});

describe("inputs that are no system", () => {
  const junk: unknown[] = [null, undefined, "", " SWISS", "SWISS ", "swiss", "Swiss", "KNOCKOUT_team", "TEAM", "constructor", "__proto__", "toString", "hasOwnProperty"];
  it.each(junk.map((j) => [j]))("%j is false for every predicate", (value) => {
    const v = value as string | null | undefined;
    expect(isTeamSystem(v)).toBe(false);
    expect(isIndividualSystem(v)).toBe(false);
    expect(isKnockoutSystem(v)).toBe(false);
    expect(isBracketSystem(v)).toBe(false);
    expect(isSwissSystem(v)).toBe(false);
    expect(isRoundRobinSystem(v)).toBe(false);
    expect(isTournamentType(v)).toBe(false);
    expect(isSystem(v, "SWISS", "KNOCKOUT")).toBe(false);
    // entrantKind defaults everything that is not a team system to individual.
    expect(entrantKind(v)).toBe("individual");
  });

  it("an unknown type falls into the individual standings category", () => {
    expect(getStandingsCategory("BLITZ")).toBe("individual");
    expect(getStandingsCategory("")).toBe("individual");
  });
});

describe("isSystem: exact literals only", () => {
  it.each([
    ["ROUND_ROBIN", ["ROUND_ROBIN"], true],
    ["RR_TEAM", ["ROUND_ROBIN"], false],
    ["KNOCKOUT_TEAM", ["KNOCKOUT"], false],
    ["PLACEMENT_BRACKET", ["KNOCKOUT", "PLACEMENT_BRACKET"], true],
    ["WAM", [], false],
    ["SWISS_TEAM", ["SWISS", "SWISS_TEAM"], true],
  ] as const)("isSystem(%s, %j) = %s", (value, literals, expected) => {
    expect(isSystem(value, ...(literals as readonly StagePairingSystem[]))).toBe(expected);
  });
});

describe("effectiveSystem / isTeamContext", () => {
  it.each([...TOURNAMENT_TYPES])("%s without a stage: its own system", (t) => {
    expect(effectiveSystem({ type: t })).toBe(t);
    expect(effectiveSystem({ type: t }, null)).toBe(t);
    expect(isTeamContext({ type: t })).toBe(isTeamSystem(t));
  });

  it.each([
    ["SWISS", "KNOCKOUT", false],
    ["SWISS", "PLACEMENT_BRACKET", false],
    ["SWISS_TEAM", "KNOCKOUT_TEAM", true],
    ["WAM", "KNOCKOUT", false],
    // A mismatched stage: the stage wins (round generation pairs by it).
    ["SWISS", "SWISS_TEAM", true],
    ["RR_TEAM", "ROUND_ROBIN", false],
  ] as const)("type %s with a %s stage -> stage system, team %s", (type, system, team) => {
    expect(effectiveSystem({ type: type as TournamentType }, { pairingSystem: system })).toBe(system);
    expect(isTeamContext({ type: type as TournamentType }, { pairingSystem: system })).toBe(team);
  });
});

describe("assertNever", () => {
  it("throws with the label and the value", () => {
    expect(() => assertNever("BLITZ" as never, "tournament type")).toThrow("Unexpected tournament type: BLITZ");
    expect(() => assertNever(undefined as never)).toThrow("Unexpected value: undefined");
  });
});
