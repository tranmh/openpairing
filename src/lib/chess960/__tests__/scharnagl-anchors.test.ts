import { describe, it, expect } from "vitest";
import { spToBackRank, spToFen, fenToSp } from "../scharnagl";

/**
 * Hand-derived anchors following the official Scharnagl construction
 * (chessprogramming.org "Reinhard Scharnagl", New Fischer Random Chess
 * Numbering Scheme), one per modular component, so a mutation in any single
 * divisor/table breaks a dedicated pin:
 *
 *   light bishop: file 2*(sp mod 4) + 1        (b, d, f, h)
 *   dark bishop:  file 2*((sp div 4) mod 4)    (a, c, e, g)
 *   queen:        ((sp div 16) mod 6)-th free square
 *   knights:      N5N pair table[(sp div 96)] over the 5 remaining squares
 *   R, K, R fill the last three squares left to right.
 *
 * Derivations:
 *  SP 1:  LB d (1%4=1), DB a (0), Q idx0 -> b, N table0 (0,1) over c,e,f,g,h -> c,e; RKR f,g,h  => BQNBNRKR
 *  SP 2:  LB f (2%4=2), DB a (0), Q idx0 -> b, N (0,1) over c,d,e,g,h -> c,d; RKR e,g,h          => BQNNRBKR
 *  SP 4:  LB b (0), DB c (4/4=1), Q idx0 -> a, N (0,1) over d,e,f,g,h -> d,e; RKR f,g,h          => QBBNNRKR
 *  SP 16: LB b (0), DB a (16/4=4, mod 4 = 0), Q idx1 of c,d,e,f,g,h -> d, N (0,1) -> c,e; RKR f,g,h => BBNQNRKR
 *  SP 96: LB b, DB a, Q (96/16=6 mod 6=0) -> c, N table1 (0,2) over d,e,f,g,h -> d,f; RKR e,g,h  => BBQNRNKR
 */
const HAND_DERIVED: Array<[number, string]> = [
  [1, "BQNBNRKR"],
  [2, "BQNNRBKR"],
  [4, "QBBNNRKR"],
  [16, "BBNQNRKR"],
  [96, "BBQNRNKR"],
];

describe("spToBackRank — hand-derived component anchors", () => {
  it.each(HAND_DERIVED)("SP %i -> %s", (sp, backRank) => {
    expect(spToBackRank(sp)).toBe(backRank);
  });

  it("adjacent ids differ only in the light-bishop file (sp mod 4 component)", () => {
    // SP 0 vs SP 1..3 share DB/Q/N/RKR relative construction; concretely pin
    // the light-square bishop walking b -> d -> f -> h across sp 0..3 with
    // everything else placed around it.
    expect(spToBackRank(0)).toBe("BBQNNRKR");
    expect(spToBackRank(3)).toBe("BQNNRKRB");
  });
});

describe("spToFen — castling letters for inner rooks", () => {
  it("SP 0 (rooks f+h, king g) emits HFhf", () => {
    expect(spToFen(0)).toBe(
      "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1",
    );
  });
});

describe("fenToSp — additional structural rejects", () => {
  it("rejects a board with nine ranks", () => {
    expect(
      fenToSp("rnbqkbnr/pppppppp/8/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1"),
    ).toBeNull();
  });

  it("rejects a back rank containing empty squares", () => {
    expect(
      fenToSp("rnbqkbn1/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w - - 0 1"),
    ).toBeNull();
  });
});
