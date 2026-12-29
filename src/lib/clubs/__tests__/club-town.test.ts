import { describe, it, expect } from "vitest";
import { extractTown } from "../club-town";

describe("extractTown", () => {
  it("strips a leading org prefix and a trailing founding year", () => {
    expect(extractTown("SC Göppingen 1949")).toBe("Göppingen");
  });

  it("handles a spelled-out 'von <year>' founding suffix", () => {
    expect(extractTown("SK München von 1836")).toBe("München");
  });

  it("strips a leading ordinal and prefix", () => {
    expect(extractTown("1. FC Saarbrücken")).toBe("Saarbrücken");
  });

  it("strips a 'SF' prefix", () => {
    expect(extractTown("SF Deizisau")).toBe("Deizisau");
  });

  it("strips a spelled-out 'Schachfreunde' prefix and trailing year", () => {
    expect(extractTown("Schachfreunde Berlin 1928")).toBe("Berlin");
  });

  it("handles a trailing abbreviation city (adjective -> town heuristic)", () => {
    expect(extractTown("Hamburger SK")).toBe("Hamburg");
  });

  it("handles 'Münchener SC' -> 'München'", () => {
    expect(extractTown("Münchener SC")).toBe("München");
  });

  it("handles 'Berliner SV' -> 'Berlin'", () => {
    expect(extractTown("Berliner SV")).toBe("Berlin");
  });

  it("strips a trailing 'e.V.' (case-insensitive, dotted/spaced)", () => {
    expect(extractTown("SK Bar e.V.")).toBe("Bar");
    expect(extractTown("SK Baz e. V.")).toBe("Baz");
    expect(extractTown("SK Qux E.V.")).toBe("Qux");
  });

  it("strips a trailing Roman-numeral team suffix", () => {
    expect(extractTown("SC Foo II")).toBe("Foo");
    expect(extractTown("SC Foo III")).toBe("Foo");
    expect(extractTown("SC Foo IV")).toBe("Foo");
  });

  it("strips a trailing single-digit team number", () => {
    expect(extractTown("SC Foo 2")).toBe("Foo");
  });

  // Known imperfect multi-word case: only the front prefix is removed, the
  // sponsor token "Schott" stays. Best-effort heuristic.
  it("leaves sponsor + town when the prefix is followed by extra words", () => {
    expect(extractTown("TSV Schott Mainz")).toBe("Schott Mainz");
  });

  // Best-effort heuristic: "Werder" is a sponsor-ish token; we keep both words.
  it("keeps multi-word remainder for 'SV Werder Bremen'", () => {
    expect(extractTown("SV Werder Bremen")).toBe("Werder Bremen");
  });

  // Best-effort heuristic: only the prefix is stripped; the rest is kept verbatim.
  it("documents 'SG Aufschwung Ost' behavior", () => {
    expect(extractTown("SG Aufschwung Ost")).toBe("Aufschwung Ost");
  });

  it("returns null for a bare abbreviation", () => {
    expect(extractTown("SC")).toBeNull();
  });

  it("returns null for empty / whitespace input", () => {
    expect(extractTown("")).toBeNull();
    expect(extractTown("   ")).toBeNull();
  });

  it("returns null for a bare spelled-out org word", () => {
    expect(extractTown("Schachfreunde")).toBeNull();
  });

  it("does not strip '-er' from a short single token", () => {
    // length <= 4 is left untouched ("Oker" stays "Oker", not "Ok")
    expect(extractTown("SC Oker")).toBe("Oker");
  });

  it("does not over-strip when the remainder is multi-word ending in -er", () => {
    // multi-word remainders are not subject to the -er heuristic
    expect(extractTown("SC Bad Driburger")).toBe("Bad Driburger");
  });

  it("handles dotted abbreviation forms (S.C.)", () => {
    expect(extractTown("S.C. Göppingen")).toBe("Göppingen");
  });

  it("strips a trailing 'von <year>' when town is in the middle", () => {
    expect(extractTown("Schachclub Leipzig von 1871")).toBe("Leipzig");
  });

  it("handles a trailing prefix together with a year (Hamburger SK 1830)", () => {
    expect(extractTown("Hamburger SK 1830")).toBe("Hamburg");
  });
});
