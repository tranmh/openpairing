/**
 * The arbiter's "auto-assign groups" of a Scheveningen round robin: the upper
 * half by the rating the tournament sorts by is group A, the rest B, an odd
 * player to B; equal ratings keep the starting order. Offered only for an
 * individual round robin in the Scheveningen mode, refused once a round is
 * paired.
 */
import { describe, expect, it } from "vitest";
import type { SortingDisplay } from "@/generated/prisma/client";
import {
  AUTO_ASSIGN_GROUPS_REFUSAL,
  canAutoAssignGroups,
  scheveningenGroupsScheduleBoundBlock,
  splitScheveningenGroups,
  type ScheveningenPlayer,
} from "../scheveningen-groups";

const p = (id: string, ratingNational: number, ratingInternational = 0): ScheveningenPlayer => ({
  id,
  ratingNational,
  ratingInternational,
});

const groupsOf = (players: ScheveningenPlayer[], display: SortingDisplay) =>
  Object.fromEntries(splitScheveningenGroups(players, display).assignments.map((a) => [a.id, a.group]));

describe("canAutoAssignGroups: only an individual round robin in Scheveningen mode", () => {
  it.each([
    ["ROUND_ROBIN", "scheveningen", true],
    ["ROUND_ROBIN", "standard", false],
    ["ROUND_ROBIN", "manual", false],
    ["ROUND_ROBIN", "simultaneous", false],
    ["ROUND_ROBIN", null, false],
    ["ROUND_ROBIN", undefined, false],
    ["ROUND_ROBIN", "Scheveningen", false],
    ["SWISS", "scheveningen", false],
    ["WAM", "scheveningen", false],
    ["KNOCKOUT", "scheveningen", false],
    ["SWISS_TEAM", "scheveningen", false],
    ["RR_TEAM", "scheveningen", false],
    ["KNOCKOUT_TEAM", "scheveningen", false],
    [null, "scheveningen", false],
  ] as [string | null, string | null | undefined, boolean][])("type %s, mode %s → %s", (type, rrMode, ok) => {
    expect(canAutoAssignGroups({ type, rrMode })).toBe(ok);
  });

  it("the refusal names its code and message key", () => {
    expect(AUTO_ASSIGN_GROUPS_REFUSAL).toEqual({
      code: "AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN",
      key: "autoAssignGroupsScheveningenOnly",
    });
  });
});

describe("scheveningenGroupsScheduleBoundBlock: a paired schedule keeps its groups", () => {
  it.each([
    [[1], "1"],
    [[3, 1, 2], "1, 2, 3"],
    [[2, 2, 1, 1], "1, 2"],
    [[10, 9, 1], "1, 9, 10"],
  ])("rounds %j are listed as %s", (rounds, listed) => {
    expect(scheveningenGroupsScheduleBoundBlock(rounds)).toEqual({
      code: "SCHEVENINGEN_GROUPS_SCHEDULE_BOUND",
      error: { ns: "tournamentApi", key: "autoAssignGroupsScheduleBound" },
      params: { rounds: listed },
    });
  });
});

describe("splitScheveningenGroups: which rating decides", () => {
  // x: DWZ 2000, no Elo; y: DWZ 1500, Elo 2100; z: DWZ 1800, Elo 1900; w: no DWZ, Elo 1700.
  const field = [p("x", 2000, 0), p("y", 1500, 2100), p("z", 1800, 1900), p("w", 0, 1700)];

  it.each([
    ["NATIONAL_RATING", { x: "A", z: "A", y: "B", w: "B" }],
    ["NATIONAL_RATING_ONLY", { x: "A", z: "A", y: "B", w: "B" }],
    ["INTERNATIONAL_RATING", { y: "A", z: "A", w: "B", x: "B" }],
    ["INTERNATIONAL_RATING_ONLY", { y: "A", z: "A", w: "B", x: "B" }],
    // Elo, else DWZ: x 2000, y 2100, z 1900, w 1700.
    ["INT_THEN_NAT_RATING", { y: "A", x: "A", z: "B", w: "B" }],
    // DWZ, else Elo: x 2000, y 1500, z 1800, w 1700.
    ["NAT_THEN_INT_RATING", { x: "A", z: "A", w: "B", y: "B" }],
    // Higher of both: x 2000, y 2100, z 1900, w 1700.
    ["RATING_MAX", { y: "A", x: "A", z: "B", w: "B" }],
  ] as [SortingDisplay, Record<string, "A" | "B">][])("%s", (display, expected) => {
    expect(groupsOf(field, display)).toEqual(expected);
  });

  it("an unknown sorting display falls back to DWZ, else Elo", () => {
    expect(groupsOf(field, "SOMETHING_ELSE" as SortingDisplay)).toEqual({ x: "A", z: "A", w: "B", y: "B" });
  });
});

describe("splitScheveningenGroups: field shapes", () => {
  it("two players: one each, the stronger in A", () => {
    const split = splitScheveningenGroups([p("weak", 1200), p("strong", 2200)], "NATIONAL_RATING");
    expect(split).toEqual({
      assignments: [
        { id: "strong", group: "A" },
        { id: "weak", group: "B" },
      ],
      groupA: 1,
      groupB: 1,
    });
  });

  it("unrated players (0) sink into group B", () => {
    const players = [p("u1", 0), p("r1", 1400), p("u2", 0), p("r2", 1300)];
    expect(groupsOf(players, "NATIONAL_RATING")).toEqual({ r1: "A", r2: "A", u1: "B", u2: "B" });
  });

  it("everybody unrated: the starting order decides, first half A", () => {
    const players = ["s1", "s2", "s3", "s4", "s5"].map((id) => p(id, 0));
    expect(groupsOf(players, "RATING_MAX")).toEqual({ s1: "A", s2: "A", s3: "B", s4: "B", s5: "B" });
  });

  it("a tie across the middle: the earlier starting rank goes to A", () => {
    const players = [p("s1", 2000), p("s2", 1800), p("s3", 1800), p("s4", 1500)];
    expect(groupsOf(players, "NATIONAL_RATING")).toEqual({ s1: "A", s2: "A", s3: "B", s4: "B" });
  });

  it("a tie across the middle, starting order reversed: still the earlier one to A", () => {
    const players = [p("s3", 1800), p("s1", 2000), p("s2", 1800), p("s4", 1500)];
    expect(groupsOf(players, "NATIONAL_RATING")).toEqual({ s1: "A", s3: "A", s2: "B", s4: "B" });
  });

  it.each([
    [500, 250, 250],
    [501, 250, 251],
    [3, 1, 2],
    [7, 3, 4],
  ])("%i players: A %i, B %i, every player exactly once", (n, a, b) => {
    const players = Array.from({ length: n }, (_, i) => p(`p${i}`, 1000 + ((i * 37) % 997)));
    const split = splitScheveningenGroups(players, "NATIONAL_RATING");
    expect(split.groupA).toBe(a);
    expect(split.groupB).toBe(b);
    expect(new Set(split.assignments.map((x) => x.id)).size).toBe(n);
    expect(split.assignments.filter((x) => x.group === "A")).toHaveLength(a);
    // Everybody in A rates at least as high as everybody in B.
    const rating = new Map(players.map((x) => [x.id, x.ratingNational]));
    const minA = Math.min(...split.assignments.filter((x) => x.group === "A").map((x) => rating.get(x.id)!));
    const maxB = Math.max(...split.assignments.filter((x) => x.group === "B").map((x) => rating.get(x.id)!));
    expect(minA).toBeGreaterThanOrEqual(maxB);
  });

  it("assignments are listed highest rating first, A before B", () => {
    const split = splitScheveningenGroups([p("c", 1500), p("a", 2300), p("d", 1100), p("b", 1900)], "NATIONAL_RATING");
    expect(split.assignments.map((x) => `${x.id}${x.group}`)).toEqual(["aA", "bA", "cB", "dB"]);
  });

  it("running the split twice gives the same groups (the arbiter may re-run it before round 1)", () => {
    const players = [p("a", 1600), p("b", 1600), p("c", 1700), p("d", 1500), p("e", 1600)];
    expect(splitScheveningenGroups(players, "NATIONAL_RATING")).toEqual(splitScheveningenGroups(players, "NATIONAL_RATING"));
  });
});
