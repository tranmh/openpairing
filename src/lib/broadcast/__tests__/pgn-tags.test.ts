import { describe, expect, it } from "vitest";
import { extractPgnTag } from "../pgn-tags";

const pgn = [
  '[Event "Spring Open"]',
  '[White "Anderson, Paul"]',
  '[Black "Bergmann, Klara"]',
  '[Result "1-0"]',
  "",
  "1. e4 e5 2. Nf3 1-0",
].join("\n");

describe("extractPgnTag", () => {
  it("extracts a present tag's value", () => {
    expect(extractPgnTag(pgn, "White")).toBe("Anderson, Paul");
    expect(extractPgnTag(pgn, "Black")).toBe("Bergmann, Klara");
    expect(extractPgnTag(pgn, "Result")).toBe("1-0");
  });

  it("returns null for a tag that is not present", () => {
    expect(extractPgnTag(pgn, "Board")).toBeNull();
  });

  it("returns null for an empty PGN", () => {
    expect(extractPgnTag("", "White")).toBeNull();
  });

  it("is case-sensitive on the tag name", () => {
    expect(extractPgnTag(pgn, "white")).toBeNull();
  });

  it("does not match a tag name that is a substring of another tag", () => {
    // "Black" tag must not satisfy a lookup for "lack" or partial names.
    expect(extractPgnTag(pgn, "lack")).toBeNull();
  });

  it("extracts an empty tag value", () => {
    const withEmpty = '[Black ""]\n\n1. e4 *';
    expect(extractPgnTag(withEmpty, "Black")).toBe("");
  });
});
