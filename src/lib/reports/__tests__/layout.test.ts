import { describe, it, expect } from "vitest";
import { getVisibleColumns, getAllColumns } from "../layout";
import type { LayoutColumn } from "../column-defaults";

describe("getVisibleColumns", () => {
  it("returns default visible columns when layout is null", () => {
    const cols = getVisibleColumns(null, "starting-rank");
    expect(cols.length).toBe(7);
    expect(cols.every((c) => c.visible)).toBe(true);
    expect(cols[0].key).toBe("startingRank");
  });

  it("returns only visible columns from custom layout in order", () => {
    const layout: LayoutColumn[] = [
      { key: "name", label: "Player", visible: true },
      { key: "rating", label: "Elo", visible: true },
      { key: "title", label: "Title", visible: false },
    ];
    const cols = getVisibleColumns(layout, "starting-rank");
    expect(cols.length).toBe(2);
    expect(cols[0]).toEqual({ key: "name", label: "Player", visible: true });
    expect(cols[1]).toEqual({ key: "rating", label: "Elo", visible: true });
  });

  it("preserves custom labels from layout", () => {
    const layout: LayoutColumn[] = [
      { key: "name", label: "Spieler", visible: true },
      { key: "rating", label: "Wertung", visible: true },
    ];
    const cols = getVisibleColumns(layout, "starting-rank");
    expect(cols[0].label).toBe("Spieler");
    expect(cols[1].label).toBe("Wertung");
  });

  it("returns defaults for pairings when layout is null", () => {
    const cols = getVisibleColumns(null, "pairings");
    expect(cols.map((c) => c.key)).toEqual(["boardNumber", "whiteName", "blackName"]);
  });
});

describe("getAllColumns", () => {
  it("returns defaults when layout is null", () => {
    const all = getAllColumns(null, "starting-rank");
    expect(all.length).toBeGreaterThan(7);
    expect(all.some((c) => !c.visible)).toBe(true);
  });

  it("merges new defaults into existing layout", () => {
    const layout: LayoutColumn[] = [
      { key: "name", label: "Name", visible: true },
    ];
    const all = getAllColumns(layout, "starting-rank");
    expect(all[0]).toEqual({ key: "name", label: "Name", visible: true });
    // Missing defaults should be appended as hidden
    expect(all.length).toBeGreaterThan(1);
    const added = all.find((c) => c.key === "startingRank");
    expect(added).toBeDefined();
    expect(added!.visible).toBe(false);
  });

  it("returns empty for non-customizable types", () => {
    const all = getAllColumns(null, "crosstable");
    expect(all.length).toBe(0);
  });
});
