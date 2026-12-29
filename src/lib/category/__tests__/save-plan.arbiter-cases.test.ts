/**
 * The categories save keeps each category's row — and its prizes — by
 * identity (D6.3; review R1 finding 2): the row id the form sends, else the
 * stored row of the same type and name. Expected values by hand.
 */
import { describe, it, expect } from "vitest";
import { planCategorySave, type StoredCategoryRow } from "../save-plan";

const STORED: StoredCategoryRow[] = [
  { id: "cU14", type: "AGE", name: "U14", prizeAmounts: [50, 30] },
  { id: "cW", type: "RATING", name: "Frauen", prizeAmounts: [100] },
  { id: "cS", type: "AGE_MIN", name: "S65", prizeAmounts: [] },
];

const ops = (plan: ReturnType<typeof planCategorySave>) => ({
  updates: plan.updates.map((u) => [u.id, u.item.name, u.prizeAmounts, u.renamed]),
  creates: plan.creates.map((c) => [c.item.name, c.prizeAmounts]),
  deleted: plan.deleted.map((d) => [d.id, d.prizeAmounts]),
});

describe("the arbiter edits categories that carry prizes", () => {
  it("rename U14 → 'U14 Jugend' (id sent): the same row, prizes 50/30 kept", () => {
    const plan = planCategorySave(STORED, [
      { id: "cU14", type: "AGE", name: "U14 Jugend" },
      { id: "cW", type: "RATING", name: "Frauen" },
      { id: "cS", type: "AGE_MIN", name: "S65" },
    ]);
    expect(ops(plan)).toEqual({
      updates: [
        ["cU14", "U14 Jugend", [50, 30], true],
        ["cW", "Frauen", [100], false],
        ["cS", "S65", [], false],
      ],
      creates: [],
      deleted: [],
    });
  });

  it("type change AGE → AGE_MIN of the same row (id sent): prizes kept", () => {
    const plan = planCategorySave(STORED, [{ id: "cU14", type: "AGE_MIN", name: "U14" }]);
    expect(ops(plan).updates).toEqual([["cU14", "U14", [50, 30], true]]);
  });

  it("two categories swap their names: each keeps its own prizes", () => {
    const plan = planCategorySave(STORED, [
      { id: "cU14", type: "RATING", name: "Frauen" },
      { id: "cW", type: "AGE", name: "U14" },
    ]);
    expect(ops(plan).updates).toEqual([
      ["cU14", "Frauen", [50, 30], true],
      ["cW", "U14", [100], true],
    ]);
    expect(ops(plan).deleted).toEqual([["cS", []]]);
  });

  it("reorder (priorities change, nothing renamed): every row kept", () => {
    const plan = planCategorySave(STORED, [
      { id: "cS", type: "AGE_MIN", name: "S65" },
      { id: "cW", type: "RATING", name: "Frauen" },
      { id: "cU14", type: "AGE", name: "U14" },
    ]);
    expect(ops(plan).updates.map((u) => [u[0], u[3]])).toEqual([
      ["cS", false],
      ["cW", false],
      ["cU14", false],
    ]);
  });

  it("a category with prizes removed: deleted with its prizes (listed)", () => {
    const plan = planCategorySave(STORED, [
      { id: "cW", type: "RATING", name: "Frauen" },
      { id: "cS", type: "AGE_MIN", name: "S65" },
    ]);
    expect(ops(plan).deleted).toEqual([["cU14", [50, 30]]]);
  });

  it("no ids (an older client): same type and name → the row; a renamed one is new, the old deleted", () => {
    const plan = planCategorySave(STORED, [
      { type: "AGE", name: "U14 Jugend" },
      { type: "RATING", name: "Frauen" },
    ]);
    expect(ops(plan)).toEqual({
      updates: [["cW", "Frauen", [100], false]],
      creates: [["U14 Jugend", []]],
      deleted: [
        ["cU14", [50, 30]],
        ["cS", []],
      ],
    });
  });

  it("an id and a name fallback never take the same row twice", () => {
    // The first sends cU14's id under a new name; the second sends U14 by
    // name only — U14's row is taken, so it is a new category.
    const plan = planCategorySave(STORED, [
      { id: "cU14", type: "AGE", name: "U12" },
      { type: "AGE", name: "U14" },
    ]);
    expect(ops(plan).updates).toEqual([["cU14", "U12", [50, 30], true]]);
    expect(ops(plan).creates).toEqual([["U14", []]]);
  });

  it("the same id sent twice: only the first takes the row", () => {
    const plan = planCategorySave(STORED, [
      { id: "cW", type: "RATING", name: "Frauen" },
      { id: "cW", type: "RATING", name: "Frauen 2" },
    ]);
    expect(ops(plan).updates).toEqual([["cW", "Frauen", [100], false]]);
    expect(ops(plan).creates).toEqual([["Frauen 2", []]]);
  });

  it("an id of no stored row (deleted in another tab, or foreign): falls back to type + name, else new", () => {
    const plan = planCategorySave(STORED, [
      { id: "gone", type: "RATING", name: "Frauen" },
      { id: "other-tournament", type: "AGE", name: "U10" },
    ]);
    expect(ops(plan).updates).toEqual([["cW", "Frauen", [100], false]]);
    expect(ops(plan).creates).toEqual([["U10", []]]);
  });

  it("prizeAmounts in the body win over the stored ones (an empty list clears)", () => {
    const plan = planCategorySave(STORED, [
      { id: "cU14", type: "AGE", name: "U14", prizeAmounts: [] },
      { id: "cW", type: "RATING", name: "Frauen", prizeAmounts: [80, 40] },
    ]);
    expect(ops(plan).updates.map((u) => u[2])).toEqual([[], [80, 40]]);
  });

  it("the prizes PUT saved first: the categories save reads them under the lock and keeps them", () => {
    // Order prizes PUT → categories PUT: the categories save starts after
    // the prizes are committed (Tournament row lock) and sees [70].
    const afterPrizes = STORED.map((r) => (r.id === "cS" ? { ...r, prizeAmounts: [70] } : r));
    const plan = planCategorySave(afterPrizes, [{ id: "cS", type: "AGE_MIN", name: "S70" }]);
    expect(ops(plan).updates).toEqual([["cS", "S70", [70], true]]);
  });

  it("stored rows without prizes (null from an old row) count as none", () => {
    const plan = planCategorySave([{ id: "x", type: "AGE", name: "U8", prizeAmounts: null }], [{ id: "x", type: "AGE", name: "U8" }]);
    expect(ops(plan).updates).toEqual([["x", "U8", [], false]]);
  });
});
