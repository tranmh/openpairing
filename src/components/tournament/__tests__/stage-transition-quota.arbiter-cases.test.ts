import { describe, it, expect } from "vitest";
import { validateOverrideGroupQuotas } from "@/lib/stages/qualifier-overrides";
import {
  buildCutRows,
  defaultOverrideSelection,
  overrideQuotaOf,
  overrideStatus,
  type QualifierPreviewResponse,
  type RankingRow,
} from "../stage-transition-model";

/**
 * The transition dialog's override gate must accept exactly the lists the
 * close accepts (`planStageClose` → `validateOverrideGroupQuotas`):
 *  - a WAM entrant outside the cut's groups (`outsideGroups`, no groupIndex)
 *    fills no group's quota — it is not counted into group 0;
 *  - confirming a decided TOP_K_PER_GROUP cut owes each group the computed
 *    cut's share (ALL_ADVANCE widens a tied group past k), not total / groups.
 */

const ranking: RankingRow[] = [
  { playerId: "a1", rank: 1, score: 3, tiebreaks: [], groupIndex: 0, groupLabel: "A" },
  { playerId: "a2", rank: 2, score: 2, tiebreaks: [], groupIndex: 0, groupLabel: "A" },
  { playerId: "a3", rank: 2, score: 2, tiebreaks: [], groupIndex: 0, groupLabel: "A" },
  { playerId: "a4", rank: 4, score: 0, tiebreaks: [], groupIndex: 0, groupLabel: "A" },
  { playerId: "b1", rank: 1, score: 3, tiebreaks: [], groupIndex: 1, groupLabel: "B" },
  { playerId: "b2", rank: 2, score: 2, tiebreaks: [], groupIndex: 1, groupLabel: "B" },
  { playerId: "b3", rank: 3, score: 1, tiebreaks: [], groupIndex: 1, groupLabel: "B" },
  { playerId: "u1", rank: 1, score: 3, tiebreaks: [], groupIndex: null, groupLabel: null, outsideGroups: true },
];
const serverRanking = ranking.map((r) => ({
  entrantId: r.playerId!,
  groupIndex: r.groupIndex,
  groupLabel: r.groupLabel,
  outsideGroups: r.outsideGroups,
}));
const rowsFor = (selected: Set<string>) => buildCutRows({ ranking, kind: "individual", qualifiedIds: selected });

function preview(qualified: string[], playoff = false): Pick<QualifierPreviewResponse, "rule" | "qualified" | "playoff"> {
  return {
    rule: { kind: "TOP_K_PER_GROUP", k: 2, seeding: "STANDARD" as never, tieAtCut: "ALL_ADVANCE" as never },
    qualified: qualified.map((id) => {
      const r = ranking.find((x) => x.playerId === id)!;
      return { entrantId: id, rank: r.rank, score: r.score, groupIndex: r.groupIndex, groupLabel: r.groupLabel };
    }),
    ...(playoff ? { playoff: { expectedQualifierCount: 4 } as never } : {}),
  };
}

describe("override gate vs the server's per-group quota", () => {
  it("an outside-groups pick does not fill group A's quota (server refuses, dialog too)", () => {
    const selected = new Set(["u1", "a1", "b1", "b2"]);
    const quota = { kPerGroup: 2 };
    const server = validateOverrideGroupQuotas({ confirmedIds: [...selected], ranking: serverRanking, kPerGroup: 2 });
    expect(server).not.toEqual([]);
    const status = overrideStatus(selected, 4, rowsFor(selected), quota);
    expect(status.ok).toBe(false);
    expect(status.groups.find((g) => g.groupIndex === 0)).toMatchObject({ selected: 1, expected: 2, ok: false });
  });

  it("even without a quota, the outside-groups row is no member of group 0", () => {
    const selected = new Set(["u1", "a1", "b1", "b2"]);
    const status = overrideStatus(selected, 4, rowsFor(selected));
    expect(status.ok).toBe(false);
    expect(status.groups.find((g) => g.groupIndex === 0)).toMatchObject({ selected: 1, expected: 2 });
  });

  it("ALL_ADVANCE widened group A to 3: sending the computed cut back is ok, as on the server", () => {
    const cut = ["a1", "a2", "a3", "b1", "b2"];
    const quota = overrideQuotaOf(preview(cut));
    expect(quota?.expectedByGroup).toEqual(new Map([[0, 3], [1, 2]]));
    const server = validateOverrideGroupQuotas({
      confirmedIds: cut,
      ranking: serverRanking,
      kPerGroup: 2,
      expectedByGroup: quota!.expectedByGroup,
    });
    expect(server).toEqual([]);
    expect(overrideStatus(new Set(cut), 5, rowsFor(new Set(cut)), quota).ok).toBe(true);
  });

  it("the widened cut with a swapped group share (2 + 3) is refused by both", () => {
    const list = ["a1", "a2", "b1", "b2", "b3"];
    const quota = overrideQuotaOf(preview(["a1", "a2", "a3", "b1", "b2"]))!;
    const server = validateOverrideGroupQuotas({
      confirmedIds: list,
      ranking: serverRanking,
      kPerGroup: 2,
      expectedByGroup: quota.expectedByGroup,
    });
    expect(server.length).toBe(2);
    expect(overrideStatus(new Set(list), 5, rowsFor(new Set(list)), quota).ok).toBe(false);
  });

  it("an even total that hides a widened group (3 + 3 of 2 groups at k = 2): per-group shares, not total / groups", () => {
    const cut = ["a1", "a2", "a3", "b1", "b2"];
    const quota = overrideQuotaOf(preview(cut))!;
    // 3 from A, 3 from B is 6 = 2 × 3 — the old heuristic would want 3 + 3.
    const list = ["a1", "a2", "a3", "b1", "b2", "b3"];
    expect(overrideStatus(new Set(list), 6, rowsFor(new Set(list)), quota).ok).toBe(false);
  });

  it("PLAYOFF preview and a mandatory-override 409: k per group", () => {
    expect(overrideQuotaOf(preview(["a1", "b1"], true))).toEqual({ kPerGroup: 2 });
    expect(overrideQuotaOf({ rule: { kind: "TOP_K_PER_GROUP", k: 2, seeding: "STANDARD" as never, tieAtCut: "PLAYOFF" as never } })).toEqual({ kPerGroup: 2 });
  });

  it("no per-group rule: no quota", () => {
    expect(overrideQuotaOf({ rule: { kind: "TOP_K", k: 4, seeding: "STANDARD" as never, tieAtCut: "ALL_ADVANCE" as never } })).toBeNull();
    expect(overrideQuotaOf({})).toBeNull();
  });

  it("the default selection never pre-selects an entrant outside the cut's groups", () => {
    const selected = defaultOverrideSelection(rowsFor(new Set()), 4);
    expect(selected.has("u1")).toBe(false);
    expect([...selected].sort()).toEqual(["a1", "a2", "b1", "b2"]);
  });
});
