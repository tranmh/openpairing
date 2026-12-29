/**
 * Arbiter cases for the order of a round's team matches after an edit
 * (src/lib/team/match-order.ts) and the options the team systems have
 * (src/lib/team/system-options.ts).
 *
 * Match order rule: the numbers are dense 1..n; a kept match keeps its
 * place, an update takes the place of the match it replaces, additions come
 * after the last match, a deletion closes the gap; in a bracket the slots
 * decide (game order inside a slot).
 * Options rule: KNOCKOUT_TEAM is single elimination only; RR_TEAM has the
 * standard and the manual mode only.
 */
import { describe, expect, it } from "vitest";
import { editedMatchNumbers, nextMatchNumber, numberTeamMatches, type MatchOrderEntry } from "../match-order";
import {
  rrModesFor,
  RR_MODES,
  supportsDoubleElimination,
  teamOptionPatch,
  TEAM_RR_MODES,
  unsupportedTeamOption,
} from "../system-options";
import { STAGE_SYSTEMS, TOURNAMENT_TYPES } from "@/lib/tournament-types";

const asObject = (m: Map<string, number>) => Object.fromEntries([...m.entries()].sort(([, a], [, b]) => a - b));

describe("nextMatchNumber", () => {
  it.each([
    [null, 1],
    [undefined, 1],
    [0, 1],
    [1, 2],
    [7, 8],
  ])("after %s → %d", (last, expected) => {
    expect(nextMatchNumber(last)).toBe(expected);
  });
});

describe("numberTeamMatches", () => {
  const e = (key: string, provisional: number, slot?: number | null, game?: number | null): MatchOrderEntry => ({
    key,
    provisional,
    koBracketSlot: slot,
    koMatchNumber: game,
  });

  it("no rows: no numbers", () => {
    expect(numberTeamMatches([], false).size).toBe(0);
  });

  it("outside a bracket, the provisional numbers order the matches and gaps close", () => {
    expect(asObject(numberTeamMatches([e("c", 9), e("a", 1), e("b", 4)], false))).toEqual({ a: 1, b: 2, c: 3 });
  });

  it("equal provisional numbers keep the input order", () => {
    expect(asObject(numberTeamMatches([e("x", 2), e("y", 2), e("z", 1)], false))).toEqual({ z: 1, x: 2, y: 3 });
  });

  it("outside a bracket the slots are ignored", () => {
    expect(asObject(numberTeamMatches([e("a", 1, 9), e("b", 2, 1)], false))).toEqual({ a: 1, b: 2 });
  });

  it("in a bracket the slot decides, then the game number", () => {
    const n = numberTeamMatches([e("s2g1", 1, 2, 1), e("s1g2", 2, 1, 2), e("s1g1", 3, 1, 1)], true);
    expect(asObject(n)).toEqual({ s1g1: 1, s1g2: 2, s2g1: 3 });
  });

  it("in a bracket, rows without a slot come after every slot", () => {
    const n = numberTeamMatches([e("loose", 1, null, null), e("s5", 9, 5, 1)], true);
    expect(asObject(n)).toEqual({ s5: 1, loose: 2 });
  });

  it("always numbers 1..n without a gap or a repeat", () => {
    const entries = Array.from({ length: 12 }, (_, i) => e(`k${i}`, (i * 7) % 5, i % 3, (i % 2) + 1));
    for (const ko of [true, false]) {
      expect([...numberTeamMatches(entries, ko).values()].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 12 }, (_, i) => i + 1),
      );
    }
  });
});

describe("editedMatchNumbers (outside a bracket)", () => {
  const rows = [
    { id: "r1", matchNumber: 1, koBracketSlot: null, koMatchNumber: null },
    { id: "r2", matchNumber: 2, koBracketSlot: null, koMatchNumber: null },
    { id: "r3", matchNumber: 3, koBracketSlot: null, koMatchNumber: null },
  ];
  const matches = rows.map((r) => ({ id: r.id, rowIds: [r.id] }));
  const planned = (n: number) =>
    Array.from({ length: n }, (_, index) => ({ key: `new-${index}`, index, game: { koMatchNumber: null } }));

  it("deleting match 2 closes the gap: r3 becomes match 2", () => {
    expect(asObject(editedMatchNumbers(rows, matches, ["r2"], [], [], new Map(), false))).toEqual({ r1: 1, r3: 2 });
  });

  it("an update of match 2 takes its place", () => {
    const n = editedMatchNumbers(rows, matches, ["r2"], [{ teamPairingId: "r2" }], planned(1), new Map(), false);
    expect(asObject(n)).toEqual({ r1: 1, "new-0": 2, r3: 3 });
  });

  it("an addition comes after the last match", () => {
    const n = editedMatchNumbers(rows, matches, [], [{ homeTeamId: "X" }], planned(1), new Map(), false);
    expect(asObject(n)).toEqual({ r1: 1, r2: 2, r3: 3, "new-0": 4 });
  });

  it("two additions keep the editor's order", () => {
    const n = editedMatchNumbers(rows, matches, [], [{}, {}], planned(2), new Map(), false);
    expect(n.get("new-0")).toBe(4);
    expect(n.get("new-1")).toBe(5);
  });

  it("an update of match 1 plus an addition: the update first, the addition last", () => {
    const n = editedMatchNumbers(rows, matches, ["r1"], [{ teamPairingId: "r1" }, {}], planned(2), new Map(), false);
    expect(asObject(n)).toEqual({ "new-0": 1, r2: 2, r3: 3, "new-1": 4 });
  });

  it("an update naming a match the round does not have goes after the last match", () => {
    const n = editedMatchNumbers(rows, matches, [], [{ teamPairingId: "ghost" }], planned(1), new Map(), false);
    expect(n.get("new-0")).toBe(4);
  });

  it("a round emptied by the edit and paired anew numbers the new matches 1..n", () => {
    const n = editedMatchNumbers(rows, matches, ["r1", "r2", "r3"], [{}, {}], planned(2), new Map(), false);
    expect(asObject(n)).toEqual({ "new-0": 1, "new-1": 2 });
  });

  it("a round with no match yet: the additions are 1..n", () => {
    const n = editedMatchNumbers([], [], [], [{}, {}, {}], planned(3), new Map(), false);
    expect(asObject(n)).toEqual({ "new-0": 1, "new-1": 2, "new-2": 3 });
  });
});

describe("editedMatchNumbers (bracket)", () => {
  it("a two-game match added in slot 1 goes before the kept slot 2 match", () => {
    const rows = [{ id: "k", matchNumber: 1, koBracketSlot: 2, koMatchNumber: 1 }];
    const planned = [
      { key: "n1", index: 0, game: { koMatchNumber: 1 } },
      { key: "n2", index: 0, game: { koMatchNumber: 2 } },
    ];
    const slotOf = new Map([["n1", 1], ["n2", 1]]);
    const n = editedMatchNumbers(rows, [{ id: "k", rowIds: ["k"] }], [], [{}], planned, slotOf, true);
    expect(asObject(n)).toEqual({ n1: 1, n2: 2, k: 3 });
  });

  it("a kept row moved to another slot is numbered by its new slot", () => {
    const rows = [
      { id: "a", matchNumber: 1, koBracketSlot: 1, koMatchNumber: 1 },
      { id: "b", matchNumber: 2, koBracketSlot: 2, koMatchNumber: 1 },
    ];
    const n = editedMatchNumbers(rows, [], [], [], [], new Map([["a", 3]]), true);
    expect(asObject(n)).toEqual({ b: 1, a: 2 });
  });
});

describe("rrModesFor / supportsDoubleElimination", () => {
  it("RR_TEAM: standard and manual only", () => {
    expect(rrModesFor("RR_TEAM")).toEqual(["standard", "manual"]);
    expect(TEAM_RR_MODES).not.toContain("scheveningen");
    expect(TEAM_RR_MODES).not.toContain("simultaneous");
  });

  it.each(TOURNAMENT_TYPES.filter((t) => t !== "RR_TEAM"))("%s: all four round-robin modes", (type) => {
    expect(rrModesFor(type)).toEqual(RR_MODES);
  });

  it.each(STAGE_SYSTEMS.map((s) => [s, s !== "KNOCKOUT_TEAM"] as const))("%s double elimination → %s", (s, expected) => {
    expect(supportsDoubleElimination(s)).toBe(expected);
  });

  it("an unset system (null) is not refused double elimination", () => {
    expect(supportsDoubleElimination(null)).toBe(true);
  });
});

describe("unsupportedTeamOption / teamOptionPatch", () => {
  it.each([
    ["KNOCKOUT_TEAM", { koBracketFormat: "DOUBLE_ELIMINATION" }, { option: "DOUBLE_ELIMINATION" }],
    ["KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION" }, null],
    ["KNOCKOUT_TEAM", { koBracketFormat: null }, null],
    ["KNOCKOUT", { koBracketFormat: "DOUBLE_ELIMINATION" }, null],
    ["RR_TEAM", { rrMode: "scheveningen" }, { option: "RR_MODE", mode: "scheveningen" }],
    ["RR_TEAM", { rrMode: "simultaneous" }, { option: "RR_MODE", mode: "simultaneous" }],
    ["RR_TEAM", { rrMode: "manual" }, null],
    ["RR_TEAM", { rrMode: "standard" }, null],
    ["RR_TEAM", { rrMode: null }, null],
    ["RR_TEAM", {}, null],
    ["RR_TEAM", { rrMode: "garbage" }, { option: "RR_MODE", mode: "garbage" }],
    ["ROUND_ROBIN", { rrMode: "scheveningen" }, null],
    ["SWISS_TEAM", { rrMode: "scheveningen", koBracketFormat: "DOUBLE_ELIMINATION" }, null],
    // A KNOCKOUT_TEAM ignores rrMode: it pairs no round robin.
    ["KNOCKOUT_TEAM", { rrMode: "scheveningen" }, null],
  ] as const)("%s %j → %j", (system, settings, expected) => {
    expect(unsupportedTeamOption(system, settings)).toEqual(expected);
  });

  it("a type switched to KNOCKOUT_TEAM with double elimination moves to single elimination", () => {
    expect(teamOptionPatch("KNOCKOUT_TEAM", { koBracketFormat: "DOUBLE_ELIMINATION" })).toEqual({
      koBracketFormat: "SINGLE_ELIMINATION",
    });
  });

  it("a type switched to RR_TEAM in Scheveningen mode moves to the standard round robin", () => {
    expect(teamOptionPatch("RR_TEAM", { rrMode: "scheveningen" })).toEqual({ rrMode: "standard" });
  });

  it("nothing to move when the settings fit", () => {
    expect(teamOptionPatch("RR_TEAM", { rrMode: "manual" })).toEqual({});
    expect(teamOptionPatch("SWISS", { rrMode: "scheveningen", koBracketFormat: "DOUBLE_ELIMINATION" })).toEqual({});
  });

  it("applying the patch leaves nothing unsupported", () => {
    for (const system of STAGE_SYSTEMS) {
      for (const rrMode of RR_MODES) {
        for (const koBracketFormat of ["SINGLE_ELIMINATION", "DOUBLE_ELIMINATION"]) {
          const settings = { rrMode, koBracketFormat };
          const patched = { ...settings, ...teamOptionPatch(system, settings) };
          expect(unsupportedTeamOption(system, patched)).toBeNull();
        }
      }
    }
  });
});
