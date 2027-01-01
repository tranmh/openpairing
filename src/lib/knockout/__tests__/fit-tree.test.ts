import { DIAGRAM, fitTree } from "../diagram-layout";

const box = { width: DIAGRAM.boxWidth, height: DIAGRAM.boxHeight };
const widthOf = (strips: number, fit: ReturnType<typeof fitTree>) => strips * (DIAGRAM.boardWidth + fit.box.width + fit.columnGap) - fit.columnGap;

describe("the tree on a wide screen", () => {
  it("four rounds fill 1400 pixels, never more", () => {
    const width = widthOf(4, fitTree(4, box, 1400));
    expect(width).toBeLessThanOrEqual(1400);
    expect(width).toBeGreaterThan(1390);
  });
  it("keeps its size where there is no room, on paper and on the server", () => {
    expect(fitTree(6, box, 800)).toEqual({ box, columnGap: DIAGRAM.columnGap });
    expect(fitTree(3, box, null)).toEqual({ box, columnGap: DIAGRAM.columnGap });
  });
  it("one round only grows its box", () => {
    expect(fitTree(1, box, 3000).columnGap).toBe(DIAGRAM.columnGap);
  });
});
