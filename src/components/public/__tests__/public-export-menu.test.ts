/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import { resolveSectionHref } from "@/components/public/public-export-menu";

const basePath = "/public/tournaments/spring-open";
const apiBase = "/api/public/tournaments/spring-open";
const resolve = (pathname: string) => resolveSectionHref(pathname, basePath, apiBase);

describe("resolveSectionHref", () => {
  it("maps the standings landing (and a trailing slash) to standings.json", () => {
    expect(resolve(basePath)).toBe(`${apiBase}/standings.json`);
    expect(resolve(`${basePath}/`)).toBe(`${apiBase}/standings.json`);
  });

  it("maps each data tab to its per-feature file", () => {
    expect(resolve(`${basePath}/pairings`)).toBe(`${apiBase}/pairings.json`);
    expect(resolve(`${basePath}/crosstable`)).toBe(`${apiBase}/crosstable.json`);
    expect(resolve(`${basePath}/players`)).toBe(`${apiBase}/players.json`);
    expect(resolve(`${basePath}/bracket`)).toBe(`${apiBase}/bracket.json`);
  });

  it("maps a player detail page to that player's file", () => {
    expect(resolve(`${basePath}/players/abc123`)).toBe(
      `${apiBase}/players/abc123/player.json`,
    );
  });

  it("returns null for tabs without a JSON file", () => {
    for (const tab of ["/games", "/activity", "/photos", "/portal", "/register"]) {
      expect(resolve(`${basePath}${tab}`)).toBeNull();
    }
  });
});
