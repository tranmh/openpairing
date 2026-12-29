import { AGE_BRACKETS, isAgeBracket, type AgeBracket } from "./age-brackets";
import type { RankingType } from "./ranking-query";

/**
 * Canonical SEO landing presets for /public/players/rankings/<slug>. Each
 * preset is a stable, indexable URL mapping to a fixed filter set — the
 * dynamic filtered page covers everything else via query params.
 *
 * Title copy lives in i18n under `rankings.presets.*`; presets carry the key
 * suffix plus an optional param (the Bundesland name / federation code) so the
 * 16 state pages share one translation.
 */

export interface RankingPresetFilters {
  type?: RankingType;
  federation?: string;
  state?: string;
  /** DSB Landesverband entity code (e.g. "C00" Württemberg). */
  lv?: string;
  /** DSB Bezirk entity code (e.g. "C03" Neckar-Fils). */
  bezirk?: string;
  sex?: "M" | "F";
  ageBracket?: AgeBracket;
}

export interface ResolvedPreset {
  /** Canonical path below /rankings, e.g. "bayern" or "fed/ESP". */
  slug: string;
  filters: RankingPresetFilters;
  /** i18n key suffix under rankings.presets (e.g. "state", "women"). */
  titleKey: string;
  /** Interpolation param for titleKey, where the key needs one. */
  titleParam?: string;
}

/** Bundesland landing slugs → Club.state values (offline gazetteer spelling). */
export const STATE_SLUGS: Record<string, string> = {
  "baden-wuerttemberg": "Baden-Württemberg",
  bayern: "Bayern",
  berlin: "Berlin",
  brandenburg: "Brandenburg",
  bremen: "Bremen",
  hamburg: "Hamburg",
  hessen: "Hessen",
  "mecklenburg-vorpommern": "Mecklenburg-Vorpommern",
  niedersachsen: "Niedersachsen",
  "nordrhein-westfalen": "Nordrhein-Westfalen",
  "rheinland-pfalz": "Rheinland-Pfalz",
  saarland: "Saarland",
  sachsen: "Sachsen",
  "sachsen-anhalt": "Sachsen-Anhalt",
  "schleswig-holstein": "Schleswig-Holstein",
  thueringen: "Thüringen",
};

const TYPE_SLUGS: Record<string, RankingType> = {
  standard: "FIDE_STANDARD",
  rapid: "FIDE_RAPID",
  blitz: "FIDE_BLITZ",
};

/**
 * Resolve URL path segments below /rankings to a preset, or null when the
 * path is not a canonical landing (the page then 404s — arbitrary filter
 * combinations belong on the query-param page, not on crawlable paths).
 */
export function resolvePreset(segments: string[]): ResolvedPreset | null {
  if (segments.length === 1) {
    const slug = segments[0].toLowerCase();

    if (slug === "deutschland") {
      return {
        slug,
        filters: { federation: "GER" },
        titleKey: "germany",
      };
    }
    const state = STATE_SLUGS[slug];
    if (state) {
      return { slug, filters: { state }, titleKey: "state", titleParam: state };
    }
    if (slug === "frauen") {
      return { slug, filters: { sex: "F" }, titleKey: "women" };
    }
    const bracket = slug.toUpperCase();
    if (isAgeBracket(bracket) && bracket.startsWith("U")) {
      return {
        slug,
        filters: { ageBracket: bracket },
        titleKey: "youth",
        titleParam: bracket,
      };
    }
    if (slug === "senioren-50" || slug === "senioren-65") {
      const bracket = (slug === "senioren-50" ? "S50" : "S65") as AgeBracket;
      return {
        slug,
        filters: { ageBracket: bracket },
        titleKey: "seniors",
        titleParam: bracket.slice(1),
      };
    }
    const type = TYPE_SLUGS[slug];
    if (type) {
      return { slug, filters: { type }, titleKey: slug };
    }
    return null;
  }

  // Worldwide federation top lists: /rankings/fed/<IOC code>, Elo-based.
  if (segments.length === 2 && segments[0].toLowerCase() === "fed") {
    const code = segments[1].toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) return null;
    return {
      slug: `fed/${code}`,
      filters: { federation: code, type: "FIDE_STANDARD" },
      titleKey: "federation",
      titleParam: code,
    };
  }

  // DSB organization top lists: /rankings/verband/<code> (Landesverband) and
  // /rankings/bezirk/<code>. Like fed/*, only the SHAPE is validated here —
  // the codes live in the DB-backed Verband tree, and an unknown code simply
  // matches nothing. DWZ-based (the default type), as the org tree is DSB.
  if (segments.length === 2) {
    const family = segments[0].toLowerCase();
    if (family === "verband" || family === "bezirk") {
      const code = segments[1].toUpperCase();
      if (!/^[A-Z0-9]{1,8}$/.test(code)) return null;
      return {
        slug: `${family}/${code}`,
        filters: family === "verband" ? { lv: code } : { bezirk: code },
        // Reuses the generic "Rangliste {param}" title (no dedicated key).
        titleKey: "federation",
        titleParam: code,
      };
    }
  }

  return null;
}

/** Every canonical preset path (for the sitemap). fed/*, verband/* and
 *  bezirk/* are unbounded / DB-defined and intentionally excluded — those
 *  pages are discovered via links. */
export function listPresetSlugs(): string[] {
  return [
    "deutschland",
    ...Object.keys(STATE_SLUGS),
    "frauen",
    ...AGE_BRACKETS.filter((b) => b.startsWith("U")).map((b) => b.toLowerCase()),
    "senioren-50",
    "senioren-65",
    ...Object.keys(TYPE_SLUGS),
  ];
}
