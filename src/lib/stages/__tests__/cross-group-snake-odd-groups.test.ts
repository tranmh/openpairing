import { describe, test, expect } from "vitest";

/**
 * Characterization of the CROSS_GROUP_SNAKE seeding a WAM → knockout cut
 * uses (review finding 6 of the WAM knockout on stages): the seeds are
 * tier-major (A1, B1, C1, …, A2, B2, …) and the bracket pairs seed i with
 * seed n+1−i (src/lib/knockout/bracket.ts, byes for a field that is no power
 * of two). With an EVEN number of groups no two players of one group meet in
 * round 1; with an ODD number they can (3 groups, K=2: C1–C2; 3 groups, K=4:
 * A3–A4). Pinned as it is — src/lib/stages/seeding.ts is not changed by this
 * branch; a seeding that avoids it is an open issue
 * (docs/plans/open-issues-after-refactoring.md).
 *
 * Output per case: round 1 (players, "bye" for a bye) and round 2 (the two
 * round-1 matches whose winners meet), and the same-group meetings of
 * round 1.
 */
import { orderQualifiersForSeeding } from "../seeding";
import { standardBracketSeeding } from "@/lib/knockout/bracket";

const LABELS = "ABCDE";

function bracket(groups: number, k: number) {
  const qualified = Array.from({ length: groups * k }, (_, i) => {
    const g = i % groups;
    const r = Math.floor(i / groups) + 1;
    return { entrantId: `${LABELS[g]}${r}`, rank: r, groupIndex: g };
  });
  const seeds = orderQualifiersForSeeding(qualified, {
    kind: "TOP_K_PER_GROUP",
    k,
    seeding: "CROSS_GROUP_SNAKE",
    tieAtCut: "TIEBREAK",
  }).map((q) => q.entrantId);
  const round1 = standardBracketSeeding(seeds.length).map(([a, b]) => `${seeds[a]}–${b === null ? "bye" : seeds[b]}`);
  const round2: string[] = [];
  for (let i = 0; i + 1 < round1.length; i += 2) round2.push(`(${round1[i]}) v (${round1[i + 1]})`);
  const sameGroup = round1.filter((m) => {
    const [a, b] = m.split("–");
    return b !== "bye" && a[0] === b[0];
  });
  return { seeds: seeds.join(" "), round1, round2, sameGroup };
}

describe("CROSS_GROUP_SNAKE over an odd number of groups (characterization)", () => {
  for (const groups of [3, 5]) {
    for (const k of [1, 2, 3, 4]) {
      test(`${groups} groups, K=${k}`, () => {
        expect(bracket(groups, k)).toMatchSnapshot();
      });
    }
  }

  test("the two cases the review named: 3 groups K=2 gives C1–C2, K=4 gives A3–A4", () => {
    expect(bracket(3, 2).sameGroup).toEqual(["C1–C2"]);
    expect(bracket(3, 4).sameGroup).toContain("A3–A4");
  });

  test("an even number of groups never pairs a group with itself in round 1", () => {
    for (const groups of [2, 4]) {
      for (const k of [1, 2, 3, 4]) expect(bracket(groups, k).sameGroup).toEqual([]);
    }
  });
});
