import { describe, it, expect } from "vitest";
import { reorderPairings } from "../use-drag-to-reorder";

// reorderPairings is the pure index-math extracted from pairings-view.tsx's
// `handleDragEnd`: it moves the item with `activeId` to the position of the
// item with `overId`. The hook itself (useDragToReorder) only wires this and
// dnd-kit's sensors into useState — no independent logic to test there (no
// @testing-library/react here; a stateful hook is mounted through
// src/test/component-harness.ts, as the view-behaviour/ tests do; here the
// index math was extractable as a pure function, so we test that directly).

interface Item {
  id: string;
  name: string;
}

function items(): Item[] {
  return [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta" },
    { id: "c", name: "Gamma" },
    { id: "d", name: "Delta" },
  ];
}

describe("reorderPairings", () => {
  it("moves an item forward to another item's position", () => {
    const result = reorderPairings(items(), "a", "c");
    expect(result.map((i) => i.id)).toEqual(["b", "c", "a", "d"]);
  });

  it("moves an item backward to another item's position", () => {
    const result = reorderPairings(items(), "d", "b");
    expect(result.map((i) => i.id)).toEqual(["a", "d", "b", "c"]);
  });

  it("is a no-op when moved onto itself", () => {
    const result = reorderPairings(items(), "b", "b");
    expect(result.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("does not mutate the input array", () => {
    const original = items();
    const snapshot = original.map((i) => i.id);
    reorderPairings(original, "a", "d");
    expect(original.map((i) => i.id)).toEqual(snapshot);
  });

  it("preserves the full item objects (not just ids) across the move", () => {
    const result = reorderPairings(items(), "a", "c");
    expect(result[2]).toEqual({ id: "a", name: "Alpha" });
  });
});
