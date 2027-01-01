import { INITIAL_FEN } from "chessops/fen";
import { boardResult, checkSheet, detectLetters, inLetters, splitMoves, type Letters, type SheetEntry } from "../notation";

const read = (text: string, letters: Letters = "de", unsure: number[] = []) => checkSheet(INITIAL_FEN, splitMoves(text).moves.map((m, i): SheetEntry => ({ text: m, san: null, unsure: unsure.includes(i) })), letters);
const sans = (text: string, letters?: Letters) => read(text, letters).moves.map((m) => m.san).join(" ");

describe("reading written moves", () => {
  it("German and English letters give the same game", () => {
    const game = "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O Qd6 Re1";
    expect(sans("1. e4 e5 2. Sf3 Sc6 3. Lb5 a6 4. Lxc6 dxc6 5. 0-0 Dd6 6. Te1")).toBe(game);
    expect(sans("1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Bxc6 dxc6 5.O-O Qd6 6.Re1", "en")).toBe(game);
    expect(read("1. e4 e5 2. Sf3 Sc6").complete).toBe(true);
  });
  it("long and careless ways to write", () => {
    expect(sans("e2-e4 e7-e5 Sg1-f3 Sb8-c6 Lf1:b5 a7-a6 Lb5:c6+ d7xc6 o-o")).toBe("e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O");
    expect(sans("e4 d5 ed Dxd5 sc3")).toBe("e4 d5 exd5 Qxd5 Nc3");
  });
  it("a promotion with either letter", () => {
    const fen = "8/P6k/8/8/8/8/8/K7 w - - 0 1";
    for (const [text, letters] of [["a8D", "de"], ["a8=Q", "en"], ["a7-a8D", "de"]] as const) expect(checkSheet(fen, [{ text, san: null }], letters).moves[0]?.san).toBe("a8=Q");
    // Without the piece it is not decided for the player.
    expect(checkSheet(fen, [{ text: "a8", san: null }], "de").entries[0]).toMatchObject({ state: "illegal", san: null });
  });
});

describe("what is not settled", () => {
  it("an unreadable move is marked, nothing takes its place, the rest waits", () => {
    const s = checkSheet(INITIAL_FEN, [{ text: "e4", san: null }, { text: "???", san: null }, { text: "Sf3", san: null }], "de");
    expect(s.entries.map((e) => e.state)).toEqual(["ok", "unreadable", "waiting"]);
    expect(s.entries[1]).toMatchObject({ san: null, suggestions: [] });
    expect(s.moves.map((m) => m.san)).toEqual(["e4"]);
    expect(s.complete).toBe(false);
  });
  it("an impossible move gets legal ones that look like it, and is not replaced", () => {
    const s = read("e4 e5 Sf4 Sc6");
    expect(s.entries[2]).toMatchObject({ state: "illegal", san: null });
    expect(s.entries[2].suggestions).toContain("Nf3");
    expect(s.entries[3].state).toBe("waiting");
    const legal = new Set(checkSheet(INITIAL_FEN, [{ text: "e4", san: null }, { text: "e5", san: null }, { text: "Nf3", san: "Nf3" }], "de").moves.map((m) => m.san));
    expect(legal.has("Nf3")).toBe(true);
  });
  it("two moves fit: both are offered", () => {
    const s = checkSheet("k7/8/8/8/8/8/8/KN3N2 w - - 0 1", [{ text: "Sd2", san: null }], "de");
    expect(s.entries[0]).toMatchObject({ state: "unsure", san: null });
    expect([...s.entries[0].suggestions].sort()).toEqual(["Nbd2", "Nfd2"]);
  });
  it("read badly but legal: marked until the player agrees", () => {
    const s = read("e4 e5 Sf3", "de", [1]);
    expect(s.entries.map((e) => e.state)).toEqual(["ok", "unsure", "ok"]);
    expect(s.complete).toBe(false);
    expect(checkSheet(INITIAL_FEN, [{ text: "e4", san: null }, { text: "e5", san: "e5", unsure: true }], "de").complete).toBe(true);
  });
  it("a settled move is checked too", () => expect(checkSheet(INITIAL_FEN, [{ text: "x", san: "Qh5" }], "de").entries[0].state).toBe("illegal"));
  it("an empty sheet is not complete", () => expect(checkSheet(INITIAL_FEN, [], "de").complete).toBe(false));
});

describe("texts", () => {
  it("numbers, comments and the result", () => {
    expect(splitMoves("[Event \"x\"]\n1. e4 {best} e5 2. Sf3 ½-½")).toEqual({ moves: ["e4", "e5", "Sf3"], result: "1/2-1/2" });
    expect(splitMoves("1.e4 e5 1:0")).toEqual({ moves: ["e4", "e5"], result: "1-0" });
    expect(splitMoves("1. e4 e5 2. 0-0-0 0-0")).toEqual({ moves: ["e4", "e5", "0-0-0", "0-0"], result: null });
  });
  it("letters", () => {
    expect(detectLetters(["e4", "Sf3", "Lb5"], "en")).toBe("de");
    expect(detectLetters(["e4", "Nf3"], "de")).toBe("en");
    expect(detectLetters(["e4", "Kd2"], "de")).toBe("de");
    expect([inLetters("Nf3", "de"), inLetters("e8=Q+", "de"), inLetters("O-O", "de"), inLetters("Rxb1", "de")]).toEqual(["Sf3", "e8=D+", "O-O", "Txb1"]);
  });
  it("mate on the board", () => {
    expect(boardResult(INITIAL_FEN, read("f3 e5 g4 Dh4"))).toBe("0-1");
    expect(boardResult(INITIAL_FEN, read("e4 e5"))).toBeNull();
  });
});
