import { describe, it, expect } from "vitest";
import { matchesPlayerSearch } from "../player-search";

const dArgent = {
  name: "d`Argent, Pierre",
  title: null,
  club: "Altbach",
  federation: "GER",
  fideId: "1234567",
  nationalId: "10000-001",
  email: "pierre@example.com",
};

describe("matchesPlayerSearch", () => {
  it("matches by lastname (existing behaviour preserved)", () => {
    expect(matchesPlayerSearch(dArgent, "d`Argent")).toBe(true);
  });

  it("matches by club — regression: searching 'Altbach' must find d`Argent", () => {
    expect(matchesPlayerSearch(dArgent, "Altbach")).toBe(true);
  });

  it("is case-insensitive on the club", () => {
    expect(matchesPlayerSearch(dArgent, "altbach")).toBe(true);
    expect(matchesPlayerSearch(dArgent, "ALTBACH")).toBe(true);
  });

  it("matches by FIDE ID", () => {
    expect(matchesPlayerSearch(dArgent, "1234567")).toBe(true);
  });

  it("matches by national ID", () => {
    expect(matchesPlayerSearch(dArgent, "10000-001")).toBe(true);
  });

  it("matches by federation", () => {
    expect(matchesPlayerSearch(dArgent, "GER")).toBe(true);
  });

  it("matches by email", () => {
    expect(matchesPlayerSearch(dArgent, "pierre@example.com")).toBe(true);
  });

  it("matches by title", () => {
    expect(matchesPlayerSearch({ ...dArgent, title: "GM" }, "gm")).toBe(true);
  });

  it("supports substring match (not just prefix)", () => {
    expect(matchesPlayerSearch(dArgent, "bach")).toBe(true);
  });

  it("returns false when no field contains the query", () => {
    expect(matchesPlayerSearch(dArgent, "Stuttgart")).toBe(false);
  });

  it("returns true on empty/whitespace query (no filter)", () => {
    expect(matchesPlayerSearch(dArgent, "")).toBe(true);
    expect(matchesPlayerSearch(dArgent, "   ")).toBe(true);
  });

  it("trims surrounding whitespace from the query", () => {
    expect(matchesPlayerSearch(dArgent, "  Altbach  ")).toBe(true);
  });

  it("tolerates null/undefined optional fields", () => {
    const sparse = {
      name: "Mustermann, Max",
      title: null,
      club: null,
      federation: null,
      fideId: null,
      nationalId: null,
      email: null,
    };
    expect(matchesPlayerSearch(sparse, "Mustermann")).toBe(true);
    expect(matchesPlayerSearch(sparse, "Altbach")).toBe(false);
  });

  it("does not match against numeric/rating fields (intentional)", () => {
    // Players have ratings like 1850 — searching "1850" should NOT pull every
    // 1850-rated player. Numeric columns belong to sort, not search.
    expect(matchesPlayerSearch(dArgent, "1850")).toBe(false);
  });
});
