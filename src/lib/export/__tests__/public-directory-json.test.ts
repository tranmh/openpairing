import { describe, it, expect } from "vitest";
import {
  PUBLIC_DIRECTORY_JSON_FORMAT,
  PUBLIC_DIRECTORY_JSON_VERSION,
  wrapDirectoryExport,
} from "../public-directory-json";

describe("wrapDirectoryExport", () => {
  const generatedAt = "2026-06-28T00:00:00.000Z";

  it("wraps rows in the versioned envelope and derives count from the data", () => {
    const rows = [{ slug: "a" }, { slug: "b" }, { slug: "c" }];
    const env = wrapDirectoryExport("clubs", { q: "SC" }, rows, {
      capped: false,
      generatedAt,
    });
    expect(env.format).toBe(PUBLIC_DIRECTORY_JSON_FORMAT);
    expect(env.version).toBe(PUBLIC_DIRECTORY_JSON_VERSION);
    expect(env.generatedAt).toBe(generatedAt);
    expect(env.kind).toBe("clubs");
    expect(env.filters).toEqual({ q: "SC" });
    expect(env.count).toBe(3);
    expect(env.capped).toBe(false);
    expect(env.data).toBe(rows);
  });

  it("propagates the capped flag", () => {
    const env = wrapDirectoryExport("players", { q: "Mü", club: "" }, [], {
      capped: true,
      generatedAt,
    });
    expect(env.capped).toBe(true);
    expect(env.count).toBe(0);
  });
});
