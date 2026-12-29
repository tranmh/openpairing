import { describe, it, expect } from "vitest";
import {
  parseSavedCookie,
  serializeSavedCookie,
  toggleSavedId,
  MAX_SAVED_IDS,
} from "../saved-tournaments";

describe("parseSavedCookie", () => {
  it("returns [] for empty input", () => {
    expect(parseSavedCookie("")).toEqual([]);
    expect(parseSavedCookie(undefined)).toEqual([]);
  });

  it("parses comma-separated IDs", () => {
    expect(parseSavedCookie("a,b,c")).toEqual(["a", "b", "c"]);
  });

  it("trims whitespace and drops empty entries", () => {
    expect(parseSavedCookie(" a , , b , c ")).toEqual(["a", "b", "c"]);
  });

  it("decodes URL-encoded values", () => {
    expect(parseSavedCookie(encodeURIComponent("id-1,id-2"))).toEqual(["id-1", "id-2"]);
  });

  it("caps to MAX_SAVED_IDS", () => {
    const many = Array.from({ length: MAX_SAVED_IDS + 10 }, (_, i) => `id${i}`).join(",");
    expect(parseSavedCookie(many).length).toBe(MAX_SAVED_IDS);
  });
});

describe("serializeSavedCookie", () => {
  it("encodes the IDs joined by commas", () => {
    expect(serializeSavedCookie(["a", "b", "c"])).toBe("a%2Cb%2Cc");
  });

  it("returns the empty string for an empty array", () => {
    expect(serializeSavedCookie([])).toBe("");
  });

  it("caps to MAX_SAVED_IDS before encoding", () => {
    const many = Array.from({ length: MAX_SAVED_IDS + 10 }, (_, i) => `id${i}`);
    const result = serializeSavedCookie(many);
    const decoded = decodeURIComponent(result).split(",");
    expect(decoded.length).toBe(MAX_SAVED_IDS);
  });
});

describe("toggleSavedId", () => {
  it("adds an id when absent", () => {
    expect(toggleSavedId(["a", "b"], "c")).toEqual(["c", "a", "b"]);
  });

  it("removes an id when present", () => {
    expect(toggleSavedId(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("caps to MAX_SAVED_IDS when adding", () => {
    const full = Array.from({ length: MAX_SAVED_IDS }, (_, i) => `id${i}`);
    const result = toggleSavedId(full, "new");
    expect(result.length).toBe(MAX_SAVED_IDS);
    expect(result[0]).toBe("new"); // newest first
    expect(result).not.toContain(`id${MAX_SAVED_IDS - 1}`); // oldest dropped
  });

  it("does not add duplicates when toggling on a present id", () => {
    expect(toggleSavedId(["a", "b"], "a")).toEqual(["b"]);
  });
});
