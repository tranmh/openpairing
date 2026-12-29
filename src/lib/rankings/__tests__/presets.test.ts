import { describe, test, expect } from "vitest";
import { resolvePreset, listPresetSlugs, STATE_SLUGS } from "../presets";

describe("resolvePreset", () => {
  test("deutschland → federation GER", () => {
    expect(resolvePreset(["deutschland"])).toEqual({
      slug: "deutschland",
      filters: { federation: "GER" },
      titleKey: "germany",
    });
  });

  test("all 16 Bundesland slugs resolve to their Club.state spelling", () => {
    expect(Object.keys(STATE_SLUGS)).toHaveLength(16);
    for (const [slug, state] of Object.entries(STATE_SLUGS)) {
      expect(resolvePreset([slug])).toEqual({
        slug,
        filters: { state },
        titleKey: "state",
        titleParam: state,
      });
    }
    expect(resolvePreset(["bayern"])!.filters.state).toBe("Bayern");
    expect(resolvePreset(["thueringen"])!.filters.state).toBe("Thüringen");
  });

  test("frauen → sex F", () => {
    expect(resolvePreset(["frauen"])!.filters).toEqual({ sex: "F" });
  });

  test("youth brackets resolve case-insensitively; seniors via senioren-NN", () => {
    expect(resolvePreset(["u14"])!.filters).toEqual({ ageBracket: "U14" });
    expect(resolvePreset(["U20"])!.filters).toEqual({ ageBracket: "U20" });
    expect(resolvePreset(["senioren-50"])!.filters).toEqual({
      ageBracket: "S50",
    });
    expect(resolvePreset(["senioren-65"])!.filters).toEqual({
      ageBracket: "S65",
    });
    // Bare bracket codes for seniors are NOT landing slugs.
    expect(resolvePreset(["s50"])).toBeNull();
  });

  test("rating-type slugs resolve; blitz/rapid/standard", () => {
    expect(resolvePreset(["blitz"])!.filters).toEqual({ type: "FIDE_BLITZ" });
    expect(resolvePreset(["rapid"])!.filters).toEqual({ type: "FIDE_RAPID" });
    expect(resolvePreset(["standard"])!.filters).toEqual({
      type: "FIDE_STANDARD",
    });
  });

  test("fed/<code> resolves to an Elo-based federation list", () => {
    expect(resolvePreset(["fed", "esp"])).toEqual({
      slug: "fed/ESP",
      filters: { federation: "ESP", type: "FIDE_STANDARD" },
      titleKey: "federation",
      titleParam: "ESP",
    });
  });

  test("verband/<code> resolves to a Landesverband (lv) DWZ list", () => {
    expect(resolvePreset(["verband", "c00"])).toEqual({
      slug: "verband/C00",
      filters: { lv: "C00" },
      titleKey: "federation",
      titleParam: "C00",
    });
    // Purely numeric codes (e.g. Mittelfranken "210") pass the shape check.
    expect(resolvePreset(["verband", "210"])!.filters).toEqual({ lv: "210" });
    // No forced type — the DSB org tree ranks by DWZ (the default).
    expect(resolvePreset(["verband", "C00"])!.filters.type).toBeUndefined();
  });

  test("bezirk/<code> resolves to a Bezirk DWZ list", () => {
    expect(resolvePreset(["bezirk", "c03"])).toEqual({
      slug: "bezirk/C03",
      filters: { bezirk: "C03" },
      titleKey: "federation",
      titleParam: "C03",
    });
  });

  test("verband/bezirk segments are shape-checked only (unknown codes pass)", () => {
    // Codes come from the DB; an unknown but well-formed code resolves and
    // simply matches nothing at query time.
    expect(resolvePreset(["verband", "ZZ9"])).not.toBeNull();
    expect(resolvePreset(["bezirk", "ABCDEFGH"])).not.toBeNull();
  });

  test("rejects malformed verband/bezirk codes and arities", () => {
    expect(resolvePreset(["verband"])).toBeNull();
    expect(resolvePreset(["bezirk"])).toBeNull();
    expect(resolvePreset(["verband", ""])).toBeNull();
    expect(resolvePreset(["verband", "C-00"])).toBeNull();
    expect(resolvePreset(["bezirk", "C03!"])).toBeNull();
    expect(resolvePreset(["verband", "ABCDEFGHI"])).toBeNull(); // 9 chars
    expect(resolvePreset(["verband", "C00", "extra"])).toBeNull();
  });

  test("rejects junk paths (they must 404, not render thin pages)", () => {
    expect(resolvePreset(["u13"])).toBeNull();
    expect(resolvePreset(["fed", "DEUTSCHLAND"])).toBeNull();
    expect(resolvePreset(["fed"])).toBeNull();
    expect(resolvePreset(["bayern", "u14"])).toBeNull();
    expect(resolvePreset(["nonsense"])).toBeNull();
    expect(resolvePreset([])).toBeNull();
  });
});

describe("listPresetSlugs", () => {
  test("contains every canonical landing exactly once and each resolves", () => {
    const slugs = listPresetSlugs();
    expect(new Set(slugs).size).toBe(slugs.length);
    // 1 deutschland + 16 states + frauen + 8 youth (U8–U25) + 2 seniors + 3 types
    expect(slugs).toHaveLength(31);
    for (const slug of slugs) {
      expect(resolvePreset([slug])).not.toBeNull();
    }
  });
});
