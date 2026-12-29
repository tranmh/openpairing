import { describe, it, expect } from "vitest";
import {
  swapPlayers,
  swapColors,
  removePlayer,
  assignToBye,
  isPlayerLocked,
} from "../pairing-editor-logic";

interface EditorPairing {
  id: string;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string } | null;
  result: string;
}

// ─── Helpers ────────────────────────────────────────────────

function p(id: string, name?: string) {
  return { id, name: name ?? `Player ${id}` };
}

function makePairings(): EditorPairing[] {
  return [
    { id: "g1", whitePlayer: p("A"), blackPlayer: p("B"), result: "NOT_PLAYED" },
    { id: "g2", whitePlayer: p("C"), blackPlayer: p("D"), result: "NOT_PLAYED" },
    { id: "g3", whitePlayer: p("E"), blackPlayer: null, result: "BYE" },
  ];
}

// ─── swapPlayers ────────────────────────────────────────────

describe("swapPlayers", () => {
  it("swaps two whites across pairings", () => {
    const result = swapPlayers(makePairings(), "A", "C")!;
    expect(result[0].whitePlayer.id).toBe("C");
    expect(result[1].whitePlayer.id).toBe("A");
  });

  it("swaps white and black across pairings", () => {
    const result = swapPlayers(makePairings(), "A", "D")!;
    expect(result[0].whitePlayer.id).toBe("D");
    expect(result[1].blackPlayer!.id).toBe("A");
  });

  it("swaps two blacks across pairings", () => {
    const result = swapPlayers(makePairings(), "B", "D")!;
    expect(result[0].blackPlayer!.id).toBe("D");
    expect(result[1].blackPlayer!.id).toBe("B");
  });

  it("swaps white and black within same pairing", () => {
    const result = swapPlayers(makePairings(), "A", "B")!;
    expect(result[0].whitePlayer.id).toBe("B");
    expect(result[0].blackPlayer!.id).toBe("A");
  });

  it("returns null when player1 not found", () => {
    expect(swapPlayers(makePairings(), "Z", "A")).toBeNull();
  });

  it("returns null when player2 not found", () => {
    expect(swapPlayers(makePairings(), "A", "Z")).toBeNull();
  });

  it("does not mutate original array", () => {
    const original = makePairings();
    swapPlayers(original, "A", "C");
    expect(original[0].whitePlayer.id).toBe("A");
    expect(original[1].whitePlayer.id).toBe("C");
  });

  it("preserves other pairings unchanged", () => {
    const result = swapPlayers(makePairings(), "A", "C")!;
    expect(result[2].whitePlayer.id).toBe("E");
    expect(result[2].blackPlayer).toBeNull();
  });
});

// ─── swapColors ─────────────────────────────────────────────

describe("swapColors", () => {
  it("swaps white and black in a regular pairing", () => {
    const result = swapColors(makePairings(), 0);
    expect(result[0].whitePlayer.id).toBe("B");
    expect(result[0].blackPlayer!.id).toBe("A");
  });

  it("is a no-op for bye pairings", () => {
    const pairings = makePairings();
    const result = swapColors(pairings, 2);
    expect(result).toBe(pairings); // same reference = no change
  });

  it("does not mutate original array", () => {
    const original = makePairings();
    swapColors(original, 0);
    expect(original[0].whitePlayer.id).toBe("A");
  });

  it("preserves other pairings", () => {
    const result = swapColors(makePairings(), 0);
    expect(result[1].whitePlayer.id).toBe("C");
    expect(result[1].blackPlayer!.id).toBe("D");
  });
});

// ─── removePlayer ───────────────────────────────────────────

describe("removePlayer", () => {
  it("remove black from regular pairing → bye", () => {
    const result = removePlayer(makePairings(), 0, "black");
    expect(result[0].whitePlayer.id).toBe("A");
    expect(result[0].blackPlayer).toBeNull();
    expect(result[0].result).toBe("BYE");
    expect(result).toHaveLength(3);
  });

  it("remove black from bye → deletes row", () => {
    const result = removePlayer(makePairings(), 2, "black");
    expect(result).toHaveLength(2); // bye row removed
    expect(result.every((p) => p.id !== "g3")).toBe(true);
  });

  it("remove white from regular pairing → black becomes white, bye", () => {
    const result = removePlayer(makePairings(), 0, "white");
    expect(result[0].whitePlayer.id).toBe("B"); // promoted from black
    expect(result[0].blackPlayer).toBeNull();
    expect(result[0].result).toBe("BYE");
    expect(result).toHaveLength(3);
  });

  it("remove white from bye → deletes row", () => {
    const result = removePlayer(makePairings(), 2, "white");
    expect(result).toHaveLength(2);
  });

  it("does not mutate original array", () => {
    const original = makePairings();
    removePlayer(original, 0, "black");
    expect(original[0].blackPlayer!.id).toBe("B");
    expect(original).toHaveLength(3);
  });

  it("preserves other pairings when removing", () => {
    const result = removePlayer(makePairings(), 0, "black");
    expect(result[1].whitePlayer.id).toBe("C");
    expect(result[1].blackPlayer!.id).toBe("D");
  });
});

// ─── assignToBye ────────────────────────────────────────────

describe("assignToBye", () => {
  it("assigns player to bye slot as black", () => {
    const result = assignToBye(makePairings(), 2, p("F"));
    expect(result[2].whitePlayer.id).toBe("E");
    expect(result[2].blackPlayer!.id).toBe("F");
    expect(result[2].result).toBe("NOT_PLAYED");
  });

  it("does not mutate original array", () => {
    const original = makePairings();
    assignToBye(original, 2, p("F"));
    expect(original[2].blackPlayer).toBeNull();
  });

  it("preserves other pairings", () => {
    const result = assignToBye(makePairings(), 2, p("F"));
    expect(result[0].whitePlayer.id).toBe("A");
    expect(result[1].blackPlayer!.id).toBe("D");
  });
});

// ─── Combined operations ────────────────────────────────────

describe("combined editor operations", () => {
  it("remove black then assign new player", () => {
    let pairings = makePairings();
    pairings = removePlayer(pairings, 0, "black"); // A vs (bye)
    pairings = assignToBye(pairings, 0, p("F"));   // A vs F
    expect(pairings[0].whitePlayer.id).toBe("A");
    expect(pairings[0].blackPlayer!.id).toBe("F");
    expect(pairings[0].result).toBe("NOT_PLAYED");
  });

  it("remove white, then swap remaining player with another", () => {
    let pairings = makePairings();
    pairings = removePlayer(pairings, 0, "white"); // B becomes white (bye)
    pairings = swapPlayers(pairings, "B", "C")!;    // swap B and C
    expect(pairings[0].whitePlayer.id).toBe("C");
    expect(pairings[1].whitePlayer.id).toBe("B");
  });

  it("swap colors then remove black", () => {
    let pairings = makePairings();
    pairings = swapColors(pairings, 0);              // B is now white, A is black
    pairings = removePlayer(pairings, 0, "black");   // remove A
    expect(pairings[0].whitePlayer.id).toBe("B");
    expect(pairings[0].blackPlayer).toBeNull();
  });

  it("full workflow: remove, assign, swap, save", () => {
    let pairings = makePairings();
    // Remove D from pairing 2
    pairings = removePlayer(pairings, 1, "black"); // C vs (bye)
    // Assign E (from bye pairing) — first remove E's bye row
    pairings = removePlayer(pairings, 2, "white"); // removes bye row, now length=2
    // Assign E to C's bye
    pairings = assignToBye(pairings, 1, p("E"));   // C vs E
    expect(pairings).toHaveLength(2);
    expect(pairings[0].whitePlayer.id).toBe("A");
    expect(pairings[0].blackPlayer!.id).toBe("B");
    expect(pairings[1].whitePlayer.id).toBe("C");
    expect(pairings[1].blackPlayer!.id).toBe("E");
  });
});

/** Final review, finding 5: in a round under way the games with a result are locked. */
describe("locked games (a round with results)", () => {
  const rows = () => [
    { id: "g1", whitePlayer: { id: "p1" }, blackPlayer: { id: "p2" } as { id: string } | null, result: "WHITE_WIN" },
    { id: "g2", whitePlayer: { id: "p3" }, blackPlayer: { id: "p4" } as { id: string } | null, result: "NOT_PLAYED" },
  ];
  it("swapPlayers refuses a player of a locked game", () => {
    expect(swapPlayers(rows(), "p1", "p3")).toBeNull();
    expect(swapPlayers(rows(), "p4", "p3")).not.toBeNull();
  });
  it("swapColors and removePlayer leave a locked game as it is", () => {
    expect(swapColors(rows(), 0)).toEqual(rows());
    expect(removePlayer(rows(), 0, "black")).toEqual(rows());
    expect(removePlayer(rows(), 0, "white")).toEqual(rows());
  });
  it("isPlayerLocked", () => {
    expect(isPlayerLocked(rows(), "p2")).toBe(true);
    expect(isPlayerLocked(rows(), "p3")).toBe(false);
  });
});
