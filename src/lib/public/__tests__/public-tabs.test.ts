import { describe, it, expect } from "vitest";
import { getPublicTabs, getPublicTabPaths } from "../public-tabs";

const ALL_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
] as const;
const KO = new Set(["KNOCKOUT", "KNOCKOUT_TEAM"]);

const base = {
  registrationOpen: false,
  hasBroadcastGames: false,
  hasPhotos: false,
};

describe("getPublicTabs", () => {
  it.each(ALL_TYPES)("%s: bracket only for KO, crosstable only for non-KO", (type) => {
    const paths = getPublicTabPaths({ ...base, type });
    expect(paths.includes("/bracket")).toBe(KO.has(type));
    expect(paths.includes("/crosstable")).toBe(!KO.has(type));
    // Always-present tabs.
    for (const p of ["/pairings", "/players", "/activity", "/portal"]) {
      expect(paths).toContain(p);
    }
    // A knockout has no table.
    expect(paths.includes("")).toBe(!KO.has(type));
  });

  it("keeps the established tab order", () => {
    const keys = getPublicTabs({
      type: "SWISS",
      registrationOpen: true,
      hasBroadcastGames: true,
      hasPhotos: true,
      hasDescription: true,
    }).map((t) => t.key);
    expect(keys).toEqual([
      "description",
      "standings",
      "pairings",
      "games",
      "crosstable",
      "players",
      "upsets",
      "photos",
      "activity",
      "register",
      "portal",
    ]);
  });

  it("gates games / photos / register / description on their flags", () => {
    const keys = getPublicTabs({ ...base, type: "SWISS" }).map((t) => t.key);
    expect(keys).not.toContain("games");
    expect(keys).not.toContain("photos");
    expect(keys).not.toContain("register");
    expect(keys).not.toContain("description");
  });

  it("the description view is a query on the overview, not a path", () => {
    const tabs = getPublicTabs({ ...base, type: "SWISS", hasDescription: true });
    expect(tabs[0]).toEqual({ key: "description", suffix: "?view=description" });
    expect(getPublicTabPaths({ ...base, type: "SWISS", hasDescription: true })).not.toContain(
      "?view=description",
    );
  });

  // Phase 3 (docs/plans/arbiter-flexibility.md): "convert to knockout" mid-event
  // appends a KNOCKOUT(_TEAM) stage and keeps `type` (stage 0's system) — as does
  // every Swiss → KO pipeline. Its bracket must still be reachable.
  it.each(ALL_TYPES)("%s: a knockout stage adds the bracket tab", (type) => {
    const paths = getPublicTabPaths({ ...base, type, hasKnockoutStage: true });
    expect(paths).toContain("/bracket");
    // The score stage keeps its crosstable; a knockout tournament has none.
    expect(paths.includes("/crosstable")).toBe(!KO.has(type));
    const keys = getPublicTabs({ ...base, type, hasKnockoutStage: true }).map((t) => t.key);
    if (!KO.has(type)) {
      expect(keys.indexOf("bracket")).toBe(keys.indexOf("crosstable") + 1);
    }
  });
});
