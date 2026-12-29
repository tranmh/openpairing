import { describe, it, expect } from "vitest";
import { apiPath, fill, qs } from "../http";

describe("apiPath", () => {
  it("encodes dynamic segments", () => {
    expect(apiPath("/api/tournaments", "t1", "rounds", 3)).toBe("/api/tournaments/t1/rounds/3");
    expect(apiPath("/api/public/tournaments", "a b/../c")).toBe("/api/public/tournaments/a%20b%2F..%2Fc");
  });

  it("keeps segments starting with / literal and trims trailing slashes", () => {
    expect(apiPath("/api/tournaments/", "t1", "/export/trf")).toBe("/api/tournaments/t1/export/trf");
  });

  it("rejects empty dynamic segments", () => {
    expect(() => apiPath("/api/tournaments", "")).toThrow(/empty/);
  });
});

describe("fill", () => {
  it("fills a catalogue template from an args object", () => {
    expect(fill("/api/tournaments/{id}/rounds/{roundNumber}", { id: "t 1", roundNumber: 2, verbose: true })).toBe(
      "/api/tournaments/t%201/rounds/2",
    );
  });

  it("encodes path-breaking characters", () => {
    expect(fill("/api/x/{a}", { a: "../?#" })).toBe("/api/x/..%2F%3F%23");
  });

  it("throws on a missing or empty value", () => {
    expect(() => fill("/api/x/{a}", {})).toThrow(/\{a\}/);
    expect(() => fill("/api/x/{a}", { a: "" })).toThrow();
    expect(() => fill("/api/x/{a}", { a: Number.NaN })).toThrow();
  });
});

describe("qs", () => {
  it("drops undefined, null and empty arrays", () => {
    expect(qs({ a: 1, b: undefined, c: null, d: [], e: ["x"], f: false, g: "" })).toEqual({
      a: 1,
      e: ["x"],
      f: false,
      g: "",
    });
  });
});
